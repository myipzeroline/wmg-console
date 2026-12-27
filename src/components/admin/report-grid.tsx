import { cellText, cellTone, isNumeric, showsTopTotals } from "@/components/admin/report-cells";
import { Table, Td, Th } from "@/components/admin/ui";
import type { Tone } from "@/domain/report-figures";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/cn";
import type { ReportCell, ReportColumn, RowTone } from "@/server/data/reports";

const INK: Record<Exclude<Tone, null>, string> = { good: "text-success", bad: "text-danger" };

/** A number cell's classes: right-aligned figures, coloured by the shared rule. */
const numberCell = (c: ReportColumn, tone: Tone) =>
  cn(isNumeric(c.kind) && "tnum whitespace-nowrap", (c.kind === "date" || c.kind === "datetime") && "whitespace-nowrap", tone && INK[tone]);

/** The period's totals under their columns, the word "total" in the first column without one. */
function TotalsRow({ columns, totals, label, lang, className }: { columns: ReportColumn[]; totals: Record<string, number>; label: string; lang: Locale; className: string }) {
  const labelAt = columns.findIndex((c) => !(c.key in totals));
  return (
    <tr className={className}>
      {columns.map((c, i) => (
        <Td key={c.key} align={isNumeric(c.kind) ? "right" : "left"} className={numberCell(c, c.key in totals ? cellTone(totals[c.key], c.kind, c.signed) : null)}>
          {c.key in totals ? cellText(totals[c.key], c.kind, lang, c.signed) : i === labelAt ? label : ""}
        </Td>
      ))}
    </tr>
  );
}

/**
 * A report's table as the report page shows it (its main table and each further one): the heading, the totals again
 * under it when the table is long, the rows in their tones, and the totals at the foot.
 */
export function ReportGrid({
  columns,
  rows,
  rowTones,
  totals,
  cut,
  lang,
  totalLabel,
  emptyText,
}: {
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  rowTones?: (RowTone | null)[];
  /** the totalled columns over the whole period ({} for none) */
  totals: Record<string, number>;
  /** more rows were found than the table holds */
  cut: boolean;
  lang: Locale;
  totalLabel: string;
  emptyText: string;
}) {
  const shown = rows.length;
  const hasTotals = Object.keys(totals).length > 0 && shown > 0;
  return (
    <Table minWidth={Math.max(640, columns.length * 110)}>
      <thead>
        <tr>
          {columns.map((c) => (
            <Th key={c.key} align={isNumeric(c.kind) ? "right" : "left"}>
              {c.label}
            </Th>
          ))}
        </tr>
        {/* A long table repeats its totals here, so they are seen without scrolling to its end. */}
        {hasTotals && showsTopTotals(shown) && (
          <TotalsRow columns={columns} totals={totals} label={totalLabel} lang={lang} className="border-b-2 border-line-strong bg-panel font-semibold" />
        )}
      </thead>
      <tbody className="divide-y divide-line">
        {shown === 0 && (
          <tr>
            <td colSpan={columns.length} className="px-3 py-8 text-center text-ink-3">
              {emptyText}
            </td>
          </tr>
        )}
        {rows.map((row, i) => (
          <tr key={i} className={rowTones?.[i] === "out" ? "row-out" : undefined}>
            {columns.map((c) => (
              <Td key={c.key} align={isNumeric(c.kind) ? "right" : "left"} className={numberCell(c, cellTone(row[c.key], c.kind, c.signed))}>
                {cellText(row[c.key], c.kind, lang, c.signed)}
              </Td>
            ))}
          </tr>
        ))}
      </tbody>
      {hasTotals && (shown > 1 || cut) && (
        <tfoot className="border-t-2 border-line-strong bg-panel font-semibold">
          <TotalsRow columns={columns} totals={totals} label={totalLabel} lang={lang} className="" />
        </tfoot>
      )}
    </Table>
  );
}
