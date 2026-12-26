import { connection } from "next/server";
import { moveLabel } from "@/components/admin/moves-table";
import { rangeEnds, rangeFileName } from "@/domain/periods";
import { FILE_ROWS } from "@/domain/reports";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import { toCsv } from "@/server/csv";
import { getAllMoves } from "@/server/data/money";
import type { ReportColumn } from "@/server/data/reports";
import { audit } from "@/server/services/audit";
import { employeeFor, getEmployee } from "@/server/session";


/**
 * CSV download of every money movement in a period (the all-transactions report, as filtered on screen).
 * Needs an employee session with reports.export; every export is written to the audit log.
 */
export async function GET(request: Request) {
  await connection();
  if (!(await getEmployee())) return new Response("Not found", { status: 404 });
  const viewer = await employeeFor("reports.export");
  if (!viewer) return new Response("Forbidden", { status: 403 });
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const d = await getAllMoves(params, FILE_ROWS);
  const { lang, t } = await serverI18n();
  const al = t.admin.ops.money.all;
  const columns: ReportColumn[] = [
    { key: "at", label: al.cols.time, kind: "datetime" },
    { key: "part", label: al.cols.kind, kind: "text" },
    { key: "type", label: al.csv.type, kind: "text" },
    { key: "who", label: al.cols.who, kind: "text" },
    { key: "phone", label: al.csv.phone, kind: "text" },
    { key: "amount", label: al.cols.amount, kind: "baht" },
    { key: "after", label: al.cols.after, kind: "baht" },
    { key: "points", label: al.csv.points, kind: "int" },
    { key: "pointsAfter", label: al.csv.pointsAfter, kind: "int" },
    { key: "ref", label: al.csv.ref, kind: "text" },
    { key: "note", label: al.csv.note, kind: "text" },
    { key: "staff", label: al.cols.staff, kind: "text" },
  ];
  const rows = d.rows.map((r) => {
    const label = moveLabel(r, t);
    const points = r.source === "points";
    const signed = r.amount;
    return {
      at: r.at,
      part: label.part,
      type: [label.kind, label.detail].filter(Boolean).join(" · "),
      who: r.account ? `${r.account.bankCode} ··${r.account.last4} ${r.name}` : r.name,
      phone: r.phone,
      amount: points ? null : signed,
      after: points ? null : r.after,
      points: points ? signed : null,
      pointsAfter: points ? r.after : null,
      ref: r.ref,
      note: r.note,
      staff: r.staff,
    };
  });
  const f = d.filter;
  await audit(viewer.id, "report.export", "all", { ...rangeEnds(f.range), kind: f.view, q: f.search || undefined, rows: rows.length });
  const rp = t.admin.reports;
  // The parts never add together (money and points, members' wallets and the website's accounts): no totals line, each part's own in the summary.
  const csv = toCsv(columns, rows, rp.bahtUnit, {
    summary: {
      word: rp.summary,
      title: al.title,
      period: formatPeriod(f.range, lang, t.admin.shell.period),
      figures: d.figures,
      cut: d.older ? fmt(rp.cut, { shown: formatNumber(rows.length), n: formatNumber(Math.max(d.count, rows.length + 1)) }) : null,
    },
  });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="transactions-${f.view}-${rangeFileName(f.range)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
