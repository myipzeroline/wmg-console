import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Suspense } from "react";
import { PeriodFilter } from "@/components/admin/period-filter";
import { ReportFigures } from "@/components/admin/report-figures";
import { ReportGrid } from "@/components/admin/report-grid";
import { ReportFilters } from "@/components/admin/report-filters";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { rangeParams } from "@/domain/periods";
import { filterParams, REPORT_FILTERS } from "@/domain/report-filters";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { getI18n } from "@/i18n/rsc";
import { cn } from "@/lib/cn";
import { FILE_ROWS, isReportId } from "@/domain/reports";
import { getReport } from "@/server/data/reports";

export async function generateMetadata({ params }: PageProps<"/[lang]/reports/[report]">): Promise<Metadata> {
  const [{ report }, { t }] = await Promise.all([params, getI18n()]);
  return { title: isReportId(report) ? t.admin.reports.list[report].title : t.admin.reports.title };
}

export default function ReportPage({ params, searchParams }: PageProps<"/[lang]/reports/[report]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[480px] rounded-card" />}>
      <ReportBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
async function ReportBody({ params, searchParams }: { params: PageProps<"/[lang]/reports/[report]">["params"]; searchParams: PageProps<"/[lang]/reports/[report]">["searchParams"] }) {
  const { report } = await params;
  if (!isReportId(report)) notFound();
  const sp = await searchParams;
  // The period and the report's filters, as the address holds them (getReport checks them).
  const input = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)]));
  const [{ meta, range, now, table, totals, figures, count, canExport, filters }, { lang, t }] = await Promise.all([getReport(report, input), getI18n()]);
  const rp = t.admin.reports;
  const per = t.admin.shell.period;
  const set = filterParams(filters.value);
  const filtered = Object.keys(set).length > 0;
  // The CSV holds what the screen shows: the period and the filters.
  const query = new URLSearchParams({ ...rangeParams(range), ...set });
  const shown = table.rows.length;
  // Cut when the builder found more rows than it shows; the whole period's count is then the larger one.
  const cut = Boolean(table.truncated);
  const all = cut ? Math.max(count, shown + 1) : shown;
  return (
    <>
      <PageHeader
        title={meta.title}
        description={meta.description}
        actions={
          canExport ? (
            <a
              href={`/reports/${report}/export?${query}`}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-panel"
              download
            >
              <Download className="size-4" aria-hidden="true" />
              {rp.download}
            </a>
          ) : null
        }
      />
      {/* A report about now (the turnover still owed) has no period to pick. */}
      {!now && <PeriodFilter basePath={`/reports/${report}`} range={range} extra={set} />}
      {/* The list reports' own filters; the period's links and form keep them, and they keep the period. */}
      <ReportFilters
        id={report}
        basePath={`/reports/${report}`}
        keep={now ? {} : rangeParams(range)}
        filter={filters.value}
        choices={filters.choices}
        words={rp.filter}
        className={now ? "mb-4" : "-mt-3 mb-4"}
      />
      <p className={cn("mb-4 text-sm text-ink-2", !now && !REPORT_FILTERS[report] && "-mt-4")}>
        {now ? rp.turnover.now : formatPeriod(range, lang, per)}
        {filters.text && ` · ${filters.text}`}{" "}
        · {cut ? fmt(rp.rowsOf, { shown: formatNumber(shown), n: formatNumber(all) }) : fmt(rp.rows, { n: formatNumber(shown) })}
        {cut && rp.truncated}
        {all > FILE_ROWS && fmt(rp.tooMany, { max: formatNumber(FILE_ROWS) })}
      </p>
      {/* The period's headline figures, over every row of it, before the rows. */}
      <ReportFigures figures={figures} className="mb-5" />
      <ReportGrid
        columns={table.columns}
        rows={table.rows}
        rowTones={table.rowTones}
        totals={totals}
        cut={cut}
        lang={lang}
        totalLabel={rp.total}
        emptyText={filtered ? rp.filter.none : (table.empty ?? rp.empty)}
      />
      {table.note && <p className="mt-3 max-w-[80ch] text-sm text-ink-3">{table.note}</p>}
      {(table.parts ?? []).map((p) => {
        const partCut = Boolean(p.truncated);
        const partAll = partCut ? Math.max(p.count ?? 0, p.rows.length + 1) : p.rows.length;
        return (
          <section key={p.key} className="mt-8">
            <h2 className="text-base font-semibold text-ink">{p.title}</h2>
            <p className="mt-1 mb-3 text-sm text-ink-2">
              {partCut ? fmt(rp.rowsOf, { shown: formatNumber(p.rows.length), n: formatNumber(partAll) }) : fmt(rp.rows, { n: formatNumber(p.rows.length) })}
              {partCut && rp.truncated}
            </p>
            <ReportGrid columns={p.columns} rows={p.rows} rowTones={p.rowTones} totals={{}} cut={partCut} lang={lang} totalLabel={rp.total} emptyText={p.empty ?? rp.empty} />
            {p.note && <p className="mt-3 max-w-[80ch] text-sm text-ink-3">{p.note}</p>}
          </section>
        );
      })}
    </>
  );
}
