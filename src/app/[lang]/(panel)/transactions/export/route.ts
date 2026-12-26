import { connection } from "next/server";
import { FILE_ROWS } from "@/domain/reports";
import { rangeEnds, rangeFileName } from "@/domain/periods";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import { toCsv } from "@/server/csv";
import { getLedger } from "@/server/data/ledger";
import type { ReportColumn } from "@/server/data/reports";
import { audit } from "@/server/services/audit";
import { can } from "@/server/services/employee-auth";
import { employeeFor, getEmployee } from "@/server/session";

/**
 * CSV of the members' wallet ledger as filtered on screen (period, type, wallet, search), ending with what the
 * whole filter adds up to. Needs an employee session with reports.export and the ledger's own right
 * (finance.view); every export is written to the audit log.
 */
export async function GET(request: Request) {
  await connection();
  if (!(await getEmployee())) return new Response("Not found", { status: 404 });
  const viewer = await employeeFor("reports.export");
  if (!viewer || !can(viewer, "finance.view")) return new Response("Forbidden", { status: 403 });
  const d = await getLedger(Object.fromEntries(new URL(request.url).searchParams), FILE_ROWS);
  const { lang, t } = await serverI18n();
  const l = t.admin.ops.ledger;
  const al = t.admin.ops.money.all;
  const rp = t.admin.reports;
  const columns: ReportColumn[] = [
    { key: "at", label: l.time, kind: "datetime" },
    { key: "member", label: l.member, kind: "text" },
    { key: "phone", label: al.csv.phone, kind: "text" },
    { key: "type", label: l.type, kind: "text" },
    { key: "wallet", label: l.wallet, kind: "text" },
    { key: "amount", label: l.amount, kind: "baht", total: true },
    { key: "after", label: l.after, kind: "baht" },
    { key: "ref", label: al.csv.ref, kind: "text" },
    { key: "note", label: al.csv.note, kind: "text" },
    { key: "staff", label: al.cols.staff, kind: "text" },
  ];
  const rows = d.rows.map((r) => ({
    at: r.created_at,
    member: r.name,
    phone: r.phone,
    type: t.ledger.tx[r.type] ?? r.type,
    wallet: l.wallets[r.wallet] ?? r.wallet,
    amount: r.amount,
    after: r.balance_after,
    ref: r.ref,
    note: r.note,
    staff: r.staff,
  }));
  const f = d.filter;
  const ends = d.range ? rangeEnds(d.range) : { from: f.from, to: f.to };
  await audit(viewer.id, "report.export", "transactions", { ...ends, type: f.type || undefined, wallet: f.wallet || undefined, q: f.search || undefined, rows: rows.length });
  const net = d.figures.find((x) => x.key === "net")?.value ?? 0;
  const csv = toCsv(columns, rows, rp.bahtUnit, {
    totals: { amount: net },
    totalLabel: rp.total,
    summary: {
      word: rp.summary,
      title: l.title,
      period: d.range ? formatPeriod(d.range, lang, t.admin.shell.period) : `${f.from} – ${f.to}`,
      figures: d.figures,
      cut: d.older ? fmt(rp.cut, { shown: formatNumber(rows.length), n: formatNumber(Math.max(d.count, rows.length + 1)) }) : null,
    },
  });
  const name = d.range ? rangeFileName(d.range) : `${f.from}-${f.to}`.replace(/T(\d{2}):(\d{2})/g, "-$1$2");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="transactions-${name}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
