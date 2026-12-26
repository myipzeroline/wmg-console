import { beforeEach, expect, test, vi } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import th from "@/i18n/locales/th";

/*
 * The day's money (/reports/cashsummary): the database answers each grouped query by what it reads (a test hands the
 * groups over); what is checked is what the report makes of them. Stored units: $1 = 1,000 units.
 */
let answer: (sql: string) => unknown[] = () => [];
const asked: { sql: string; params: unknown[] }[] = [];
vi.mock("@/server/db", () => ({
  q: async (sql: string, ...params: unknown[]) => (asked.push({ sql, params }), answer(sql)),
  tolerateMissingTable: async <T,>(read: () => Promise<T>) => read(),
  json: { parse: (v: unknown, fallback: unknown) => (typeof v === "string" ? JSON.parse(v) : fallback) },
}));

// What waits is counted as the deposits and withdrawals lists count it (money in from LINE no deposit took included).
const depositsWaiting = vi.fn(async () => 4);
const withdrawalsWaiting = vi.fn(async () => 3);
vi.mock("@/server/services/finance", () => ({ depositsWaiting: () => depositsWaiting(), withdrawalsWaiting: () => withdrawalsWaiting() }));

const { cashSummary } = await import("./cash-summary");

const R = { ...th.admin.reports, lang: "th" as const, t: th };
const W = R.cashsummary;
const today = { from: "2026-12-26", to: "2026-12-26", startMs: dayStartMs("2026-12-26"), endMs: dayStartMs("2026-12-27"), days: 1, bucket: "day" as const, period: "today" as const, whole: true };
const noon = dayStartMs("2026-12-26") + 12 * 3_600_000;

const groups = (sql: string): unknown[] => {
  if (sql.includes("FROM deposits d") && sql.includes("GROUP BY d.reviewed_by"))
    return [
      { staff: null, n: 55, amount: 11_900_000 },
      { staff: 7, n: 3, amount: 440_000 },
    ];
  if (sql.includes("FROM withdrawals w") && sql.includes("GROUP BY w.reviewed_by"))
    return [
      // nok paid five by hand, one of them a gateway's partial payout ($60 of it the gateway's).
      { staff: 7, hand: 1, n: 5, amount: 2_300_000, by_hand: 2_240_000 },
      { staff: 9, hand: 0, n: 8, amount: 6_000_000, by_hand: 0 },
    ];
  if (sql.includes("t.type = 'adjust'")) return [{ staff: 7, adds: 5, added: 300_000, deducts: 1, deducted: 50_000 }];
  if (sql.includes("status = 'pending'")) return [{ d: 2, w: 1 }];
  if (sql.includes("FROM employees"))
    return [
      { id: 7, name: "nok" },
      { id: 9, name: "aom" },
    ];
  return [];
};

beforeEach(() => {
  answer = groups;
  asked.length = 0;
  depositsWaiting.mockClear();
  withdrawalsWaiting.mockClear();
});

test("the day's money in groups: in and out and the difference, how deposits came, how withdrawals went, staff credit, what waits now", async () => {
  const t = await cashSummary(today, noon, R);
  expect(t.figures?.map((f) => [f.group, f.key, f.value, f.sub ?? null])).toEqual([
    [W.groups.money, "deposits", 12_340_000, "58 รายการ"],
    [W.groups.money, "withdrawals", 8_300_000, "13 รายการ"],
    [W.groups.money, "net", 4_040_000, null],
    [W.groups.deposits, "auto", 11_900_000, "55 รายการ"],
    [W.groups.deposits, "byStaff", 440_000, "3 รายการ"],
    // The partial one's gateway part is the gateway's money; it is counted where it was finished (by hand).
    [W.groups.withdrawals, "gateway", 6_060_000, "8 รายการ"],
    [W.groups.withdrawals, "byHand", 2_240_000, "5 รายการ"],
    [W.groups.adjust, "added", 300_000, "5 ครั้ง"],
    [W.groups.adjust, "deducted", 50_000, "1 ครั้ง"],
    [W.groups.waiting, "pendingDeposits", 4, null],
    [W.groups.waiting, "pendingWithdrawals", 3, null],
  ]);
  expect(t.figures?.find((f) => f.key === "net")?.signed).toBe(true);
});

test("one row per staff member, most money handled first; what came in by itself is in no one's row", async () => {
  const t = await cashSummary(today, noon, R);
  expect(t.rows).toEqual([
    { staff: "aom", deposits: 0, depositsN: 0, byHand: 0, byHandN: 0, gateway: 6_000_000, gatewayN: 8, added: 0, addedN: 0, deducted: 0, deductedN: 0 },
    { staff: "nok", deposits: 440_000, depositsN: 3, byHand: 2_240_000, byHandN: 5, gateway: 60_000, gatewayN: 0, added: 300_000, addedN: 5, deducted: 50_000, deductedN: 1 },
  ]);
  expect(t.columns.filter((c) => c.key !== "staff").every((c) => c.total)).toBe(true);
});

test("every money query is of the period and leaves simulated members out", async () => {
  await cashSummary(today, noon, R);
  const money = asked.filter((a) => /FROM (deposits|withdrawals|transactions) /.test(a.sql) && !a.sql.includes("status = 'pending'"));
  expect(money).toHaveLength(3);
  for (const a of money) {
    expect(a.sql).toContain("u.is_simulated = 0");
    expect(a.params).toEqual([today.startMs, today.endMs]);
  }
});

test("a past day: no figures for what waits now, and nothing asked about it", async () => {
  const t = await cashSummary(today, today.endMs + 3_600_000, R);
  expect(t.figures?.some((f) => f.group === W.groups.waiting)).toBe(false);
  expect(depositsWaiting).not.toHaveBeenCalled();
  expect(withdrawalsWaiting).not.toHaveBeenCalled();
});

test("a day with nothing: zeros, no rows, no staff to look up", async () => {
  answer = (sql) => (sql.includes("status = 'pending'") ? [{ d: 0, w: 0 }] : []);
  const t = await cashSummary(today, noon, R);
  expect(t.figures?.filter((f) => f.kind === "baht").every((f) => f.value === 0)).toBe(true);
  expect(t.rows).toEqual([]);
  expect(asked.some((a) => a.sql.includes("FROM employees"))).toBe(false);
  // The table says why it is empty while money came in by itself.
  expect(t.empty).toBe(W.noStaff);
});
