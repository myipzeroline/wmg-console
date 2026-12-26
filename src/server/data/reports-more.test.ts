import { beforeEach, expect, test, vi } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import { SCREEN_ROWS } from "@/domain/reports";
import th from "@/i18n/locales/th";

/*
 * What the activity record reports make of their rows: the database is replaced by rows a test hands over
 * (by the table the query reads), the builders themselves run as they do on the page. Their SQL runs
 * against MariaDB elsewhere (a read-only check against the live schema while they were written).
 */
const rows = new Map<string, unknown[]>();
/** Every query the builders sent, with its parameters, in order. */
const asked: { sql: string; params: unknown[] }[] = [];
vi.mock("@/server/db", () => ({
  q: async (sql: string, ...params: unknown[]) => {
    asked.push({ sql, params });
    for (const [table, list] of rows) if (sql.includes(`FROM ${table} `)) return list;
    return [];
  },
  tolerateMissingTable: async <T>(read: () => Promise<T>) => read(),
  json: { parse: (v: unknown, fallback: unknown) => (typeof v === "string" ? JSON.parse(v) : fallback) },
}));

const { checkins, commissions, expenses, firstDeposits, memberEdits, missions, points, promoClaims, providers, referrers, signIns, vouchers, wheel } = await import("./reports-more");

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

beforeEach(() => {
  rows.clear();
  asked.length = 0;
});

test("a spin shows the slot counted from one, and says when it won nothing", async () => {
  rows.set("wheel_spins", [
    { created_at: at, cost: 10, slot: 0, prize: 50_00, ref: "WH1", name: "สมชาย", phone: "0812345678" },
    { created_at: at - 1, cost: 10, slot: 2, prize: 0, ref: "WH2", name: "สมชาย", phone: "0812345678" },
  ]);
  const t = await wheel(period, viewer, R, SCREEN_ROWS);
  expect(t.rows).toEqual([
    { at, name: "สมชาย", phone: "081-xxx-5678", cost: 10, slot: "ช่องที่ 1", prize: 50_00, ref: "WH1" },
    { at: at - 1, name: "สมชาย", phone: "081-xxx-5678", cost: 10, slot: "ช่องที่ 3 · ลองใหม่", prize: 0, ref: "WH2" },
  ]);
});

test("a check-in shows the day of its streak", async () => {
  rows.set("member_checkins", [{ created_at: at, streak_day: 3, points: 5, name: "วิภา", phone: null }]);
  expect((await checkins(period, viewer, R, SCREEN_ROWS)).rows).toEqual([{ at, name: "วิภา", phone: null, day: "วันที่ 3 จาก 7", points: 5 }]);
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
  expect((await missions(period, viewer, R, set, SCREEN_ROWS)).rows.map((x) => x.mission)).toEqual(["ฝากเงินครบ $50", "หมุนวงล้อครบ 3", "ภารกิจที่ลบไปแล้ว (gone)"]);
});

test("a promotion taken: the turnover owed as the query works it out ((deposit + bonus) × the promotion's multiple), none without a deposit", async () => {
  rows.set("promotion_claims", [
    { created_at: at, bonus: 50_00, title: "ฝากแรก 50%", deposit: 100_00, turnover: 750_00, name: "ข", phone: null, uid: 4 },
    { created_at: at, bonus: 20_00, title: null, deposit: null, turnover: null, name: "ข", phone: null, uid: 4 },
  ]);
  const t = await promoClaims(period, viewer, R, SCREEN_ROWS);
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
  const t = await commissions(period, viewer, R, SCREEN_ROWS);
  expect(t.rows.map((x) => [x.day, x.friends, x.amount])).toEqual([
    [dayStartMs("2026-12-21"), 4, 12_34],
    [null, 4, 1_00],
  ]);
});

test("first deposits over an empty period: no members, nothing deposited, and no average to show", async () => {
  const t = await firstDeposits(period, viewer, R, SCREEN_ROWS);
  expect(t.figures).toEqual([
    { key: "members", label: "สมาชิก", value: 0, kind: "int" },
    { key: "amount", label: "ยอดฝากแรก", value: 0, kind: "baht" },
    { key: "average", label: "เฉลี่ยต่อคน", value: null, kind: "baht" },
  ]);
});

test("first deposits: how many members, what they first deposited, and the average per member", async () => {
  rows.set("users", [
    { name: "ก", phone: null, created_at: at - 7_200_000, first_deposit_at: at, amount: 30_000, campaign: null, referrer: null },
    { name: "ข", phone: null, created_at: at - 3_600_000, first_deposit_at: at, amount: 10_000, campaign: null, referrer: null },
  ]);
  const t = await firstDeposits(period, viewer, R, SCREEN_ROWS);
  expect(t.figures?.map((f) => [f.key, f.value])).toEqual([
    ["members", 2],
    ["amount", 40_000],
    ["average", 20_000],
  ]);
  expect(t.totals).toEqual({ amount: 40_000 });
  expect(t.count).toBe(2);
});

test("member edits: how many, of how many members and by how many staff, and how many of each kind", async () => {
  const row = (action: string, target: string, actor_id: number) => ({
    action,
    detail: null,
    created_at: at,
    target,
    actor: `staff${actor_id}`,
    actor_id,
    k_update: action === "member.update" ? 1 : 0,
    k_status: ["member.status", "member.close", "member.reopen"].includes(action) ? 1 : 0,
    k_password: action === "member.password" ? 1 : 0,
  });
  rows.set("audit_log", [row("member.update", "user:1", 7), row("member.status", "user:2", 7), row("member.close", "user:2", 7)]);
  const t = await memberEdits(period, viewer, R, SCREEN_ROWS);
  expect(t.figures).toEqual([
    { key: "rows", label: "จำนวนรายการ", value: 3, kind: "int", sub: "2 คน · พนักงาน 1 คน" },
    { key: "update", label: "แก้ข้อมูล", value: 1, kind: "int" },
    { key: "status", label: "เปลี่ยนสถานะ", value: 2, kind: "int" },
    { key: "password", label: th.admin.people.member.editKinds.password, value: 0, kind: "int" },
  ]);
});

test("the wheel: spins and members, points spent, credit won, and how many won with their share of spins", async () => {
  rows.set("wheel_spins", [
    { created_at: at, cost: 10, slot: 0, prize: 50_00, ref: "WH1", name: "สมชาย", phone: null, uid: 1, won: 1 },
    { created_at: at - 1, cost: 10, slot: 2, prize: 0, ref: "WH2", name: "สมชาย", phone: null, uid: 1, won: 0 },
    { created_at: at - 2, cost: 20, slot: 1, prize: 10_00, ref: "WH3", name: "วิภา", phone: null, uid: 2, won: 1 },
    { created_at: at - 3, cost: 20, slot: 3, prize: 0, ref: "WH4", name: "วิภา", phone: null, uid: 2, won: 0 },
  ]);
  const t = await wheel(period, viewer, R, SCREEN_ROWS);
  expect(t.figures).toEqual([
    { key: "rows", label: "จำนวนรายการ", value: 4, kind: "int", sub: "2 คน" },
    { key: "cost", label: "แต้มที่ใช้", value: 60, kind: "int" },
    { key: "prize", label: "เครดิตรางวัล", value: 60_00, kind: "baht" },
    { key: "wins", label: "ได้รางวัล", value: 2, kind: "int", sub: "50.0% ของครั้งที่หมุน" },
  ]);
  expect(t.totals).toEqual({ cost: 60, prize: 60_00 });
  expect(t.count).toBe(4);
});

test("a period with no spins: zeros, and no share of spins to show", async () => {
  const t = await wheel(period, viewer, R, SCREEN_ROWS);
  expect(t.figures?.at(-1)).toEqual({ key: "wins", label: "ได้รางวัล", value: 0, kind: "int" });
});

test("play per provider: bets and rounds, what was paid, and the website's result and margin, signed", async () => {
  rows.set("game_txns", [{ product_id: "PG", product: "PG Soft", players: 3, rounds: 10, bets: "100000", taken: "100000", paid: "80000" }]);
  rows.set("transfer_game_days", [{ product: "pussy888", players: 1, bets: "50000", house: "-10000" }]);
  const t = await providers(period, R);
  expect(t.figures).toEqual([
    { key: "bets", label: "ยอดเล่น", value: 150_000, kind: "baht", sub: "10 ตา" },
    { key: "payout", label: "จ่ายให้สมาชิก", value: 140_000, kind: "baht" },
    { key: "houseWin", label: "ได้เสีย (เว็บ)", value: 10_000, kind: "baht", signed: true },
    { key: "margin", label: "อัตรากำไร", value: 1 / 15, kind: "pct", signed: true },
  ]);
  expect(t.columns.filter((c) => c.signed).map((c) => c.key)).toEqual(["houseWin", "margin"]);
});

test("points: what members earned, what they spent or had taken, the net, and how many moves by how many members", async () => {
  rows.set("point_moves", [
    { created_at: at, kind: "deposit", amount: 30, balance_after: 30, note: null, ref: null, staff: null, name: "ก", phone: null, uid: 1, gained: 30, spent: 0 },
    { created_at: at, kind: "redeem", amount: -20, balance_after: 10, note: null, ref: null, staff: null, name: "ก", phone: null, uid: 1, gained: 0, spent: -20 },
  ]);
  const t = await points(period, viewer, R, SCREEN_ROWS);
  expect(t.figures).toEqual([
    { key: "gained", label: "แต้มที่ได้", value: 30, kind: "int" },
    { key: "spent", label: "แต้มที่ใช้หรือถูกหัก", value: -20, kind: "int" },
    { key: "net", label: "สุทธิ", value: 10, kind: "int" },
    { key: "rows", label: "จำนวนรายการ", value: 2, kind: "int", sub: "1 คน" },
  ]);
  expect(t.totals).toEqual({ points: 10 });
});

test("coupons used: how many uses by how many members, their value, and how many coupons", async () => {
  rows.set("voucher_redemptions", [
    { created_at: at, code: "NEW50", value: 50_00, note: null, name: "ก", phone: null, uid: 1, voucher_id: 9 },
    { created_at: at, code: "NEW50", value: 50_00, note: null, name: "ข", phone: null, uid: 2, voucher_id: 9 },
    { created_at: at, code: "VIP", value: 100_00, note: null, name: "ข", phone: null, uid: 2, voucher_id: 3 },
  ]);
  const t = await vouchers(period, viewer, R, SCREEN_ROWS);
  expect(t.figures).toEqual([
    { key: "rows", label: "จำนวนรายการ", value: 3, kind: "int", sub: "2 คน" },
    { key: "value", label: "มูลค่า", value: 200_00, kind: "baht" },
    { key: "codes", label: "คูปองที่ใช้", value: 2, kind: "int" },
  ]);
});

test("costs over a period without deposits: no share of deposits anywhere, not 0%", async () => {
  rows.set("transactions", [{ type: "bonus", n: 2, members: 1, total: 5_000 }]);
  const t = await expenses(period, { days: [] } as never, R);
  expect(t.totals).toEqual({ items: 2, amount: 5_000 });
  expect(t.figures?.find((f) => f.key === "share")?.value).toBe(null);
});

test("points narrowed to what members earned, found by a search: read by both, and only the tiles that can be other than zero", async () => {
  rows.set("point_moves", [{ created_at: at, kind: "deposit", amount: 50, balance_after: 50, note: null, ref: null, staff: null, name: "Dara", phone: null, uid: 1, gained: 50, spent: 0 }]);
  const t = await points(period, viewer, R, SCREEN_ROWS, { kind: "earned", q: "Da_ra" });
  expect(asked[0].sql).toContain("AND m.amount > 0 AND m.kind <> 'adjust' AND (u.name LIKE ? OR u.phone LIKE ?)");
  expect(asked[0].params).toEqual([period.startMs, period.endMs, "%Da\\_ra%", "%Da\\_ra%"]);
  expect(t.figures?.map((f) => f.key)).toEqual(["gained", "rows"]);
  // Staff adjustments go both ways: every tile.
  asked.length = 0;
  const adjusted = await points(period, viewer, R, SCREEN_ROWS, { kind: "adjust" });
  expect(asked[0].sql).toContain("AND m.kind = 'adjust'");
  expect(adjusted.figures?.map((f) => f.key)).toEqual(["gained", "spent", "net", "rows"]);
});

test("a member list cut at its limit: the totals' query reads the same search with the same parameters", async () => {
  const spin = { created_at: at, cost: 10, slot: 0, prize: 0, ref: "WH1", name: "Dara", phone: null };
  rows.set("wheel_spins", [spin, { ...spin, ref: "WH2" }]);
  await wheel(period, viewer, R, 1, { q: "50%" });
  expect(asked).toHaveLength(2);
  expect(asked[1].sql).toContain("COUNT(*) AS n");
  for (const a of asked) {
    expect(a.sql).toContain("AND (u.name LIKE ? OR u.phone LIKE ?)");
    expect(a.params).toEqual([period.startMs, period.endMs, "%50\\%%", "%50\\%%"]);
  }
});

test("member edits by one staff member, of one kind, of members found by a search: read by all three, and only that kind's tile", async () => {
  const t = await memberEdits(period, viewer, R, SCREEN_ROWS, { kind: "password", staff: 3, q: "081" });
  expect(asked[0].sql).toContain("AND a.action = 'member.password' AND a.actor_id = ? AND a.target IN (SELECT CONCAT('user:', u.id) FROM users u WHERE u.name LIKE ? OR u.phone LIKE ?)");
  expect(asked[0].params.slice(3)).toEqual([3, "%081%", "%081%"]);
  expect(t.figures?.map((f) => f.key)).toEqual(["rows", "password"]);
});

test("sign-ins of one event: read by it, and no tile for the other", async () => {
  const t = await signIns(period, viewer, R, SCREEN_ROWS, { event: "login_locked", q: "10.0.0" });
  expect(asked[0].sql).toContain("AND l.event = ? AND (l.identifier LIKE ? OR l.ip LIKE ?)");
  expect(asked[0].params.slice(2)).toEqual(["login_locked", "%10.0.0%", "%10.0.0%"]);
  expect(t.figures?.map((f) => f.key)).toEqual(["locked", "members", "ips"]);
});

test("promotions taken, of one promotion; coupons found by their code", async () => {
  await promoClaims(period, viewer, R, SCREEN_ROWS, { promo: 12 });
  expect(asked[0].sql).toContain("AND x.promotion_id = ?");
  expect(asked[0].params).toEqual([period.startMs, period.endMs, 12]);
  asked.length = 0;
  await vouchers(period, viewer, R, SCREEN_ROWS, { q: "NEWYEAR" });
  expect(asked[0].sql).toContain("AND (v.code LIKE ? OR u.name LIKE ? OR u.phone LIKE ?)");
});

test("referrers found by name, phone or referral code: the search's parameters come after the columns' own", async () => {
  await referrers(period, viewer, R, SCREEN_ROWS, { q: "AB12" });
  expect(asked[0].sql).toContain("AND (u.name LIKE ? OR u.phone LIKE ? OR u.ref_code LIKE ?)");
  expect(asked[0].params).toHaveLength(13);
  expect(asked[0].params.slice(-3)).toEqual(["%AB12%", "%AB12%", "%AB12%"]);
});
