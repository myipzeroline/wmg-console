import "server-only";
import { fmt } from "@/i18n/format";
import { errorsT } from "@/i18n/server";
import { formatCredits } from "@/lib/credits";
import { json, q, q1, run, tolerateMissingColumn, tolerateMissingTable, tx } from "@/server/db";
import { audit } from "./audit";
import { bankMove, payoutAccounts } from "./banks";
import { move } from "./wallet";
import { giveCredit, guarded, type Guard } from "./credit-guard";
import { awardPoints } from "./points";
import { canPayByHand, canRefund, leftToPay } from "@/domain/withdrawals";
import { legacyRef } from "@/domain/reference";
import { isComeback } from "@/domain/comeback";
import { bonusBlocked, sourceOn, type GuardSettings } from "@/domain/credit-guard";
import { askedAmount } from "@/server/payments/rules";
import { LATE_BONUS_DAYS, lateBonusProblem, moneyTouched, noBonusNote, promoAmountProblem, promoBonus, promoCap, type MoneySince } from "@/domain/promo-bonus";
import { uuidv7 } from "@/domain/uuid";
import { birthdayProblem, bkkDay, clockText, isBirthdayScope, streakProblem, timeWindow, windowOpen } from "@/domain/promo-rules";
import { queuePush } from "./push";
import { numberRequest } from "./request-refs";

export interface ReceivingAccount {
  bank: string;
  account: string;
  name: string;
}

export interface DepositRow {
  id: number;
  user_id: number;
  amount: number;
  /** the website account the member was told to transfer to (bank_accounts.id) */
  bank_account_id: number | null;
  bonus: number;
  promotion_id: number | null;
  status: "awaiting" | "pending" | "approved" | "rejected" | "expired";
  to_bank: string | null;
  /** migration 41: what the member typed, where a QR asked a few cents less or a bank transfer added its tail */
  requested_amount?: number | null;
  /** migration 39: credited to held credit (the member under a condition), and when it was topped up from there */
  held_at?: number | null;
  released_at?: number | null;
  slip: string | null;
  note: string | null;
  created_at: number;
  expires_at: number;
  confirmed_at: number | null;
  reviewed_at: number | null;
  reviewed_by: number | null;
  /** migration 17: "gateway" deposits are paid through a payment gateway and credited by the scheduler */
  method?: "bank" | "gateway";
  gateway_id?: number | null;
  gateway_ref?: string | null;
  gateway_txn_id?: string | null;
  /** the gateway's own status word (success, refunded, …) */
  gateway_status?: string | null;
  pay_url?: string | null;
  gateway_checked_at?: number | null;
  /** migration 27: its number (none on a row the code from before made, until it is numbered) */
  ref?: string | null;
}

export interface Deposit {
  id: number;
  amount: number;
  bonus: number;
  promotionId: number | null;
  status: DepositRow["status"];
  toBank: ReceivingAccount | null;
  createdAt: number;
  expiresAt: number;
  hasSlip: boolean;
  note: string | null;
}

export const toDeposit = (r: DepositRow): Deposit => ({
  id: r.id,
  amount: r.amount,
  bonus: r.bonus,
  promotionId: r.promotion_id,
  status: r.status,
  toBank: json.parse<ReceivingAccount | null>(r.to_bank, null),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  hasSlip: !!r.slip,
  note: r.note,
});

type Fail = { ok: false; error: string };

interface PromotionRow {
  id: number;
  title: string;
  bonus_percent: number;
  max_bonus: number;
  min_deposit: number;
  turnover_x: number;
  once_per_user: number;
  active: number;
  /** migration 23: only for members who haven't deposited in this many days (0: everyone) */
  away_days?: number;
  /** migration 42: withdrawals capped at the deposit times this while its condition lasts (0: no cap) */
  withdraw_cap_x?: number;
  /** migration 44: a fixed most withdrawn under it (stored units; 0: none), and only with a member's first deposit */
  withdraw_cap_max?: number;
  first_deposit_only?: number;
  /** migration 45: the most a deposit may be to take it (stored units; 0: none; the same as the minimum: that amount only) */
  max_deposit?: number;
  /** migration 35: a time of day (minutes, Bangkok), the member's birthday, or a deposit streak (domain/promo-rules) */
  window_from?: number | null;
  window_to?: number | null;
  birthday?: string | null;
  streak_days?: number;
}

const DAY = 86_400_000;

/**
 * Why an approved deposit got no bonus from its promotion when the credit guard's line was the reason, as kept on the
 * deposit for staff (the deposits list shows it): its credit was at or above the line, or a game's could not be read.
 */
export const NO_BONUS_NOTE = { line: "ไม่ได้โบนัส: เครดิตถึงเส้นตอนยอดเข้า", unknown: "ไม่ได้โบนัส: ตรวจเครดิตในเกมไม่ได้" } as const;

/** When the member last made a deposit that took this promotion, other than `exceptId` (null: never). */
async function lastClaimAt(userId: number, promotionId: number, exceptId = 0): Promise<number | null> {
  const r = await q1<{ at: number | null }>(
    "SELECT MAX(d.created_at) AS at FROM promotion_claims c JOIN deposits d ON d.id = c.deposit_id WHERE c.user_id = ? AND c.promotion_id = ? AND c.deposit_id <> ?",
    userId,
    promotionId,
    exceptId,
  );
  return r?.at === null || r?.at === undefined ? null : Number(r.at);
}

/** The Bangkok days from `since` to before `until` with a credited deposit by the member, other than `exceptId`. */
async function depositDays(userId: number, since: number, exceptId = 0, until = Number.MAX_SAFE_INTEGER): Promise<Set<string>> {
  const rows = await q<{ created_at: number }>(
    "SELECT created_at FROM deposits WHERE user_id = ? AND status = 'approved' AND created_at >= ? AND created_at < ? AND id <> ?",
    userId,
    since,
    until,
    exceptId,
  );
  return new Set(rows.map((r) => bkkDay(Number(r.created_at))));
}

/** When the member's last credited deposit before `before` was, other than `exceptId` (null: never). */
export async function lastDepositAt(userId: number, exceptId = 0, before = Number.MAX_SAFE_INTEGER): Promise<number | null> {
  const r = await q1<{ at: number | null }>(
    "SELECT MAX(COALESCE(reviewed_at, created_at)) AS at FROM deposits WHERE user_id = ? AND status = 'approved' AND id <> ? AND COALESCE(reviewed_at, created_at) < ?",
    userId,
    exceptId,
    before,
  );
  return r?.at === null || r?.at === undefined ? null : Number(r.at);
}

/** A deposit given its promotion late by staff (lateBonus): kept on the deposit, with their reason. */
const LATE_BONUS_NOTE = "ให้โบนัสย้อนหลัง";

/**
 * Why this deposit can't take the promotion, in staff's words, or null. `amount`: what the member asked to deposit
 * (payments/rules askedAmount). `settings`: the credit guard's (a fixed withdrawal most limits the deposit only while
 * caps are kept for promotions). `deposit`: the deposit, judged as of when the member made it (a member who was away
 * then still is, however long staff take to check it; deposits after it don't count); `creditedAt`, for one already
 * credited (a promotion given late): a first deposit is one with nothing credited before it.
 */
async function promotionProblem(
  userId: number,
  promotionId: number,
  amount: number,
  settings: GuardSettings,
  deposit?: { id: number; createdAt: number; creditedAt?: number },
): Promise<string | null> {
  const e = await errorsT();
  const p = await q1<PromotionRow>("SELECT * FROM promotions WHERE id = ?", promotionId);
  // In staff's words (a staff deposit shows them; an approval only needs to know there is one), amounts in credits.
  const r = e.admin.promoRule;
  if (!p || !p.active) return r.closed;
  if (p.bonus_percent <= 0) return r.noBonus;
  // The deposits it takes (domain/promo-bonus promoAmountProblem): from its minimum to its most deposit (that amount
  // only when the two are the same), and never over a fixed withdrawal most, which would cut the member's own money at
  // withdrawal (only while the guard keeps caps for promotions).
  const min = Number(p.min_deposit);
  const maxDeposit = Number(p.max_deposit ?? 0);
  const capMost = sourceOn(settings, "promotion") ? Number(p.withdraw_cap_max ?? 0) : 0;
  const fit = promoAmountProblem(amount, { minDeposit: min, maxDeposit, withdrawCapMax: capMost });
  if (fit === "exact") return fmt(r.exact, { credits: formatCredits(min) });
  if (fit === "min") return fmt(r.min, { credits: formatCredits(min) });
  if (fit === "max") return fmt(r.maxDeposit, { credits: formatCredits(maxDeposit) });
  if (fit === "most") return fmt(r.max, { credits: formatCredits(capMost) });
  if (p.once_per_user && (await q1("SELECT 1 FROM promotion_claims WHERE user_id = ? AND promotion_id = ?", userId, promotionId))) {
    return r.used;
  }
  // Only with the member's first deposit: no other credited deposit of theirs (this one, being credited, aside).
  const firstBefore = deposit?.creditedAt ?? Date.now();
  if (
    Number(p.first_deposit_only ?? 0) === 1 &&
    (await q1("SELECT 1 AS x FROM deposits WHERE user_id = ? AND status = 'approved' AND id <> ? AND COALESCE(reviewed_at, created_at) < ? LIMIT 1", userId, deposit?.id ?? 0, firstBefore))
  ) {
    return r.firstOnly;
  }
  const away = Number(p.away_days ?? 0);
  const madeAt = deposit?.createdAt ?? Date.now();
  if (away > 0 && !isComeback(await lastDepositAt(userId, deposit?.id, madeAt), madeAt, away)) return fmt(r.away, { days: away });
  // Happy hour, birthday and streak promotions (migration 35), judged as of when the member made the deposit
  const at = deposit?.createdAt ?? Date.now();
  const hours = timeWindow(p.window_from, p.window_to);
  if (hours && !windowOpen(hours, at)) return fmt(r.hours, { from: clockText(hours.from), to: clockText(hours.to) });
  const streak = Number(p.streak_days ?? 0);
  if (isBirthdayScope(p.birthday) || streak > 0) {
    const claimed = await lastClaimAt(userId, promotionId, deposit?.id);
    if (isBirthdayScope(p.birthday)) {
      const m = await q1<{ birth_date: string | null; birth_date_set_at: number | null }>("SELECT birth_date, birth_date_set_at FROM users WHERE id = ?", userId);
      const problem = birthdayProblem(
        { birthDate: m?.birth_date ?? null, birthDateSetAt: m?.birth_date_set_at === null || m?.birth_date_set_at === undefined ? null : Number(m.birth_date_set_at) },
        p.birthday,
        claimed,
        at,
      );
      if (problem) return { noBirthday: r.noBirthday, notNow: r.notBirthday, tooLate: r.birthdayLate, claimed: r.birthdayUsed }[problem];
    }
    if (streak > 0) {
      const problem = streakProblem(streak, await depositDays(userId, at - streak * DAY, deposit?.id, at), claimed, at);
      if (problem) return problem === "short" ? fmt(r.streakShort, { days: streak }) : r.streakUsed;
    }
  }
  return null;
}

/**
 * Credit a deposit. `gateway`: the payment gateway confirmed the payment (scheduler, no staff member),
 * which may come after the deposit expired: a payin verified late is still money received.
 */
/**
 * A deposit credited: its reference, whether it went to held credit, the bonus paid, and why its promotion's bonus
 * wasn't: the guard's line or an unread game (NO_BONUS_NOTE), or the promotion's own rules ("rule"); `why`, the note
 * kept on the deposit then.
 */
export type DepositCredited = { ok: true; ref: string; held: boolean; bonus: number; noBonus: keyof typeof NO_BONUS_NOTE | "rule" | null; why: string | null };

/**
 * A deposit staff credit by hand, stopped before anything is made (staffDeposit): the guard's line would take its
 * promotion's bonus. `credit`: what it was judged on (null: a game didn't answer); `games`: Pussy888's and 918Kiss's
 * credit is in it (read when the main balance alone is under the line), so the form, which sees the main balance
 * only, couldn't have said so first.
 */
export type NoBonusAsk = { ok: false; error: string; noBonus: { credit: number | null; games: boolean } };

/**
 * `staffQr`: staff credit the member's own QR deposit by hand (staffDeposit): an expired one may be credited too.
 * `points` false: the money earned its points already (a staff top-up turned into this deposit, lateTopUpBonus).
 */
type DepositOpts = { gateway?: boolean; bank?: "late" | "staff"; staffQr?: boolean; points?: boolean };

/** How far back a member's QR deposits are offered to staff crediting money by hand: a late payin may still credit them. */
const QR_LOOKBACK = 7 * DAY;

/**
 * The member's QR deposits the payment gateway may still credit (open, or closed unpaid within QR_LOOKBACK: a payin
 * verified late is credited, payments.ts nextDepositStep), newest first. Money staff credit by hand for one of these must
 * credit that deposit itself, or the gateway could credit it a second time.
 */
export async function openQrDeposits(userId: number, now = Date.now()) {
  return q<{ id: number; ref: string | null; amount: number; requested_amount: number | null; promotion_id: number | null; status: string; created_at: number }>(
    `SELECT id, ref, amount, requested_amount, promotion_id, status, created_at FROM deposits
     WHERE user_id = ? AND method = 'gateway' AND status IN ('awaiting','pending','expired') AND created_at >= ?
     ORDER BY id DESC LIMIT 10`,
    userId,
    now - QR_LOOKBACK,
  );
}

export async function approveDeposit(depositId: number, actorId: number | null, now = Date.now(), ip: string | null = null, opts: DepositOpts = {}): Promise<DepositCredited | Fail> {
  const e = await errorsT();
  const owner = await q1<{ user_id: number; promotion_id: number | null }>("SELECT user_id, promotion_id FROM deposits WHERE id = ?", depositId);
  if (!owner) return { ok: false as const, error: e.wallet.depositNotFound };
  // The member's row is locked first (credit-guard.ts), then the deposit's. With a promotion, the member's credit before
  // this deposit is judged with Pussy888's and 918Kiss's (a bonus goes only to credit under the line).
  return guarded(Number(owner.user_id), (guard) => creditDeposit(guard, depositId, actorId, now, ip, opts), {
    now,
    bonusFrom: owner.promotion_id !== null ? "promotion" : undefined,
  });
}

/**
 * A deposit staff credit by hand (the member page's "ฝาก (พร้อมโปร)"): the money came in outside the system, so the
 * deposit is made here and credited at once by the approval's own code, with the promotion staff chose (bonus,
 * turnover, withdrawal cap, points, the receiving account's balance, reports, the member told). In one transaction
 * under the member's lock: a member under a condition gets nothing by hand (refused), and a promotion whose own rules
 * don't fit refuses it too, nothing made. Credit at or above the guard's line would take the promotion's bonus: nothing
 * is made until staff say to credit it without the bonus (`noBonusOk`; NoBonusAsk says what the credit was), and then
 * it is (the result says why).
 */
export async function staffDeposit(
  userId: number,
  amount: number,
  o: {
    promotionId: number | null;
    bankAccountId: number | null;
    /** the member's own QR deposit this money is for (openQrDeposits): that deposit is credited, none is made */
    qrDepositId?: number | null;
    /** staff say the money is none of the member's open QR deposits (asked whenever there are any) */
    notQr?: boolean;
    /** the form's own key (a uuid), kept as the new deposit's reference: the same submission twice makes one deposit */
    key?: string | null;
    /** staff were told the guard's line takes the promotion's bonus and said to credit the deposit without it */
    noBonusOk?: boolean;
    note: string;
    actorId: number;
    ip: string | null;
    now?: number;
  },
): Promise<DepositCredited | Fail | NoBonusAsk> {
  const e = await errorsT();
  const now = o.now ?? Date.now();
  const note = o.note.trim().slice(0, 120);
  // The guard's line takes this promotion's bonus (bonusBlocked, as the credit below judges it): asked before anything is
  // made, with the credit it was judged on, unless staff already said to go ahead without the bonus.
  const lineAsk = async (guard: Guard, asked: number): Promise<NoBonusAsk | null> => {
    if (o.promotionId === null || o.noBonusOk === true || !bonusBlocked(guard.settings, "promotion", guard.credit)) return null;
    const p = await q1<PromotionRow>("SELECT * FROM promotions WHERE id = ?", o.promotionId);
    if (!p || promoBonus(asked, { bonusPercent: Number(p.bonus_percent), maxBonus: Number(p.max_bonus) }) <= 0) return null;
    const games = guard.credit !== null && guard.credit !== Number(guard.row.balance);
    return { ok: false as const, error: e.admin.staffDepositLineAsk, noBonus: { credit: guard.credit, games } };
  };
  const work = async (guard: Guard): Promise<DepositCredited | Fail | NoBonusAsk> => {
    // Bound only because a game could not be read: said so, rather than sending staff to lift the condition.
    if (guard.bound) return { ok: false as const, error: guard.credit === null ? e.admin.adjustGamesSilent : e.admin.adjustBound };
    const qrId = o.qrDepositId ?? null;
    if (qrId !== null) {
      // The member's own QR deposit, locked: credited itself with what arrived, so the gateway never pays it again.
      const x = await q1<{ id: number; user_id: number; method: string; status: string; created_at: number; amount: number; requested_amount: number | null }>(
        "SELECT id, user_id, method, status, created_at, amount, requested_amount FROM deposits WHERE id = ? FOR UPDATE",
        qrId,
      );
      if (!x || Number(x.user_id) !== userId || x.method !== "gateway" || !["awaiting", "pending", "expired"].includes(x.status)) {
        return { ok: false as const, error: e.admin.staffDepositQrGone };
      }
      if (o.promotionId !== null) {
        // On what the member asked (what arrived may be the QR's few cents less): as the credit below judges it.
        const asked = askedAmount(amount, x.requested_amount ?? x.amount);
        const problem = await promotionProblem(userId, o.promotionId, asked, guard.settings, { id: x.id, createdAt: Number(x.created_at) });
        if (problem) return { ok: false as const, error: problem };
        const ask = await lineAsk(guard, asked);
        if (ask) return ask;
      }
      await run("UPDATE deposits SET requested_amount = COALESCE(requested_amount, amount), amount = ?, promotion_id = ? WHERE id = ?", amount, o.promotionId, x.id);
      await tolerateMissingColumn(() => run("UPDATE deposits SET staff_note = ? WHERE id = ?", note, x.id), undefined);
      await audit(o.actorId, "deposit.staff", `deposit:${x.id}`, { userId, amount, promotion: o.promotionId, qr: x.id, note, ...(o.noBonusOk ? { noBonusOk: true } : {}) }, now, o.ip);
      return creditDeposit(guard, x.id, o.actorId, now, o.ip, { staffQr: true });
    }
    // Money that may be one of the member's QR deposits must say which, or that it is none of them.
    if (!o.notQr && (await openQrDeposits(userId, now)).length > 0) return { ok: false as const, error: e.admin.staffDepositOpenQr };
    if (o.promotionId !== null) {
      const problem = await promotionProblem(userId, o.promotionId, amount, guard.settings, { id: 0, createdAt: now });
      if (problem) return { ok: false as const, error: problem };
      const ask = await lineAsk(guard, amount);
      if (ask) return ask;
    }
    const id = (
      await run(
        "INSERT INTO deposits (user_id, amount, promotion_id, status, method, bank_account_id, created_at, expires_at, ref) VALUES (?, ?, ?, 'pending', 'bank', ?, ?, ?, ?)",
        userId,
        amount,
        o.promotionId,
        o.bankAccountId,
        now,
        now,
        o.key ?? null,
      )
    ).lastId;
    // What staff typed (the bank's reference), shown on the deposits list (migration 43; left out before it).
    await tolerateMissingColumn(() => run("UPDATE deposits SET staff_note = ? WHERE id = ?", note, id), undefined);
    await audit(o.actorId, "deposit.staff", `deposit:${id}`, { userId, amount, promotion: o.promotionId, bankAccount: o.bankAccountId, note, ...(o.noBonusOk ? { noBonusOk: true } : {}) }, now, o.ip);
    return creditDeposit(guard, id, o.actorId, now, o.ip, {});
  };
  try {
    return await guarded(userId, work, { now, bonusFrom: o.promotionId !== null ? "promotion" : undefined });
  } catch (error) {
    // The same form sent twice (a retry, a second click): its key is already a deposit's reference.
    if ((error as { errno?: number }).errno === 1062 && o.key) return { ok: false as const, error: e.admin.staffDepositDone };
    throw error;
  }
}

/**
 * Give a credited deposit the promotion it didn't get (the member page's "ให้โปรย้อนหลัง"): staff credited it without
 * one by mistake, or its bonus was dropped. Inside `guarded`, as a deposit's own bonus is paid: a member under a
 * condition gets nothing (refused). The deposit must be theirs, credited in the last LATE_BONUS_DAYS with no bonus and
 * no claim, nothing withdrawn since (domain/promo-bonus lateBonusProblem); the promotion's rules are judged as of the
 * deposit, on what the member asked (payments/rules askedAmount); and their credit, not counting this deposit, must
 * be under the guard's line. Then its bonus, turnover on deposit + bonus, withdrawal cap and claim, as the approval
 * would have paid them, a note on the deposit, the audit and a push.
 */
export async function lateBonus(
  userId: number,
  depositId: number,
  o: { promotionId: number; note: string; actorId: number; ip: string | null; now?: number },
): Promise<{ ok: true; bonus: number; title: string } | Fail> {
  const e = await errorsT();
  const now = o.now ?? Date.now();
  const note = o.note.trim().slice(0, 120);
  const work = async (guard: Guard): Promise<{ ok: true; bonus: number; title: string } | Fail> => {
    if (guard.bound) return { ok: false as const, error: guard.credit === null ? e.admin.adjustGamesSilent : e.admin.adjustBound };
    const d = await q1<DepositRow & { ref: string | null }>("SELECT * FROM deposits WHERE id = ? FOR UPDATE", depositId);
    const creditedAt = d?.reviewed_at === null || d?.reviewed_at === undefined ? null : Number(d.reviewed_at);
    const claimed = !!d && !!(await q1("SELECT 1 AS x FROM promotion_claims WHERE deposit_id = ? LIMIT 1", d.id));
    const held = !!d && d.held_at !== null && d.held_at !== undefined && (d.released_at === null || d.released_at === undefined);
    // The deposit's own money record: its money must be untouched since (the user's rule; none found: not provably so).
    const rec = d?.ref
      ? await q1<{ id: number; created_at: number; balance_after: number }>(
          "SELECT id, created_at, balance_after FROM transactions WHERE user_id = ? AND wallet = 'balance' AND type = 'deposit' AND ref = ? ORDER BY id LIMIT 1",
          userId,
          d.ref,
        )
      : undefined;
    const touched = rec ? moneyTouched(await moneySince(userId, rec, Number(guard.row.balance))) : "changed";
    const problem = lateBonusProblem(
      { mine: !!d && Number(d.user_id) === userId, status: d?.status ?? "", bonus: Number(d?.bonus ?? 0), claimed, held, creditedAt },
      { now, touched },
    );
    if (problem || !d) {
      const why = {
        old: fmt(e.admin.lateBonusOld, { days: LATE_BONUS_DAYS }),
        held: e.admin.lateBonusHeld,
        played: e.admin.lateBonusPlayed,
        changed: e.admin.lateBonusChanged,
        gone: e.admin.lateBonusGone,
      };
      return { ok: false as const, error: why[problem ?? "gone"] };
    }
    const amount = Number(d.amount);
    const asked = askedAmount(amount, d.requested_amount);
    const refused = await promotionProblem(userId, o.promotionId, asked, guard.settings, { id: d.id, createdAt: Number(d.created_at), creditedAt: creditedAt ?? undefined });
    if (refused) return { ok: false as const, error: refused };
    // The guard's line on the member's credit not counting this deposit (some of it may have been played away since);
    // the games' credit was read whenever the balance less it is under the line (guarded's `less`).
    const others = guard.credit === null ? null : Math.max(0, guard.credit - amount);
    if (bonusBlocked(guard.settings, "promotion", others)) {
      return { ok: false as const, error: others === null ? e.admin.adjustGamesSilent : fmt(e.admin.lateBonusLine, { line: formatCredits(guard.settings.threshold) }) };
    }
    const p = (await q1<PromotionRow>("SELECT * FROM promotions WHERE id = ?", o.promotionId))!;
    const bonus = promoBonus(asked, { bonusPercent: Number(p.bonus_percent), maxBonus: Number(p.max_bonus) });
    if (bonus <= 0) return { ok: false as const, error: e.admin.promoRule.noBonus };
    const ref = d.ref || ((await numberRequest("DP", d.id)) ?? legacyRef("DP", d.id));
    const cap = promoCap(asked, { withdrawCapX: Number(p.withdraw_cap_x ?? 0), withdrawCapMax: Number(p.withdraw_cap_max ?? 0) }, amount);
    await giveCredit(guard, userId, bonus, "bonus", { ref, note: p.title, actorId: o.actorId, turnover: (amount + bonus) * p.turnover_x, source: "promotion", label: p.title, cap });
    await run("INSERT INTO promotion_claims (promotion_id, user_id, deposit_id, bonus, created_at) VALUES (?, ?, ?, ?, ?)", p.id, userId, d.id, bonus, now);
    await run("UPDATE deposits SET bonus = ?, promotion_id = ?, note = ? WHERE id = ?", bonus, p.id, `${LATE_BONUS_NOTE}: ${note}`.slice(0, 255), d.id);
    await audit(o.actorId, "deposit.bonus_late", `deposit:${d.id}`, { userId, amount, asked, bonus, promotion: p.id, cap, note }, now, o.ip);
    await queuePush(userId, "deposit_bonus", { amount, bonus }, `deposit_bonus:${d.id}`, now);
    return { ok: true as const, bonus, title: p.title };
  };
  // The deposit's amount first, so the guard reads the games whenever the balance less it is under the line.
  const pre = await q1<{ amount: number }>("SELECT amount FROM deposits WHERE id = ? AND user_id = ?", depositId, userId);
  return guarded(userId, work, { now, bonusFrom: "promotion", less: Number(pre?.amount ?? 0) });
}

/**
 * What has happened to money since its own record `rec` came in (domain/promo-bonus moneyTouched): a game played since
 * (AMB play writes game_txns, never a money record), any later record on the main wallet, the main balance now.
 */
async function moneySince(userId: number, rec: { id: number; created_at: number; balance_after: number }, balanceNow: number): Promise<MoneySince> {
  const played = await tolerateMissingTable(async () => !!(await q1("SELECT 1 AS x FROM game_txns WHERE user_id = ? AND created_at >= ? LIMIT 1", userId, Number(rec.created_at))), false);
  const later = !!(await q1("SELECT 1 AS x FROM transactions WHERE user_id = ? AND wallet = 'balance' AND id > ? LIMIT 1", userId, Number(rec.id)));
  return { played, later, balanceNow, balanceAfter: Number(rec.balance_after) };
}

/** How the deduction of a staff top-up turned into a deposit with its promotion is noted (lateTopUpBonus). */
export const TOPUP_TO_DEPOSIT_NOTE = "แปลงเป็นฝากพร้อมโปร";

/** Undoes the whole transaction of a top-up turned into a deposit, with why. */
class LateRefusal extends Error {
  constructor(readonly fail: Fail) {
    super(fail.error);
  }
}

/**
 * Give a staff top-up ("เพิ่ม") the promotion it didn't get (the member page's "ให้โปรย้อนหลัง"): what staff did by
 * hand, "ลด" then "ฝาก (พร้อมโปร)", in one transaction under the member's lock. The top-up must be staff's, of the main
 * balance, within LATE_BONUS_DAYS, not turned into a deposit yet (deposits.topup_tx, migration 46), and its money
 * untouched since (the user's rule: no play, no money record after it, the balance as it left it). The promotion's
 * rules are judged as of the top-up, the guard's line on the credit without it. Then the top-up comes off, a deposit of
 * the same amount made as of the top-up (into the account staff chose) is credited with the promotion by the approval's
 * own code (bonus, turnover, cap, claim, the account's balance, the member told), no points (the top-up earned them):
 * the member's credit rises by the bonus only.
 */
export async function lateTopUpBonus(
  userId: number,
  txId: number,
  o: { promotionId: number; bankAccountId: number | null; note: string; actorId: number; ip: string | null; now?: number },
): Promise<{ ok: true; bonus: number; title: string } | Fail> {
  const e = await errorsT();
  const now = o.now ?? Date.now();
  const note = o.note.trim().slice(0, 120);
  const work = async (guard: Guard): Promise<{ ok: true; bonus: number; title: string } | Fail> => {
    if (guard.bound) return { ok: false as const, error: guard.credit === null ? e.admin.adjustGamesSilent : e.admin.adjustBound };
    const t = await q1<{ id: number; user_id: number; wallet: string; type: string; amount: number; balance_after: number; created_at: number; note: string | null; actor_id: number | null }>(
      "SELECT id, user_id, wallet, type, amount, balance_after, created_at, note, actor_id FROM transactions WHERE id = ?",
      txId,
    );
    if (!t || Number(t.user_id) !== userId || t.wallet !== "balance" || t.type !== "adjust" || !(Number(t.amount) > 0) || t.actor_id === null) {
      return { ok: false as const, error: e.admin.lateBonusGone };
    }
    if (now - Number(t.created_at) > LATE_BONUS_DAYS * DAY) return { ok: false as const, error: fmt(e.admin.lateBonusOld, { days: LATE_BONUS_DAYS }) };
    // Turned into a deposit once at most (null: migration 46 not applied yet, nowhere to keep the link).
    const turned = await tolerateMissingColumn(async () => !!(await q1("SELECT 1 AS x FROM deposits WHERE topup_tx = ? LIMIT 1", t.id)), null);
    if (turned === null) return { ok: false as const, error: e.admin.lateTopUpNotReady };
    if (turned) return { ok: false as const, error: e.admin.lateBonusGone };
    const touched = moneyTouched(await moneySince(userId, t, Number(guard.row.balance)));
    if (touched) return { ok: false as const, error: touched === "played" ? e.admin.lateBonusPlayed : e.admin.lateBonusChanged };
    const amount = Number(t.amount);
    const at = Number(t.created_at);
    // The promotion's rules as of the top-up: the deposit is made as of then.
    const refused = await promotionProblem(userId, o.promotionId, amount, guard.settings, { id: 0, createdAt: at, creditedAt: at });
    if (refused) return { ok: false as const, error: refused };
    // The guard's line on the member's credit without the top-up (the games' read whenever the balance less it is under the line).
    const others = guard.credit === null ? null : Math.max(0, guard.credit - amount);
    if (bonusBlocked(guard.settings, "promotion", others)) {
      return { ok: false as const, error: others === null ? e.admin.adjustGamesSilent : fmt(e.admin.lateBonusLine, { line: formatCredits(guard.settings.threshold) }) };
    }
    const p = (await q1<PromotionRow>("SELECT * FROM promotions WHERE id = ?", o.promotionId))!;
    if (promoBonus(amount, { bonusPercent: Number(p.bonus_percent), maxBonus: Number(p.max_bonus) }) <= 0) return { ok: false as const, error: e.admin.promoRule.noBonus };
    // 1. The top-up comes off: the deposit below puts the money back as a deposit.
    await move(userId, "balance", -amount, "adjust", { ref: uuidv7(now), note: `${TOPUP_TO_DEPOSIT_NOTE}: ${t.note ?? ""}`.slice(0, 255), now, actorId: o.actorId });
    // 2. A deposit of it, made as of the top-up, staff's note the top-up's (the bank's time) and their reason.
    const id = (
      await run(
        "INSERT INTO deposits (user_id, amount, promotion_id, status, method, bank_account_id, created_at, expires_at, ref) VALUES (?, ?, ?, 'pending', 'bank', ?, ?, ?, ?)",
        userId,
        amount,
        p.id,
        o.bankAccountId,
        at,
        at,
        uuidv7(at),
      )
    ).lastId;
    await run("UPDATE deposits SET topup_tx = ? WHERE id = ?", t.id, id);
    await tolerateMissingColumn(() => run("UPDATE deposits SET staff_note = ? WHERE id = ?", [t.note, note].filter(Boolean).join(" · ").slice(0, 120), id), undefined);
    await audit(o.actorId, "deposit.bonus_late", `deposit:${id}`, { userId, amount, promotion: p.id, topup: t.id, bankAccount: o.bankAccountId, note }, now, o.ip);
    // 3. Credited as an approval would, its line judged on the credit without the top-up, no points again.
    const r = await creditDeposit({ ...guard, credit: others }, id, o.actorId, now, o.ip, { points: false });
    if (!r.ok) throw new LateRefusal(r);
    if (r.bonus <= 0) throw new LateRefusal({ ok: false, error: r.why ?? e.admin.promoRule.noBonus });
    return { ok: true as const, bonus: r.bonus, title: p.title };
  };
  // The top-up's amount first, so the guard reads the games whenever the balance less it is under the line.
  const pre = await q1<{ amount: number }>("SELECT amount FROM transactions WHERE id = ? AND user_id = ?", txId, userId);
  try {
    return await guarded(userId, work, { now, bonusFrom: "promotion", less: Number(pre?.amount ?? 0) });
  } catch (error) {
    if (error instanceof LateRefusal) return error.fail;
    throw error;
  }
}

/** Credit a deposit inside `guarded` (the member's row locked and their condition settled): approveDeposit's work. */
async function creditDeposit(guard: Guard, depositId: number, actorId: number | null, now: number, ip: string | null, opts: DepositOpts): Promise<DepositCredited | Fail> {
  const e = await errorsT();
  const d = await q1<DepositRow>("SELECT * FROM deposits WHERE id = ? FOR UPDATE", depositId);
  if (!d) return { ok: false as const, error: e.wallet.depositNotFound };
  // Closed deposits are credited only on proof of payment: the gateway's word, or a bank notice that
  // came late (bank-notices.ts) or that staff matched to it by hand.
  const late =
    (opts.gateway === true && d.status === "expired" && d.method === "gateway") ||
    (opts.bank === "late" && d.status === "expired" && d.method === "bank") ||
    (opts.bank === "staff" && (d.status === "expired" || d.status === "rejected") && d.method === "bank") ||
    (opts.staffQr === true && d.status === "expired" && d.method === "gateway");
  if (d.status !== "pending" && d.status !== "awaiting" && !late) return { ok: false as const, error: e.wallet.alreadyProcessed };
  const ref = d.ref || ((await numberRequest("DP", d.id)) ?? legacyRef("DP", d.id));
  // A member under a condition gets it as held credit, topped up once they are free (credit-guard.ts).
  const into = await giveCredit(guard, d.user_id, d.amount, "deposit", { ref, note: "ฝากเงิน", actorId });
  // Loyalty points for the deposit itself (never for the promotion bonus below), unless the money earned them already.
  if (opts.points !== false) await awardPoints(d.user_id, d.amount, "deposit", { ref, actorId, now });
  // The money arrived in the website account the member was given: its recorded balance follows.
  if (d.bank_account_id) await bankMove(Number(d.bank_account_id), d.amount, "deposit", ref, null, actorId, now);

  let bonus = 0;
  // The credit guard's line (domain/credit-guard bonusBlocked): credit at or above it before this deposit, or credit
  // in a game that could not be read, takes no bonus; nor does a deposit its promotion's own rules refuse. The deposit
  // is credited in full all the same, and the note on it says why.
  let noBonus: DepositCredited["noBonus"] = null;
  let why: string | null = null;
  // Judged and paid on what the member asked (payments/rules askedAmount): the cents a QR shaves off, or a bank
  // transfer's tail adds, to keep the amount unique never cost the promotion its minimum or part of its bonus.
  const asked = askedAmount(Number(d.amount), d.requested_amount);
  const refused = d.promotion_id === null ? null : await promotionProblem(d.user_id, d.promotion_id, asked, guard.settings, { id: d.id, createdAt: d.created_at });
  if (refused) {
    noBonus = "rule";
    why = noBonusNote(refused);
  }
  if (d.promotion_id !== null && !refused) {
    const p = (await q1<PromotionRow>("SELECT * FROM promotions WHERE id = ?", d.promotion_id))!;
    bonus = promoBonus(asked, { bonusPercent: Number(p.bonus_percent), maxBonus: Number(p.max_bonus) });
    if (bonus > 0 && bonusBlocked(guard.settings, "promotion", guard.credit)) {
      bonus = 0;
      noBonus = guard.credit === null ? "unknown" : "line";
      why = NO_BONUS_NOTE[noBonus];
    }
    if (bonus > 0) {
      // Its withdrawal cap: what the member asked times the promotion's multiple, or its fixed most, the tighter of
      // the two, never below what was credited (domain/promo-bonus promoCap), kept with the condition.
      const cap = promoCap(asked, { withdrawCapX: Number(p.withdraw_cap_x ?? 0), withdrawCapMax: Number(p.withdraw_cap_max ?? 0) }, Number(d.amount));
      await giveCredit(guard, d.user_id, bonus, "bonus", { ref, note: p.title, actorId, turnover: (d.amount + bonus) * p.turnover_x, source: "promotion", label: p.title, cap });
      await run(
        "INSERT INTO promotion_claims (promotion_id, user_id, deposit_id, bonus, created_at) VALUES (?, ?, ?, ?, ?)",
        p.id,
        d.user_id,
        d.id,
        bonus,
        now,
      );
    }
  }
  const held = into === "held";
  await run("UPDATE users SET first_deposit_at = ? WHERE id = ? AND first_deposit_at IS NULL", now, d.user_id);
  await run("UPDATE deposits SET status = 'approved', bonus = ?, reviewed_at = ?, reviewed_by = ?, held_at = ? WHERE id = ?", bonus, now, actorId, held ? now : null, depositId);
  // Staff see why the bonus went missing on the deposit itself (a gateway's approval has no one to audit it).
  if (why) await run("UPDATE deposits SET note = ? WHERE id = ?", why, depositId);
  if (held) await queuePush(d.user_id, "deposit_held", { amount: d.amount, bonus, line: guard.settings.threshold }, `deposit_ok:${depositId}`, now);
  else if (noBonus) {
    const kind = noBonus === "unknown" ? "deposit_nocheck" : noBonus === "rule" ? "deposit_nopromo" : "deposit_nobonus";
    await queuePush(d.user_id, kind, { amount: d.amount, line: guard.settings.threshold }, `deposit_ok:${depositId}`, now);
  }
  else await queuePush(d.user_id, "deposit_ok", { amount: d.amount, bonus }, `deposit_ok:${depositId}`, now);
  if (actorId !== null) {
    const detail = { amount: d.amount, bonus, bankAccount: d.bank_account_id, ...(held ? { held: true } : {}), ...(noBonus ? { noBonus, why } : {}) };
    await audit(actorId, "deposit.approve", `deposit:${depositId}`, detail, now, ip);
  } else if (noBonus) {
    await audit(null, "deposit.nobonus", `deposit:${depositId}`, { amount: d.amount, promotion: d.promotion_id, reason: noBonus, why, credit: guard.credit }, now, ip);
  }
  return { ok: true as const, ref, held, bonus, noBonus, why };
}

export async function rejectDeposit(
  depositId: number,
  actorId: number,
  note: string,
  now = Date.now(),
  ip: string | null = null,
): Promise<{ ok: true } | Fail> {
  const e = await errorsT();
  return tx(async () => {
    const changed = (
      await run(
        "UPDATE deposits SET status = 'rejected', note = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ? AND status IN ('awaiting','pending')",
        note.slice(0, 255) || null,
        now,
        actorId,
        depositId,
      )
    ).changes;
    if (!changed) return { ok: false as const, error: e.wallet.alreadyProcessed };
    const d = await q1<{ user_id: number; amount: number }>("SELECT user_id, amount FROM deposits WHERE id = ?", depositId);
    if (d) await queuePush(Number(d.user_id), "deposit_no", { amount: Number(d.amount) }, `deposit_no:${depositId}`, now);
    await audit(actorId, "deposit.reject", `deposit:${depositId}`, { note }, now, ip);
    return { ok: true as const };
  });
}

/** Bank-transfer deposits nobody confirmed in time. Gateway deposits close on the gateway's word (payments.ts). */
export async function expireDeposits(now = Date.now()) {
  return (await run("UPDATE deposits SET status = 'expired' WHERE status = 'awaiting' AND expires_at < ? AND method = 'bank'", now)).changes;
}

/** How long a closed bank deposit keeps its amount held on its account (match_slot), so a late transfer finds it alone. */
export const HOLD_MS = 30 * 60_000;

/**
 * Bank deposits closed HOLD_MS ago give their amount back to their account (migration 19's match_slot): else the
 * member site runs out of matching tails for a common amount on an account.
 */
export async function releaseHeldAmounts(now = Date.now()): Promise<number> {
  return (
    await run(
      "UPDATE deposits SET match_slot = NULL WHERE match_slot = 1 AND status NOT IN ('awaiting','pending') AND GREATEST(expires_at, COALESCE(reviewed_at, 0)) < ?",
      now - HOLD_MS,
    )
  ).changes;
}

export interface WithdrawalRow {
  id: number;
  user_id: number;
  amount: number;
  /** the website account staff paid it from (bank_accounts.id) */
  paid_from_id: number | null;
  bank_code: string;
  bank_account: string;
  bank_name: string;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  created_at: number;
  reviewed_at: number | null;
  reviewed_by: number | null;
  /** migration 18: how it was paid, and the trail (see services/payouts.ts) */
  payout_method?: "manual" | "gateway" | null;
  payout_gateway_id?: number | null;
  payout_ref?: string | null;
  payout_txn_id?: string | null;
  payout_status?: string | null;
  payout_by?: number | null;
  payout_at?: number | null;
  payout_paid?: number | null;
  payout_fee?: number | null;
  /** for payments by hand: the bank's reference number, and the slip staff attached while one was asked for (older rows) */
  slip?: string | null;
  transfer_ref?: string | null;
  reviewed_ip?: string | null;
  /** migration 27: its number (none on a row the code from before made, until it is numbered) */
  ref?: string | null;
}

/**
 * Mark a withdrawal as paid. When the website has withdraw accounts, staff must say which one the
 * money left from, and its recorded balance goes down by the amount.
 */
export async function approveWithdrawal(
  id: number,
  actorId: number,
  now = Date.now(),
  ip: string | null = null,
  paidFromId: number | null = null,
  proof: { transferRef: string } = { transferRef: "" },
): Promise<{ ok: true; ref: string } | Fail> {
  const e = await errorsT();
  const accounts = await payoutAccounts();
  if (accounts.length > 0 && paidFromId === null) return { ok: false, error: e.admin.payFromRequired };
  if (paidFromId !== null && !accounts.some((a) => a.id === paidFromId)) return { ok: false, error: e.admin.payFromInvalid };
  // Paying by hand leaves a trail staff cannot edit later: the bank's reference number.
  const transferRef = proof.transferRef.trim().replace(/\s+/g, " ");
  if (transferRef.length < 4 || transferRef.length > 64) return { ok: false, error: e.admin.withdrawRefRequired };
  return tx(async () => {
    const w = await q1<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = ? FOR UPDATE", id);
    if (!w || w.status !== "pending") return { ok: false as const, error: e.wallet.alreadyProcessed };
    // While a gateway payout is out, the money may still move: paying by hand now could pay twice.
    if (!canPayByHand({ status: w.status, payout_status: w.payout_status ?? null, payout_at: w.payout_at ?? null }, now)) return { ok: false as const, error: e.admin.payoutInFlight };
    const owed = leftToPay({ amount: w.amount, payout_status: w.payout_status ?? null, payout_paid: w.payout_paid ?? null });
    const ref = w.ref || ((await numberRequest("WD", id)) ?? legacyRef("WD", id));
    await run(
      `UPDATE withdrawals SET status = 'approved', reviewed_at = ?, reviewed_by = ?, paid_from_id = ?, payout_method = 'manual',
         transfer_ref = ?, reviewed_ip = ? WHERE id = ?`,
      now,
      actorId,
      paidFromId,
      transferRef,
      ip?.slice(0, 45) ?? null,
      id,
    );
    if (paidFromId !== null) await bankMove(paidFromId, -owed, "withdrawal", ref, null, actorId, now);
    await queuePush(Number(w.user_id), "withdraw_ok", { amount: Number(w.amount) }, `withdraw_ok:${id}`, now);
    await audit(actorId, "withdraw.approve", `withdrawal:${id}`, { amount: w.amount, paidByHand: owed, paidFrom: paidFromId, transferRef }, now, ip);
    return { ok: true as const, ref };
  });
}

export async function rejectWithdrawal(id: number, actorId: number, note: string, now = Date.now(), ip: string | null = null): Promise<{ ok: true; ref: string } | Fail> {
  const e = await errorsT();
  return tx(async () => {
    const w = await q1<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = ? FOR UPDATE", id);
    if (!w || w.status !== "pending") return { ok: false as const, error: e.wallet.alreadyProcessed };
    // A payout still out, or part already delivered: refunding would pay the member twice.
    if (!canRefund({ status: w.status, payout_status: w.payout_status ?? null, payout_at: w.payout_at ?? null }, now)) {
      return { ok: false as const, error: w.payout_status === "partial_success" ? e.admin.payoutPartial : e.admin.payoutInFlight };
    }
    const ref = w.ref || ((await numberRequest("WD", id)) ?? legacyRef("WD", id));
    await run(
      "UPDATE withdrawals SET status = 'rejected', note = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?",
      note.slice(0, 255) || null,
      now,
      actorId,
      id,
    );
    await move(w.user_id, "balance", w.amount, "withdraw_refund", {
      ref,
      note: note ? `คืนเงินถอน: ${note}` : "คืนเงินถอน",
      now,
      actorId,
    });
    await queuePush(Number(w.user_id), "withdraw_no", { amount: Number(w.amount) }, `withdraw_no:${id}`, now);
    await audit(actorId, "withdraw.reject", `withdrawal:${id}`, { note }, now, ip);
    return { ok: true as const, ref };
  });
}

/**
 * Deposits not finished, as the menu counts them and the deposits list shows them: deposits waiting to be
 * checked, and money in from LINE that no deposit took yet (to match or to close). Credited, refused and
 * expired ones are finished; a QR deposit the member has not paid yet (awaiting) gives staff nothing to do.
 * Simulated members are left out, as the lists leave them out.
 */
export async function depositsWaiting(): Promise<number> {
  const [d, n] = await Promise.all([
    q1<{ n: number }>("SELECT COUNT(*) AS n FROM deposits d JOIN users u ON u.id = d.user_id WHERE d.status = 'pending' AND u.is_simulated = 0"),
    // (none before the table of money in from LINE exists)
    tolerateMissingTable(
      () => q1<{ n: number }>("SELECT COUNT(*) AS n FROM bank_notices WHERE status = 'review' AND deposit_id IS NULL AND kind = 'incoming'"),
      null,
    ),
  ]);
  return Number(d?.n ?? 0) + Number(n?.n ?? 0);
}

/**
 * Withdrawals not paid: all that are pending, one out at a payment gateway included (it is approved only
 * once the gateway paid it, and goes back to pending when the payout fails). Simulated members left out.
 */
export async function withdrawalsWaiting(): Promise<number> {
  const r = await q1<{ n: number }>("SELECT COUNT(*) AS n FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.status = 'pending' AND u.is_simulated = 0");
  return Number(r?.n ?? 0);
}

/** What waits for finance staff: the menu's counts, the 15-second check's, the lists' tabs'. */
/** Deposits still waiting for the member's money (a QR not paid yet, a transfer not made), until they run out of time. */
export async function depositsAwaiting(now = Date.now()): Promise<number> {
  const r = await q1<{ n: number }>(
    "SELECT COUNT(*) AS n FROM deposits d JOIN users u ON u.id = d.user_id WHERE d.status = 'awaiting' AND d.expires_at > ? AND u.is_simulated = 0",
    now,
  );
  return Number(r?.n ?? 0);
}

/**
 * The menu's counts: deposits still open (waiting for the member's money, and to check) and withdrawals waiting to
 * be paid. Finished, refused and expired ones are never counted.
 */
export async function pendingCounts(now = Date.now()): Promise<{ deposits: number; withdrawals: number }> {
  const [toCheck, awaiting, withdrawals] = await Promise.all([depositsWaiting(), depositsAwaiting(now), withdrawalsWaiting()]);
  return { deposits: toCheck + awaiting, withdrawals };
}

export async function depositsForUser(userId: number, limit = 20) {
  return (await q<DepositRow>("SELECT * FROM deposits WHERE user_id = ? ORDER BY created_at DESC LIMIT ?", userId, limit)).map(toDeposit);
}
