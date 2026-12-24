import { formatBaht } from "@/core/rules/money";
import { unitsOfDollars } from "@/lib/credits";

/** Helpers for the back-office confirmation step: show exactly what will be saved. */

/** Dollars typed in a form → stored units, converted like the server does (lib/credits unitsOfDollars); null when not a number. */
export function toSatang(input: string | number): number | null {
  const text = String(input).replace(/,/g, "").trim();
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? unitsOfDollars(n) : null;
}

export interface ChangeRow<T = unknown> {
  label: string;
  before: T;
  after: T;
}

/** Only the rows whose value changed, in order. */
export function changedRows<T>(rows: ChangeRow<T>[]): ChangeRow<T>[] {
  return rows.filter((r) => JSON.stringify(r.before) !== JSON.stringify(r.after));
}

/** "$500.00", or with `sign` "+$500.00" / "-$500.00": how amounts read in a confirmation. */
export function money(satang: number, sign = false): string {
  const prefix = satang < 0 ? "-" : sign && satang > 0 ? "+" : "";
  return `${prefix}$${formatBaht(Math.abs(satang))}`;
}
