"use client";

import { Table2 } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { niceTicks, type VizColor } from "@/components/admin/charts";
import { formatBaht, formatCompactBaht } from "@/core/rules/money";
import { monotonePath, type FlowPoint } from "@/domain/flow";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { cn } from "@/lib/cn";

/*
 * Money in and out over time, against what usually happens: one area (the lead series) and one line,
 * each with its 7-day average dashed in the same hue. Built per the dataviz method: 2px lines, a 10%
 * wash under the lead series, hairline solid grid, one axis, legend with totals, a crosshair that
 * snaps to the nearest point and lists every series, keyboard steps, and a table view.
 */

export type FlowSeries = { key: "deposits" | "withdrawals"; label: string; color: VizColor; area?: boolean; total: number };

const STROKE: Record<VizColor, string> = {
  "viz-1": "var(--color-viz-1)",
  "viz-2": "var(--color-viz-2)",
  "viz-3": "var(--color-viz-3)",
  "viz-4": "var(--color-viz-4)",
};

const H = 280;
const PAD = { top: 12, right: 12, bottom: 28, left: 52 };
const money = (v: number) => `$${formatBaht(v, { decimals: "auto" })}`;

export function FlowChart({
  title,
  points,
  series,
  avgLabel,
  showAverages = true,
}: {
  title: string;
  points: FlowPoint[];
  series: FlowSeries[];
  /** "7-day average" in the viewer's language */
  avgLabel: string;
  showAverages?: boolean;
}) {
  const ch = useI18n().t.admin.shell.charts;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const tableId = useId();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [asTable]);

  const n = points.length;
  const averages = showAverages && points.some((p) => p.depositsAvg !== null || p.withdrawalsAvg !== null);
  const values = points.flatMap((p) => [p.deposits, p.withdrawals, ...(averages ? [p.depositsAvg ?? 0, p.withdrawalsAvg ?? 0] : [])]);
  const empty = values.every((v) => v === 0);
  const ticks = niceTicks(0, Math.max(0, ...values));
  const top = ticks[ticks.length - 1] || 1;
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const line = (pick: (p: FlowPoint) => number | null) => {
    const pts = points.flatMap((p, i) => {
      const v = pick(p);
      return v === null ? [] : [{ x: x(i), y: y(v) }];
    });
    return monotonePath(pts);
  };
  const avgOf = (key: FlowSeries["key"]) => (p: FlowPoint) => (key === "deposits" ? p.depositsAvg : p.withdrawalsAvg);
  const every = Math.max(1, Math.ceil(n / Math.max(4, Math.floor(plotW / 64))));

  const pick = (clientX: number) => {
    const el = box.current;
    if (!el || n === 0) return;
    const rx = clientX - el.getBoundingClientRect().left;
    setActive(Math.min(n - 1, Math.max(0, Math.round(((rx - PAD.left) / plotW) * (n - 1)))));
  };
  const onKey = (e: KeyboardEvent) => {
    if (n === 0) return;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
    if (e.key in step) {
      e.preventDefault();
      setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (step[e.key] > 0 ? -1 : n)) + step[e.key])));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(n - 1);
    } else if (e.key === "Escape") setActive(null);
  };

  const at = active !== null ? points[active] : null;
  const tipLeft = active !== null ? x(active) : 0;
  const tipSide = active !== null && tipLeft > width * 0.62 ? "left" : "right";

  return (
    <figure className="flex min-w-0 flex-col rounded-card border border-line bg-surface p-5 shadow-card">
      <figcaption className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="mr-auto font-semibold text-ink">{title}</span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-2">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              {s.area ? (
                <span className="size-2.5 rounded-[3px]" style={{ background: STROKE[s.color] }} aria-hidden="true" />
              ) : (
                <span className="h-0.5 w-3.5 rounded-full" style={{ background: STROKE[s.color] }} aria-hidden="true" />
              )}
              {s.label}
              <span className="font-semibold text-ink">{money(s.total)}</span>
            </span>
          ))}
          {averages && (
            <span className="inline-flex items-center gap-1.5">
              <svg width="18" height="4" aria-hidden="true">
                <line x1="0" y1="2" x2="18" y2="2" stroke="var(--color-ink-3)" strokeWidth="1.5" strokeDasharray="4 3" />
              </svg>
              {avgLabel}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setAsTable(!asTable)}
          aria-expanded={asTable}
          aria-controls={tableId}
          className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-xs font-semibold text-ink-2 hover:bg-panel hover:text-ink"
        >
          <Table2 className="size-4" aria-hidden="true" />
          {asTable ? ch.asChart : ch.asTable}
        </button>
      </figcaption>

      {asTable ? (
        <div id={tableId} className="max-h-[320px] overflow-auto rounded-control border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-panel text-xs text-ink-2">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {ch.bucket}
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
                {averages &&
                  series.map((s) => (
                    <th key={`${s.key}-avg`} scope="col" className="px-3 py-2 text-right font-medium">
                      {s.label} · {avgLabel}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {points.map((p) => (
                <tr key={p.startMs}>
                  <th scope="row" className="tnum px-3 py-1.5 text-left font-normal text-ink-2">
                    {p.label}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="tnum px-3 py-1.5 text-right">
                      {money(p[s.key])}
                    </td>
                  ))}
                  {averages &&
                    series.map((s) => {
                      const v = avgOf(s.key)(p);
                      return (
                        <td key={`${s.key}-avg`} className="tnum px-3 py-1.5 text-right text-ink-2">
                          {v === null ? "-" : money(Math.round(v))}
                        </td>
                      );
                    })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={box}
          role="group"
          tabIndex={0}
          aria-label={`${fmt(ch.plotLabel, { title, n })} ${series.map((s) => `${s.label} ${money(s.total)}`).join(", ")}`}
          onKeyDown={onKey}
          onPointerMove={(e: PointerEvent) => pick(e.clientX)}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          className="relative rounded-control outline-offset-4 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <svg width={width} height={H} className="block max-w-full overflow-visible" aria-hidden="true">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-viz-grid)" strokeWidth="1" />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tnum fill-ink-3 text-[11px]">
                  {formatCompactBaht(t)}
                </text>
              </g>
            ))}
            {/* every few labels, always the last one; a regular label too close to it gives way */}
            {points.map((p, i) =>
              i === n - 1 || (i % every === 0 && n - 1 - i >= every) ? (
                <text
                  key={p.startMs}
                  x={x(i)}
                  y={H - 8}
                  textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                  className="tnum fill-ink-3 text-[11px]"
                >
                  {p.label}
                </text>
              ) : null,
            )}
            {!empty &&
              series.map((s) =>
                s.area ? (
                  <path key={`${s.key}-area`} d={`${line((p) => p[s.key])}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={STROKE[s.color]} fillOpacity="0.1" />
                ) : null,
              )}
            {!empty &&
              averages &&
              series.map((s) => (
                <path
                  key={`${s.key}-avg`}
                  d={line(avgOf(s.key))}
                  fill="none"
                  stroke={STROKE[s.color]}
                  strokeOpacity="0.75"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
              ))}
            {!empty &&
              series.map((s) => (
                <path key={s.key} d={line((p) => p[s.key])} fill="none" stroke={STROKE[s.color]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              ))}
            {at && (
              <g>
                <line x1={tipLeft} x2={tipLeft} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--color-ink-3)" strokeWidth="1" />
                {series.map((s) => (
                  <circle key={s.key} cx={tipLeft} cy={y(at[s.key])} r="4.5" fill={STROKE[s.color]} stroke="var(--color-surface)" strokeWidth="2" />
                ))}
              </g>
            )}
          </svg>
          {empty && <p className="absolute inset-0 grid place-items-center text-sm text-ink-3">{ch.empty}</p>}
          {at && (
            <div
              role="status"
              className={cn(
                "pointer-events-none absolute top-2 z-10 min-w-44 rounded-control border border-line bg-surface px-3 py-2 text-xs shadow-card",
                tipSide === "right" ? "ml-3" : "-ml-3 -translate-x-full",
              )}
              style={{ left: tipLeft }}
            >
              <p className="tnum mb-1.5 font-semibold text-ink">{at.label}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center gap-2">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: STROKE[s.color] }} aria-hidden="true" />
                  <span className="tnum font-semibold text-ink">{money(at[s.key])}</span>
                  <span className="text-ink-3">{s.label}</span>
                </p>
              ))}
              {averages &&
                series.map((s) => {
                  const v = avgOf(s.key)(at);
                  return v === null ? null : (
                    <p key={`${s.key}-avg`} className="mt-0.5 flex items-center gap-2 text-ink-2">
                      <svg width="12" height="2" aria-hidden="true">
                        <line x1="0" y1="1" x2="12" y2="1" stroke={STROKE[s.color]} strokeWidth="1.5" strokeDasharray="3 2" />
                      </svg>
                      <span className="tnum">{money(Math.round(v))}</span>
                      <span className="text-ink-3">{avgLabel}</span>
                    </p>
                  );
                })}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
