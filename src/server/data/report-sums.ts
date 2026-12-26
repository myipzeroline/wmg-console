import type { ReportCell, ReportColumn } from "./reports";

/** The totalled columns summed over the rows (a report whose rows are all there). */
export function columnTotals(columns: readonly ReportColumn[], rows: readonly Record<string, ReportCell>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of columns) if (c.total) out[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
  return out;
}
