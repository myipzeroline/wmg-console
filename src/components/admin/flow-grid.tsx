import { CardEmpty, DashCard, Headline, Outcomes } from "@/components/admin/outcome-cards";
import { formatBaht } from "@/core/rules/money";
import { shareLabel } from "@/domain/flow";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatNumber } from "@/i18n/format";
import type { DashboardData } from "@/server/data/dashboard";

const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;

/** "4 นาที", "1 ชม. 5 นาที" */
function duration(ms: number, fl: Dict["admin"]["dashboard"]["flow"]) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? fmt(fl.durMin, { n: minutes }) : fmt(fl.durHour, { h: Math.floor(minutes / 60), m: minutes % 60 });
}

/**
 * Where the money moved, as two equal cards: how deposits came in (KHQR by abateleg, or added by staff) and
 * what became of withdrawals (gateway requests have their own Payment Gateway section). Each card keeps its
 * English name beside the title, the way the figure is known.
 */
export function FlowGrid({ d, t, lang }: { d: DashboardData; t: Dict; lang: Locale }) {
  const db = t.admin.dashboard;
  const fl = db.flow;
  const items = (n: number) => fmt(db.items, { n: formatNumber(n) });
  const en = (name: string) => (lang === "en" ? undefined : name);
  const c = d.channels!;
  const w = d.withdrawals!;
  const deposits = c.qr.sum + c.line.sum + c.staff.sum;
  const outs = w.paid.n + w.waiting.n + w.rejected.n;
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <DashCard
        title={fl.channels}
        en={en("Deposits")}
        aside={fl.channelsAside}
        footer={deposits > 0 ? <span className="tnum">{fmt(fl.channelsTotal, { amount: baht(deposits), n: formatNumber(c.qr.n + c.line.n + c.staff.n) })}</span> : undefined}
      >
        {deposits === 0 ? (
          <CardEmpty title={fl.channelsNone} />
        ) : (
          <>
            <Headline value={shareLabel(c.qr.sum + c.line.sum, deposits)} caption={fl.channelsHeadline} />
            <Outcomes
              label={fl.byAmount}
              columns={1}
              parts={[
                { key: "qr", label: fl.qr, color: "viz-1", value: c.qr.sum, figure: baht(c.qr.sum), sub: items(c.qr.n) },
                { key: "staff", label: fl.staff, color: "viz-4", value: c.staff.sum, figure: baht(c.staff.sum), sub: items(c.staff.n) },
              ]}
            />
          </>
        )}
      </DashCard>

      <DashCard
        title={db.withdrawals}
        en={en("Withdrawals")}
        aside={fl.outsAside}
        footer={
          w.payMs !== null || w.gateway.n > 0 ? (
            <>
              {w.payMs !== null && <span>{fmt(fl.payAvg, { time: duration(w.payMs, fl) })}</span>}
              {w.gateway.n > 0 && <span className="tnum">{fmt(fl.payoutsVia, { n: formatNumber(w.gateway.n), amount: baht(w.gateway.fee) })}</span>}
            </>
          ) : undefined
        }
      >
        {outs === 0 ? (
          <CardEmpty title={fl.outsNone} />
        ) : (
          <>
            <Headline value={shareLabel(w.paid.n, outs)} caption={fmt(fl.outsHeadline, { n: formatNumber(outs) })} />
            <Outcomes
              label={fl.byCount}
              parts={[
                { key: "paid", label: fl.outPaid, color: "viz-1", value: w.paid.n, figure: formatNumber(w.paid.n), sub: baht(w.paid.sum) },
                { key: "waiting", label: fl.outWaiting, color: "viz-2", value: w.waiting.n, figure: formatNumber(w.waiting.n), sub: baht(w.waiting.sum) },
                { key: "rejected", label: fl.outRejected, color: "deemph", value: w.rejected.n, figure: formatNumber(w.rejected.n), sub: baht(w.rejected.sum) },
              ]}
            />
          </>
        )}
      </DashCard>
    </div>
  );
}
