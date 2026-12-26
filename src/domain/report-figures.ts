import { formatNumber } from "@/i18n/format";
import { formatCredits } from "@/lib/credits";
import { money } from "./confirm";

/**
 * A report's headline figures: the tiles above its table and the lines of its CSV's summary, with the colour
 * rule every report shares. The website's own result (profit, loss, net cash) is `signed`: green above zero,
 * red below, its "+" shown. Anything else is red only when it is below zero.
 */

export type FigureKind = "baht" | "int" | "credits" | "pct";

export interface ReportFigure {
  key: string;
  label: string;
  /** stored units (baht, credits), a count (int), a fraction (pct); null when it can't be worked out (nothing to average) */
  value: number | null;
  kind: FigureKind;
  /** the website's profit or loss, or its net cash */
  signed?: boolean;
  /** the line under the value, in the viewer's language ("58 รายการ") */
  sub?: string;
  /** the section the figure is shown in, under this heading (figures of one group come one after another) */
  group?: string;
}

export type Tone = "good" | "bad" | null;

/** How a value reads: "bad" (red) below zero; "good" (green) above zero when it is the website's result. */
export function toneOf(value: number | null | undefined, signed = false): Tone {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return null;
  return value < 0 ? "bad" : signed ? "good" : null;
}

/** A figure's value as a tile shows it: "$125.00", "500" credits, "1,234", "12.5%"; "+" on the website's results; "-" when unknown. */
export function figureText(value: number | null, kind: FigureKind, signed = false): string {
  if (value === null || !Number.isFinite(value)) return "-";
  const plus = signed && value > 0 ? "+" : "";
  switch (kind) {
    case "baht":
      return money(value, signed);
    case "credits":
      return formatCredits(value, { sign: signed });
    case "pct":
      return `${plus}${(value * 100).toFixed(1)}%`;
    default:
      return `${plus}${formatNumber(value)}`;
  }
}
