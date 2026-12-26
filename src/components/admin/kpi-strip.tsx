import type { ReactNode } from "react";
import type { VizColor } from "@/components/admin/charts";
import { cn } from "@/lib/cn";

/**
 * One headline figure: a label (with the swatch of the chart series it stands for), the value, and a line under it.
 * `tone` colours the value; `tint` also washes the tile in that tone (the website's profit or loss, in reports).
 */
export type Kpi = {
  key: string;
  label: string;
  swatch?: VizColor;
  value: ReactNode;
  sub?: ReactNode;
  delta?: ReactNode;
  tone?: "danger" | "brand" | "success";
  tint?: boolean;
};

const SWATCH: Record<VizColor, string> = { "viz-1": "bg-viz-1", "viz-2": "bg-viz-2", "viz-3": "bg-viz-3", "viz-4": "bg-viz-4" };
const INK = { danger: "text-danger", brand: "text-brand", success: "text-success" } as const;
const WASH = { danger: "bg-danger-soft", brand: "bg-brand-soft", success: "bg-success-soft" } as const;

/**
 * A row of stat tiles joined into one strip (hairline dividers that hold in any wrap). Values keep
 * proportional figures: equal-width digits look loose at this size.
 */
export function KpiStrip({ items, className }: { items: Kpi[]; className?: string }) {
  return (
    // Flex, not grid: the last row's tiles grow to fill it, so no empty cell shows the divider colour.
    <dl className={cn("flex flex-wrap gap-px overflow-hidden rounded-card border border-line bg-line shadow-card", className)}>
      {items.map((k) => (
        <div
          key={k.key}
          className={cn(
            "flex min-w-0 grow basis-[calc(50%-1px)] flex-col gap-1 p-4 md:basis-[calc(33.333%-1px)] xl:basis-0 xl:p-5",
            k.tint && k.tone ? WASH[k.tone] : "bg-surface",
          )}
        >
          <dt className="flex items-center gap-1.5 text-sm text-ink-2">
            {k.swatch && <span className={cn("size-2.5 shrink-0 rounded-[3px]", SWATCH[k.swatch])} aria-hidden="true" />}
            {k.label}
          </dt>
          <dd
            className={cn(
              "text-xl leading-tight font-semibold tracking-tight [font-variant-numeric:normal] sm:text-2xl xl:text-[1.75rem] [&_.tnum]:[font-variant-numeric:normal]",
              k.tone ? INK[k.tone] : "text-ink",
            )}
          >
            {k.value}
          </dd>
          {k.delta && <dd className="empty:hidden">{k.delta}</dd>}
          {k.sub && <dd className="text-xs text-ink-3">{k.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}
