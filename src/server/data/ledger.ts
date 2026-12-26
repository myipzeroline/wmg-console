import "server-only";
// Authorization lives here, next to the data, like the other admin readers.
import { io } from "next/cache";
import { dayKey } from "@/core/rules/time";
import { LIST_PAGE, ledgerWhere, parseLedgerFilter, type LedgerFilter } from "@/domain/list-filters";
import { resolveRange } from "@/domain/periods";
import type { ReportFigure } from "@/domain/report-figures";
import { fmt, formatNumber } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import { q } from "@/server/db";
import { can } from "@/server/services/employee-auth";
import { requireEmployee } from "@/server/session";
import { contactView } from "@/server/contact-view";
import { pageTotals } from "./page-totals";

/**
 * One page of every member's money movements, newest first, with what the whole filter adds up to: money in,
 * money out, the net and how many members. `limit` (the CSV) reads up to that many rows from the first page instead.
 */
export async function getLedger(params: Record<string, string | string[] | undefined>, limit?: number) {
  const viewer = await requireEmployee("finance.view");
  await io();
  const now = Date.now();
  const filter = parseLedgerFilter(params, dayKey(now));
  const where = ledgerWhere(filter);
  const per = limit ?? LIST_PAGE;
  const [rows, [sum], { t }] = await Promise.all([
    q<{
      id: number;
      user_id: number;
      wallet: Exclude<LedgerFilter["wallet"], "">;
      type: Exclude<LedgerFilter["type"], "">;
      amount: number;
      balance_after: number;
      ref: string | null;
      note: string | null;
      created_at: number;
      name: string;
      phone: string | null;
      staff: string | null;
    }>(
      `SELECT t.id, t.user_id, t.wallet, t.type, t.amount, t.balance_after, t.ref, t.note, t.created_at, u.name, u.phone, s.name AS staff
       FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN employees s ON s.id = t.actor_id
       WHERE ${where.sql} ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`,
      ...where.params,
      // One more than a page, to know whether an older page exists.
      per + 1,
      limit ? 0 : (filter.page - 1) * LIST_PAGE,
    ),
    // Counted afresh on the first page (and in the CSV); a later page of the same filter reuses them for a minute.
    pageTotals(`ledger:${where.sql}:${JSON.stringify(where.params)}`, limit ? 1 : filter.page, () =>
      q<{ n: number; members: number; money_in: number | null; money_out: number | null }>(
        `SELECT COUNT(*) AS n, COUNT(DISTINCT t.user_id) AS members, SUM(GREATEST(t.amount, 0)) AS money_in, SUM(LEAST(t.amount, 0)) AS money_out
         FROM transactions t JOIN users u ON u.id = t.user_id WHERE ${where.sql}`,
        ...where.params,
      ),
    ),
    serverI18n(),
  ]);
  const view = contactView(viewer);
  const rp = t.admin.reports;
  const moneyIn = Number(sum?.money_in ?? 0);
  const moneyOut = Number(sum?.money_out ?? 0);
  const count = Number(sum?.n ?? 0);
  // Every wallet at once counts a move between a member's wallets (a cashback claimed) both out and in.
  const figures: ReportFigure[] = [
    { key: "in", label: rp.sum.moneyIn, value: moneyIn, kind: "baht" },
    { key: "out", label: rp.sum.moneyOut, value: moneyOut, kind: "baht" },
    { key: "net", label: rp.adjust.tiles.net, value: moneyIn + moneyOut, kind: "baht" },
    { key: "members", label: rp.adjust.tiles.members, value: Number(sum?.members ?? 0), kind: "int", sub: fmt(rp.adjust.tiles.entries, { n: formatNumber(count) }) },
  ];
  return {
    filter,
    /** the filter's period as reports name one; null when it is longer than a report can be (the CSV names it by its ends) */
    range: resolveRange({ from: filter.from, to: filter.to }, now),
    older: rows.length > per,
    /** Links to member pages and reference lookups are only for staff who may open them. */
    members: can(viewer, "members.view"),
    canExport: can(viewer, "reports.export"),
    figures,
    count,
    rows: rows.slice(0, per).map((r) => ({ ...r, phone: view.phone(r.phone) })),
  };
}
