import { connection } from "next/server";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import { toCsv } from "@/server/csv";
import { rangeEnds, rangeFileName } from "@/domain/periods";
import { filterParams } from "@/domain/report-filters";
import { isReportId, REPORT_EXTRA } from "@/domain/reports";
import { getReport } from "@/server/data/reports";
import { audit } from "@/server/services/audit";
import { can } from "@/server/services/employee-auth";
import { employeeFor, getEmployee } from "@/server/session";

/**
 * CSV download of a report. Needs an employee session with reports.export, under the same
 * rules as every back-office action; every export is written to the audit log.
 */
export async function GET(request: Request, { params }: RouteContext<"/[lang]/reports/[report]/export">) {
  await connection();
  if (!(await getEmployee())) return new Response("Not found", { status: 404 });
  const viewer = await employeeFor("reports.export");
  if (!viewer) return new Response("Forbidden", { status: 403 });
  const { report } = await params;
  if (!isReportId(report)) return new Response("Not found", { status: 404 });
  // What a report needs besides exporting (the audit log for who did what, the members' pages for what they changed).
  const extra = REPORT_EXTRA[report];
  if (extra && !can(viewer, extra)) return new Response("Forbidden", { status: 403 });
  // The period and the report's filters, as the page's link carries them (getReport checks them).
  const input = Object.fromEntries(new URL(request.url).searchParams);
  const { meta, range, now, table, totals, figures, count, filters } = await getReport(report, input, { forExport: true });
  const filter = filterParams(filters.value);
  // What the file holds: the main table's rows, and each further table's (the day's items carry members' names and phones).
  const parts = Object.fromEntries((table.parts ?? []).map((p) => [p.key, p.rows.length]));
  await audit(viewer.id, "report.export", report, {
    ...rangeEnds(range),
    rows: table.rows.length,
    ...(Object.keys(parts).length ? { parts } : {}),
    ...(Object.keys(filter).length ? { filter } : {}),
  });
  const { lang, t } = await serverI18n();
  const rp = t.admin.reports;
  // Cut when the builder found more rows than the file holds (a count read a moment apart may already be higher).
  const cutLine = (shown: number, n: number | undefined) => fmt(rp.cut, { shown: formatNumber(shown), n: formatNumber(Math.max(n ?? 0, shown + 1)) });
  // The file ends as the screen reads: the whole period's totals, the further tables, the headline figures, and a word when the period had more rows than a file holds.
  const csv = toCsv(table.columns, table.rows, rp.bahtUnit, {
    totals,
    totalLabel: rp.total,
    parts: (table.parts ?? []).map((p) => ({ title: p.title, columns: p.columns, rows: p.rows, cut: p.truncated ? cutLine(p.rows.length, p.count) : null })),
    summary: {
      word: rp.summary,
      // A filtered file says what it holds: the report, then its filters in words.
      title: filters.text ? `${meta.title} · ${filters.text}` : meta.title,
      period: now ? rp.turnover.now : formatPeriod(range, lang, t.admin.shell.period),
      figures,
      cut: table.truncated ? cutLine(table.rows.length, count) : null,
    },
  });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="report-${report}-${rangeFileName(range)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
