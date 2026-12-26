/** The member page's add/deduct box: staff pick the direction and type a plain amount, credit in credits. */

import { unitsOfCreditText } from "@/lib/credits";

export type AdjustKind = "credit" | "points";
export type AdjustDirection = "add" | "deduct";

/** What may stay in the amount field: digits, and a decimal point for credit. Never a sign. */
export function cleanAdjustInput(kind: AdjustKind, text: string): string {
  return text.replace(kind === "credit" ? /[^\d.]/g : /\D/g, "");
}

/**
 * The signed amount to send, or null when it cannot be saved: credit typed in credits (two decimals at most) as
 * stored units, hundredths of a credit (500 credits → 50000); points as points.
 */
export function signedAdjust(kind: AdjustKind, direction: AdjustDirection, text: string): number | null {
  const n = kind === "credit" ? unitsOfCreditText(text) : /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : null;
  if (n === null) return null;
  return direction === "add" ? n : -n;
}
