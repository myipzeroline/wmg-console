import { KpiStrip, type Kpi } from "@/components/admin/kpi-strip";
import { figureText, toneOf, type ReportFigure } from "@/domain/report-figures";

/** A tone as the strip colours it. */
export const KPI_TONE = { good: "success", bad: "danger" } as const;

/**
 * A report's headline figures as one strip above its table: each value as staff read it, red when below zero,
 * and the website's results (`signed`) green or red on a tile washed in that colour. Nothing when there are none.
 */
export function ReportFigures({ figures, className }: { figures: readonly ReportFigure[]; className?: string }) {
  if (figures.length === 0) return null;
  const items: Kpi[] = figures.map((f) => {
    const tone = toneOf(f.value, f.signed);
    return {
      key: f.key,
      label: f.label,
      value: <span className="tnum whitespace-nowrap">{figureText(f.value, f.kind, f.signed)}</span>,
      sub: f.sub,
      tone: tone ? KPI_TONE[tone] : undefined,
      tint: Boolean(f.signed && tone),
    };
  });
  return <KpiStrip items={items} className={className} />;
}
