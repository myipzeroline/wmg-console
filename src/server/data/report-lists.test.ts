import { beforeEach, expect, test, vi } from "vitest";

/*
 * A report's record list: the rows a page or a file shows, and what every row of the period adds up to.
 * The database is replaced by answers a test hands over; every query asked is kept to look at.
 */
const asked: { sql: string; params: unknown[] }[] = [];
let answer: (sql: string) => unknown[] = () => [];
vi.mock("@/server/db", () => ({
  q: async (sql: string, ...params: unknown[]) => {
    asked.push({ sql, params });
    return answer(sql);
  },
}));

const { recordList } = await import("./report-lists");

const query = {
  select: "x.user_id AS uid, x.prize AS a",
  from: "wheel_spins x JOIN users u ON u.id = x.user_id",
  where: "x.created_at >= ? AND x.created_at < ?",
  order: "x.id DESC",
  params: [100, 200],
};
const ROWS = [
  { uid: 1, a: 10 },
  { uid: 1, a: null },
  { uid: null, a: 5 },
];

beforeEach(() => {
  asked.length = 0;
  answer = () => ROWS;
});

test("all rows read: the totals are the rows' own, and nothing else is asked", async () => {
  const out = await recordList(query, 5, { sums: ["a"], distinct: ["uid"] });
  expect(out.rows).toEqual(ROWS);
  expect(out.truncated).toBe(false);
  expect(out.tally).toEqual({ n: 3, sums: { a: 15 }, distinct: { uid: 1 } });
  expect(asked).toHaveLength(1);
  expect(asked[0].sql).toBe(
    "SELECT x.user_id AS uid, x.prize AS a FROM wheel_spins x JOIN users u ON u.id = x.user_id WHERE x.created_at >= ? AND x.created_at < ? ORDER BY x.id DESC LIMIT 6",
  );
  expect(asked[0].params).toEqual([100, 200]);
});

test("rows cut: the totals come from the same query summed over every row of the period", async () => {
  answer = (sql) => (sql.startsWith("SELECT COUNT(*)") ? [{ n: 7, s_a: "40", d_uid: 4 }] : ROWS);
  const out = await recordList(query, 2, { sums: ["a"], distinct: ["uid"] });
  expect(out.rows).toEqual(ROWS.slice(0, 2));
  expect(out.truncated).toBe(true);
  expect(out.tally).toEqual({ n: 7, sums: { a: 40 }, distinct: { uid: 4 } });
  expect(asked).toHaveLength(2);
  expect(asked[1].sql).toBe(
    "SELECT COUNT(*) AS n, SUM(t.a) AS s_a, COUNT(DISTINCT t.uid) AS d_uid FROM (SELECT x.user_id AS uid, x.prize AS a FROM wheel_spins x JOIN users u ON u.id = x.user_id WHERE x.created_at >= ? AND x.created_at < ?) t",
  );
  expect(asked[1].params).toEqual([100, 200]);
});

test("rows cut over an empty sum: zero, not nothing", async () => {
  answer = (sql) => (sql.startsWith("SELECT COUNT(*)") ? [{ n: 3, s_a: null }] : ROWS);
  expect((await recordList(query, 2, { sums: ["a"] })).tally).toEqual({ n: 3, sums: { a: 0 }, distinct: {} });
});

test("a table not there yet reads as an empty list when the report says it may be missing", async () => {
  answer = () => {
    throw Object.assign(new Error("no table"), { errno: 1146 });
  };
  const optional = (e: unknown) => (e as { errno?: number }).errno === 1146;
  expect(await recordList(query, 2, { sums: ["a"], distinct: ["uid"] }, { optional })).toEqual({
    rows: [],
    truncated: false,
    tally: { n: 0, sums: { a: 0 }, distinct: { uid: 0 } },
  });
  await expect(recordList(query, 2, { sums: ["a"] })).rejects.toThrow("no table");
});

test("names to sum or count that are not plain column names are refused before anything is asked", async () => {
  await expect(recordList(query, 2, { sums: ["a); DROP TABLE x; --"] })).rejects.toThrow();
  expect(asked).toHaveLength(0);
});
