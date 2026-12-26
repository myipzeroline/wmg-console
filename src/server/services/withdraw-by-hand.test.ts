import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * Staff paying a withdrawal by hand (approveWithdrawal with what they typed): the bank's reference number is
 * what they must give, and no slip. The database is replaced by one pending withdrawal; what is checked is
 * whether it is paid, and what is written.
 */
const writes: { sql: string; params: unknown[] }[] = [];
const audits: unknown[][] = [];
vi.mock("@/server/db", () => ({
  q: async () => [],
  q1: async () => ({ id: 7, user_id: 3, amount: 60_000, status: "pending", payout_status: null, payout_at: null, payout_paid: null, ref: "01a2-0450" }),
  run: async (sql: string, ...params: unknown[]) => {
    writes.push({ sql, params });
    return { lastId: 0, affected: 1 };
  },
  tx: async <T,>(work: () => Promise<T>) => work(),
  tolerateMissingTable: async <T,>(read: () => Promise<T>) => read(),
  json: { parse: (v: unknown, fallback: unknown) => (typeof v === "string" ? JSON.parse(v) : fallback) },
}));
vi.mock("@/i18n/server", () => ({ errorsT: async () => th.errors, serverI18n: async () => ({ lang: "th", t: th }) }));
vi.mock("./banks", () => ({ payoutAccounts: async () => [], bankMove: async () => undefined }));
vi.mock("./push", () => ({ queuePush: async () => undefined }));
vi.mock("./request-refs", () => ({ numberRequest: async () => null }));
vi.mock("./audit", () => ({ audit: async (...args: unknown[]) => void audits.push(args) }));

const { approveWithdrawal } = await import("./finance");
const now = Date.UTC(2026, 11, 26, 3, 0);

beforeEach(() => {
  writes.length = 0;
  audits.length = 0;
});

test("paid by hand with the bank's reference and no slip: the withdrawal is paid, the reference kept as typed", async () => {
  expect(await approveWithdrawal(7, 2, now, "203.0.113.9", null, { transferRef: "  FT 2612 0450 " })).toEqual({ ok: true, ref: "01a2-0450" });
  const paid = writes.find((w) => w.sql.includes("UPDATE withdrawals SET status = 'approved'"));
  expect(paid?.params).toContain("FT 2612 0450");
  expect(audits[0]?.[1]).toBe("withdraw.approve");
});

test("without the bank's reference (under 4 characters) nothing is paid", async () => {
  expect(await approveWithdrawal(7, 2, now, null, null, { transferRef: "12" })).toEqual({ ok: false, error: th.errors.admin.withdrawRefRequired });
  expect(writes).toEqual([]);
});
