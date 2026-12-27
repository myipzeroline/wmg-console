import { beforeEach, expect, test, vi } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import { maskPhone } from "@/domain/banks";
import { requestRef } from "@/domain/reference";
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

// Whether deposits have the staff note column (migration 43): a test can take it away.
let staffNotes = true;
vi.mock("@/server/data/staff-notes", () => ({ staffNotesReady: async () => staffNotes }));

const { cashSummary } = await import("./cash-summary");

const R = { ...th.admin.reports, lang: "th" as const, t: th };
const W = R.cashsummary;
const I = W.items;
// One who may see members' contacts (the finance report's rule for phones).
const viewer = { id: 1, username: "s", name: "s", roleId: null, roleName: null, permissions: ["reports.view", "members.contact"], isOwner: false, totpEnabled: false, mustChangePassword: false };
const today = { from: "2026-12-26", to: "2026-12-26", startMs: dayStartMs("2026-12-26"), endMs: dayStartMs("2026-12-27"), days: 1, bucket: "day" as const, period: "today" as const, whole: true };
const noon = dayStartMs("2026-12-26") + 12 * 3_600_000;

const uuid = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
/** The items as the database hands them back, newest first: a top-up, a QR deposit, a withdrawal paid by hand, one sent through a gateway, an old deduction. */
const rawItems = [
  { kind: "added", id: 123, ref: uuid(1), at: noon + 4, amount: 1_000, name: "", phone: "0812345671", staff: "nok", a_bank: null, a_no: null, a_name: null, gw: null, note: "20.24" },
  { kind: "auto", id: 41, ref: uuid(2), at: noon + 3, amount: 990, name: "Vanna", phone: "0812345672", staff: null, a_bank: "aba", a_no: "001234567890", a_name: "SITE ACCOUNT", gw: "QR Gateway", note: "" },
  { kind: "hand", id: 11, ref: uuid(3), at: noon + 2, amount: -25_000, name: "Rith", phone: "0812345673", staff: "aom", a_bank: "acleda", a_no: "000111222333", a_name: "SITE ACCOUNT", gw: null, note: "19,48" },
  { kind: "gateway", id: 12, ref: null, at: noon + 1, amount: -5_000, name: "Dara", phone: null, staff: "nok", a_bank: null, a_no: null, a_name: null, gw: "KHQR Pay", note: null },
  { kind: "deducted", id: 54, ref: null, at: noon, amount: -1_000, name: "Sok", phone: "012345678", staff: "lek", a_bank: null, a_no: null, a_name: null, gw: null, note: "KAT" },
];
let items: unknown[] = [];

const groups = (sql: string): unknown[] => {
  // The items, one query of every kind (it reads the same tables as the groups below).
  if (sql.includes("UNION ALL")) return items;
  if (sql.includes("FROM deposits d") && sql.includes("GROUP BY d.reviewed_by"))
    return [
      { staff: null, n: 55, amount: 11_900_000 },
      { staff: 7, n: 3, amount: 440_000 },
    ];
  if (sql.includes("FROM withdrawals w") && sql.includes("GROUP BY w.reviewed_by"))
    return [
      // nok paid five by hand, one of them a gateway's partial payout ($60 of it the gateway's).
      { staff: 7, hand: 1, n: 5, amount: 2_300_000, by_hand: 2_240_000, split: 1 },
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
  items = [];
  staffNotes = true;
  asked.length = 0;
  depositsWaiting.mockClear();
  withdrawalsWaiting.mockClear();
});

test("the day's money in groups: in and out and the difference, how deposits came, how withdrawals went, staff credit, what waits now", async () => {
  const t = await cashSummary(today, noon, viewer, R, 2_000);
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
  const t = await cashSummary(today, noon, viewer, R, 2_000);
  expect(t.rows).toEqual([
    { staff: "aom", deposits: 0, depositsN: 0, byHand: 0, byHandN: 0, gateway: 6_000_000, gatewayN: 8, added: 0, addedN: 0, deducted: 0, deductedN: 0 },
    { staff: "nok", deposits: 440_000, depositsN: 3, byHand: 2_240_000, byHandN: 5, gateway: 60_000, gatewayN: 0, added: 300_000, addedN: 5, deducted: 50_000, deductedN: 1 },
  ]);
  expect(t.columns.filter((c) => c.key !== "staff").every((c) => c.total)).toBe(true);
});

test("every money query is of the period and leaves simulated members out", async () => {
  await cashSummary(today, noon, viewer, R, 2_000);
  // The grouped reads (the items, one query of them all, have their own test).
  const money = asked.filter((a) => /FROM (deposits|withdrawals|transactions) /.test(a.sql) && !a.sql.includes("status = 'pending'") && !a.sql.includes("UNION ALL"));
  expect(money).toHaveLength(3);
  for (const a of money) {
    expect(a.sql).toContain("u.is_simulated = 0");
    expect(a.params).toEqual([today.startMs, today.endMs]);
  }
});

test("a past day: no figures for what waits now, and nothing asked about it", async () => {
  const t = await cashSummary(today, today.endMs + 3_600_000, viewer, R, 2_000);
  expect(t.figures?.some((f) => f.group === W.groups.waiting)).toBe(false);
  expect(depositsWaiting).not.toHaveBeenCalled();
  expect(withdrawalsWaiting).not.toHaveBeenCalled();
});

test("a day with nothing: zeros, no rows, no staff to look up", async () => {
  answer = (sql) => (sql.includes("status = 'pending'") ? [{ d: 0, w: 0 }] : []);
  const t = await cashSummary(today, noon, viewer, R, 2_000);
  expect(t.figures?.filter((f) => f.kind === "baht").every((f) => f.value === 0)).toBe(true);
  expect(t.rows).toEqual([]);
  expect(asked.some((a) => a.sql.includes("FROM employees"))).toBe(false);
  // The table says why it is empty while money came in by itself.
  expect(t.empty).toBe(W.noStaff);
});

test("every item the figures count, newest first: how it came or went, in plus and out minus, who did it and through which account", async () => {
  items = rawItems;
  const t = await cashSummary(today, noon, viewer, R, 2_000);
  const [part] = t.parts ?? [];
  expect([part.key, part.title, part.empty, part.note]).toEqual(["items", I.title, I.empty, I.note]);
  expect(part.columns.map((c) => [c.key, c.kind])).toEqual([
    ["at", "datetime"],
    ["kind", "text"],
    ["ref", "text"],
    ["name", "text"],
    ["phone", "text"],
    ["amount", "baht"],
    ["staff", "text"],
    ["account", "text"],
    ["note", "text"],
  ]);
  expect(part.rows).toEqual([
    { at: noon + 4, kind: I.kinds.added, ref: uuid(1), name: "", phone: "0812345671", amount: 1_000, staff: "nok", account: "", note: "20.24" },
    // Money that came in by itself has no one's name; the account it landed in reads as on the deposits list.
    { at: noon + 3, kind: I.kinds.auto, ref: uuid(2), name: "Vanna", phone: "0812345672", amount: 990, staff: I.auto, account: "ABA ··7890 SITE ACCOUNT", note: "" },
    { at: noon + 2, kind: I.kinds.hand, ref: uuid(3), name: "Rith", phone: "0812345673", amount: -25_000, staff: "aom", account: "ACLEDA ··2333 SITE ACCOUNT", note: "19,48" },
    // A request from before references keeps its old name; a gateway's payout names the gateway.
    { at: noon + 1, kind: I.kinds.gateway, ref: requestRef("WD", 12, null), name: "Dara", phone: null, amount: -5_000, staff: "nok", account: "KHQR Pay", note: "" },
    // An adjustment from before references has none.
    { at: noon, kind: I.kinds.deducted, ref: "", name: "Sok", phone: "012345678", amount: -1_000, staff: "lek", account: "", note: "KAT" },
  ]);
  expect(part.rowTones).toEqual([null, null, "out", "out", "out"]);
  expect(part.truncated).toBe(false);
});

test("the items are read as the figures are: approval or payment time, adjustments when made, simulated members out, one more row than the limit", async () => {
  await cashSummary(today, noon, viewer, R, 2);
  const read = asked.find((a) => a.sql.includes("UNION ALL"));
  expect(read).toBeDefined();
  const sql = read?.sql ?? "";
  expect(sql).toContain("d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ?");
  // The payment itself, and a gateway's part of a payout staff finished by hand.
  expect(sql.match(/w\.status = 'approved' AND w\.reviewed_at >= \? AND w\.reviewed_at < \?/g)).toHaveLength(2);
  expect(sql).toContain("w.payout_status = 'partial_success'");
  expect(sql).toContain("t.type = 'adjust' AND t.created_at >= ? AND t.created_at < ?");
  expect(sql.match(/u\.is_simulated = 0/g)).toHaveLength(4);
  expect(sql).toMatch(/ORDER BY at DESC, id DESC LIMIT 3$/);
  expect(read?.params).toEqual([today.startMs, today.endMs, today.startMs, today.endMs, today.startMs, today.endMs, today.startMs, today.endMs]);
});

test("more items than the limit: cut, and the count is every item, a partial payout's two parts counted", async () => {
  items = rawItems.slice(0, 3);
  const t = await cashSummary(today, noon, viewer, R, 2);
  const [part] = t.parts ?? [];
  expect(part.rows).toHaveLength(2);
  expect(part.rowTones).toHaveLength(2);
  expect(part.truncated).toBe(true);
  // 58 deposits, 13 withdrawals (one of them in two parts), 5 top-ups and 1 deduction.
  expect(part.count).toBe(58 + 13 + 1 + 5 + 1);
});

test("phones masked unless the viewer may see members' contacts", async () => {
  items = [rawItems[0]];
  const t = await cashSummary(today, noon, { ...viewer, permissions: ["reports.view"] }, R, 2_000);
  expect(t.parts?.[0].rows[0].phone).toBe(maskPhone("0812345671"));
});

test("a database without the staff note column (before migration 43): the items still read, a deposit's note alone", async () => {
  staffNotes = false;
  await cashSummary(today, noon, viewer, R, 2_000);
  const read = asked.find((a) => a.sql.includes("UNION ALL"));
  expect(read?.sql).not.toContain("staff_note");
  expect(read?.sql).toContain("d.note");
});

test("a payout by hand never names a gateway as its account, even one it was first sent to (its own account or nothing)", async () => {
  await cashSummary(today, noon, viewer, R, 2_000);
  const sql = asked.find((a) => a.sql.includes("UNION ALL"))?.sql ?? "";
  expect(sql).toContain("IF(COALESCE(w.payout_method, 'manual') = 'manual', NULL, g.name)");
});

test("an adjustment of nothing is no item, as the figures count it neither added nor deducted", async () => {
  await cashSummary(today, noon, viewer, R, 2_000);
  const sql = asked.find((a) => a.sql.includes("UNION ALL"))?.sql ?? "";
  expect(sql).toContain("t.type = 'adjust' AND t.created_at >= ? AND t.created_at < ? AND t.amount <> 0");
});
