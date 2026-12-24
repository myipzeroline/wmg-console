import { beforeEach, expect, test, vi } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import th from "@/i18n/locales/th";

/*
 * What the activity record reports make of their rows: the database is replaced by rows a test hands over
 * (by the table the query reads), the builders themselves run as they do on the page. Their SQL runs
 * against MariaDB elsewhere (a read-only check against the live schema while they were written).
 */
const rows = new Map<string, unknown[]>();
vi.mock("@/server/db", () => ({
  q: async (sql: string) => {
    for (const [table, list] of rows) if (sql.includes(`FROM ${table} `)) return list;
    return [];
  },
  tolerateMissingTable: async <T>(read: () => Promise<T>) => read(),
  json: { parse: (v: unknown, fallback: unknown) => (typeof v === "string" ? JSON.parse(v) : fallback) },
}));

const { checkins, commissions, missions, promoClaims, wheel } = await import("./reports-more");

const R = { ...th.admin.reports, lang: "th" as const, t: th };
// A staff member who may not contact members: phone numbers come out masked.
const viewer = {
  id: 1,
  username: "s",
  name: "s",
  roleId: null,
  roleName: null,
  permissions: ["reports.view"],
  isOwner: false,
  totpEnabled: false,
  mustChangePassword: false,
};
const period = {
  from: "2026-12-01",
  to: "2026-12-23",
  startMs: dayStartMs("2026-12-01"),
  endMs: dayStartMs("2026-12-24"),
  days: 23,
  bucket: "day" as const,
  period: "custom" as const,
  whole: true,
};
const at = Date.UTC(2026, 11, 22, 5, 0);

beforeEach(() => rows.clear());

test("a spin shows the slot counted from one, and says when it won nothing", async () => {
  rows.set("wheel_spins", [
    { created_at: at, cost: 10, slot: 0, prize: 50_00, ref: "WH1", name: "สมชาย", phone: "0812345678" },
    { created_at: at - 1, cost: 10, slot: 2, prize: 0, ref: "WH2", name: "สมชาย", phone: "0812345678" },
  ]);
  const t = await wheel(period, viewer, R);
  expect(t.rows).toEqual([
    { at, name: "สมชาย", phone: "081-xxx-5678", cost: 10, slot: "ช่องที่ 1", prize: 50_00, ref: "WH1" },
    { at: at - 1, name: "สมชาย", phone: "081-xxx-5678", cost: 10, slot: "ช่องที่ 3 · ลองใหม่", prize: 0, ref: "WH2" },
  ]);
});

test("a check-in shows the day of its streak", async () => {
  rows.set("member_checkins", [{ created_at: at, streak_day: 3, points: 5, name: "วิภา", phone: null }]);
  expect((await checkins(period, viewer, R)).rows).toEqual([{ at, name: "วิภา", phone: null, day: "วันที่ 3 จาก 7", points: 5 }]);
});

test("a mission is named by its kind and target as set now; one deleted since says so with its id", async () => {
  rows.set("member_missions", [
    { created_at: at, mission_id: "dep1", points: 20, name: "ก", phone: null },
    { created_at: at, mission_id: "spin3", points: 5, name: "ก", phone: null },
    { created_at: at, mission_id: "gone", points: 5, name: "ก", phone: null },
  ]);
  const set = [
    { id: "dep1", kind: "deposit", target: 500_00 },
    { id: "spin3", kind: "spin", target: 3 },
  ];
  expect((await missions(period, viewer, R, set)).rows.map((x) => x.mission)).toEqual(["ฝากเงินครบ $50", "หมุนวงล้อครบ 3", "ภารกิจที่ลบไปแล้ว (gone)"]);
});

test("a promotion taken: the turnover owed is the deposit and the bonus times the promotion's multiple", async () => {
  rows.set("promotion_claims", [
    { created_at: at, bonus: 50_00, title: "ฝากแรก 50%", turnover_x: 5, deposit: 100_00, name: "ข", phone: null },
    { created_at: at, bonus: 20_00, title: null, turnover_x: null, deposit: null, name: "ข", phone: null },
  ]);
  const t = await promoClaims(period, viewer, R);
  expect(t.rows.map((x) => [x.promotion, x.deposit, x.bonus, x.turnover])).toEqual([
    ["ฝากแรก 50%", 100_00, 50_00, 750_00],
    [null, null, 20_00, null],
  ]);
});

test("referral commission: the day of play it was paid for, read from its reference", async () => {
  rows.set("transactions", [
    { created_at: at, amount: 12_34, ref: "AFF2026-12-21", name: "ค", phone: null, friends: 4 },
    { created_at: at, amount: 1_00, ref: "something else", name: "ค", phone: null, friends: 4 },
  ]);
  const t = await commissions(period, viewer, R);
  expect(t.rows.map((x) => [x.day, x.friends, x.amount])).toEqual([
    [dayStartMs("2026-12-21"), 4, 12_34],
    [null, 4, 1_00],
  ]);
});
