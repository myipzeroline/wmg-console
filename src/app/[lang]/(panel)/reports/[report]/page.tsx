import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Suspense } from "react";
import { PeriodFilter } from "@/components/admin/period-filter";
import { cellText, cellTone, isNumeric, showsTopTotals } from "@/components/admin/report-cells";
import { ReportFigures } from "@/components/admin/report-figures";
import { ReportFilters } from "@/components/admin/report-filters";
import { Table, Td, Th } from "@/components/admin/ui";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { rangeParams } from "@/domain/periods";
import { filterParams, REPORT_FILTERS } from "@/domain/report-filters";
import type { Tone } from "@/domain/report-figures";
import type { Locale } from "@/i18n/config";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { getI18n } from "@/i18n/rsc";
import { cn } from "@/lib/cn";
import { FILE_ROWS, isReportId } from "@/domain/reports";
import { getReport, type ReportColumn } from "@/server/data/reports";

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
const INK: Record<Exclude<Tone, null>, string> = { good: "text-success", bad: "text-danger" };

/** A number cell's classes: right-aligned figures, coloured by the shared rule. */
const numberCell = (c: ReportColumn, tone: Tone) =>
  cn(isNumeric(c.kind) && "tnum whitespace-nowrap", (c.kind === "date" || c.kind === "datetime") && "whitespace-nowrap", tone && INK[tone]);

/** The period's totals under their columns, the word "total" in the first column without one. */
function TotalsRow({ columns, totals, label, lang, className }: { columns: ReportColumn[]; totals: Record<string, number>; label: string; lang: Locale; className: string }) {
  const labelAt = columns.findIndex((c) => !(c.key in totals));
  return (
    <tr className={className}>
      {columns.map((c, i) => (
        <Td key={c.key} align={isNumeric(c.kind) ? "right" : "left"} className={numberCell(c, c.key in totals ? cellTone(totals[c.key], c.kind, c.signed) : null)}>
          {c.key in totals ? cellText(totals[c.key], c.kind, lang, c.signed) : i === labelAt ? label : ""}
        </Td>
      ))}
    </tr>
  );
}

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
  const hasTotals = Object.keys(totals).length > 0 && shown > 0;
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
      <Table minWidth={Math.max(640, table.columns.length * 110)}>
        <thead>
          <tr>
            {table.columns.map((c) => (
              <Th key={c.key} align={isNumeric(c.kind) ? "right" : "left"}>
                {c.label}
              </Th>
            ))}
          </tr>
          {/* A long table repeats its totals here, so they are seen without scrolling to its end. */}
          {hasTotals && showsTopTotals(shown) && (
            <TotalsRow columns={table.columns} totals={totals} label={rp.total} lang={lang} className="border-b-2 border-line-strong bg-panel font-semibold" />
          )}
        </thead>
        <tbody className="divide-y divide-line">
          {shown === 0 && (
            <tr>
              <td colSpan={table.columns.length} className="px-3 py-8 text-center text-ink-3">
                {filtered ? rp.filter.none : (table.empty ?? rp.empty)}
              </td>
            </tr>
          )}
          {table.rows.map((row, i) => (
            <tr key={i} className={table.rowTones?.[i] === "out" ? "row-out" : undefined}>
              {table.columns.map((c) => (
                <Td key={c.key} align={isNumeric(c.kind) ? "right" : "left"} className={numberCell(c, cellTone(row[c.key], c.kind, c.signed))}>
                  {cellText(row[c.key], c.kind, lang, c.signed)}
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasTotals && (shown > 1 || cut) && (
          <tfoot className="border-t-2 border-line-strong bg-panel font-semibold">
            <TotalsRow columns={table.columns} totals={totals} label={rp.total} lang={lang} className="" />
          </tfoot>
        )}
      </Table>
      {table.note && <p className="mt-3 max-w-[80ch] text-sm text-ink-3">{table.note}</p>}
    </>
  );
}
