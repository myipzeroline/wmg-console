import "server-only";
// Authorization lives here, next to the data: Next renders layouts and pages in parallel,
// so the admin layout gate alone does not stop a page from reading admin data.
import { io } from "next/cache";
import { ageOn, isBirthdayScope } from "@/domain/promo-rules";
import { bankList } from "@/domain/banks";
import { tickerNotes } from "@/domain/ticker";
import { readLoginPopup } from "@/domain/login-popup";
import { PROVIDER_IDS, providerOf } from "@/server/payments/providers";
import { memberFilterWhere, type MemberListView, memberSearchWhere, type MemberSort } from "@/domain/member-list";
import { MEMBER_EDIT_ACTIONS, memberEditOf } from "@/domain/member-edits";
import { addDays, dayKey, dayStartMs } from "@/core/rules/time";
import { json, q, q1, tolerateMissingColumn, tolerateMissingTable } from "@/server/db";
import { can } from "@/server/services/employee-auth";
import { listBanners } from "@/server/services/banners";
import { pointsOf } from "@/server/services/points";
import { blockedAmong, blocksFor, listBlocks, othersBlocked, type BlockRow } from "@/server/services/blocklist";
import { isBlockKind, type Identity } from "@/domain/blocklist";
import { getSetting, getSettings } from "@/server/services/settings";
import { listRoles, listStaff, listStaffNames } from "@/server/services/employees";
import { recentStaffSignIns } from "@/server/logs";
import { auditIntegrity } from "@/server/services/audit";
import { bankMoves, depositAccounts, depositsToday, listBankAccounts, rulesReady } from "@/server/services/banks";
import { openQrDeposits } from "@/server/services/finance";
import { readDepositRules } from "@/domain/deposit-accounts";
import { capCut, readGuard, sourceOn } from "@/domain/credit-guard";
import { conditionView } from "@/domain/guard-view";
import { LATE_BONUS_DAYS, moneyTouched } from "@/domain/promo-bonus";
import { askedAmount } from "@/server/payments/rules";
import { getEmployee, loginUrl, needsTotpSetup, requireEmployee } from "@/server/session";
import { redirect } from "next/navigation";
import { ambUsername, CATEGORIES, isCategory, type Category } from "@/domain/game-products";
import { ambCallbackUrl, ambPrefix, ambStatus } from "@/server/amb";
import { lastStatsSync } from "@/server/services/game-stats";
import { memberLevel } from "@/server/services/levels";
import { adminProduct, listGameProducts } from "@/server/services/game-products";
import { gameHistory } from "@/server/data/game-history";
import { getLang } from "@/i18n/rsc";
import { cdnReady } from "@/server/cdn";
import { referrerById } from "@/server/data/member-search";
import { memberSiteUrl } from "@/server/member-site";

/** Whether the SMS provider the member app sends one-time codes with is configured in this environment. */
const smsConfigured = () => {
  const p = process.env.SMS_PROVIDER;
  if (p === "thaibulksms") return !!(process.env.THAIBULKSMS_API_KEY && process.env.THAIBULKSMS_API_SECRET);
  return p === "log" && process.env.NODE_ENV !== "production";
};

// Phone and bank numbers as this viewer may see them: in a module of its own, so the reports' builders can use it
// without this one's sessions and requests.
import { contactView } from "@/server/contact-view";
export { contactView };

/** The order of the member list; the id breaks ties so a member never shows on two pages. */
const MEMBER_ORDER: Record<MemberSort, string> = {
  joined: "u.created_at DESC",
  balance: "u.balance DESC",
  bets: "bets DESC",
  login: "u.last_login_at DESC",
  updated: "profile_updated_at DESC",
};

export async function getMembers({ q: search, status, sort, limit, page, ref, refLevel, source }: MemberListView) {
  const viewer = await requireEmployee("members.view");
  await io();
  const found = memberSearchWhere(search);
  const filter = memberFilterWhere({ ref, refLevel, source });
  const where = `u.role = 'member' AND u.is_simulated = 0 ${found ? `AND ${found.sql}` : ""} ${filter ? `AND ${filter.sql}` : ""}`;
  const params: (string | number)[] = [...(found?.params ?? []), ...(filter?.params ?? [])];
  // Anything that is neither active nor closed counts as suspended, as the badges show it.
  const kind = "CASE WHEN u.status IN ('active','closed') THEN u.status ELSE 'suspended' END";
  const groups = await q<{ kind: "active" | "suspended" | "closed"; n: number }>(
    `SELECT ${kind} AS kind, COUNT(*) AS n FROM users u WHERE ${where} GROUP BY kind`,
    ...params,
  );
  const counts = { all: 0, active: 0, suspended: 0, closed: 0 };
  for (const g of groups) {
    counts[g.kind] = Number(g.n);
    counts.all += Number(g.n);
  }
  const total = counts[status];
  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.min(page, pages);
  type ListRow = {
    id: number;
    phone: string | null;
    name: string;
    status: string;
    balance: number;
    created_at: number;
    last_login_at: number | null;
    profile_updated_at: number | null;
    profile_updated_by: number | null;
    updated_by_name: string | null;
    bets: number | null;
    bank_code: string | null;
    bank_account: string | null;
    bank_name: string | null;
    ref_id: number | null;
    ref_name: string | null;
    ref_phone: string | null;
    source_name: string | null;
    created_by_name: string | null;
  };
  // When a member's details last changed, and the staff member who changed them (none: the member did).
  const changed = {
    yes: `u.profile_updated_at, u.profile_updated_by,
          (SELECT COALESCE(e.username, e.name) FROM employees e WHERE e.id = u.profile_updated_by) AS updated_by_name`,
    no: "NULL AS profile_updated_at, NULL AS profile_updated_by, NULL AS updated_by_name",
  };
  const read = (updated: string) =>
    q<ListRow>(
      `SELECT u.id, u.phone, u.name, u.status, u.balance, u.created_at, u.last_login_at, ${updated}, u.bank_code, u.bank_account, u.bank_name,
              (SELECT SUM(s.bets) FROM game_daily_stats s WHERE s.user_id = u.id) AS bets,
              r.id AS ref_id, r.name AS ref_name, r.phone AS ref_phone, ss.name AS source_name,
              (SELECT COALESCE(e.name, e.username) FROM employees e WHERE e.id = u.created_by) AS created_by_name
       FROM users u LEFT JOIN users r ON r.id = u.upline1_id LEFT JOIN signup_sources ss ON ss.id = u.signup_source_id
       WHERE ${where} ${status === "all" ? "" : `AND ${kind} = ?`}
       ORDER BY ${MEMBER_ORDER[sort]}, u.id DESC LIMIT ? OFFSET ?`,
      ...params,
      ...(status === "all" ? [] : [status]),
      limit,
      (current - 1) * limit,
    );
  // The column comes with migration 25: before it, no member has a time of change yet.
  const rows = await read(changed.yes).catch((error: { errno?: number }) => (error?.errno === 1054 ? read(changed.no) : Promise.reject(error)));
  // Warnings for the rows on this page: blocklist matches (checked on the real details).
  const people = new Map<number, Identity>(
    rows.map((r) => [r.id, { phone: r.phone, bankCode: r.bank_code, bankAccount: r.bank_account, name: r.name, bankName: r.bank_name }]),
  );
  const [blocked, referrer] = await Promise.all([
    rows.length ? blockedAmong(people) : Promise.resolve(new Set<number>()),
    ref !== null ? referrerById(viewer, ref) : Promise.resolve(null),
  ]);
  const view = contactView(viewer);
  const first = (current - 1) * limit;
  // `no` is the row's position in the whole filtered list, so it carries on across pages.
  return {
    // The bank account in full only for staff who may contact or pay members, like the phone.
    members: rows.map((r, i) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      balance: r.balance,
      bets: r.bets,
      created_at: r.created_at,
      last_login_at: r.last_login_at,
      updated_at: r.profile_updated_at === null ? null : Number(r.profile_updated_at),
      /** who changed the details last: a staff member's name, or null when the member did */
      updated_by: r.profile_updated_by === null ? null : (r.updated_by_name ?? `#${r.profile_updated_by}`),
      bank_code: r.bank_code,
      bank_account: view.account(r.bank_account),
      no: first + i + 1,
      phone: view.phone(r.phone),
      blocked: blocked.has(r.id),
      /** the member's player name at AMB (made by the aggregator on their first game) */
      gameUser: ambUsername(ambPrefix(), r.id),
      /** who referred the member (level 1), as this viewer may see their phone */
      referrer: r.ref_id === null ? null : { id: Number(r.ref_id), name: r.ref_name ?? "", phone: view.phone(r.ref_phone) },
      /** the sign-up source the member named */
      source: r.source_name,
      /** the staff member who signed the member up; null when the member did */
      createdBy: r.created_by_name,
    })),
    counts,
    total,
    page: current,
    pages,
    /** the referrer the list is filtered by, to name them above it */
    referrer,
    can: { create: can(viewer, "members.create") },
    /** the member site's address, for the details staff give a customer they signed up */
    site: memberSiteUrl(),
  };
}

export async function getMember(userId: number) {
  const viewer = await requireEmployee("members.view");
  await io();
  const user = await q1<{
    id: number;
    phone: string | null;
    name: string;
    role: string;
    status: string;
    bank_code: string | null;
    bank_account: string | null;
    bank_name: string | null;
    ref_code: string;
    balance: number;
    cashback_balance: number;
    affiliate_balance: number;
    turnover_required: number;
    created_at: number;
    last_login_at: number | null;
    last_ip: string | null;
    upline1_id: number | null;
    staff_note: string | null;
    first_deposit_at: number | null;
    closed_at: number | null;
    closed_by: number | null;
    close_reason: string | null;
  }>(
    `SELECT id, phone, name, role, status, bank_code, bank_account, bank_name, ref_code, balance, cashback_balance, affiliate_balance,
            turnover_required, created_at, last_login_at, last_ip, upline1_id, staff_note, first_deposit_at, closed_at, closed_by, close_reason
     FROM users WHERE id = ? AND role = 'member'`,
    userId,
  );
  if (!user) return null;
  // Migration 38: who on the staff signed the member up, and the source the member named.
  const origin = await tolerateMissingColumn(
    () =>
      q1<{ source: string | null; created_by: string | null }>(
        `SELECT (SELECT ss.name FROM signup_sources ss WHERE ss.id = u.signup_source_id) AS source,
                (SELECT COALESCE(e.name, e.username) FROM employees e WHERE e.id = u.created_by) AS created_by
         FROM users u WHERE u.id = ?`,
        userId,
      ),
    undefined,
  );
  // Migration 35: before it, no birthday to show
  const birthday = await tolerateMissingColumn(
    () => q1<{ birth_date: string | null; birth_date_set_at: number | null }>("SELECT birth_date, birth_date_set_at FROM users WHERE id = ?", userId),
    undefined,
  );
  const since = addDays(dayKey(Date.now()), -29);
  const guard = await memberGuard(userId, Number(user.balance), Number(user.turnover_required));
  const [totals, money, days, tx, upline, adjustments, closedBy, openBets] = await Promise.all([
    q1<{ bets: number | null; house: number | null; n: number }>(
      "SELECT SUM(bets) AS bets, SUM(house_win) AS house, COUNT(*) AS n FROM game_daily_stats WHERE user_id = ?",
      userId,
    ),
    q1<{ dep: number | null; wd: number | null }>(
      `SELECT (SELECT SUM(amount) FROM deposits WHERE user_id = ? AND status = 'approved') AS dep,
              (SELECT SUM(amount) FROM withdrawals WHERE user_id = ? AND status = 'approved') AS wd`,
      userId,
      userId,
    ),
    q<{ day_key: string; bets: number; house_win: number }>(
      "SELECT day_key, bets, house_win FROM game_daily_stats WHERE user_id = ? AND day_key >= ? ORDER BY day_key DESC",
      userId,
      since,
    ),
    q<{
      id: number;
      wallet: string;
      type: string;
      amount: number;
      balance_after: number;
      ref: string | null;
      note: string | null;
      created_at: number;
      actor_id: number | null;
      staff: string | null;
    }>(
      `SELECT t.id, t.wallet, t.type, t.amount, t.balance_after, t.ref, t.note, t.created_at, t.actor_id, COALESCE(s.username, s.name) AS staff
       FROM transactions t LEFT JOIN employees s ON s.id = t.actor_id
       WHERE t.user_id = ? ORDER BY t.created_at DESC, t.id DESC LIMIT 20`,
      userId,
    ),
    user.upline1_id
      ? q1<{ id: number; phone: string | null; name: string }>("SELECT id, phone, name FROM users WHERE id = ?", user.upline1_id)
      : Promise.resolve(undefined),
    // Every staff change to this member's balance: who, how much, and why; where it went (credit the guard held
    // is staff's too) and its reference (none on those made before adjustments had one).
    q<{ id: number; wallet: string; amount: number; balance_after: number; ref: string | null; note: string | null; created_at: number; staff: string | null }>(
      `SELECT t.id, t.wallet, t.amount, t.balance_after, t.ref, t.note, t.created_at, COALESCE(s.username, s.name) AS staff
       FROM transactions t LEFT JOIN employees s ON s.id = t.actor_id
       WHERE t.user_id = ? AND t.type = 'adjust' ORDER BY t.id DESC LIMIT 50`,
      userId,
    ),
    user.closed_by ? q1<{ name: string }>("SELECT COALESCE(username, name) AS name FROM employees WHERE id = ?", user.closed_by) : Promise.resolve(undefined),
    // Stakes taken from the balance that no game has settled, refunded or voided yet.
    tolerateMissingTable(
      () =>
        q1<{ n: number; stake: number | null }>(
          "SELECT COUNT(*) AS n, SUM(debited) AS stake FROM game_txns WHERE user_id = ? AND status IN ('OPEN','WAITING') AND debited > 0",
          userId,
        ),
      undefined,
    ),
  ]);
  const view = contactView(viewer);
  const [points, pointRule, blocks, history, level, lastChange, editRows] = await Promise.all([
    pointsOf(userId, 50),
    getSetting("points"),
    // Checked on the real details, before anything is masked for this viewer.
    blocksFor({ phone: user.phone, bankCode: user.bank_code, bankAccount: user.bank_account, name: user.name, bankName: user.bank_name }),
    // The latest game transactions (what AMB's callbacks did to the balance), game names in the page's language.
    getLang().then((lang) => gameHistory(userId, lang)),
    // The VIP level (null while levels are off; the table may not exist before its migration ran).
    tolerateMissingTable(() => memberLevel(userId), null),
    // When the details last changed and who changed them (no staff: the member did); columns of migration 25.
    tolerateMissingColumn(
      () =>
        q1<{ at: number | null; by_id: number | null; by_name: string | null }>(
          `SELECT u.profile_updated_at AS at, u.profile_updated_by AS by_id, COALESCE(e.username, e.name) AS by_name
           FROM users u LEFT JOIN employees e ON e.id = u.profile_updated_by WHERE u.id = ?`,
          userId,
        ),
      undefined,
    ),
    // Staff edits of this member's details, newest first.
    q<{ action: string; detail: string | null; created_at: number; actor: string | null }>(
      `SELECT a.action, a.detail, a.created_at, COALESCE(e.username, e.name) AS actor
       FROM audit_log a LEFT JOIN employees e ON e.id = a.actor_id
       WHERE a.target = ? AND a.action IN (${MEMBER_EDIT_ACTIONS.map(() => "?").join(", ")})
       ORDER BY a.created_at DESC, a.id DESC LIMIT 30`,
      `user:${userId}`,
      ...MEMBER_EDIT_ACTIONS,
    ),
  ]);
  // Phone numbers and bank accounts in the history are shown as the rest of the page shows them.
  const edits = editRows.flatMap((r) => {
    const e = memberEditOf({ ...r, detail: json.parse<unknown>(r.detail, null) });
    if (!e) return [];
    const shown = (field: string, v: string | null) => (field === "phone" ? view.phone(v) : field === "bank_account" ? view.account(v) : v);
    return [{ ...e, fields: e.fields.map((f) => ({ ...f, before: shown(f.field, f.before), after: shown(f.field, f.after) })) }];
  });
  const others = can(viewer, "members.block") ? await othersBlocked(blocks, userId) : new Map<number, number>();
  return {
    user: { ...user, phone: view.phone(user.phone), bank_account: view.account(user.bank_account), closed_by_name: closedBy?.name ?? null },
    /** when the member's details last changed, and the staff member who did it (null: the member) */
    lastChange: lastChange?.at ? { at: Number(lastChange.at), by: lastChange.by_id === null ? null : (lastChange.by_name ?? `#${lastChange.by_id}`) } : null,
    edits,
    /** the member's birthday ("YYYY-MM-DD") and when it was first entered, or null (none, or before migration 35) */
    birthday: birthday?.birth_date
      ? { date: birthday.birth_date, age: ageOn(birthday.birth_date, Date.now()), setAt: birthday.birth_date_set_at === null ? null : Number(birthday.birth_date_set_at) }
      : null,
    level: level && { name: level.tier.name, index: level.index, bets: level.bets, next: level.next && { name: level.next.name, minBets: level.next.minBets } },
    points: points.points,
    pointMoves: points.moves.map((m) => ({ ...m, before: Number(m.balance_after) - Number(m.amount) })),
    pointRule,
    /** the member at AMB: their player name, stakes still in play, and their latest game transactions */
    game: {
      username: ambUsername(ambPrefix(), userId),
      openBets: Number(openBets?.n ?? 0),
      openStake: Number(openBets?.stake ?? 0),
      history,
    },
    /** the last 30 days of play, summed from the games' transactions */
    days: days.map((d) => ({ day: d.day_key, bets: Number(d.bets), houseWin: Number(d.house_win) })),
    /** blocklist entries this member matches; phone and account shown only to members.contact */
    blocks: blocks.map((b) => ({
      id: b.id,
      kind: b.kind,
      bankCode: b.bank_code,
      display: b.kind === "phone" ? (view.phone(b.display) ?? "") : b.kind === "bank" ? (view.account(b.display) ?? "") : b.display,
      reason: b.reason,
      createdAt: b.created_at,
      creator: b.creator,
      /** other members this entry also blocks (counted only for staff who may lift it) */
      others: others.get(b.id) ?? 0,
    })),
    adjustments: adjustments.map((a) => ({ ...a, before: Number(a.balance_after) - Number(a.amount) })),
    totals: {
      bets: Number(totals?.bets ?? 0),
      houseWin: Number(totals?.house ?? 0),
      days: Number(totals?.n ?? 0),
      deposits: money?.dep ?? 0,
      withdrawals: money?.wd ?? 0,
    },
    tx,
    upline: upline ? { ...upline, phone: view.phone(upline.phone) } : null,
    /** the sign-up source the member named, and the staff member who signed them up (null: the member did) */
    origin: { source: origin?.source ?? null, createdBy: origin?.created_by ?? null },
    /** the credit guard: the condition the member is under, their held credit, their conditions so far (null before migration 39) */
    guard,
    /** crediting a deposit by hand with a promotion (finance.deposit), null without the permission */
    deposit: can(viewer, "finance.deposit") ? await depositForm(userId) : null,
    can: {
      manage: can(viewer, "members.manage"),
      adjust: can(viewer, "members.adjust"),
      edit: can(viewer, "members.edit"),
      close: can(viewer, "members.delete"),
      points: can(viewer, "members.points"),
      block: can(viewer, "members.block"),
      /** see the game providers page */
      game: can(viewer, "games.manage"),
      /** editors without this see blank phone/account fields ("keep") instead of the full values */
      contact: can(viewer, "members.contact"),
    },
  };
}

/**
 * What the member page's "ฝาก (พร้อมโปร)" offers (services/finance staffDeposit): the deposit promotions on (with a
 * bonus), the site accounts money comes into, the deposit limits, the credit guard's line a bonus needs credit under
 * (null: none), the member's QR deposits the gateway may still credit (money for one of them credits that deposit
 * itself), and their deposits credited in the last day (to spot the same transfer twice). A withdrawal cap shows only
 * while the guard keeps one for promotions.
 */
async function depositForm(userId: number) {
  const now = Date.now();
  const [rows, accounts, s, qr, recent, deposited, late] = await Promise.all([
    q<{
      id: number;
      title: string;
      bonus_percent: number;
      max_bonus: number;
      min_deposit: number;
      turnover_x: number;
      once_per_user: number;
      withdraw_cap_x?: number;
      withdraw_cap_max?: number;
      first_deposit_only?: number;
      max_deposit?: number;
    }>("SELECT * FROM promotions WHERE active = 1 AND bonus_percent > 0 ORDER BY sort, id"),
    depositAccounts(),
    getSettings(),
    openQrDeposits(userId, now),
    q<{ id: number; amount: number; reviewed_at: number; reviewer: string | null }>(
      `SELECT d.id, d.amount, d.reviewed_at, COALESCE(e.username, e.name) AS reviewer FROM deposits d LEFT JOIN employees e ON e.id = d.reviewed_by
       WHERE d.user_id = ? AND d.status = 'approved' AND d.reviewed_at >= ? ORDER BY d.id DESC LIMIT 5`,
      userId,
      now - 86_400_000,
    ),
    // Any deposit credited: a first-deposit promotion isn't theirs any more.
    q1<{ x: number }>("SELECT 1 AS x FROM deposits WHERE user_id = ? AND status = 'approved' LIMIT 1", userId),
    // What "ให้โปรย้อนหลัง" lists: deposits and staff top-ups, each with whether its money is untouched since.
    lateCandidates(userId, now),
  ]);
  const g = readGuard(s.guard);
  const capsOn = sourceOn(g, "promotion");
  return {
    promos: rows.map((p) => ({
      id: Number(p.id),
      title: p.title,
      bonusPercent: Number(p.bonus_percent),
      maxBonus: Number(p.max_bonus),
      minDeposit: Number(p.min_deposit),
      /** the most a deposit may be to take it (0: none; the same as the minimum: that amount only), migration 45 */
      maxDeposit: Number(p.max_deposit ?? 0),
      turnoverX: Number(p.turnover_x),
      withdrawCapX: capsOn ? Number(p.withdraw_cap_x ?? 0) : 0,
      withdrawCapMax: capsOn ? Number(p.withdraw_cap_max ?? 0) : 0,
      oncePerUser: Number(p.once_per_user) === 1,
      firstDepositOnly: Number(p.first_deposit_only ?? 0) === 1,
    })),
    accounts: accounts.map((a) => ({ id: a.id, bankCode: a.bankCode, last4: a.accountNo.slice(-4), name: a.accountName })),
    min: s.wallet.depositMin,
    max: s.wallet.depositMax,
    line: capsOn ? g.threshold : null,
    qr: qr.map((d) => ({
      id: Number(d.id),
      amount: Number(d.amount),
      /** what the member typed (the QR may ask a few cents less): a promotion is judged on it */
      typed: d.requested_amount === null ? null : Number(d.requested_amount),
      promotionId: d.promotion_id === null ? null : Number(d.promotion_id),
      status: d.status,
      at: Number(d.created_at),
    })),
    recent: recent.map((d) => ({ id: Number(d.id), amount: Number(d.amount), at: Number(d.reviewed_at), by: d.reviewer })),
    /** the member has a credited deposit: first-deposit promotions aren't offered (domain/promo-bonus promoUnavailable) */
    deposited: !!deposited,
    /** deposits a promotion may still be given to (services/finance lateBonus), with what the member asked */
    late,
  };
}

/**
 * What "ให้โปรย้อนหลัง" lists (services/finance lateBonus and lateTopUpBonus judge each again): the member's deposits
 * credited lately without a bonus (in the balance, nothing claimed on them) and staff top-ups ("เพิ่ม") not turned into a
 * deposit yet (none before migration 46), the last LATE_BONUS_DAYS, newest first, each with whether its money is still
 * untouched (the user's rule; domain/promo-bonus moneyTouched): `problem` null, it may take a promotion; "played" or
 * "changed", forfeited (shown, not choosable). Three cheap reads answer every item: the balance, the member's last game
 * played and their last money record on the main wallet.
 */
async function lateCandidates(userId: number, now: number) {
  const since = now - LATE_BONUS_DAYS * 86_400_000;
  const [deposits, topups, bal, game, last] = await Promise.all([
    q<{ id: number; amount: number; requested_amount: number | null; reviewed_at: number; promotion_id: number | null; note: string | null; tx_id: number | null; tx_at: number | null; balance_after: number | null }>(
      `SELECT d.id, d.amount, d.requested_amount, d.reviewed_at, d.promotion_id, d.note, t.id AS tx_id, t.created_at AS tx_at, t.balance_after FROM deposits d
       LEFT JOIN transactions t ON t.user_id = d.user_id AND t.wallet = 'balance' AND t.type = 'deposit' AND t.ref = d.ref
       WHERE d.user_id = ? AND d.status = 'approved' AND d.bonus = 0 AND d.reviewed_at >= ?
         AND NOT (d.held_at IS NOT NULL AND d.released_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM promotion_claims c WHERE c.deposit_id = d.id)
       ORDER BY d.id DESC LIMIT 10`,
      userId,
      since,
    ),
    tolerateMissingColumn(
      () =>
        q<{ id: number; amount: number; created_at: number; balance_after: number; note: string | null }>(
          `SELECT t.id, t.amount, t.created_at, t.balance_after, t.note FROM transactions t
           WHERE t.user_id = ? AND t.wallet = 'balance' AND t.type = 'adjust' AND t.amount > 0 AND t.actor_id IS NOT NULL AND t.created_at >= ?
             AND NOT EXISTS (SELECT 1 FROM deposits d WHERE d.topup_tx = t.id)
           ORDER BY t.id DESC LIMIT 10`,
          userId,
          since,
        ),
      [],
    ),
    q1<{ balance: number }>("SELECT balance FROM users WHERE id = ?", userId),
    tolerateMissingTable(() => q1<{ at: number | null }>("SELECT MAX(created_at) AS at FROM game_txns WHERE user_id = ?", userId), undefined),
    q1<{ id: number | null }>("SELECT MAX(id) AS id FROM transactions WHERE user_id = ? AND wallet = 'balance'", userId),
  ]);
  const balanceNow = Number(bal?.balance ?? 0);
  const lastGame = game?.at === null || game?.at === undefined ? null : Number(game.at);
  const lastTx = Number(last?.id ?? 0);
  // Its own money record: nothing played or recorded after it, the balance as it left it (none found: not provably so).
  const touched = (rec: { id: number; at: number; after: number } | null) =>
    rec === null ? ("changed" as const) : moneyTouched({ played: lastGame !== null && lastGame >= rec.at, later: lastTx > rec.id, balanceNow, balanceAfter: rec.after });
  return [
    ...deposits.map((d) => ({
      kind: "deposit" as const,
      id: Number(d.id),
      amount: Number(d.amount),
      asked: askedAmount(Number(d.amount), d.requested_amount),
      at: Number(d.reviewed_at),
      promotionId: d.promotion_id === null ? null : Number(d.promotion_id),
      note: d.note,
      problem: touched(d.tx_id === null ? null : { id: Number(d.tx_id), at: Number(d.tx_at), after: Number(d.balance_after) }),
    })),
    ...topups.map((t) => ({
      kind: "topup" as const,
      id: Number(t.id),
      amount: Number(t.amount),
      asked: Number(t.amount),
      at: Number(t.created_at),
      promotionId: null,
      note: t.note,
      problem: touched({ id: Number(t.id), at: Number(t.created_at), after: Number(t.balance_after) }),
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 10);
}

export type DepositForm = Awaited<ReturnType<typeof depositForm>>;

/**
 * The member under the credit guard (domain/credit-guard.ts, migration 39): the condition they are under and whether
 * it still binds by the main balance alone (the games' credit counts only when an action is decided), their held
 * credit with the turnover and condition it brings along, and their latest conditions with how each ended.
 */
async function memberGuard(userId: number, balance: number, turnover: number) {
  type Row = {
    condition_source: string | null;
    condition_note: string | null;
    condition_since: number | null;
    held_balance: number;
    held_turnover: number;
    held_source: string | null;
    held_note: string | null;
  };
  type Past = { id: number; source: string; note: string | null; started_at: number; ended_at: number | null; ended_by: string | null; credit_left: number | null; turnover_cleared: number | null; actor: string | null; cap?: number | null };
  const past = (cap: string) =>
    q<Past>(
      `SELECT c.id, c.source, c.note, c.started_at, c.ended_at, c.ended_by, c.credit_left, c.turnover_cleared, COALESCE(e.username, e.name) AS actor${cap}
       FROM member_conditions c LEFT JOIN employees e ON e.id = c.actor_id
       WHERE c.user_id = ? ORDER BY c.started_at DESC, c.id DESC LIMIT 10`,
      userId,
    );
  const [row, capRow, history, settings, games] = await Promise.all([
    tolerateMissingColumn(
      () => q1<Row>("SELECT condition_source, condition_note, condition_since, held_balance, held_turnover, held_source, held_note FROM users WHERE id = ?", userId),
      undefined,
    ),
    // The withdrawal cap the condition carries (migration 42; none before it).
    tolerateMissingColumn(() => q1<{ condition_cap: number | null }>("SELECT condition_cap FROM users WHERE id = ?", userId), undefined),
    tolerateMissingTable(() => tolerateMissingColumn(() => past(", c.cap"), null).then((r) => r ?? past("")), []),
    getSetting("guard").then(readGuard),
    tolerateMissingTable(async () => !!(await q1("SELECT 1 AS x FROM transfer_accounts WHERE user_id = ? LIMIT 1", userId)), false),
  ]);
  if (!row) return null;
  const capTotal = capRow?.condition_cap === null || capRow?.condition_cap === undefined ? null : Number(capRow.condition_cap);
  // As the page shows it, by the main balance alone (domain/guard-view): whether it holds, and whether its turnover goes with it.
  const view = row.condition_source ? conditionView(settings, { source: row.condition_source, main: balance, turnover, capped: capTotal !== null, games }) : null;
  // What was withdrawn under the condition (requests not turned down), and the member's own money refunded meanwhile
  // from a withdrawal made before it (room on top of the cap), as the member site counts them at a withdrawal.
  const since = row.condition_since === null ? null : Number(row.condition_since);
  const sums =
    capTotal !== null && since !== null
      ? await q1<{ withdrawn: number | null; refunded: number | null }>(
          `SELECT SUM(CASE WHEN created_at >= ? AND status <> 'rejected' THEN amount ELSE 0 END) AS withdrawn,
                  SUM(CASE WHEN created_at < ? AND status = 'rejected' AND reviewed_at >= ? THEN amount ELSE 0 END) AS refunded
           FROM withdrawals WHERE user_id = ?`,
          since,
          since,
          since,
          userId,
        )
      : undefined;
  const withdrawn = Number(sums?.withdrawn ?? 0);
  const refunded = Number(sums?.refunded ?? 0);
  return {
    on: settings.enabled,
    line: settings.threshold,
    condition: row.condition_source
      ? {
          source: row.condition_source,
          note: row.condition_note,
          since: row.condition_since === null ? null : Number(row.condition_since),
          /** bound: the main balance alone keeps them under it; games: under the line, Pussy888 / 918Kiss credit decides; over: already free (bust, turnover done, switched off), cleared at their next credit */
          status: view!.status,
          /** freed by the line: the turnover on record goes at their next credit (the member page says so beside it) */
          turnoverGoes: view!.turnoverGoes,
          /** the withdrawal cap it carries: the cap, what was withdrawn under it, what may still be (stored units) */
          cap: capTotal === null ? null : { total: capTotal, withdrawn, left: capCut(0, capTotal, withdrawn, refunded).room },
        }
      : null,
    held: { amount: Number(row.held_balance), turnover: Number(row.held_turnover), source: row.held_source, note: row.held_note },
    history: history.map((c) => ({
      id: Number(c.id),
      source: c.source,
      note: c.note,
      startedAt: Number(c.started_at),
      endedAt: c.ended_at === null ? null : Number(c.ended_at),
      endedBy: c.ended_by,
      creditLeft: c.credit_left === null ? null : Number(c.credit_left),
      turnoverCleared: Number(c.turnover_cleared ?? 0),
      actor: c.actor,
      cap: c.cap === null || c.cap === undefined ? null : Number(c.cap),
    })),
  };
}

export async function getAdminContent() {
  await requireEmployee("promotions.manage");
  await io();
  const [promotions, vouchers] = await Promise.all([
    q<{
      id: number;
      title: string;
      summary: string;
      details: string;
      bonus_percent: number;
      max_bonus: number;
      min_deposit: number;
      turnover_x: number;
      once_per_user: number;
      /** migration 23 */
      away_days?: number;
      /** migration 35: happy hour, birthday, deposit streak (domain/promo-rules) */
      window_from?: number | null;
      window_to?: number | null;
      birthday?: string | null;
      streak_days?: number;
      /** migration 42: the withdrawal cap's multiple of the deposit (0: none) */
      withdraw_cap_x?: number;
      /** migration 44: a fixed most withdrawn (stored units; 0: none), only with a member's first deposit */
      withdraw_cap_max?: number;
      first_deposit_only?: number;
      /** migration 45: the most deposit (stored units; 0: none) */
      max_deposit?: number;
      active: number;
      sort: number;
      i18n: string | null;
      image: string | null;
    }>("SELECT * FROM promotions ORDER BY sort, id"),
    q<{ id: number; code: string; value: number; max_uses: number; used: number; expires_at: number | null; active: number; note: string | null; withdraw_cap_x?: number }>(
      "SELECT * FROM vouchers ORDER BY created_at DESC LIMIT 200",
    ),
  ]);
  return {
    promotions: promotions.map(({ i18n, ...p }) => ({
      ...p,
      away_days: Number(p.away_days ?? 0),
      window_from: p.window_from === null || p.window_from === undefined ? null : Number(p.window_from),
      window_to: p.window_to === null || p.window_to === undefined ? null : Number(p.window_to),
      birthday: isBirthdayScope(p.birthday) ? p.birthday : null,
      streak_days: Number(p.streak_days ?? 0),
      withdraw_cap_x: Number(p.withdraw_cap_x ?? 0),
      withdraw_cap_max: Number(p.withdraw_cap_max ?? 0),
      first_deposit_only: Number(p.first_deposit_only ?? 0),
      max_deposit: Number(p.max_deposit ?? 0),
      i18n: json.parse<Record<string, Record<string, string>>>(i18n, {}),
    })),
    vouchers: vouchers.map((v) => ({ ...v, withdraw_cap_x: Number(v.withdraw_cap_x ?? 0) })),
  };
}

/** The ticker page: its settings, with the messages as the home page shows them (the old announcement until the first save). */
export async function getTickerPage() {
  await requireEmployee("content.manage");
  await io();
  const s = await getSettings();
  const notes = tickerNotes(s.ticker, s.site);
  return { ticker: { ...s.ticker, notes }, legacy: s.ticker.notes === null && notes.length > 0, now: Date.now() };
}

/** The popup page: the announcements, and the member site's theme so the preview wears its colours. */
export async function getPopupPage() {
  await requireEmployee("content.manage");
  await io();
  const s = await getSettings();
  return { popup: readLoginPopup(s.loginPopup), theme: s.theme.id };
}

/** The credit guard's settings, and how many members it holds now (settings page). */
export async function getGuardOverview() {
  await requireEmployee("settings.manage");
  await io();
  const [settings, row] = await Promise.all([
    getSetting("guard").then(readGuard),
    tolerateMissingColumn(
      () =>
        q1<{ bound: number | string | null; held: number | string | null; amount: number | string | null }>(
          "SELECT SUM(condition_source IS NOT NULL) AS bound, SUM(held_balance > 0) AS held, SUM(held_balance) AS amount FROM users WHERE role = 'member'",
        ),
      undefined,
    ),
  ]);
  return { settings, now: { bound: Number(row?.bound ?? 0), held: Number(row?.held ?? 0), amount: Number(row?.amount ?? 0) } };
}

export async function getAllSettings() {
  const viewer = await requireEmployee("settings.manage");
  await io();
  const s = await getSettings();
  return {
    site: s.site,
    wallet: s.wallet,
    rewards: s.rewards,
    points: s.points,
    theme: s.theme.id,
    canTheme: can(viewer, "theme.manage"),
    production: s.install.mode === "production",
    smsReady: smsConfigured(),
    levelsOn: s.activities.levels.enabled,
  };
}

export async function getAudit({ limit = 200, actorId, action }: { limit?: number; actorId?: number; action?: string } = {}) {
  await requireEmployee("audit.view");
  await io();
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (actorId) {
    where.push("a.actor_id = ?");
    params.push(actorId);
  }
  if (action && /^[a-z0-9.]{2,40}$/.test(action)) {
    where.push("a.action LIKE ?");
    params.push(`${action}%`);
  }
  const rows = await q<{
    id: number;
    actor_id: number | null;
    action: string;
    target: string | null;
    detail: string | null;
    ip: string | null;
    ua: string | null;
    seq: number | null;
    created_at: number;
    actor: string | null;
  }>(
    `SELECT a.id, a.actor_id, a.action, a.target, a.detail, a.ip, a.ua, a.seq, a.created_at, COALESCE(u.username, u.name) AS actor
     FROM audit_log a LEFT JOIN employees u ON u.id = a.actor_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    ...params,
    limit,
  );
  return rows.map((a) => ({ ...a, detail: a.detail ? json.parse<unknown>(a.detail, a.detail) : null }));
}

/** Website bank accounts with balances, and the move history of one of them. */
export async function getBanksPage(selected?: number) {
  const viewer = await requireEmployee("banks.view");
  await io();
  const accounts = await listBankAccounts({ includeArchived: true });
  const current = accounts.find((a) => a.id === selected) ?? accounts.find((a) => a.archivedAt === null) ?? null;
  // Who is given which deposit account (domain/deposit-accounts.ts): the group settings, the VIP levels they
  // name, and what each account has taken today against its cap.
  const [settings, rulesOn, today] = await Promise.all([getSettings(), rulesReady(), depositsToday()]);
  return {
    accounts,
    current,
    moves: current ? await bankMoves(current.id, 200) : [],
    can: { manage: can(viewer, "banks.manage"), adjust: can(viewer, "banks.adjust") },
    deposits: {
      ready: rulesOn,
      rules: readDepositRules(settings.depositRules),
      levels: { on: settings.activities.levels.enabled, tiers: settings.activities.levels.tiers.map((t) => t.name) },
      used: Object.fromEntries(today) as Record<number, number>,
      now: Date.now(),
    },
  };
}

/** Every bank in the members' order: on or off, how many members linked it, and whether a payment gateway takes it (QR). */
export async function getBankListPage() {
  const viewer = await requireEmployee("banks.view");
  await io();
  const [setting, counts] = await Promise.all([
    getSetting("banks"),
    q<{ bank_code: string; n: number }>("SELECT bank_code, COUNT(*) AS n FROM users WHERE role = 'member' AND bank_code IS NOT NULL GROUP BY bank_code"),
  ]);
  const members = new Map(counts.map((r) => [r.bank_code, Number(r.n)]));
  return {
    can: { manage: can(viewer, "banks.manage") },
    banks: bankList(setting).map((b) => ({
      code: b.code,
      on: b.on,
      members: members.get(b.code) ?? 0,
      qr: PROVIDER_IDS.some((id) => providerOf(id)?.platformOf(b.code)),
    })),
  };
}

/** The last result of the hash-chain check (null until the scheduler has run it once). */
export async function getAuditIntegrity() {
  await requireEmployee("audit.view");
  await io();
  return auditIntegrity();
}

export async function getAdminBanners() {
  await requireEmployee("content.manage");
  await io();
  return listBanners();
}

export async function getStaffPage() {
  const viewer = await requireEmployee("staff.manage");
  await io();
  const [staff, roles] = await Promise.all([listStaff(), listRoles()]);
  // Every account, deleted ones too: a past sign-in keeps its name.
  const logins = await recentStaffSignIns(await listStaffNames(), 60);
  return { viewer: { id: viewer.id, isOwner: viewer.isOwner, permissions: viewer.permissions }, staff, roles, logins };
}

/** The signed-in staff member's own security page (password, two-step sign-in). */
export async function getOwnSecurity() {
  const viewer = await requireEmployeeAllowingPasswordChange();
  await io();
  const [row, site] = await Promise.all([q1<{ totp_enabled: number }>("SELECT totp_enabled FROM employees WHERE id = ?", viewer.id), getSetting("site")]);
  return { viewer, totpEnabled: row?.totp_enabled === 1, totpRequired: site.staffTotpRequired, mustSetUpTotp: await needsTotpSetup(viewer) };
}

/** Like requireEmployee, but lets staff who must change their password reach the page that does it. */
export async function requireEmployeeAllowingPasswordChange() {
  const viewer = await getEmployee();
  if (!viewer) redirect(await loginUrl("/security"));
  return viewer;
}

/** The blocklist page: active entries (optionally one kind or matching a search) and recently lifted ones. */
export async function getBlocklistPage({ kind, search }: { kind?: string; search?: string }) {
  const viewer = await requireEmployee("members.block");
  await io();
  const data = await listBlocks({ kind: isBlockKind(kind) ? kind : undefined, search: search?.slice(0, 60) });
  const view = contactView(viewer);
  // Staff without members.contact see blocked phones and accounts masked, like everywhere else.
  const shown = (b: BlockRow) => ({
    ...b,
    display: b.kind === "phone" ? (view.phone(b.display) ?? "") : b.kind === "bank" ? (view.account(b.display) ?? "") : b.display,
  });
  return { ...data, active: data.active.map(shown), removed: data.removed.map(shown) };
}

/** The activities page: settings and what the activities cost. */
export async function getAdminActivities() {
  await requireEmployee("promotions.manage");
  await io();
  const [settings, rule, ready] = await Promise.all([
    getSetting("activities"),
    getSetting("points"),
    // The activity tables come with the back office's migrations: until then saving works, playing does not.
    tolerateMissingTable(async () => (await q1("SELECT 1 AS x FROM wheel_spins LIMIT 1"), true), false),
  ]);
  return { settings, pointRule: rule, ready };
}

type GameSum = { n: number; bets: number; paid: number };

/**
 * The games page (AMB SuperAPI, seamless): the connection, the callback URL to register at AMB, every
 * provider with staff's choices, what the games took and paid today and this week by lobby tab, the days
 * summed for the reports, and the shortfalls (money a rollback or void could not take back).
 */
export async function getAdminGames() {
  const viewer = await requireEmployee("games.manage");
  await io();
  const now = Date.now();
  const today = dayStartMs(dayKey(now));
  const week = today - 6 * 86_400_000;
  const since = addDays(dayKey(now), -13);
  type Sum = { grp: string | null; category: string | null; n: number; bets: number | null; paid: number | null };
  const sums = (from: number) =>
    tolerateMissingTable(
      () =>
        q<Sum>(
          `SELECT p.grp, p.category, COUNT(*) AS n,
                  SUM(CASE WHEN t.status IN ('REFUND','REJECT','VOID') THEN 0 ELSE t.debited END) AS bets,
                  SUM(CASE WHEN t.status IN ('REFUND','REJECT','VOID') THEN 0 ELSE t.credited END) AS paid
           FROM game_txns t LEFT JOIN game_products p ON p.product_id = t.product_id
           WHERE t.created_at >= ? GROUP BY p.grp, p.category`,
          from,
        ),
      [],
    );
  const [products, dayRows, weekRows, shortfalls, daily, sync] = await Promise.all([
    listGameProducts(),
    sums(today),
    sums(week),
    tolerateMissingTable(
      () =>
        q<{ id: number; user_id: number; product_id: string; txn_id: string; action: string; shortfall: number; created_at: number; name: string; phone: string | null }>(
          `SELECT m.id, m.user_id, m.product_id, m.txn_id, m.action, m.shortfall, m.created_at, u.name, u.phone
           FROM game_moves m JOIN users u ON u.id = m.user_id WHERE m.shortfall > 0 ORDER BY m.id DESC LIMIT 20`,
        ),
      [],
    ),
    q<{ day_key: string; players: number; bets: number | null; house: number | null }>(
      `SELECT day_key, SUM(bets > 0) AS players, SUM(bets) AS bets, SUM(house_win) AS house FROM game_daily_stats
       WHERE day_key >= ? GROUP BY day_key ORDER BY day_key DESC`,
      since,
    ),
    lastStatsSync(),
  ]);
  const view = contactView(viewer);
  const shape = (rows: Sum[]) => {
    const by = Object.fromEntries(CATEGORIES.map((k) => [k, { n: 0, bets: 0, paid: 0 }])) as Record<Category, GameSum>;
    for (const r of rows) {
      const k: Category = isCategory(r.category) ? r.category : isCategory(r.grp) ? r.grp : "slot";
      by[k].n += Number(r.n);
      by[k].bets += Number(r.bets ?? 0);
      by[k].paid += Number(r.paid ?? 0);
    }
    return by;
  };
  return {
    connection: ambStatus(),
    callbackUrl: ambCallbackUrl(process.env.MEMBER_SITE_URL),
    ready: products !== null,
    cdn: cdnReady(),
    lastSync: products?.reduce<number | null>((m, p) => (p.synced_at && (!m || Number(p.synced_at) > m) ? Number(p.synced_at) : m), null) ?? null,
    products: (products ?? []).map(adminProduct),
    today: shape(dayRows),
    week: shape(weekRows),
    shortfalls: shortfalls.map((s) => ({ ...s, id: Number(s.id), shortfall: Number(s.shortfall), created_at: Number(s.created_at), phone: view.phone(s.phone) })),
    sync,
    daily: daily.map((d) => ({ day: d.day_key, players: Number(d.players), bets: Number(d.bets ?? 0), houseWin: Number(d.house ?? 0) })),
  };
}

