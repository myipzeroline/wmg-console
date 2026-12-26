import { KpiStrip, type Kpi } from "@/components/admin/kpi-strip";
import { figureText, toneOf, type ReportFigure } from "@/domain/report-figures";
import { cn } from "@/lib/cn";

/** A tone as the strip colours it. */
export const KPI_TONE = { good: "success", bad: "danger" } as const;

/**
 * A report's headline figures above its table: one strip, or in sections under their group's heading. Each value as
 * staff read it, red when below zero, and the website's results (`signed`) green or red on a tile washed in that
 * colour. Nothing when there are none.
 */
export function ReportFigures({ figures, className }: { figures: readonly ReportFigure[]; className?: string }) {
  if (figures.length === 0) return null;
  if (!figures.some((f) => f.group)) return <KpiStrip items={kpis(figures)} className={className} />;
  // In sections, each under its heading: a group of three or more across the page, smaller ones two side by side.
  const groups: { title: string; figures: ReportFigure[] }[] = [];
  for (const f of figures) {
    const last = groups.at(-1);
    if (last && last.title === (f.group ?? "")) last.figures.push(f);
    else groups.push({ title: f.group ?? "", figures: [f] });
  }
  return (
    <div className={cn("grid gap-4 lg:grid-cols-2", className)}>
      {groups.map((g, i) => (
        <section key={i} className={cn(g.figures.length > 2 && "lg:col-span-2")}>
          {g.title && <h2 className="mb-2 text-sm font-semibold text-ink-2">{g.title}</h2>}
          <KpiStrip items={kpis(g.figures)} />
        </section>
      ))}
    </div>
  );
}

/** Figures as the strip's tiles. */
function kpis(figures: readonly ReportFigure[]): Kpi[] {
  return figures.map((f) => {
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
}
