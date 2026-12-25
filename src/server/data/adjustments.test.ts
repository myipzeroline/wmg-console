import { beforeEach, describe, expect, test, vi } from "vitest";

/*
 * The adjustment pages' loader: the database is replaced by rows a test hands over, the session by a staff
 * member the test picks. Its SQL ran read-only against the live schema while it was written.
 */
type Call = { sql: string; params: unknown[] };
const calls: Call[] = [];
let answer: (sql: string) => unknown[] = () => [];
vi.mock("@/server/db", () => ({
  q: async (sql: string, ...params: unknown[]) => {
    calls.push({ sql, params });
    return answer(sql);
  },
  tolerateMissingTable: async <T,>(read: () => Promise<T>, fallback: T) => {
    try {
      return await read();
    } catch (error) {
      if ((error as { errno?: number }).errno === 1146) return fallback;
      throw error;
    }
  },
}));
let permissions: string[] = ["reports.view"];
vi.mock("@/server/session", () => ({
  requireEmployee: async () => ({ id: 1, username: "s", name: "s", roleId: null, roleName: null, permissions, isOwner: false, totpEnabled: false, mustChangePassword: false }),
}));
vi.mock("next/cache", () => ({ io: async () => undefined }));

const { getAdjustments } = await import("./adjustments");

const SUMMARY = { n: 30, adds: "20", added: "100000", deducts: "10", deducted: "-20000", members: 12 };
const row = (i: number) => ({ id: 100 - i, at: 1_000_000 - i, user_id: 3, name: "Dara", phone: "012345678", wallet: "balance", amount: 5_000, after: 8_000, note: "ฝากไม่เข้า", staff: "admin1" });
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i));
const summaryCall = () => calls.find((c) => c.sql.includes("COUNT("))!;
const pageCall = () => calls.find((c) => c.sql.includes("ORDER BY"))!;

beforeEach(() => {
  calls.length = 0;
  permissions = ["reports.view"];
  answer = (sql) => (sql.includes("COUNT(") ? [SUMMARY] : rows(26));
});

describe("the credit adjustments page", () => {
  test("a page of 25: newest first; the 26th row read only tells there is an older page", async () => {
    const d = await getAdjustments("credit", { per: "25", page: "2" });
    expect(pageCall().sql).toContain("FROM transactions t");
    expect(pageCall().sql).toContain("ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?");
    expect(pageCall().params.slice(-2)).toEqual([26, 25]);
    expect(d.older).toBe(true);
    expect(d.rows).toHaveLength(25);
  });

  test("the last page: no older one", async () => {
    answer = (sql) => (sql.includes("COUNT(") ? [SUMMARY] : rows(5));
    const d = await getAdjustments("credit", { per: "25", page: "2" });
    expect(d.older).toBe(false);
    expect(d.rows).toHaveLength(5);
  });

  test("the view narrows the list, never the tiles", async () => {
    const d = await getAdjustments("credit", { view: "deduct" });
    const whereOf = (sql: string) => sql.slice(sql.indexOf(" WHERE "));
    expect(whereOf(pageCall().sql)).toContain("t.amount < 0");
    expect(whereOf(summaryCall().sql)).not.toContain("t.amount < 0");
    expect(summaryCall().sql).toContain("COUNT(DISTINCT t.user_id)");
    expect(d.summary).toEqual({ n: 30, adds: 20, added: 100_000, deducts: 10, deducted: -20_000, net: 80_000, members: 12 });
  });

  test("a staff member who may not contact members sees phones masked, and member links and the CSV only with their rights", async () => {
    const d = await getAdjustments("credit", {});
    expect(d.rows[0]).toMatchObject({ phone: "012-xxx-678", before: 3_000, after: 8_000 });
    expect(d.members).toBe(false);
    expect(d.canExport).toBe(false);
    permissions = ["reports.view", "members.contact", "members.view", "reports.export"];
    const full = await getAdjustments("credit", {});
    expect(full.rows[0].phone).toBe("012345678");
    expect(full.members).toBe(true);
    expect(full.canExport).toBe(true);
  });

  test("each row comes with the reference the member's history shows (none on adjustments from before)", async () => {
    answer = (sql) => (sql.includes("COUNT(") ? [SUMMARY] : [{ ...row(0), ref: "0194f1d2-7c3a-7b11-8000-0123456789ab" }, { ...row(1), ref: null }]);
    const d = await getAdjustments("credit", {});
    expect(pageCall().sql).toContain("t.ref");
    expect(d.rows.map((r) => r.ref)).toEqual(["0194f1d2-7c3a-7b11-8000-0123456789ab", null]);
  });

  test("the CSV reads up to its limit from the first page, whatever page the screen was on", async () => {
    await getAdjustments("credit", { page: "3" }, 20_000);
    expect(pageCall().params.slice(-2)).toEqual([20_001, 0]);
  });
});

describe("the points adjustments page", () => {
  test("reads the points ledger, which has no wallet", async () => {
    await getAdjustments("points", {});
    expect(pageCall().sql).toContain("FROM point_moves p");
    expect(pageCall().sql).toContain("p.kind = 'adjust'");
    expect(pageCall().sql).toContain("NULL AS wallet");
    expect(summaryCall().sql).toContain("FROM point_moves p");
  });

  test("before the points' table exists: an empty page, not an error", async () => {
    answer = () => {
      throw Object.assign(new Error("Table 'point_moves' doesn't exist"), { errno: 1146 });
    };
    const d = await getAdjustments("points", {});
    expect(d.rows).toEqual([]);
    expect(d.summary).toMatchObject({ n: 0, added: 0, deducted: 0, net: 0 });
    expect(d.older).toBe(false);
  });
});
