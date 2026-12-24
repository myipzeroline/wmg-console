import Link from "next/link";
import { FlowChart } from "@/components/admin/flow-chart";
import { KpiStrip } from "@/components/admin/kpi-strip";
import { CardEmpty, DashCard, Headline, Outcomes } from "@/components/admin/outcome-cards";
import { Table, Td, Th } from "@/components/admin/ui";
import { Badge, SectionTitle } from "@/components/ui/primitives";
import { formatBaht } from "@/core/rules/money";
import { shareLabel, sharePercents } from "@/domain/flow";
import type { DateRange } from "@/domain/periods";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatNumber } from "@/i18n/format";
import type { GatewayOverview as GatewayOverviewData } from "@/server/data/payments";

const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;

/**
 * The Payment Gateway dashboard's figures: the period's QR deposits and gateway payouts, their headline
 * numbers, the flow over time, what became of them, and the same for each gateway (with a way to its
 * settings for staff who may open them, `manage`).
 */
export function GatewayOverview({ s, range, t, manage }: { s: GatewayOverviewData; range: DateRange; t: Dict; manage: boolean }) {
  const p = t.admin.content.payments.stats;
  const db = t.admin.dashboard;
  const fl = db.flow;
  const r = s.requests;
  const o = s.payouts;
  const closed = r.expired.n + r.cancelled.n;
  const requests = r.paid.n + r.waiting.n + closed;
  const payouts = o.paid.n + o.out.n + o.failed.n;
  const rate = (a: number, rest: number) => (a + rest > 0 ? `${sharePercents([a, rest])[0]}%` : "-");
  return (
    <div className="flex flex-col gap-5">
      <KpiStrip
        items={[
          { key: "qr", label: p.qr, swatch: "viz-1", value: baht(r.paid.sum), sub: fmt(p.qrHint, { n: formatNumber(r.paid.n), avg: baht(r.paid.n ? Math.round(r.paid.sum / r.paid.n) : 0) }) },
          { key: "rate", label: p.conversion, value: rate(r.paid.n, r.waiting.n + closed), sub: fmt(p.conversionHint, { paid: formatNumber(r.paid.n), n: formatNumber(requests) }) },
          { key: "payouts", label: p.payouts, swatch: "viz-2", value: baht(o.paid.sum), sub: fmt(p.payoutsHint, { n: formatNumber(payouts), pct: rate(o.paid.n, o.out.n + o.failed.n) }) },
          { key: "fees", label: p.fees, value: baht(o.fee), sub: p.feesHint },
          {
            key: "open",
            label: p.open,
            value: formatNumber(r.waiting.n + o.out.n),
            tone: o.failed.n > 0 ? "danger" : undefined,
            sub: fmt(p.openHint, { a: formatNumber(r.waiting.n), b: formatNumber(o.out.n) }),
          },
        ]}
      />
      <FlowChart
        title={fmt(fl.unit, { when: range.bucket === "hour" ? db.hourly : db.daily })}
        points={s.flow}
        series={[
          { key: "deposits", label: p.qrSeries, color: "viz-1", area: true, total: s.flow.reduce((a, x) => a + x.deposits, 0) },
          { key: "withdrawals", label: p.payoutSeries, color: "viz-2", total: s.flow.reduce((a, x) => a + x.withdrawals, 0) },
        ]}
        avgLabel={fl.avg7}
        showAverages={false}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DashCard title={p.requestsTitle} aside={p.requestsAside}>
          {requests === 0 ? (
            <CardEmpty title={fl.gatewayNone} />
          ) : (
            <>
              <Headline value={shareLabel(r.paid.n, requests)} caption={fmt(fl.gatewayHeadline, { n: formatNumber(requests) })} />
              <Outcomes
                label={fl.byCount}
                parts={[
                  { key: "paid", label: fl.paid, color: "viz-1", value: r.paid.n, figure: formatNumber(r.paid.n), sub: baht(r.paid.sum) },
                  { key: "waiting", label: fl.waiting, color: "viz-2", value: r.waiting.n, figure: formatNumber(r.waiting.n), sub: baht(r.waiting.sum) },
                  { key: "expired", label: fl.expired, color: "viz-3", value: r.expired.n, figure: formatNumber(r.expired.n), sub: baht(r.expired.sum) },
                  { key: "cancelled", label: fl.cancelled, color: "viz-4", value: r.cancelled.n, figure: formatNumber(r.cancelled.n), sub: baht(r.cancelled.sum) },
                ]}
              />
            </>
          )}
        </DashCard>
        <DashCard title={p.payoutsTitle} aside={p.payoutsAside} footer={payouts > 0 ? <span className="tnum">{fmt(fl.payoutsFee, { amount: baht(o.fee) })}</span> : undefined}>
          {payouts === 0 ? (
            <CardEmpty title={p.payoutsNone} />
          ) : (
            <>
              <Headline value={shareLabel(o.paid.n, payouts)} caption={fmt(p.payoutsHeadline, { n: formatNumber(payouts) })} />
              <Outcomes
                label={fl.byCount}
                parts={[
                  { key: "paid", label: fl.paid, color: "viz-2", value: o.paid.n, figure: formatNumber(o.paid.n), sub: baht(o.paid.sum) },
                  { key: "out", label: p.outLabel, color: "viz-1", value: o.out.n, figure: formatNumber(o.out.n), sub: baht(o.out.sum) },
                  { key: "failed", label: p.failedLabel, color: "deemph", value: o.failed.n, figure: formatNumber(o.failed.n), sub: baht(o.failed.sum) },
                ]}
              />
            </>
          )}
        </DashCard>
      </div>
      {s.gateways.length > 0 && (
        <section aria-labelledby="gateway-providers" className="min-w-0">
          <SectionTitle
            id="gateway-providers"
            action={
              manage ? (
                <Link href="/payments" className="text-sm font-semibold text-brand hover:underline">
                  {fl.gatewayLink}
                </Link>
              ) : undefined
            }
          >
            {p.byGateway}
          </SectionTitle>
          <Table minWidth={640}>
            <thead>
              <tr>
                <Th>{p.colGateway}</Th>
                <Th align="right">{p.colRequests}</Th>
                <Th align="right">{p.colPaid}</Th>
                <Th align="right">{p.colDeposits}</Th>
                <Th align="right">{p.colPayouts}</Th>
                <Th align="right">{p.colFees}</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.gateways.map((g) => {
                const shut = g.requests.expired.n + g.requests.cancelled.n;
                const n = g.requests.paid.n + g.requests.waiting.n + shut;
                return (
                  <tr key={g.id}>
                    <Td>
                      <span className="flex items-center gap-2 font-medium">
                        {g.logo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={g.logo} alt="" width={20} height={20} className="size-5 object-contain" />
                        ) : null}
                        {g.name}
                        {g.sandbox && <Badge tone="warning">{p.sandbox}</Badge>}
                      </span>
                    </Td>
                    <Td align="right">{formatNumber(n)}</Td>
                    <Td align="right">
                      {formatNumber(g.requests.paid.n)} <span className="text-ink-3">· {rate(g.requests.paid.n, g.requests.waiting.n + shut)}</span>
                    </Td>
                    <Td align="right">{baht(g.requests.paid.sum)}</Td>
                    <Td align="right">
                      {formatNumber(g.payouts.paid.n)} <span className="text-ink-3">· {baht(g.payouts.paid.sum)}</span>
                    </Td>
                    <Td align="right">{baht(g.payouts.fee)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </section>
      )}
    </div>
  );
}
