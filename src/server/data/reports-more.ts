import "server-only";
import { formatBaht } from "@/core/rules/money";
import { dayKey, dayStartMs } from "@/core/rules/time";
import { productName } from "@/domain/game-products";
import { MEMBER_EDIT_ACTIONS, memberEditOf, type EditField } from "@/domain/member-edits";
import { wholeDaysOf, type DateRange } from "@/domain/periods";
import { readSourceI18n, sourceName } from "@/domain/signup-sources";
import { deviceOf, maskTyped } from "@/domain/report-text";
import { isTransferGameId, TRANSFER_GAME_NAME } from "@/domain/transfer-games";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatMonth } from "@/i18n/format";
import { bankName } from "@/i18n/labels";
import { json, q, tolerateMissingTable } from "@/server/db";
import { contactView } from "@/server/contact-view";
import { can, type Employee } from "@/server/services/employee-auth";
import { AFFILIATE_TYPES, CASHBACK_TYPES, dayStartOf, sumGame, sumTx } from "@/server/stats/derive";
import type { RangeStats } from "@/server/stats/store";
import type { DayStats } from "@/server/stats/types";
import type { ReportTable } from "./reports";

/*
 * The reports the report menus added (domain/reports.ts): the monthly summary, what promotions and rewards
 * cost, the top depositors, where sign-ups come from, first deposits, members who never deposited, the
 * turnover still owed, staff edits of members, failed member sign-ins, point movements, and play by game
 * provider. Each returns a table the report page and the CSV draw. Simulated members are left out, as the
 * lists leave them out; phone and account numbers follow the viewer's contact permission.
 */

type ReportsDict = Dict["admin"]["reports"] & { lang: Locale; t: Dict };
const MAX_ROWS = 2000;
const DAY_MS = 86_400_000;

const sum = <T>(rows: readonly T[], of: (x: T) => number) => rows.reduce((a, x) => a + of(x), 0);
const nextMonth = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/* ---------- money ---------- */

/** The daily report's figures summed per calendar month (the first and last only over the period's days). */
export function monthly(r: DateRange, s: RangeStats, R: ReportsDict): ReportTable {
  const c = R.monthly.cols;
  const months = new Map<string, { start: number; days: DayStats[] }>();
  for (let key = r.from.slice(0, 7); key <= r.to.slice(0, 7); key = nextMonth(key)) months.set(key, { start: dayStartMs(`${key}-01`), days: [] });
  for (const d of s.days) months.get(dayKey(dayStartOf(d._id)).slice(0, 7))?.days.push(d);
  const rows = [...months.values()].map(({ start, days }) => {
    const game = sumGame(days);
    const rewards = sumTx(days, ["bonus", "level_bonus", "voucher", "game", ...CASHBACK_TYPES, ...AFFILIATE_TYPES]);
    const deposits = sum(days, (d) => d.deposits.sum);
    const withdrawals = sum(days, (d) => d.withdrawals.sum);
    return {
      month: formatMonth(start, R.lang),
      turnover: game.bets,
      ggr: game.houseWin,
      bonus: sumTx(days, ["bonus", "level_bonus", "voucher"]),
      prizes: sumTx(days, ["game"]),
      cashback: sumTx(days, CASHBACK_TYPES),
      affiliate: sumTx(days, AFFILIATE_TYPES),
      ngr: game.houseWin - rewards,
      deposits,
      withdrawals,
      cash: deposits - withdrawals,
      members: sum(days, (d) => d.members),
      ftd: sum(days, (d) => d.ftd.n),
    };
  });
  return {
    columns: [
      { key: "month", label: c.month, kind: "text" },
      { key: "turnover", label: c.turnover, kind: "baht", total: true },
      { key: "ggr", label: c.ggr, kind: "baht", total: true },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
      { key: "prizes", label: c.prizes, kind: "baht", total: true },
      { key: "cashback", label: c.cashback, kind: "baht", total: true },
      { key: "affiliate", label: c.affiliate, kind: "baht", total: true },
      { key: "ngr", label: c.ngr, kind: "baht", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
      { key: "cash", label: c.cash, kind: "baht", total: true },
      { key: "members", label: c.members, kind: "int", total: true },
      { key: "ftd", label: c.ftd, kind: "int", total: true },
    ],
    rows,
    note: R.monthly.note,
  };
}

/** What the website gives members besides game results, in the ledger's own types. */
const COST_TYPES = ["bonus", "voucher", "level_bonus", "game", "cashback_earn", "aff_earn", "adjust"] as const;

/** Each kind of cost of the period: how many times, to how many members, how much, and against the deposits. */
export async function expenses(r: DateRange, s: RangeStats, R: ReportsDict): Promise<ReportTable> {
  const c = R.expenses.cols;
  const rows = await q<{ type: string; n: number; members: number; total: number | null }>(
    `SELECT t.type, COUNT(*) AS n, COUNT(DISTINCT t.user_id) AS members, SUM(t.amount) AS total
     FROM transactions t JOIN users u ON u.id = t.user_id
     WHERE t.created_at >= ? AND t.created_at < ? AND t.type IN (?) AND u.is_simulated = 0
     GROUP BY t.type`,
    r.startMs,
    r.endMs,
    [...COST_TYPES],
  );
  // The deposits approved in the period, as the dashboard and the daily report count them.
  const deposits = sum(s.days, (d) => d.deposits.sum);
  const by = new Map(rows.map((x) => [x.type, x]));
  const label = R.t.ledger.tx as Record<string, string>;
  return {
    columns: [
      { key: "type", label: c.type, kind: "text" },
      { key: "items", label: c.items, kind: "int", total: true },
      { key: "members", label: c.members, kind: "int" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "perMember", label: c.perMember, kind: "baht" },
      { key: "share", label: c.share, kind: "pct", total: true },
    ],
    rows: COST_TYPES.map((type) => {
      const x = by.get(type);
      const amount = Number(x?.total ?? 0);
      const members = Number(x?.members ?? 0);
      return {
        type: label[type] ?? type,
        items: Number(x?.n ?? 0),
        members,
        amount,
        perMember: members > 0 ? Math.round(amount / members) : null,
        share: deposits > 0 ? amount / deposits : null,
      };
    }),
    note: fmt(R.expenses.note, { deposits: `$${formatBaht(deposits, { decimals: "auto" })}` }),
  };
}

/** The 100 members who deposited the most in the period, with what they withdrew. */
export async function topMoney(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.topmoney.cols;
  const view = contactView(viewer);
  // By when they were approved. A deposit is approved within days of being made, a withdrawal within weeks:
  // those bounds keep the reads on the time index.
  const top = await q<{ user_id: number; name: string; phone: string | null; n: number; total: number; last: number }>(
    `SELECT d.user_id, u.name, u.phone, COUNT(*) AS n, SUM(d.amount) AS total, MAX(d.reviewed_at) AS last
     FROM deposits d JOIN users u ON u.id = d.user_id
     WHERE d.created_at >= ? AND d.created_at < ? AND d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ? AND u.is_simulated = 0
     GROUP BY d.user_id, u.name, u.phone ORDER BY total DESC, d.user_id LIMIT 100`,
    r.startMs - 7 * DAY_MS,
    r.endMs,
    r.startMs,
    r.endMs,
  );
  const ids = top.map((x) => Number(x.user_id));
  const out = ids.length
    ? await q<{ user_id: number; n: number; total: number }>(
        `SELECT w.user_id, COUNT(*) AS n, SUM(w.amount) AS total FROM withdrawals w
         WHERE w.created_at >= ? AND w.created_at < ? AND w.status = 'approved' AND w.reviewed_at >= ? AND w.reviewed_at < ? AND w.user_id IN (?)
         GROUP BY w.user_id`,
        r.startMs - 30 * DAY_MS,
        r.endMs,
        r.startMs,
        r.endMs,
        ids,
      )
    : [];
  const wd = new Map(out.map((x) => [Number(x.user_id), x]));
  return {
    columns: [
      { key: "rank", label: c.rank, kind: "int" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "depositCount", label: c.depositCount, kind: "int", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "withdrawalCount", label: c.withdrawalCount, kind: "int", total: true },
      { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
      { key: "net", label: c.net, kind: "baht", total: true },
      { key: "lastDeposit", label: c.lastDeposit, kind: "datetime" },
    ],
    rows: top.map((x, i) => {
      const w = wd.get(Number(x.user_id));
      const deposits = Number(x.total);
      const withdrawals = Number(w?.total ?? 0);
      return {
        rank: i + 1,
        name: x.name,
        phone: view.phone(x.phone),
        depositCount: Number(x.n),
        deposits,
        withdrawalCount: Number(w?.n ?? 0),
        withdrawals,
        net: deposits - withdrawals,
        lastDeposit: Number(x.last),
      };
    }),
    note: R.topmoney.note,
  };
}

/* ---------- members ---------- */

/** Where a member came from, in words: their campaign link, else their referrer, else on their own. */
const sourceOf = (x: { campaign: string | null; referrer: string | null }, R: ReportsDict) =>
  x.campaign ?? (x.referrer ? `${R.sources.referral} · ${x.referrer}` : R.sources.direct);

/** Members who signed up in the period by where they came from, and how far each source got them. */
export async function sources(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.sources.cols;
  type Key = { campaign_id: number | null; referred: number };
  const [groups, sums] = await Promise.all([
    q<Key & { name: string | null; channel: string | null; signups: number; banked: number | null; deposited: number | null }>(
      `SELECT u.campaign_id, (u.upline1_id IS NOT NULL) AS referred, c.name, c.channel, COUNT(*) AS signups,
              SUM(u.bank_account IS NOT NULL AND u.bank_account <> '') AS banked,
              SUM(EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')) AS deposited
       FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id
       WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
       GROUP BY u.campaign_id, referred, c.name, c.channel`,
      r.startMs,
      r.endMs,
    ),
    q<Key & { total: number | null }>(
      `SELECT u.campaign_id, (u.upline1_id IS NOT NULL) AS referred, SUM(d.amount) AS total
       FROM users u JOIN deposits d ON d.user_id = u.id AND d.status = 'approved'
       WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
       GROUP BY u.campaign_id, referred`,
      r.startMs,
      r.endMs,
    ),
  ]);
  // A campaign is a source of its own whether or not its members also had a referrer.
  const keyOf = (g: Key) => (g.campaign_id !== null ? `c${g.campaign_id}` : Number(g.referred) ? "referral" : "direct");
  const channels = R.t.admin.content.campaigns.channels as Record<string, string>;
  const out = new Map<string, { source: string; channel: string | null; signups: number; banked: number; deposited: number; depositSum: number }>();
  for (const g of groups) {
    const k = keyOf(g);
    const row = out.get(k) ?? {
      source: g.campaign_id !== null ? (g.name ?? `#${g.campaign_id}`) : k === "referral" ? R.sources.referral : R.sources.direct,
      channel: g.campaign_id !== null && g.channel ? (channels[g.channel] ?? g.channel) : null,
      signups: 0,
      banked: 0,
      deposited: 0,
      depositSum: 0,
    };
    row.signups += Number(g.signups);
    row.banked += Number(g.banked ?? 0);
    row.deposited += Number(g.deposited ?? 0);
    out.set(k, row);
  }
  for (const x of sums) {
    const row = out.get(keyOf(x));
    if (row) row.depositSum += Number(x.total ?? 0);
  }
  return {
    columns: [
      { key: "source", label: c.source, kind: "text" },
      { key: "channel", label: c.channel, kind: "text" },
      { key: "signups", label: c.signups, kind: "int", total: true },
      { key: "banked", label: c.banked, kind: "int", total: true },
      { key: "deposited", label: c.deposited, kind: "int", total: true },
      { key: "rate", label: c.rate, kind: "pct" },
      { key: "depositSum", label: c.depositSum, kind: "baht", total: true },
    ],
    rows: [...out.values()].sort((a, b) => b.signups - a.signups).map((x) => ({ ...x, rate: x.signups > 0 ? x.deposited / x.signups : null })),
    note: R.sources.note,
  };
}

/** Members whose first deposit fell in the period. */
export async function firstDeposits(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.firstdeposits.cols;
  const view = contactView(viewer);
  const rows = await q<{
    name: string;
    phone: string | null;
    created_at: number;
    first_deposit_at: number;
    amount: number | null;
    campaign: string | null;
    referrer: string | null;
  }>(
    `SELECT u.name, u.phone, u.created_at, u.first_deposit_at, c.name AS campaign, ref.name AS referrer,
            (SELECT d.amount FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved' ORDER BY d.reviewed_at, d.id LIMIT 1) AS amount
     FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id LEFT JOIN users ref ON ref.id = u.upline1_id
     WHERE u.role = 'member' AND u.is_simulated = 0 AND u.first_deposit_at >= ? AND u.first_deposit_at < ?
     ORDER BY u.first_deposit_at DESC LIMIT ${MAX_ROWS + 1}`,
    r.startMs,
    r.endMs,
  );
  return {
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "hours", label: c.hours, kind: "int" },
      { key: "source", label: c.source, kind: "text" },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.first_deposit_at),
      name: x.name,
      phone: view.phone(x.phone),
      joined: Number(x.created_at),
      amount: x.amount === null ? null : Number(x.amount),
      hours: Math.max(0, Math.round((Number(x.first_deposit_at) - Number(x.created_at)) / 3_600_000)),
      source: sourceOf(x, R),
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.firstdeposits.note,
  };
}

/** Members who signed up in the period and never had a deposit approved: a list to follow up. */
export async function noDeposit(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.nodeposit.cols;
  const view = contactView(viewer);
  const rows = await q<{
    name: string;
    phone: string | null;
    created_at: number;
    last_login_at: number | null;
    bank_code: string | null;
    bank_account: string | null;
    campaign: string | null;
    referrer: string | null;
  }>(
    `SELECT u.name, u.phone, u.created_at, u.last_login_at, u.bank_code, u.bank_account, c.name AS campaign, ref.name AS referrer
     FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id LEFT JOIN users ref ON ref.id = u.upline1_id
     WHERE u.role = 'member' AND u.is_simulated = 0 AND u.closed_at IS NULL AND u.first_deposit_at IS NULL
       AND u.created_at >= ? AND u.created_at < ?
       AND NOT EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')
     ORDER BY u.created_at DESC LIMIT ${MAX_ROWS + 1}`,
    r.startMs,
    r.endMs,
  );
  const banks = R.t.ledger.banks;
  return {
    columns: [
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "bank", label: c.bank, kind: "text" },
      { key: "lastLogin", label: c.lastLogin, kind: "datetime" },
      { key: "source", label: c.source, kind: "text" },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      joined: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      bank: x.bank_code && x.bank_account ? `${banks[x.bank_code]?.short ?? x.bank_code} ${view.account(x.bank_account) ?? ""}`.trim() : R.nodeposit.noBank,
      lastLogin: x.last_login_at === null ? null : Number(x.last_login_at),
      source: sourceOf(x, R),
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.nodeposit.note,
  };
}

/** Members who still owe a promotion's turnover before they can withdraw, as of now (no period). */
export async function turnover(viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.turnover.cols;
  const view = contactView(viewer);
  const rows = await q<{
    name: string;
    phone: string | null;
    turnover_required: number;
    balance: number;
    last_deposit: number | null;
    promotion: string | null;
    claimed_at: number | null;
  }>(
    `SELECT u.name, u.phone, u.turnover_required, u.balance,
            (SELECT MAX(d.reviewed_at) FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved') AS last_deposit,
            (SELECT p.title FROM promotion_claims pc JOIN promotions p ON p.id = pc.promotion_id WHERE pc.user_id = u.id ORDER BY pc.id DESC LIMIT 1) AS promotion,
            (SELECT MAX(pc.created_at) FROM promotion_claims pc WHERE pc.user_id = u.id) AS claimed_at
     FROM users u
     WHERE u.role = 'member' AND u.is_simulated = 0 AND u.closed_at IS NULL AND u.turnover_required > 0
     ORDER BY u.turnover_required DESC, u.id LIMIT ${MAX_ROWS + 1}`,
  );
  return {
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "remaining", label: c.remaining, kind: "baht", total: true },
      { key: "balance", label: c.balance, kind: "baht", total: true },
      { key: "promotion", label: c.promotion, kind: "text" },
      { key: "claimedAt", label: c.claimedAt, kind: "datetime" },
      { key: "lastDeposit", label: c.lastDeposit, kind: "datetime" },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      name: x.name,
      phone: view.phone(x.phone),
      remaining: Number(x.turnover_required),
      balance: Number(x.balance),
      promotion: x.promotion,
      claimedAt: x.claimed_at === null ? null : Number(x.claimed_at),
      lastDeposit: x.last_deposit === null ? null : Number(x.last_deposit),
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.turnover.note,
  };
}

/** Every staff change to a member's details, status or password in the period, from what to what. */
export async function memberEdits(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.memberedits.cols;
  const view = contactView(viewer);
  const rows = await q<{ action: string; detail: string | null; created_at: number; target: string; actor: string | null }>(
    `SELECT a.action, a.detail, a.created_at, a.target, COALESCE(e.username, e.name) AS actor
     FROM audit_log a LEFT JOIN employees e ON e.id = a.actor_id
     WHERE a.created_at >= ? AND a.created_at < ? AND a.action IN (?)
     ORDER BY a.created_at DESC, a.id DESC LIMIT ${MAX_ROWS + 1}`,
    r.startMs,
    r.endMs,
    [...MEMBER_EDIT_ACTIONS],
  );
  const memberOf = (target: string) => Number(/^user:(\d+)$/.exec(target)?.[1] ?? 0);
  const ids = [...new Set(rows.map((x) => memberOf(x.target)).filter((id) => id > 0))];
  const people = ids.length ? await q<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM users WHERE id IN (?)", ids) : [];
  const byId = new Map(people.map((p) => [Number(p.id), p]));
  const mb = R.t.admin.people.member;
  const mm = R.t.admin.people.members;
  const shown = (field: EditField, v: string | null) =>
    field === "phone" ? view.phone(v) : field === "bank_account" ? view.account(v) : field === "bank_code" ? (v ? bankName(v, R.t) : null) : v;
  return {
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "staff", label: c.staff, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "what", label: c.what, kind: "text" },
      { key: "changes", label: c.changes, kind: "text" },
    ],
    rows: rows.slice(0, MAX_ROWS).flatMap((x) => {
      const e = memberEditOf({ ...x, detail: json.parse<unknown>(x.detail, null) });
      if (!e) return [];
      const who = byId.get(memberOf(x.target));
      const status = e.status ? (e.status === "active" ? mm.active : e.status === "closed" ? mm.closed : mm.suspended) : null;
      const changes = [
        ...e.fields.map((f) => `${mb.editFields[f.field]}: ${shown(f.field, f.before) || "-"} → ${shown(f.field, f.after) || "-"}`),
        status,
        e.reason ? fmt(mb.editReason, { reason: e.reason }) : null,
      ].filter(Boolean);
      return [
        {
          at: e.at,
          staff: e.by,
          name: who?.name ?? x.target,
          phone: view.phone(who?.phone ?? null),
          what: mb.editKinds[e.kind],
          changes: changes.join("; ") || null,
        },
      ];
    }),
    truncated: rows.length > MAX_ROWS,
    note: R.memberedits.note,
  };
}

/** Members' failed sign-ins and lockouts in the period (the member site writes them to auth_log). */
export async function signIns(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.signins.cols;
  const rows = await tolerateMissingTable(
    () =>
      q<{ created_at: number; event: string; identifier: string | null; ip: string | null; user_agent: string | null; name: string | null }>(
        `SELECT l.created_at, l.event, l.identifier, l.ip, l.user_agent, u.name
         FROM auth_log l LEFT JOIN users u ON u.id = l.user_id
         WHERE l.created_at >= ? AND l.created_at < ? AND l.event IN ('login_failed', 'login_locked')
         ORDER BY l.created_at DESC, l.id DESC LIMIT ${MAX_ROWS + 1}`,
        r.startMs,
        r.endMs,
      ),
    [],
  );
  const full = can(viewer, "members.contact");
  const events = R.signins.events as Record<string, string>;
  return {
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "event", label: c.event, kind: "text" },
      { key: "typed", label: c.typed, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "ip", label: c.ip, kind: "text" },
      { key: "device", label: c.device, kind: "text" },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      event: events[x.event] ?? x.event,
      typed: full ? (x.identifier ?? "-") : maskTyped(x.identifier),
      name: x.name ?? R.signins.unknown,
      ip: x.ip,
      device: deviceOf(x.user_agent),
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.signins.note,
  };
}

/* ---------- promotions and activities ---------- */

/** Every point movement of the period: earned, spent, adjusted by staff. */
export async function points(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.points.cols;
  const view = contactView(viewer);
  const rows = await tolerateMissingTable(
    () =>
      q<{
        created_at: number;
        kind: string;
        amount: number;
        balance_after: number;
        note: string | null;
        ref: string | null;
        staff: string | null;
        name: string;
        phone: string | null;
      }>(
        `SELECT m.created_at, m.kind, m.amount, m.balance_after, m.note, m.ref, COALESCE(s.username, s.name) AS staff, u.name, u.phone
         FROM point_moves m JOIN users u ON u.id = m.user_id LEFT JOIN employees s ON s.id = m.actor_id
         WHERE m.created_at >= ? AND m.created_at < ? AND u.is_simulated = 0
         ORDER BY m.id DESC LIMIT ${MAX_ROWS + 1}`,
        r.startMs,
        r.endMs,
      ),
    [],
  );
  const kinds = R.t.admin.people.member.pointKinds as Record<string, string>;
  return {
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "kind", label: c.kind, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
      { key: "balance", label: c.balance, kind: "int" },
      { key: "staff", label: c.staff, kind: "text" },
      { key: "note", label: c.note, kind: "text" },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      kind: kinds[x.kind] ?? x.kind,
      points: Number(x.amount),
      balance: Number(x.balance_after),
      staff: x.staff,
      note: x.note ?? x.ref,
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.points.note,
  };
}

/* ---------- games ---------- */

/**
 * Play per game provider, counted as the daily report counts it (game-stats.ts): settled bets and rewards by
 * when they settled, tips and transfers into games not at all; Pussy888 and 918Kiss from their daily reports,
 * so over the range's whole days only.
 */
export async function providers(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.providers.cols;
  const days = wholeDaysOf(r);
  const [amb, transfer] = await Promise.all([
    tolerateMissingTable(
      () =>
        q<{
          product_id: string;
          product: string | null;
          players: number;
          rounds: number | null;
          bets: number | null;
          taken: number | null;
          paid: number | null;
        }>(
          `SELECT t.product_id, MAX(p.name) AS product, COUNT(DISTINCT t.user_id) AS players, SUM(t.kind = 'bet') AS rounds,
                  SUM(CASE WHEN t.kind = 'bet' THEN t.debited ELSE 0 END) AS bets, SUM(t.debited) AS taken, SUM(t.credited) AS paid
           FROM game_txns t JOIN users u ON u.id = t.user_id LEFT JOIN game_products p ON p.product_id = t.product_id
           WHERE t.updated_at >= ? AND t.updated_at < ? AND t.status = 'SETTLED' AND t.kind IN ('bet', 'reward') AND u.is_simulated = 0
           GROUP BY t.product_id`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
    days
      ? tolerateMissingTable(
          () =>
            q<{ product: string; players: number; bets: number | null; house: number | null }>(
              `SELECT g.product, COUNT(DISTINCT g.user_id) AS players, SUM(g.bets) AS bets, SUM(g.house_win) AS house
               FROM transfer_game_days g JOIN users u ON u.id = g.user_id
               WHERE g.day_key >= ? AND g.day_key <= ? AND g.bets > 0 AND u.is_simulated = 0
               GROUP BY g.product`,
              days.from,
              days.to,
            ),
          [],
        )
      : [],
  ]);
  const rows = [
    ...amb.map((x) => {
      const bets = Number(x.bets ?? 0);
      const house = Number(x.taken ?? 0) - Number(x.paid ?? 0);
      return {
        provider: x.product ?? productName(x.product_id),
        players: Number(x.players),
        rounds: Number(x.rounds ?? 0),
        bets,
        payout: Number(x.paid ?? 0),
        houseWin: house,
      };
    }),
    ...transfer.map((x) => {
      const bets = Number(x.bets ?? 0);
      const house = Number(x.house ?? 0);
      return {
        provider: isTransferGameId(x.product) ? TRANSFER_GAME_NAME[x.product] : x.product,
        players: Number(x.players),
        rounds: null,
        bets,
        payout: bets - house,
        houseWin: house,
      };
    }),
  ]
    .sort((a, b) => b.bets - a.bets)
    .map((x) => ({ ...x, margin: x.bets > 0 ? x.houseWin / x.bets : null }));
  return {
    columns: [
      { key: "provider", label: c.provider, kind: "text" },
      { key: "players", label: c.players, kind: "int" },
      { key: "rounds", label: c.rounds, kind: "int", total: true },
      { key: "bets", label: c.bets, kind: "baht", total: true },
      { key: "payout", label: c.payout, kind: "baht", total: true },
      { key: "houseWin", label: c.houseWin, kind: "baht", total: true },
      { key: "margin", label: c.margin, kind: "pct" },
    ],
    rows,
    note: R.providers.note,
  };
}

/* ---------- each activity's own records, to check ---------- */

type Who = { name: string; phone: string | null };
const PERSON = [
  { key: "name", kind: "text" },
  { key: "phone", kind: "text" },
] as const;

/** A member's activity records of the period from one table, newest first, simulated members left out. */
async function records<T>(sql: (where: string) => string, r: DateRange, column = "created_at"): Promise<(T & Who)[]> {
  return tolerateMissingTable(
    () => q<T & Who>(sql(`x.${column} >= ? AND x.${column} < ? AND u.is_simulated = 0`).replace("{limit}", String(MAX_ROWS + 1)), r.startMs, r.endMs),
    [],
  );
}

/** The columns of a record list: when, the member, then the report's own. */
function columnsOf(c: Record<string, string>, own: ReportTable["columns"]): ReportTable["columns"] {
  return [{ key: "at", label: c.at, kind: "datetime" }, ...PERSON.map((p) => ({ ...p, label: c[p.key] })), ...own];
}

/** Every spin of the wheel: the points spent, the slot it stopped on, the credit won. */
export async function wheel(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.wheel.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; cost: number; slot: number; prize: number; ref: string | null }>(
    (where) => `SELECT x.created_at, x.cost, x.slot, x.prize, x.ref, u.name, u.phone FROM wheel_spins x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.id DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "cost", label: c.cost, kind: "int", total: true },
      { key: "slot", label: c.slot, kind: "text" },
      { key: "prize", label: c.prize, kind: "baht", total: true },
      { key: "ref", label: c.ref, kind: "text" },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => {
      const slot = fmt(R.wheel.slot, { n: Number(x.slot) + 1 });
      return {
        at: Number(x.created_at),
        name: x.name,
        phone: view.phone(x.phone),
        cost: Number(x.cost),
        slot: Number(x.prize) > 0 ? slot : `${slot} · ${R.wheel.miss}`,
        prize: Number(x.prize),
        ref: x.ref,
      };
    }),
    truncated: rows.length > MAX_ROWS,
    note: R.wheel.note,
  };
}

/** Every daily check-in: which day of the streak, the points given. */
export async function checkins(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.checkins.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; streak_day: number; points: number }>(
    (where) => `SELECT x.created_at, x.streak_day, x.points, u.name, u.phone FROM member_checkins x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.id DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "day", label: c.day, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      day: fmt(R.checkins.day, { n: Number(x.streak_day) }),
      points: Number(x.points),
    })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** A daily mission as staff read it: its kind and target, from the missions as set now. */
export type MissionLabel = { id: string; kind: string; target: number };

/** Every daily mission a member claimed: which one, the points given. */
export async function missions(r: DateRange, viewer: Employee, R: ReportsDict, set: readonly MissionLabel[]): Promise<ReportTable> {
  const c = R.missions.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; mission_id: string; points: number }>(
    (where) => `SELECT x.created_at, x.mission_id, x.points, u.name, u.phone FROM member_missions x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.id DESC LIMIT {limit}`,
    r,
  );
  const kinds = R.t.admin.content.activities.missionKinds as Record<string, string>;
  const byId = new Map(set.map((m) => [m.id, m]));
  const label = (id: string) => {
    const m = byId.get(id);
    if (!m) return fmt(R.missions.removed, { id });
    const kind = kinds[m.kind] ?? m.kind;
    return m.kind === "deposit" || m.kind === "play"
      ? `${kind} $${formatBaht(m.target, { decimals: "auto" })}`
      : m.kind === "spin"
        ? `${kind} ${m.target}`
        : kind;
  };
  return {
    columns: columnsOf(c, [
      { key: "mission", label: c.mission, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      mission: label(x.mission_id),
      points: Number(x.points),
    })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** Every trade of points for credit in the point shop. */
export async function redemptions(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.redemptions.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; points: number; credit: number; ref: string | null }>(
    (where) => `SELECT x.created_at, x.points, x.credit, x.ref, u.name, u.phone FROM member_redemptions x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.id DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "points", label: c.points, kind: "int", total: true },
      { key: "credit", label: c.credit, kind: "baht", total: true },
      { key: "ref", label: c.ref, kind: "text" },
    ]),
    rows: rows
      .slice(0, MAX_ROWS)
      .map((x) => ({ at: Number(x.created_at), name: x.name, phone: view.phone(x.phone), points: Number(x.points), credit: Number(x.credit), ref: x.ref })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** Every VIP level-up: the level reached, the turnover then, the bonus paid. */
export async function levelUps(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.levelups.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; level_name: string | null; level: number; bets: number; bonus: number }>(
    (where) => `SELECT x.created_at, x.level, x.name AS level_name, x.bets, x.bonus, u.name, u.phone FROM member_levels x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.created_at DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "level", label: c.level, kind: "text" },
      { key: "bets", label: c.bets, kind: "baht" },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      level: x.level_name ?? String(x.level),
      bets: Number(x.bets),
      bonus: Number(x.bonus),
    })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** New members who finished the welcome missions and claimed the reward. */
export async function welcome(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.welcome.cols;
  const view = contactView(viewer);
  const rows = await records<{ claimed_at: number; reward: number; created_at: number }>(
    (where) => `SELECT x.claimed_at, x.reward, u.created_at, u.name, u.phone FROM member_welcome x JOIN users u ON u.id = x.user_id
                WHERE ${where} ORDER BY x.claimed_at DESC LIMIT {limit}`,
    r,
    "claimed_at",
  );
  return {
    columns: columnsOf(c, [
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "reward", label: c.reward, kind: "baht", total: true },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.claimed_at),
      name: x.name,
      phone: view.phone(x.phone),
      joined: Number(x.created_at),
      reward: Number(x.reward),
    })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** Every promotion bonus taken with a deposit: which promotion, the deposit, the bonus, the turnover owed. */
export async function promoClaims(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.promoclaims.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; bonus: number; title: string | null; turnover_x: number | null; deposit: number | null }>(
    (where) => `SELECT x.created_at, x.bonus, p.title, p.turnover_x, d.amount AS deposit, u.name, u.phone
                FROM promotion_claims x JOIN users u ON u.id = x.user_id
                LEFT JOIN promotions p ON p.id = x.promotion_id LEFT JOIN deposits d ON d.id = x.deposit_id
                WHERE ${where} ORDER BY x.id DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "promotion", label: c.promotion, kind: "text" },
      { key: "deposit", label: c.deposit, kind: "baht", total: true },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
      { key: "turnover", label: c.turnover, kind: "baht", total: true },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => {
      const deposit = x.deposit === null ? null : Number(x.deposit);
      return {
        at: Number(x.created_at),
        name: x.name,
        phone: view.phone(x.phone),
        promotion: x.title,
        deposit,
        bonus: Number(x.bonus),
        turnover: deposit !== null && x.turnover_x !== null ? (deposit + Number(x.bonus)) * Number(x.turnover_x) : null,
      };
    }),
    truncated: rows.length > MAX_ROWS,
    note: R.promoclaims.note,
  };
}

/** Every coupon used: its code, its value. */
export async function vouchers(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.vouchers.cols;
  const view = contactView(viewer);
  const rows = await records<{ created_at: number; code: string | null; value: number | null; note: string | null }>(
    (where) => `SELECT x.created_at, v.code, v.value, v.note, u.name, u.phone FROM voucher_redemptions x JOIN users u ON u.id = x.user_id
                LEFT JOIN vouchers v ON v.id = x.voucher_id
                WHERE ${where} ORDER BY x.created_at DESC LIMIT {limit}`,
    r,
  );
  return {
    columns: columnsOf(c, [
      { key: "code", label: c.code, kind: "text" },
      { key: "value", label: c.value, kind: "baht", total: true },
      { key: "note", label: c.note, kind: "text" },
    ]),
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      code: x.code,
      value: x.value === null ? null : Number(x.value),
      note: x.note,
    })),
    truncated: rows.length > MAX_ROWS,
  };
}

/** Referral commission paid, one line per referrer per day of play (game-stats.ts writes it as AFF<day>). */
export async function commissions(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.commissions.cols;
  const view = contactView(viewer);
  const rows = await q<{ created_at: number; amount: number; ref: string | null; name: string; phone: string | null; friends: number }>(
    `SELECT t.created_at, t.amount, t.ref, u.name, u.phone,
            (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0) AS friends
     FROM transactions t JOIN users u ON u.id = t.user_id
     WHERE t.type = 'aff_earn' AND t.created_at >= ? AND t.created_at < ? AND u.is_simulated = 0
     ORDER BY t.id DESC LIMIT ${MAX_ROWS + 1}`,
    r.startMs,
    r.endMs,
  );
  return {
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "day", label: c.day, kind: "date" },
      { key: "friends", label: c.friends, kind: "int" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => {
      const day = /^AFF(\d{4}-\d{2}-\d{2})$/.exec(x.ref ?? "")?.[1];
      return {
        at: Number(x.created_at),
        name: x.name,
        phone: view.phone(x.phone),
        day: day ? dayStartMs(day) : null,
        friends: Number(x.friends),
        amount: Number(x.amount),
      };
    }),
    truncated: rows.length > MAX_ROWS,
    note: R.commissions.note,
  };
}

/**
 * Sign-up sources members named (the Sign-up sources page's list, picked at sign-up): the members who signed up
 * in the period per source, how many of them staff signed up, added a bank account and have deposited, and what
 * they deposited so far. Beside the campaign-link report (sources), which goes by the link clicked.
 */
export async function signupSources(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.signupsources.cols;
  type Key = { source_id: number | null };
  const [groups, sums] = await Promise.all([
    tolerateMissingTable(
      () =>
        q<Key & { name: string | null; i18n: string | null; signups: number; by_staff: number | null; banked: number | null; deposited: number | null }>(
          `SELECT u.signup_source_id AS source_id, s.name, s.i18n, COUNT(*) AS signups, SUM(u.created_by IS NOT NULL) AS by_staff,
                  SUM(u.bank_account IS NOT NULL AND u.bank_account <> '') AS banked,
                  SUM(EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')) AS deposited
           FROM users u LEFT JOIN signup_sources s ON s.id = u.signup_source_id
           WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
           GROUP BY u.signup_source_id, s.name, s.i18n`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
    tolerateMissingTable(
      () =>
        q<Key & { total: number | null }>(
          `SELECT u.signup_source_id AS source_id, SUM(d.amount) AS total
           FROM users u JOIN deposits d ON d.user_id = u.id AND d.status = 'approved'
           WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
           GROUP BY u.signup_source_id`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
  ]);
  const total = new Map(sums.map((x) => [x.source_id === null ? null : Number(x.source_id), Number(x.total ?? 0)]));
  const rows = groups.map((g) => {
    const id = g.source_id === null ? null : Number(g.source_id);
    const signups = Number(g.signups);
    const deposited = Number(g.deposited ?? 0);
    return {
      source: id === null ? R.signupsources.none : g.name !== null ? sourceName({ name: g.name, i18n: readSourceI18n(g.i18n) }, R.lang) : `#${id}`,
      signups,
      byStaff: Number(g.by_staff ?? 0),
      banked: Number(g.banked ?? 0),
      deposited,
      rate: signups > 0 ? deposited / signups : null,
      depositSum: total.get(id) ?? 0,
    };
  });
  return {
    columns: [
      { key: "source", label: c.source, kind: "text" },
      { key: "signups", label: c.signups, kind: "int", total: true },
      { key: "byStaff", label: c.byStaff, kind: "int", total: true },
      { key: "banked", label: c.banked, kind: "int", total: true },
      { key: "deposited", label: c.deposited, kind: "int", total: true },
      { key: "rate", label: c.rate, kind: "pct" },
      { key: "depositSum", label: c.depositSum, kind: "baht", total: true },
    ],
    rows: rows.sort((a, b) => b.signups - a.signups),
    note: R.signupsources.note,
  };
}

/**
 * Referrers: every member who has referred someone, with what their friends (level 1) did in the period: who
 * signed up, who first deposited, how much they deposited and played; and the referral commission paid to the
 * referrer in the period. The member list filtered by a referrer (members?ref=<id>) lists the friends.
 */
export async function referrers(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.referrers.cols;
  const view = contactView(viewer);
  const days = { from: dayKey(r.startMs), to: dayKey(r.endMs - 1) };
  const rows = await q<{
    id: number;
    name: string;
    phone: string | null;
    ref_code: string;
    friends: number;
    new_friends: number;
    first_deposits: number;
    friend_deposits: number | null;
    friend_bets: number | null;
    commission: number | null;
  }>(
    `SELECT u.id, u.name, u.phone, u.ref_code,
            (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0) AS friends,
            (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND f.created_at >= ? AND f.created_at < ?) AS new_friends,
            (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND f.first_deposit_at >= ? AND f.first_deposit_at < ?) AS first_deposits,
            (SELECT SUM(d.amount) FROM deposits d JOIN users f ON f.id = d.user_id
              WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ?) AS friend_deposits,
            (SELECT SUM(s.bets) FROM game_daily_stats s JOIN users f ON f.id = s.user_id
              WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND s.day_key >= ? AND s.day_key <= ?) AS friend_bets,
            (SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = u.id AND t.type = 'aff_earn' AND t.created_at >= ? AND t.created_at < ?) AS commission
     FROM users u
     WHERE u.role = 'member' AND u.is_simulated = 0 AND EXISTS (SELECT 1 FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0)
     ORDER BY commission DESC, new_friends DESC, friends DESC, u.id DESC LIMIT ${MAX_ROWS + 1}`,
    r.startMs,
    r.endMs,
    r.startMs,
    r.endMs,
    r.startMs,
    r.endMs,
    days.from,
    days.to,
    r.startMs,
    r.endMs,
  );
  return {
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "code", label: c.code, kind: "text" },
      { key: "friends", label: c.friends, kind: "int", total: true },
      { key: "newFriends", label: c.newFriends, kind: "int", total: true },
      { key: "firstDeposits", label: c.firstDeposits, kind: "int", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "bets", label: c.bets, kind: "baht", total: true },
      { key: "commission", label: c.commission, kind: "baht", total: true },
    ],
    rows: rows.slice(0, MAX_ROWS).map((x) => ({
      name: x.name || `#${x.id}`,
      phone: view.phone(x.phone),
      code: x.ref_code,
      friends: Number(x.friends),
      newFriends: Number(x.new_friends),
      firstDeposits: Number(x.first_deposits),
      deposits: Number(x.friend_deposits ?? 0),
      bets: Number(x.friend_bets ?? 0),
      commission: Number(x.commission ?? 0),
    })),
    truncated: rows.length > MAX_ROWS,
    note: R.referrers.note,
  };
}
