/**
 * A deposit promotion's money, worked out the one way the approval pays it: the bonus, the turnover it asks, and the
 * withdrawal cap it brings (credit-guard withdrawCap). Plus the rules for a deposit staff credit by hand with one
 * (the member page's "ฝาก (พร้อมโปร)"). Stored units throughout: hundredths of a credit. Pure.
 */
import { isWholeCents } from "@/lib/credits";
import { depositOverMost, withdrawCap } from "./credit-guard";

/** The bonus a promotion pays on a deposit: its percent of the deposit, rounded down, up to its most (0: no most). */
export function promoBonus(amount: number, p: { bonusPercent: number; maxBonus: number }): number {
  if (!(p.bonusPercent > 0) || !(amount > 0)) return 0;
  const bonus = Math.floor((amount * p.bonusPercent) / 100);
  return p.maxBonus > 0 ? Math.min(bonus, p.maxBonus) : bonus;
}

/**
 * The withdrawal cap a promotion's bonus brings (stored units; null for none): the deposit times its multiple, its
 * fixed most, or the tighter of the two when both are set; never below the deposit credited (`credited`: a bank
 * transfer's tail over what the member asked is their own money, never cut).
 */
export function promoCap(amount: number, p: { withdrawCapX: number; withdrawCapMax: number }, credited = amount): number | null {
  const byMultiple = withdrawCap(amount, p.withdrawCapX);
  const fixed = Number.isSafeInteger(p.withdrawCapMax) && p.withdrawCapMax > 0 ? p.withdrawCapMax : null;
  const tighter = byMultiple === null ? fixed : fixed === null ? byMultiple : Math.min(byMultiple, fixed);
  return tighter === null ? null : Math.max(tighter, credited);
}

/** How a deposit credited without its promotion's bonus is noted (staff read it on the deposits list): why. */
export const NO_BONUS_PREFIX = "ไม่ได้โบนัส: ";
export const noBonusNote = (why: string) => `${NO_BONUS_PREFIX}${why}`.slice(0, 255);
export const isNoBonusNote = (note: string | null | undefined): boolean => typeof note === "string" && note.startsWith(NO_BONUS_PREFIX);

/** How long after a deposit is credited staff may still give it a promotion it didn't get (ให้โปรย้อนหลัง). */
export const LATE_BONUS_DAYS = 7;

/**
 * What has happened to money since it came in (a deposit's or a staff top-up's), as the books show it: `played`, a
 * game took a stake since (AMB play writes game_txns, never a money record); `later`, any money record on the main
 * wallet after it; the main balance now against `balanceAfter`, the balance its own record left.
 */
export type MoneySince = { played: boolean; later: boolean; balanceNow: number; balanceAfter: number };

/**
 * Whether money is still untouched since it came in, as a promotion given late asks (the user's rule: the deposit must
 * still be there as it came, no play before the correction, else the customer forfeits it and takes a promotion with
 * the next deposit): "played", a game was played since; "changed", the balance moved since (a withdrawal, a move into
 * Pussy888 / 918Kiss, more credit, or a game settling without a record); null: untouched.
 */
export function moneyTouched(m: MoneySince): "played" | "changed" | null {
  if (m.played) return "played";
  return m.later || m.balanceNow !== m.balanceAfter ? "changed" : null;
}

/**
 * Why a deposit can't be given a promotion late, or null: it must be the member's, credited, with no bonus and no
 * promotion claimed on it, within LATE_BONUS_DAYS of being credited, in the balance (not still held credit, which
 * the member tops up once free), and its money untouched since (`touched`, moneyTouched: nothing played or moved).
 */
export function lateBonusProblem(
  d: { mine: boolean; status: string; bonus: number; claimed: boolean; held: boolean; creditedAt: number | null },
  o: { now: number; touched: "played" | "changed" | null },
): "gone" | "old" | "held" | "played" | "changed" | null {
  if (!d.mine || d.status !== "approved" || d.bonus > 0 || d.claimed || d.creditedAt === null) return "gone";
  if (o.now - d.creditedAt > LATE_BONUS_DAYS * 86_400_000) return "old";
  if (d.held) return "held";
  return o.touched;
}

/** Why a promotion's rules can't all be met, or null: a first deposit can't come after days away, nor end a streak. */
export function promoComboProblem(p: { firstDepositOnly: boolean; awayDays: number; streakDays: number }): "firstAway" | "firstStreak" | null {
  if (!p.firstDepositOnly) return null;
  if (p.awayDays > 0) return "firstAway";
  return p.streakDays > 0 ? "firstStreak" : null;
}

/** Why staff can't credit a deposit with this promotion for this member, or null: a first-deposit one once they deposited. */
export const promoUnavailable = (p: { firstDepositOnly: boolean }, o: { deposited: boolean }): "firstOnly" | null =>
  p.firstDepositOnly && o.deposited ? "firstOnly" : null;

/** Whether a promotion's fixed withdrawal most is below its minimum deposit: no deposit could take it (credit-guard depositOverMost). */
export function capMaxBelowMin(p: { withdrawCapMax: number; minDeposit: number }): boolean {
  return p.withdrawCapMax > 0 && p.withdrawCapMax < p.minDeposit;
}

/** Whether a promotion's most deposit is below its minimum: no deposit could take it. */
export function maxDepositBelowMin(p: { maxDeposit: number; minDeposit: number }): boolean {
  return p.maxDeposit > 0 && p.maxDeposit < p.minDeposit;
}

/**
 * Why a deposit doesn't fit what a promotion takes, or null. `asked`: what the member asked to deposit (payments/rules
 * askedAmount). "exact": its minimum and most deposit are the same (a "ฝาก $2 รับ $3"), so that amount only; "min":
 * under its minimum; "max": over its most deposit (migration 45; 0: none); "most": over its fixed withdrawal most,
 * which would cut the member's own money (credit-guard depositOverMost; pass 0 while the guard keeps no caps). With a
 * most deposit and a fixed withdrawal most, the lower one says why. Stored units.
 */
export function promoAmountProblem(asked: number, p: { minDeposit: number; maxDeposit: number; withdrawCapMax: number }): "exact" | "min" | "max" | "most" | null {
  const most = p.maxDeposit > 0 ? p.maxDeposit : 0;
  if (most > 0 && most === p.minDeposit) return asked === most ? null : "exact";
  if (asked < p.minDeposit) return "min";
  const overMax = most > 0 && asked > most;
  const overCap = depositOverMost(asked, p.withdrawCapMax);
  if (overCap && (!overMax || p.withdrawCapMax < most)) return "most";
  return overMax ? "max" : null;
}

/**
 * What a deposit with this promotion comes to (null: none): the bonus, the turnover on deposit + bonus, and the
 * withdrawal cap (promoCap; null for none). `asked`: what the member asked to deposit, where a QR shaved a few cents
 * off (payments/rules askedAmount): the bonus and cap are on it, as the approval pays them.
 */
export function depositPreview(
  amount: number,
  p: { bonusPercent: number; maxBonus: number; turnoverX: number; withdrawCapX: number; withdrawCapMax: number } | null,
  asked = amount,
): { bonus: number; turnover: number; cap: number | null } {
  if (!p) return { bonus: 0, turnover: 0, cap: null };
  const bonus = promoBonus(asked, p);
  return { bonus, turnover: (amount + bonus) * Math.max(0, p.turnoverX), cap: promoCap(asked, p, amount) };
}

export type StaffDepositProblem = "amount" | "range" | "account" | "note";

/** Why this amount can't be a deposit, or null: a positive amount in whole cents (at the site's rate) within the limits. */
export function depositAmountProblem(units: number, limits: { min: number; max: number }): "amount" | "range" | null {
  if (!Number.isSafeInteger(units) || units <= 0 || !isWholeCents(units)) return "amount";
  return units < limits.min || units > limits.max ? "range" : null;
}

/**
 * Why a deposit staff credit by hand can't be saved, or null: a positive amount in whole cents (lib/credits, at the
 * site's rate), within the site's deposit limits; where the money came in: for the member's own QR deposit
 * (`qrLinked`, its account stays), through the payment gateway (`viaGateway`, no site account), or one of the site's
 * active deposit accounts (chosen when there are any; never an account outside them); a reason of 3 or more
 * characters (the bank's reference, say).
 */
export function staffDepositProblem(
  v: { units: number; accountId: number | null; viaGateway: boolean; qrLinked: boolean; note: string },
  limits: { min: number; max: number; accounts: readonly number[] },
): StaffDepositProblem | null {
  const amount = depositAmountProblem(v.units, limits);
  if (amount) return amount;
  const chosen = v.accountId !== null;
  if (chosen && !limits.accounts.includes(v.accountId!)) return "account";
  if (v.qrLinked || v.viaGateway ? chosen : limits.accounts.length > 0 && !chosen) return "account";
  if (v.note.trim().length < 3) return "note";
  return null;
}
