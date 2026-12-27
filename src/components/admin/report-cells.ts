import { formatBaht } from "@/core/rules/money";
import { toneOf, type Tone } from "@/domain/report-figures";
import type { Locale } from "@/i18n/config";
import { fmt, formatDate, formatNumber, formatStamp } from "@/i18n/format";
import { FILE_ROWS } from "@/domain/reports";
import { formatCredits } from "@/lib/credits";
import type { ColumnKind, ReportCell } from "@/server/data/reports";

/** A report table's cells as the page shows them (the CSV writes its own, server/csv.ts). */

export const isNumeric = (k: ColumnKind) => k === "int" || k === "baht" || k === "credits" || k === "pct";

/** A cell's text: money in dollars, credits, counts, shares; "+" on the website's results (`signed`); "-" when empty. */
export function cellText(value: ReportCell, kind: ColumnKind, lang: Locale, signed = false): string {
  if (value === null || value === undefined || value === "") return "-";
  const n = Number(value);
  const plus = signed && n > 0 ? "+" : "";
  switch (kind) {
    case "baht":
      return formatBaht(n, { decimals: "auto", sign: signed });
    case "credits":
      return formatCredits(n, { sign: signed });
    case "int":
      return plus + formatNumber(n);
    case "pct":
      return `${plus}${(n * 100).toFixed(1)}%`;
    case "date":
      return formatDate(n, lang);
    case "datetime":
      return formatStamp(n);
    default:
      return String(value);
  }
}

/** A number cell's colour by the shared rule (domain/report-figures.ts); text, dates and empty cells have none. */
export function cellTone(value: ReportCell, kind: ColumnKind, signed = false): Tone {
  if (!isNumeric(kind) || value === null || value === undefined || value === "") return null;
  return toneOf(Number(value), signed);
}

/** A table longer than this repeats its totals right under the header, so they are seen without scrolling. */
const TOP_TOTALS_AFTER = 15;
export const showsTopTotals = (rows: number) => rows > TOP_TOTALS_AFTER;

/**
 * A table's row line, the main one's and each further one's: how many rows, or how many are shown of all when the
 * table was cut (with why), and a word when one file can't hold them all.
 */
export function rowsLine(w: { rows: string; rowsOf: string; truncated: string; tooMany: string }, shown: number, all: number, cut: boolean): string {
  const count = cut ? fmt(w.rowsOf, { shown: formatNumber(shown), n: formatNumber(all) }) : fmt(w.rows, { n: formatNumber(shown) });
  return `${count}${cut ? w.truncated : ""}${all > FILE_ROWS ? fmt(w.tooMany, { max: formatNumber(FILE_ROWS) }) : ""}`;
}
