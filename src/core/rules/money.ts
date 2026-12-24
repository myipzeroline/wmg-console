import { CREDITS_PER_DOLLAR } from "@/lib/credits";

const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * Stored units (hundredths of a credit, src/lib/credits.ts) as dollars, the back office's currency: "500.00".
 * Whole cents show two decimals; a game bet of a fraction of a cent (AMB plays credits to two decimals) shows a
 * third. (Named for the baht it once showed; every caller passes stored units.)
 */
export function formatBaht(
  satang: number,
  { decimals = "always", sign = false }: { decimals?: "always" | "auto" | "never"; sign?: boolean } = {},
): string {
  const mills = Math.round((Math.abs(Math.trunc(satang)) * 10) / CREDITS_PER_DOLLAR);
  const dollars = Math.floor(mills / 1000);
  const rest = mills % 1000;
  let out = group(dollars);
  if (decimals !== "never" && (decimals === "always" || rest !== 0)) {
    out += rest % 10 === 0 ? "." + String(rest / 10).padStart(2, "0") : "." + String(rest).padStart(3, "0");
  }
  const prefix = satang < 0 ? "-" : sign && satang > 0 ? "+" : "";
  return prefix + out;
}

/** Drops trailing zeros after the decimal point only: "250" stays "250". */
const trim = (n: number, digits: number) => n.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

/** Whole dollars for axes and dense figures: "9,999", "12.9K", "1.25M". */
export function formatCompactBaht(satang: number): string {
  const whole = Math.trunc(satang / 100 / CREDITS_PER_DOLLAR);
  const abs = Math.abs(whole);
  const sign = whole < 0 ? "-" : "";
  if (abs < 10_000) return sign + group(abs);
  const k = abs / 1_000;
  if (Number(k.toFixed(1)) < 1_000) return `${sign}${trim(k, 1)}K`;
  const m = abs / 1_000_000;
  return `${sign}${trim(m, m >= 100 ? 0 : 2)}M`;
}
