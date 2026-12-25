import "server-only";
import { io } from "next/cache";
import { ADJUST_VIEWS, adjustRow, adjustScope, adjustSummary, adjustWhere, type AdjustKind, type AdjustRaw } from "@/domain/adjust-lists";
import { parseMoneyList } from "@/domain/money-lists";
import { q, tolerateMissingTable } from "@/server/db";
import { contactView } from "@/server/contact-view";
import { can } from "@/server/services/employee-auth";
import { requireEmployee } from "@/server/session";

type Params = Record<string, string | string[] | undefined>;
type Sums = Record<"n" | "adds" | "added" | "deducts" | "deducted" | "members", unknown>;

/** Each kind's ledger with its member `u` and the staff member `s` who made the row (points have no wallets). */
const LEDGER = {
  credit: { a: "t", from: "transactions t JOIN users u ON u.id = t.user_id LEFT JOIN employees s ON s.id = t.actor_id", wallet: "t.wallet" },
  points: { a: "p", from: "point_moves p JOIN users u ON u.id = p.user_id LEFT JOIN employees s ON s.id = p.actor_id", wallet: "NULL" },
} as const;

const NOTHING: Sums = { n: 0, adds: 0, added: 0, deducts: 0, deducted: 0, members: 0 };

/**
 * Every credit or points adjustment staff made over a period, all members, newest first, searchable and paged,
 * with what was added and taken over the whole period and search (whatever the view). `limit` (the CSV) reads
 * up to that many rows from the first page instead.
 */
export async function getAdjustments(kind: AdjustKind, params: Params, limit?: number) {
  const viewer = await requireEmployee("reports.view");
  await io();
  const filter = parseMoneyList(params, ADJUST_VIEWS, "all", Date.now());
  const { a, from, wallet } = LEDGER[kind];
  const scope = adjustScope(kind, filter);
  const where = adjustWhere(kind, filter);
  const per = limit ?? filter.per;
  // Before the points' migration there is no point_moves table: an empty page.
  const read = <T>(fn: () => Promise<T[]>) => (kind === "points" ? tolerateMissingTable(fn, []) : fn());
  const [sums, raw] = await Promise.all([
    read(() =>
      q<Sums>(
        `SELECT COUNT(*) AS n, SUM(${a}.amount > 0) AS adds, SUM(CASE WHEN ${a}.amount > 0 THEN ${a}.amount END) AS added,
           SUM(${a}.amount < 0) AS deducts, SUM(CASE WHEN ${a}.amount < 0 THEN ${a}.amount END) AS deducted, COUNT(DISTINCT ${a}.user_id) AS members
         FROM ${from} WHERE ${scope.sql}`,
        ...scope.params,
      ),
    ),
    read(() =>
      q<AdjustRaw>(
        `SELECT ${a}.id, ${a}.created_at AS at, ${a}.user_id, u.name, u.phone, ${wallet} AS wallet, ${a}.amount, ${a}.balance_after AS after, ${a}.ref,
           ${a}.note, COALESCE(s.username, s.name) AS staff
         FROM ${from} WHERE ${where.sql} ORDER BY ${a}.created_at DESC, ${a}.id DESC LIMIT ? OFFSET ?`,
        ...where.params,
        per + 1,
        limit ? 0 : (filter.page - 1) * per,
      ),
    ),
  ]);
  const view = contactView(viewer);
  return {
    kind,
    filter,
    summary: adjustSummary(sums[0] ?? NOTHING),
    rows: raw.slice(0, per).map((r) => adjustRow(r, view.phone)),
    older: raw.length > per,
    /** member names link to their page */
    members: can(viewer, "members.view"),
    canExport: can(viewer, "reports.export"),
  };
}

export type Adjustments = Awaited<ReturnType<typeof getAdjustments>>;
