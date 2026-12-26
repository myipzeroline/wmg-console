import "server-only";
import { connection } from "next/server";
import { serverI18n } from "@/i18n/server";
import { toCsv } from "@/server/csv";
import { getTransferGameReport } from "@/server/data/transfer-games";
import type { ReportColumn } from "@/server/data/reports";
import { audit } from "@/server/services/audit";
import { employeeFor, getEmployee } from "@/server/session";
import { rangeEnds, rangeFileName } from "@/domain/periods";
import type { ReportFigure } from "@/domain/report-figures";
import { FILE_ROWS } from "@/domain/reports";
import { fmt, formatNumber, formatPeriod } from "@/i18n/format";
import { TRANSFER_REPORT_SLUG } from "@/domain/transfer-games";
import type { TransferProduct } from "@/server/transfer-api";


/**
 * CSV of one game's money moves, as filtered on its report. Needs an employee session with reports.export;
 * every export is written to the audit log.
 */
export async function transferReportCsv(product: TransferProduct, request: Request): Promise<Response> {
  await connection();
  if (!(await getEmployee())) return new Response("Not found", { status: 404 });
  const viewer = await employeeFor("reports.export");
  if (!viewer) return new Response("Forbidden", { status: 403 });
  const d = await getTransferGameReport(product, Object.fromEntries(new URL(request.url).searchParams), FILE_ROWS);
  const { lang, t } = await serverI18n();
  const tg = t.admin.content.transferGames;
  const c = tg.col;
  const columns: ReportColumn[] = [
    { key: "at", label: c.time, kind: "datetime" },
    { key: "member", label: c.member, kind: "text" },
    { key: "phone", label: tg.report.phone, kind: "text" },
    { key: "username", label: tg.member.username, kind: "text" },
    { key: "way", label: tg.report.way, kind: "text" },
    { key: "amount", label: c.amount, kind: "baht" },
    // What went through: the moves that failed or are still waiting moved nothing; its total is what stayed in the game.
    { key: "done", label: tg.report.done, kind: "baht", total: true },
    { key: "status", label: c.status, kind: "text" },
    { key: "by", label: c.by, kind: "text" },
    { key: "order", label: c.order, kind: "text" },
    { key: "message", label: tg.report.message, kind: "text" },
  ];
  const rows = d.rows.map((m) => ({
    at: m.createdAt,
    member: m.name,
    phone: m.phone,
    username: m.username,
    way: m.amount > 0 ? tg.into : tg.outOf,
    amount: m.amount,
    done: m.status === "done" ? m.amount : null,
    status: tg.status[m.status],
    by: [m.reason === "member" ? tg.by.member : m.reason === "close" ? tg.by.close : tg.by.staff, m.staff].filter(Boolean).join(" · "),
    order: m.orderId,
    message: m.message,
  }));
  const f = d.filter;
  const slug = TRANSFER_REPORT_SLUG[product];
  await audit(viewer.id, "report.export", slug, { ...rangeEnds(f.range), view: f.view, q: f.search || undefined, rows: rows.length });
  // The file ends as the report's strip reads, over the whole filter: money moved in and out, what stayed in the game, how many moves,
  // and the play from the game's reports (over the period's whole days) when they can be read.
  const rp = t.admin.reports;
  const k = tg.report.kpi;
  const s = d.totals;
  const figures: ReportFigure[] = [
    { key: "in", label: k.in, value: s.into, kind: "baht", sub: fmt(k.members, { n: formatNumber(s.members) }) },
    { key: "out", label: k.out, value: s.out, kind: "baht" },
    { key: "net", label: k.net, value: s.net, kind: "baht", signed: true },
    { key: "moves", label: k.moves, value: s.moves, kind: "int" },
    ...(d.reports
      ? ([
          { key: "bets", label: k.bets, value: d.play.bets, kind: "baht" },
          { key: "house", label: k.houseWin, value: d.play.houseWin, kind: "baht", signed: true, ...(f.range.whole ? {} : { sub: fmt(tg.report.playPartDays, { game: d.name }) }) },
        ] satisfies ReportFigure[])
      : []),
  ];
  const csv = toCsv(columns, rows, rp.bahtUnit, {
    totals: { done: s.net },
    totalLabel: rp.total,
    summary: {
      word: rp.summary,
      title: fmt(tg.report.title, { game: d.name }),
      period: formatPeriod(f.range, lang, t.admin.shell.period),
      figures,
      cut: d.older ? fmt(rp.cut, { shown: formatNumber(rows.length), n: formatNumber(Math.max(s.moves, rows.length + 1)) }) : null,
    },
  });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-${f.view}-${rangeFileName(f.range)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
