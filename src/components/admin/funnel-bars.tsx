"use client";

import { Table2 } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { shareOf, STAGES, type Funnel, type Stage } from "@/domain/campaigns";
import { useI18n } from "@/i18n/client";
import { fmt, formatNumber } from "@/i18n/format";
import { formatBaht } from "@/core/rules/money";
import { cn } from "@/lib/cn";

/*
 * A funnel per row (an advertising channel), each read against its own sign-ups: sign-up, bank account, first
 * deposit and repeat deposit drawn from one baseline, light to dark (an ordinal blue: --color-funnel-*), each
 * later stage over the one before with a 2px gap at its end. The first-deposit share and the sign-ups are
 * printed at the end of the row; every figure is in the tooltip and the table view.
 */
const STAGE_BG: Record<Stage, string> = { signups: "bg-funnel-1", bound: "bg-funnel-2", firstDeposit: "bg-funnel-3", repeat: "bg-funnel-4" };

export interface FunnelRow {
  key: string;
  label: string;
  /** a row shown for comparison (members who came without a link) */
  reference?: boolean;
  funnel: Funnel;
}

const percent = (part: number, whole: number) => {
  const s = shareOf(part, whole);
  return s === null ? "-" : `${Math.round(s * 100)}%`;
};
const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;

export function FunnelBars({ title, rows, emptyText }: { title: string; rows: FunnelRow[]; emptyText: string }) {
  const { t } = useI18n();
  const ch = t.admin.shell.charts;
  const c = t.admin.content.campaigns;
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const n = rows.length;

  const onKey = (e: KeyboardEvent) => {
    if (n === 0) return;
    const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    if (e.key in step) {
      e.preventDefault();
      setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (step[e.key] > 0 ? -1 : n)) + step[e.key])));
    } else if (e.key === "Escape") setActive(null);
  };
  const said = (r: FunnelRow) => `${r.label}: ${STAGES.map((s) => `${c.stages[s]} ${formatNumber(r.funnel[s])} (${percent(r.funnel[s], r.funnel.signups)})`).join(", ")}`;

  return (
    <figure className="flex min-w-0 flex-col rounded-card border border-line bg-surface p-4 shadow-card">
      <figcaption className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex-1 font-semibold text-ink">{title}</span>
        <span className="flex flex-wrap gap-3 text-xs text-ink-2">
          {STAGES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[3px]", STAGE_BG[s])} aria-hidden="true" />
              {c.stages[s]}
            </span>
          ))}
        </span>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          aria-pressed={asTable}
          className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-xs font-medium text-ink-2 hover:bg-panel hover:text-ink"
        >
          <Table2 className="size-4" aria-hidden="true" />
          {asTable ? ch.asChart : ch.asTable}
        </button>
      </figcaption>
      <p className="mb-4 text-sm text-ink-3">{c.funnelHint}</p>

      {n === 0 ? (
        <p className="py-8 text-center text-sm text-ink-3">{emptyText}</p>
      ) : asTable ? (
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-panel text-xs text-ink-3">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {c.channel}
                </th>
                {STAGES.map((s) => (
                  <th key={s} scope="col" className="px-3 py-2 text-right font-medium">
                    {c.stages[s]}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {c.deposited}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className="px-3 py-1.5 text-left font-normal text-ink-2">
                    {r.label}
                  </th>
                  {STAGES.map((s) => (
                    <td key={s} className="tnum px-3 py-1.5 text-right">
                      {formatNumber(r.funnel[s])}
                      {s !== "signups" && <span className="text-ink-3"> · {percent(r.funnel[s], r.funnel.signups)}</span>}
                    </td>
                  ))}
                  <td className="tnum px-3 py-1.5 text-right">{baht(r.funnel.deposited)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          role="group"
          tabIndex={0}
          aria-label={fmt(ch.plotLabel, { title, n })}
          aria-describedby={`${id}-live`}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
          className="rounded-[4px] outline-offset-4"
        >
          <ul className="flex flex-col gap-3.5">
            {rows.map((r, i) => {
              const f = r.funnel;
              return (
                <li
                  key={r.key}
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                  className={cn("relative grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_6.5rem] items-center gap-3 rounded-[4px] text-sm", active === i && "bg-panel/70")}
                >
                  <span className={cn("truncate", r.reference ? "text-ink-3" : "text-ink-2")} title={r.label}>
                    {r.label}
                  </span>
                  <span className="relative h-5" aria-hidden="true">
                    {f.signups === 0 ? (
                      <span className="absolute inset-y-0 left-0 w-full rounded-[4px] bg-panel" />
                    ) : (
                      STAGES.map((s, k) =>
                        f[s] > 0 ? (
                          <span
                            key={s}
                            className={cn("absolute inset-y-0 left-0 rounded-r-[4px]", STAGE_BG[s], r.reference && "opacity-60")}
                            style={{ width: `${Math.max(0.75, (f[s] / f.signups) * 100)}%`, boxShadow: k > 0 ? "2px 0 0 0 var(--color-surface)" : undefined }}
                          />
                        ) : null,
                      )
                    )}
                  </span>
                  <span className="tnum text-right text-xs leading-tight">
                    {f.signups === 0 ? (
                      <span className="text-ink-3">{c.noSignups}</span>
                    ) : (
                      <>
                        <b className="font-semibold text-ink">{percent(f.firstDeposit, f.signups)}</b> <span className="text-ink-2">{c.depositedShort}</span>
                        <span className="block text-ink-3">{fmt(c.signupsN, { n: formatNumber(f.signups) })}</span>
                      </>
                    )}
                  </span>
                  {active === i && f.signups > 0 && (
                    <div
                      role="presentation"
                      className="pointer-events-none absolute right-0 bottom-full z-10 mb-1.5 min-w-52 rounded-control border border-line bg-surface px-3 py-2 text-sm shadow-float"
                    >
                      <p className="text-xs text-ink-3">{r.label}</p>
                      {STAGES.map((s) => (
                        <p key={s} className="mt-0.5 flex items-center gap-2 whitespace-nowrap">
                          <span className={cn("size-2.5 rounded-[3px]", STAGE_BG[s])} aria-hidden="true" />
                          <b className="tnum font-semibold text-ink">{formatNumber(f[s])}</b>
                          <span className="text-ink-2">{c.stages[s]}</span>
                          {s !== "signups" && <span className="tnum ml-auto pl-3 text-ink-3">{percent(f[s], f.signups)}</span>}
                        </p>
                      ))}
                      <p className="mt-1 border-t border-line pt-1 text-ink-2">
                        {c.deposited} <b className="tnum font-semibold text-ink">{baht(f.deposited)}</b>
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p id={`${id}-live`} aria-live="polite" className="sr-only">
            {active !== null && rows[active] ? said(rows[active]) : ""}
          </p>
        </div>
      )}
    </figure>
  );
}
