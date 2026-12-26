import { expect, test } from "vitest";
import { slowQueryLine, slowWaitLine } from "@/server/db";

test("a query slower than the limit is noted with its first 200 characters on one line, never its values", () => {
  const sql = `SELECT d.id, d.amount
               FROM deposits d WHERE d.status = ? AND d.user_id = ?`;
  expect(slowQueryLine(sql, 812.4, 500)).toBe("[db] slow query 812 ms: SELECT d.id, d.amount FROM deposits d WHERE d.status = ? AND d.user_id = ?");
  expect(slowQueryLine(`SELECT ${"x, ".repeat(200)}1`, 900, 500)).toHaveLength("[db] slow query 900 ms: ".length + 200);
});

test("a quick query is not noted, and a limit of 0 turns the notes off", () => {
  expect(slowQueryLine("SELECT 1", 499, 500)).toBeNull();
  expect(slowQueryLine("SELECT 1", 5_000, 0)).toBeNull();
});

test("the wait for a connection is its own line, past its own limit: opening one far from the database is not a slow query", () => {
  // A new connection to a database ~70 ms away takes about seven round trips: half a second is no fault of the SQL.
  expect(slowWaitLine(540, 2_000)).toBeNull();
  expect(slowWaitLine(2_310.6, 2_000)).toBe("[db] waited 2311 ms for a database connection (pool full, or the database slow to answer)");
  expect(slowWaitLine(9_000, 0)).toBeNull();
});
