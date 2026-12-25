import "server-only";
import type { AdjustKind } from "@/domain/adjust-lists";
import { rangeEnds, rangeFileName } from "@/domain/periods";
import { serverI18n } from "@/i18n/server";
import { toCsv } from "@/server/csv";
import { getAdjustments } from "@/server/data/adjustments";
import type { ReportColumn } from "@/server/data/reports";
import { audit } from "@/server/services/audit";
import type { Employee } from "@/server/services/employee-auth";

/** The most rows one CSV holds (newest first); a longer period is exported in parts. */
const EXPORT_ROWS = 20_000;

/** Each report in the audit log, named as its address names it. */
const TARGET: Record<AdjustKind, string> = { credit: "adjustments", points: "point-adjustments" };

/**
 * CSV download of an adjustment report as filtered on screen (period, view, search), for a `viewer` the route
 * found with reports.export; every export is written to the audit log.
 */
export async function adjustCsv(kind: AdjustKind, request: Request, viewer: Pick<Employee, "id">): Promise<Response> {
  const d = await getAdjustments(kind, Object.fromEntries(new URL(request.url).searchParams), EXPORT_ROWS);
  const { t } = await serverI18n();
  const ad = t.admin.reports.adjust;
  // Credit as staff typed it, in credits, with what it is in dollars beside it; points as points.
  const columns: ReportColumn[] =
    kind === "credit"
      ? [
          { key: "at", label: ad.cols.time, kind: "datetime" },
          { key: "ref", label: ad.csv.ref, kind: "text" },
          { key: "name", label: ad.cols.member, kind: "text" },
          { key: "phone", label: ad.csv.phone, kind: "text" },
          { key: "amount", label: ad.csv.credits, kind: "credits" },
          { key: "dollars", label: ad.csv.dollars, kind: "baht" },
          { key: "before", label: ad.csv.creditsBefore, kind: "credits" },
          { key: "after", label: ad.csv.creditsAfter, kind: "credits" },
          // Credit the guard held went to the member's held credit, not their main wallet.
          { key: "into", label: ad.csv.into, kind: "text" },
          { key: "staff", label: ad.cols.staff, kind: "text" },
          { key: "note", label: ad.cols.reason, kind: "text" },
        ]
      : [
          { key: "at", label: ad.cols.time, kind: "datetime" },
          { key: "name", label: ad.cols.member, kind: "text" },
          { key: "phone", label: ad.csv.phone, kind: "text" },
          { key: "amount", label: ad.cols.amount, kind: "int" },
          { key: "before", label: ad.csv.before, kind: "int" },
          { key: "after", label: ad.csv.after, kind: "int" },
          { key: "staff", label: ad.cols.staff, kind: "text" },
          { key: "note", label: ad.cols.reason, kind: "text" },
        ];
  const wallets = t.admin.ops.ledger.wallets;
  const rows = d.rows.map((r) => ({
    at: r.at,
    ref: r.ref,
    name: r.name,
    phone: r.phone,
    amount: r.amount,
    dollars: r.amount,
    before: r.before,
    after: r.after,
    into: r.held ? wallets.held : wallets.balance,
    staff: r.staff,
    note: r.note,
  }));
  const f = d.filter;
  await audit(viewer.id, "report.export", TARGET[kind], { ...rangeEnds(f.range), view: f.view, q: f.search || undefined, rows: rows.length });
  return new Response(toCsv(columns, rows, t.admin.reports.bahtUnit), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="adjustments-${kind}-${f.view}-${rangeFileName(f.range)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
