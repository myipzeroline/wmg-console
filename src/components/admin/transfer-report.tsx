import { Download } from "lucide-react";
import { KpiStrip, type Kpi } from "@/components/admin/kpi-strip";
import { KPI_TONE } from "@/components/admin/report-figures";
import { toneOf } from "@/domain/report-figures";
import { MoneyToolbar } from "@/components/admin/money-toolbar";
import { Pager } from "@/components/admin/pager";
import { TransferLogo, TransferMovesTable } from "@/components/admin/transfer-games";
import { Table, Td, Th } from "@/components/admin/ui";
import { Card, Money, PageHeader, SectionTitle } from "@/components/ui/primitives";
import { formatBaht } from "@/core/rules/money";
import { listQuery } from "@/domain/money-lists";
import { TRANSFER_REPORT_SLUG } from "@/domain/transfer-games";
import { fmt, formatDate, formatNumber } from "@/i18n/format";
import { getI18n } from "@/i18n/rsc";
import { cn } from "@/lib/cn";
import { TRANSFER_REPORT_VIEWS, type getTransferGameReport } from "@/server/data/transfer-games";

/** What a game's report shows (its page reads it, which checks the viewer may see reports). */
export type TransferGameReportData = Awaited<ReturnType<typeof getTransferGameReport>>;

const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;
const signed = (satang: number) => `${satang < 0 ? "-" : satang > 0 ? "+" : ""}${baht(Math.abs(satang))}`;
/** A tile of the website's own result, coloured and washed by the shared rule (domain/report-figures.ts). */
const result = (v: number): Pick<Kpi, "tone" | "tint"> => {
  const tone = toneOf(v, true);
  return tone ? { tone: KPI_TONE[tone], tint: true } : {};
};

/**
 * One game's report (Reports › Pussy888, Reports › 918Kiss), never the two together: the period's totals,
 * every money move with a view, a search, pages and the CSV, and the play per day from the game's reports.
 * The moves waiting for staff are settled on the Pussy888 / 918Kiss page.
 */
export async function TransferGameReport({ d }: { d: TransferGameReportData }) {
  const { lang, t } = await getI18n();
  const product = d.product;
  const r = t.admin.content.transferGames.report;
  const m = t.admin.ops.money;
  const f = d.filter;
  const base = `/reports/${TRANSFER_REPORT_SLUG[product]}`;
  const kpis: Kpi[] = [
    { key: "in", label: r.kpi.in, value: baht(d.totals.into), sub: fmt(r.kpi.members, { n: formatNumber(d.totals.members) }) },
    { key: "out", label: r.kpi.out, value: baht(d.totals.out) },
    // What stayed in the game and the website's profit are its own results: green above zero, red below.
    { key: "net", label: r.kpi.net, value: signed(d.totals.net), sub: r.kpi.netHint, ...result(d.totals.net) },
    { key: "moves", label: r.kpi.moves, value: formatNumber(d.totals.moves) },
    ...(d.reports
      ? [
          { key: "bets", label: r.kpi.bets, value: baht(d.play.bets) },
          { key: "house", label: r.kpi.houseWin, value: signed(d.play.houseWin), ...result(d.play.houseWin) },
        ]
      : []),
  ];
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <TransferLogo product={product} className="h-9" />
            {fmt(r.title, { game: d.name })}
          </span>
        }
        description={fmt(r.description, { game: d.name })}
        actions={
          d.canExport ? (
            <a
              href={`${base}/export${listQuery(f, { page: 1 })}`}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-panel"
            >
              <Download className="size-4" aria-hidden="true" />
              {t.admin.reports.download}
            </a>
          ) : null
        }
      />
      <MoneyToolbar
        basePath={base}
        filter={f}
        views={TRANSFER_REPORT_VIEWS.map((id) => ({ id, label: r.views[id] }))}
        search={r.search}
        words={{ search: m.search, clear: m.clear, perPage: m.perPage, views: fmt(r.title, { game: d.name }) }}
      />
      <KpiStrip className="mb-8" items={kpis} />

      <section aria-labelledby="report-moves" className="mb-10">
        <SectionTitle id="report-moves">{r.movesTitle}</SectionTitle>
        {d.rows.length === 0 ? <Card className="px-4 py-10 text-center text-sm text-ink-3">{r.empty}</Card> : <TransferMovesTable moves={d.rows} showMember />}
        <Pager page={f.page} older={d.older} href={(page) => `${base}${listQuery(f, { page })}`} words={t.admin.ops.ledger} />
      </section>

      <section aria-labelledby="report-play">
        <SectionTitle id="report-play">{r.playTitle}</SectionTitle>
        {!d.reports ? (
          <Card className="px-4 py-6 text-center text-sm text-ink-3">{fmt(r.playNone, { game: d.name })}</Card>
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-2">{r.playHint}</p>
            {!f.range.whole && <p className="-mt-1 mb-3 text-sm text-ink-3">{fmt(r.playPartDays, { game: d.name })}</p>}
            {d.play.days.length === 0 ? (
              <Card className="px-4 py-6 text-center text-sm text-ink-3">{r.noPlay}</Card>
            ) : (
              <Table minWidth={560}>
                <thead>
                  <tr>
                    <Th>{r.cols.day}</Th>
                    <Th align="right">{r.cols.players}</Th>
                    <Th align="right">{r.cols.bets}</Th>
                    <Th align="right">{r.cols.houseWin}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.play.days.map((x) => (
                    <tr key={x.day}>
                      <Td className="whitespace-nowrap">{formatDate(Date.parse(`${x.day}T12:00:00+07:00`), lang)}</Td>
                      <Td align="right" className="tnum">
                        {formatNumber(x.players)}
                      </Td>
                      <Td align="right" className="tnum">
                        <Money satang={x.bets} decimals="auto" />
                      </Td>
                      <Td align="right" className={cn("font-semibold tnum", x.houseWin < 0 ? "text-danger" : "text-success")}>
                        <Money satang={x.houseWin} decimals="auto" sign />
                      </Td>
                    </tr>
                  ))}
                </tbody>
                {d.play.days.length > 1 && (
                  <tfoot className="border-t-2 border-line-strong bg-panel font-semibold">
                    <tr>
                      <Td>{r.total}</Td>
                      <Td />
                      <Td align="right" className="tnum">
                        <Money satang={d.play.bets} decimals="auto" />
                      </Td>
                      <Td align="right" className={cn("tnum", d.play.houseWin < 0 ? "text-danger" : d.play.houseWin > 0 && "text-success")}>
                        <Money satang={d.play.houseWin} decimals="auto" sign />
                      </Td>
                    </tr>
                  </tfoot>
                )}
              </Table>
            )}
          </>
        )}
      </section>
    </>
  );
}
