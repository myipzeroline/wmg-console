/**
 * Members hold credits; the money that crosses a bank is US dollars. Every stored amount is hundredths of a
 * credit (columns and older code still say satang, from the Thai site this began as), so AMB SuperAPI's
 * two-decimal credits stay exact. NEXT_PUBLIC_CREDITS_PER_DOLLAR (default 10): $1 deposited is that many
 * credits, and that many credits withdraw $1. The same in both apps and in the browser (it is public);
 * never change it once members hold credit.
 *
 * Shared verbatim between the back office and the member site (src/lib/credits.ts): change both together.
 */

/** The money members pay in and are paid out in. */
export const SITE_CURRENCY = "USD";

const configured = Number(process.env.NEXT_PUBLIC_CREDITS_PER_DOLLAR);
/** Credits per dollar, both ways. */
export const CREDITS_PER_DOLLAR = Number.isInteger(configured) && configured >= 1 && configured <= 1000 ? configured : 10;

/** Stored units (hundredths of a credit) in one cent. */
export const UNITS_PER_CENT = CREDITS_PER_DOLLAR;

/** Whole cents → stored units. */
export const unitsOfCents = (cents: number) => Math.round(cents) * UNITS_PER_CENT;
/** Dollars → stored units, rounded to the cent. */
export const unitsOfDollars = (dollars: number) => unitsOfCents(Math.round(dollars * 100));
/** Stored units → whole cents, rounded down: never more than is held. */
export const centsOfUnits = (units: number) => Math.floor(units / UNITS_PER_CENT);
/** Stored units → dollars. */
export const dollarsOfUnits = (units: number) => units / 100 / CREDITS_PER_DOLLAR;
/** Stored units → credits. */
export const creditsOfUnits = (units: number) => units / 100;
/** Whether stored units come to a whole number of cents (what a bank transfer can carry). */
export const isWholeCents = (units: number) => Number.isInteger(units) && units % UNITS_PER_CENT === 0;

/** "12.5" or "12.50" → 1250 cents; null unless a positive amount with at most two decimals. */
export function centsOfDollarText(text: string): number | null {
  const t = text.replace(/[\s,$]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/**
 * "500", "1,000.5" or "0.05" credits → stored units (50000, 100050, 5); null unless a positive amount with at most
 * two decimals. Read from the digits, never by multiplying a float ("1.15" is 115, not 114.99…).
 */
export function unitsOfCreditText(text: string): number | null {
  const t = text.replace(/[\s,]/g, "");
  if (!/^(\d{1,9}(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  const [whole, part = ""] = t.split(".");
  const units = Number(whole || "0") * 100 + Number(part.padEnd(2, "0"));
  return units > 0 ? units : null;
}

/**
 * Withdrawals go out in whole steps of 10 cents ($0.10: one credit at 10 credits a dollar), as staff pay them: what is
 * under a step stays in the member's wallet, so what is taken is what is paid.
 */
export const WITHDRAW_STEP = 10 * UNITS_PER_CENT;

/** The most of `units` a withdrawal can take: down to a whole step ($0.10). */
export const withdrawableUnits = (units: number) => Math.max(0, Math.floor(units / WITHDRAW_STEP) * WITHDRAW_STEP);

/**
 * The least a withdrawal can be, and what "at least" says to members: the minimum set, up to a whole step, and never
 * under one step (a minimum of 0 or of $6.05 reads true: one credit, $6.10).
 */
export const withdrawLeast = (min: number) => Math.ceil(Math.max(min, WITHDRAW_STEP) / WITHDRAW_STEP) * WITHDRAW_STEP;

/** What a withdrawal of everything comes to (withdrawAll). */
export type WithdrawAll = { ok: true; units: number; capped: "max" | "day" | null } | { ok: false; short: "balance" | "day" };

/**
 * A withdrawal of everything, as members make them: all of the balance in whole steps of $0.10 (WITHDRAW_STEP; what
 * is under a step stays), at most `max` per withdrawal and what is `left` of a daily limit (null: none), both in whole
 * steps too; `capped` names the one that held it back. Short when that is less than `min` (and than a step): because
 * of the balance, or of the day's limit.
 */
export function withdrawAll(balance: number, { min, max, left = null }: { min: number; max: number; left?: number | null }): WithdrawAll {
  const least = withdrawLeast(min);
  const all = withdrawableUnits(balance);
  if (all < least) return { ok: false, short: "balance" };
  const each = withdrawableUnits(max);
  const today = left === null ? Infinity : withdrawableUnits(left);
  const units = Math.min(all, each, today);
  if (units < least) return { ok: false, short: today < each ? "day" : "balance" };
  return { ok: true, units, capped: units === all ? null : units === today ? "day" : "max" };
}

const grouped = (n: number, digits: number) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** "$1,234.50" (cents always shown); `sign` puts + before a gain. */
export function formatDollars(units: number, { sign = false }: { sign?: boolean } = {}): string {
  const cents = Math.round(Math.abs(units) / UNITS_PER_CENT);
  const prefix = units < 0 ? "-" : sign && units > 0 ? "+" : "";
  return `${prefix}$${grouped(cents / 100, 2)}`;
}

/** "1,234.5": credits with the decimals they have (at most two). */
export function formatCredits(units: number, { sign = false, decimals }: { sign?: boolean; decimals?: 0 | 2 } = {}): string {
  const abs = Math.abs(units) / 100;
  const prefix = units < 0 ? "-" : sign && units > 0 ? "+" : "";
  const text =
    decimals === 0
      ? grouped(Math.floor(abs), 0)
      : decimals === 2
        ? grouped(abs, 2)
        : abs.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return prefix + text;
}
