import "server-only";
import type { Where } from "@/domain/money-lists";
import { q } from "@/server/db";

/**
 * A report's record list (bets, spins, sign-ins …): up to `limit` rows in the report's order, and what every
 * row of the period adds up to, so a total never covers only the rows shown. When every row was read the
 * figures are summed from them; when the rows were cut, the same query is summed by the database as a
 * derived table, with the same parameters. Every value summed or counted must be a column the query selects
 * under that name, so the rows and their totals can't tell two stories.
 */

export interface ListQuery {
  /** the SELECT list, without SELECT */
  select: string;
  /** the FROM clause, without FROM */
  from: string;
  /** the WHERE clause, without WHERE */
  where: string;
  /** the ORDER BY clause, without ORDER BY */
  order: string;
  params: readonly unknown[];
}

/** How many rows the period has, the selected columns summed, and how many distinct values some take. */
export interface Tally {
  n: number;
  sums: Record<string, number>;
  distinct: Record<string, number>;
}

/** The query narrowed by a report's filters: they join its WHERE, their parameters after its own (the WHERE comes last). */
export function narrowed(query: ListQuery, extra: Where | null): ListQuery {
  return extra?.sql ? { ...query, where: `(${query.where}) AND ${extra.sql}`, params: [...query.params, ...extra.params] } : query;
}

const NAME = /^\w+$/;
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

function fromRows(rows: Record<string, unknown>[], sums: readonly string[], distinct: readonly string[]): Tally {
  return {
    n: rows.length,
    sums: Object.fromEntries(sums.map((k) => [k, rows.reduce((s, r) => s + num(r[k]), 0)])),
    distinct: Object.fromEntries(distinct.map((k) => [k, new Set(rows.map((r) => r[k]).filter((v) => v !== null && v !== undefined).map(String)).size])),
  };
}

export async function recordList<T extends Record<string, unknown>>(
  query: ListQuery,
  limit: number,
  { sums = [], distinct = [] }: { sums?: readonly string[]; distinct?: readonly string[] } = {},
  { optional }: { optional?: (error: unknown) => boolean } = {},
): Promise<{ rows: T[]; truncated: boolean; tally: Tally }> {
  const bad = [...sums, ...distinct].find((k) => !NAME.test(k));
  if (bad !== undefined) throw new Error(`recordList: "${bad}" is not a column name`);
  const inner = `SELECT ${query.select} FROM ${query.from} WHERE ${query.where}`;
  try {
    const rows = await q<T>(`${inner} ORDER BY ${query.order} LIMIT ${Math.max(0, Math.trunc(limit)) + 1}`, ...query.params);
    if (rows.length <= limit) return { rows, truncated: false, tally: fromRows(rows, sums, distinct) };
    const cols = [...sums.map((k) => `SUM(t.${k}) AS s_${k}`), ...distinct.map((k) => `COUNT(DISTINCT t.${k}) AS d_${k}`)];
    const [all] = await q<Record<string, unknown>>(`SELECT ${["COUNT(*) AS n", ...cols].join(", ")} FROM (${inner}) t`, ...query.params);
    return {
      rows: rows.slice(0, limit),
      truncated: true,
      tally: {
        n: num(all?.n),
        sums: Object.fromEntries(sums.map((k) => [k, num(all?.[`s_${k}`])])),
        distinct: Object.fromEntries(distinct.map((k) => [k, num(all?.[`d_${k}`])])),
      },
    };
  } catch (error) {
    if (optional?.(error)) return { rows: [], truncated: false, tally: fromRows([], sums, distinct) };
    throw error;
  }
}
