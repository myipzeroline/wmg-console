/**
 * A deposit promotion's money, worked out the one way the approval pays it: the bonus, the turnover it asks, and the
 * withdrawal cap it brings (credit-guard withdrawCap). Plus the rules for a deposit staff credit by hand with one
 * (the member page's "ฝาก (พร้อมโปร)"). Stored units throughout: hundredths of a credit. Pure.
 */
import { isWholeCents } from "@/lib/credits";
import { withdrawCap } from "./credit-guard";

/** The bonus a promotion pays on a deposit: its percent of the deposit, rounded down, up to its most (0: no most). */
export function promoBonus(amount: number, p: { bonusPercent: number; maxBonus: number }): number {
  if (!(p.bonusPercent > 0) || !(amount > 0)) return 0;
  const bonus = Math.floor((amount * p.bonusPercent) / 100);
  return p.maxBonus > 0 ? Math.min(bonus, p.maxBonus) : bonus;
}

/**
 * What a deposit with this promotion comes to (null: none): the bonus, the turnover on deposit + bonus, and the
 * withdrawal cap on the deposit (null for none).
 */
export function depositPreview(
  amount: number,
  p: { bonusPercent: number; maxBonus: number; turnoverX: number; withdrawCapX: number } | null,
): { bonus: number; turnover: number; cap: number | null } {
  if (!p) return { bonus: 0, turnover: 0, cap: null };
  const bonus = promoBonus(amount, p);
  return { bonus, turnover: (amount + bonus) * Math.max(0, p.turnoverX), cap: withdrawCap(amount, p.withdrawCapX) };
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
