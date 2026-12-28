import { beforeEach, expect, test, vi } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import { bucketsOf } from "@/domain/periods";
import th from "@/i18n/locales/th";

/*
 * The headline figures of the reports built in reports.ts (money, members, promotions, games, staff). The database answers by what a query reads (a test hands
 * the rows over), the day summaries come from a stub: what is checked is what the builders make of them.
 * Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.
 */
let answer: (sql: string) => unknown[] = () => [];
/** Every query the builders sent, with its parameters, in order. */
const asked: { sql: string; params: unknown[] }[] = [];
vi.mock("@/server/db", () => ({
  q: async (sql: string, ...params: unknown[]) => (asked.push({ sql, params }), answer(sql)),
  tolerateMissingTable: async <T,>(read: () => Promise<T>) => read(),
  json: { parse: (v: unknown, fallback: unknown) => (typeof v === "string" ? JSON.parse(v) : fallback) },
}));
vi.mock("next/cache", () => ({ io: async () => undefined }));
vi.mock("@/server/services/settings", () => ({ getSettings: async () => ({ activities: { missions: { missions: [] } } }) }));
let statDays: unknown[] = [];
let statUsers: unknown[] = [];
let statPlayers = 0;
vi.mock("@/server/stats/store", () => ({
  rangeStats: async () => ({ days: statDays, users: async () => statUsers, players: async () => statPlayers, playersPerDay: async () => new Map() }),
}));

// Whether deposits have the staff note column (migration 43): a test can take it away.
let staffNotes = true;
vi.mock("@/server/data/staff-notes", () => ({ staffNotesReady: async () => staffNotes }));

const { activityFigures, buildReport, dailyFigures } = await import("./reports");
const { REPORT_FILTERS } = await import("@/domain/report-filters");

const R = { ...th.admin.reports, lang: "th" as const, t: th };
const viewer = { id: 1, username: "s", name: "s", roleId: null, roleName: null, permissions: ["reports.view"], isOwner: false, totpEnabled: false, mustChangePassword: false };
const period = { from: "2026-12-26", to: "2026-12-26", startMs: dayStartMs("2026-12-26"), endMs: dayStartMs("2026-12-27"), days: 1, bucket: "day" as const, period: "today" as const, whole: true };
const now = dayStartMs("2026-12-26") + 3_600_000;

beforeEach(() => {
  answer = () => [];
  asked.length = 0;
  staffNotes = true;
  statDays = [];
  statUsers = [];
  statPlayers = 0;
});

test("deposits and withdrawals: what was approved, their difference, what waits and what was refused, over the whole period", async () => {
  answer = (sql) =>
    sql.includes("GROUP BY")
      ? [
          { kind: "deposit", status: "approved", n: 58, amount: "125000", bonus: "5000" },
          { kind: "deposit", status: "pending", n: 2, amount: "3000", bonus: 0 },
          { kind: "deposit", status: "rejected", n: 1, amount: "1000", bonus: "100" },
          { kind: "withdraw", status: "approved", n: 12, amount: "48000", bonus: 0 },
          { kind: "withdraw", status: "pending", n: 1, amount: "500", bonus: 0 },
          // Staff credit adjustments: added by hand and deducted (always done when made).
          { kind: "add", status: "approved", n: 39, amount: "102579", bonus: 0 },
          { kind: "deduct", status: "approved", n: 1, amount: "-1000", bonus: 0 },
        ]
      : [];
  const t = await buildReport("finance", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "deposits", label: "ฝากสำเร็จ", value: 125_000, kind: "baht", sub: "58 รายการ" },
    { key: "withdrawals", label: "ถอนสำเร็จ", value: 48_000, kind: "baht", sub: "12 รายการ" },
    // Deposits less withdrawals, as every report counts them: the adjustments have figures of their own.
    { key: "net", label: "ฝากลบถอน", value: 77_000, kind: "baht", signed: true },
    { key: "added", label: "เติมมือ", value: 102_579, kind: "baht", sub: "39 รายการ" },
    { key: "deducted", label: "หักมือ", value: 1_000, kind: "baht", sub: "1 รายการ" },
    { key: "pending", label: "รอตรวจ", value: 3, kind: "int", sub: "ฝาก 2 · ถอน 1" },
    { key: "rejected", label: "ปฏิเสธ", value: 1, kind: "int", sub: "ฝาก 1 · ถอน 0" },
    { key: "bonus", label: "โบนัสที่ให้ (ฝากสำเร็จ)", value: 5_000, kind: "baht" },
  ]);
  // The bonus column's total is every row's, as listed; the count is every request of the period.
  expect(t.totals).toEqual({ bonus: 5_100 });
  expect(t.count).toBe(114);
});

test("the daily and monthly figures: money in and out and its difference, play, and the website's results signed", () => {
  const c = R.daily.cols;
  expect(dailyFigures({ deposits: 900_000, withdrawals: 1_000_000, turnover: 5_000_000, ggr: 120_000, ngr: -30_000 }, R)).toEqual([
    { key: "deposits", label: c.deposits, value: 900_000, kind: "baht" },
    { key: "withdrawals", label: c.withdrawals, value: 1_000_000, kind: "baht" },
    { key: "cash", label: "ฝากลบถอน", value: -100_000, kind: "baht", signed: true },
    { key: "turnover", label: c.turnover, value: 5_000_000, kind: "baht" },
    { key: "ggr", label: c.ggr, value: 120_000, kind: "baht", signed: true },
    { key: "ngr", label: c.ngr, value: -30_000, kind: "baht", signed: true },
  ]);
});

test("an empty period reads zeros, and no rate where nothing could be divided", async () => {
  const t = await buildReport("registrations", period, now, viewer, R, 2_000);
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([
    ["joined", 0, undefined],
    ["referred", 0, undefined],
    ["ftd", 0, undefined],
    ["ftdAmount", 0, undefined],
  ]);
});

const at = dayStartMs("2026-12-26") + 1_800_000;

test("bets: the rows and their totals as the query reads them (refunded and voided stakes as 0), members counted, and the website's result is the members' turned round", async () => {
  const row = { created_at: at, txn_id: "T1", product_id: "PG", game_code: "g1", kind: "bet", name: "Dara", phone: null, product: "PG Soft", game: "Mahjong" };
  answer = (sql) =>
    sql.includes("FROM game_txns")
      ? [
          { ...row, uid: 1, status: "SETTLED", bet: 10_000, payout: 2_000, net: -8_000 },
          { ...row, uid: 2, txn_id: "T2", status: "REFUND", bet: 0, payout: 0, net: 0 },
        ]
      : [];
  const t = await buildReport("bets", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "rows", label: "จำนวนรายการ", value: 2, kind: "int", sub: "2 คน" },
    { key: "bet", label: "แทง", value: 10_000, kind: "baht" },
    { key: "payout", label: "จ่าย", value: 2_000, kind: "baht" },
    { key: "web", label: "ได้เสีย (เว็บ)", value: 8_000, kind: "baht", signed: true },
  ]);
  expect(t.totals).toEqual({ bet: 10_000, payout: 2_000, net: -8_000 });
  expect(t.rows.map((x) => [x.txnId, x.status, x.bet, x.payout, x.net])).toEqual([
    ["T1", "ได้ผลแล้ว", 10_000, 2_000, -8_000],
    ["T2", "คืนเงิน", 0, 0, 0],
  ]);
});

test("staff: how many, their sign-ins and failed ones, everything they did, and their credit adjustments", async () => {
  answer = (sql) =>
    sql.includes("FROM employee_auth_log")
      ? [
          { user_id: 7, event: "login", n: 4, last: at },
          { user_id: 8, event: "login_failed", n: 2, last: at },
        ]
      : sql.includes("FROM audit_log")
        ? [
            { actor_id: 7, name: "admin1", action: "member.adjust", n: 2 },
            { actor_id: 7, name: "admin1", action: "deposit.approve", n: 3 },
            { actor_id: 8, name: "admin2", action: "settings.update", n: 1 },
          ]
        : sql.includes("FROM employees")
          ? [
              { id: 7, name: "admin1" },
              { id: 8, name: "admin2" },
            ]
          : [];
  const t = await buildReport("staff", period, now, viewer, R, 2_000);
  expect(t.figures?.map((f) => [f.label, f.value])).toEqual([
    ["พนักงาน", 2],
    ["เข้าระบบ", 4],
    ["เข้าระบบไม่สำเร็จ", 2],
    ["รวมรายการ", 6],
    ["ปรับยอด", 2],
  ]);
});

test("the tournament: places, the prizes, what was paid, and what is still to pay (skipped places owe nothing)", async () => {
  const result = { week_key: "2026-12-21", user_id: 3, bets: 100_000, note: null, decided_at: at, name: "ก", phone: null, staff: null };
  answer = (sql) =>
    sql.includes("FROM tournament_results")
      ? [
          { ...result, id: 1, place: 1, prize: 50_000, status: "paid" },
          { ...result, id: 2, place: 2, prize: 20_000, status: "pending" },
          { ...result, id: 3, place: 3, prize: 10_000, status: "skipped" },
        ]
      : [];
  const t = await buildReport("tournament", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "rows", label: "จำนวนรายการ", value: 3, kind: "int" },
    { key: "prize", label: "รางวัล", value: 80_000, kind: "baht" },
    { key: "paid", label: "จ่ายแล้ว", value: 50_000, kind: "baht" },
    { key: "pending", label: "รอจ่าย", value: 20_000, kind: "baht" },
  ]);
});

test("promotions and coupons: the deposit bonuses and the coupons apart, each with how often, and both together", async () => {
  answer = (sql) =>
    sql.includes("FROM promotions p")
      ? [{ title: "ฝากแรก", active: 1, claims: 3, members: 2, bonus: "15000" }]
      : sql.includes("FROM vouchers v")
        ? [{ code: "NEW50", active: 1, value: 5_000, used: 4, max_uses: 10, uses: 2 }]
        : sql.includes("FROM voucher_redemptions")
          ? [{ uses: 2, value: "10000", vouchers: 1 }]
          : [];
  const t = await buildReport("promotions", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "bonus", label: "โบนัสเงินฝาก", value: 15_000, kind: "baht", sub: "3 ครั้ง" },
    { key: "voucher", label: "คูปอง", value: 10_000, kind: "baht", sub: "2 ครั้ง" },
    { key: "amount", label: "มูลค่าที่จ่าย", value: 25_000, kind: "baht" },
  ]);
});

test("weekly cashback: what was paid back, the net losses it came from, and how many members", async () => {
  const row = { created_at: at, week_key: "2026-12-14", bp: 500, name: "ก", phone: null };
  answer = (sql) =>
    sql.includes("FROM cashback_weekly")
      ? [
          { ...row, uid: 1, net_loss: 100_000, amount: 5_000 },
          { ...row, uid: 2, net_loss: 40_000, amount: 2_000 },
        ]
      : [];
  const t = await buildReport("weeklycashback", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "amount", label: "ยอดคืน", value: 7_000, kind: "baht", sub: "2 รายการ" },
    { key: "netLoss", label: "ยอดเสียสุทธิ", value: 140_000, kind: "baht" },
    { key: "members", label: "สมาชิก", value: 2, kind: "int" },
  ]);
});

test("weekly cashback with its table or its grant missing reads as an empty report", async () => {
  answer = (sql) => {
    if (sql.includes("FROM cashback_weekly")) throw Object.assign(new Error("denied"), { errno: 1142 });
    return [];
  };
  const t = await buildReport("weeklycashback", period, now, viewer, R, 2_000);
  expect(t.rows).toEqual([]);
  expect(t.figures?.map((f) => f.value)).toEqual([0, 0, 0]);
});

test("the activities' figures: each activity with what it gave, and all the credit paid", () => {
  const c = R.activities.cols;
  expect(activityFigures({ spins: 5, wheelPaid: 3_000, checkins: 4, checkinPoints: 40, missions: 2, missionPoints: 20, trades: 1, shopPaid: 1_000, levelUps: 1, levelPaid: 5_000 }, R)).toEqual([
    { key: "spins", label: c.spins, value: 5, kind: "int", sub: "รางวัลวงล้อ $3.00" },
    { key: "checkins", label: c.checkins, value: 4, kind: "int", sub: "แต้มเช็คอิน 40" },
    { key: "missions", label: c.missions, value: 2, kind: "int", sub: "แต้มภารกิจ 20" },
    { key: "trades", label: c.trades, value: 1, kind: "int", sub: "เครดิตที่แลก $1.00" },
    { key: "levelUps", label: c.levelUps, value: 1, kind: "int", sub: "โบนัสเลื่อนระดับ $5.00" },
    { key: "paid", label: "เครดิตที่จ่ายรวม", value: 9_000, kind: "baht" },
  ]);
});

test("first deposits are not called a rate of the period's sign-ups: they come from members who signed up earlier too", async () => {
  const [day] = bucketsOf({ ...period, bucket: "day" });
  statDays = [{ _id: day.key, members: 2, referred: 1, ftd: { n: 5, sum: 100_000 } }];
  const t = await buildReport("registrations", period, now, viewer, R, 2_000);
  expect(t.figures).toEqual([
    { key: "joined", label: "สมัครใหม่", value: 2, kind: "int" },
    { key: "referred", label: "มาจากการแนะนำ", value: 1, kind: "int" },
    { key: "ftd", label: "ฝากครั้งแรก", value: 5, kind: "int" },
    { key: "ftdAmount", label: "ยอดฝากครั้งแรก", value: 100_000, kind: "baht" },
  ]);
});

test("coupons past the list's 300: the figures and the totals count every coupon used in the period", async () => {
  const listed = Array.from({ length: 301 }, (_, i) => ({ code: `C${i}`, active: 1, value: 100, used: 1, max_uses: 1, uses: 1 }));
  answer = (sql) =>
    sql.includes("FROM promotions p")
      ? [{ title: "ฝากแรก", active: 1, claims: 3, members: 2, bonus: "15000" }]
      : sql.includes("FROM vouchers v")
        ? listed
        : sql.includes("FROM voucher_redemptions")
          ? [{ uses: 450, value: "45000", vouchers: 500 }]
          : [];
  const t = await buildReport("promotions", period, now, viewer, R, 2_000);
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([
    ["bonus", 15_000, "3 ครั้ง"],
    ["voucher", 45_000, "450 ครั้ง"],
    ["amount", 60_000, undefined],
  ]);
  expect(t.totals).toEqual({ uses: 453, amount: 60_000 });
  expect(t.rows.length).toBe(301);
  expect(t.truncated).toBe(true);
  expect(t.count).toBe(501);
});

test("top players past the table's 200: everyone who played is counted, and the money tiles say they are the top 200's", async () => {
  statUsers = Array.from({ length: 200 }, (_, i) => ({ u: i + 1, bets: 1_000, houseWin: 100, dep: 500, wd: 200 }));
  statPlayers = 350;
  const t = await buildReport("players", period, now, viewer, R, 2_000);
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([
    ["players", 350, "ตารางแสดง 200 อันดับแรก"],
    ["turnover", 200_000, "200 อันดับแรก"],
    ["web", 20_000, "200 อันดับแรก"],
    ["deposits", 100_000, "200 อันดับแรก"],
    ["withdrawals", 40_000, "200 อันดับแรก"],
  ]);
});

test("top players all in the table: no lines about the top", async () => {
  statUsers = [{ u: 1, bets: 1_000, houseWin: 100, dep: 500, wd: 200 }];
  statPlayers = 1;
  const t = await buildReport("players", period, now, viewer, R, 2_000);
  expect(t.figures?.every((f) => f.sub === undefined)).toBe(true);
});

test("top depositors past the table's 100: every member who deposited is counted, and the money tiles say they are the top 100's", async () => {
  const top = Array.from({ length: 100 }, (_, i) => ({ user_id: i + 1, name: "ก", phone: null, n: 2, total: "1000", last: at }));
  answer = (sql) => (sql.includes("COUNT(DISTINCT d.user_id)") ? [{ n: 150 }] : sql.includes("GROUP BY d.user_id") ? top : []);
  const t = await buildReport("topmoney", period, now, viewer, R, 2_000);
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([
    ["members", 150, "ตารางแสดง 100 อันดับแรก"],
    ["deposits", 100_000, "100 อันดับแรก · 200 ครั้ง"],
    ["withdrawals", 0, "100 อันดับแรก · 0 ครั้ง"],
    ["net", 100_000, "100 อันดับแรก"],
  ]);
});

test("deposits and withdrawals narrowed to refused withdrawals found by a search: only withdrawals are read, the rows and the tally alike, with % and _ as typed", async () => {
  answer = (sql) => (sql.includes("GROUP BY") ? [{ kind: "withdraw", status: "rejected", n: 2, amount: "3000", bonus: 0 }] : []);
  const t = await buildReport("finance", period, now, viewer, R, 2_000, { kind: "withdraw", status: "rejected", q: "50%_" });
  expect(asked).toHaveLength(2);
  expect(asked.some((a) => a.sql.includes("FROM deposits"))).toBe(false);
  for (const a of asked) {
    expect(a.sql).toContain("w.status = ?");
    expect(a.sql).toContain("u.name LIKE ?");
    expect(a.params.slice(0, 3)).toEqual([period.startMs, period.endMs, "rejected"]);
    expect(a.params).toContain("%50\\%\\_%");
  }
  // Only the tiles the filter leaves room for; one kind and one status add up, so the amounts have a total.
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([["rejected", 2, "$3.00"]]);
  expect(t.totals).toEqual({ bonus: 0, amount: 3_000 });
  expect(t.columns.find((c) => c.key === "amount")?.total).toBe(true);
  expect(t.count).toBe(2);
});

test("deposits only: no withdrawals read, no tiles of theirs, and the amounts of mixed statuses not added up", async () => {
  const t = await buildReport("finance", period, now, viewer, R, 2_000, { kind: "deposit" });
  expect(asked.some((a) => a.sql.includes("FROM withdrawals"))).toBe(false);
  expect(t.figures?.map((f) => f.key)).toEqual(["deposits", "pending", "rejected", "bonus"]);
  expect(t.totals).toEqual({ bonus: 0 });
  expect(t.columns.find((c) => c.key === "amount")?.total).toBeUndefined();
});

test("bets of one provider that went back, found by a transaction: read by them, the totals the same", async () => {
  const t = await buildReport("bets", period, now, viewer, R, 2_000, { product: "PGSOFT", status: "back", q: "T-1" });
  const [read] = asked.filter((a) => a.sql.includes("FROM game_txns"));
  expect(read.sql).toContain("t.product_id = ? AND t.status IN ('REFUND', 'REJECT', 'VOID') AND (u.name LIKE ? OR u.phone LIKE ? OR t.txn_id = ?)");
  expect(read.params).toEqual([period.startMs, period.endMs, "PGSOFT", "%T-1%", "%T-1%", "T-1"]);
  // Stakes that went back read as 0: only how many is left to show.
  expect(t.figures?.map((x) => x.key)).toEqual(["rows"]);
});

test("every list report reads its search: the filter reaches each builder, its value as a parameter", async () => {
  for (const id of Object.keys(REPORT_FILTERS) as (keyof typeof REPORT_FILTERS)[]) {
    asked.length = 0;
    await buildReport(id, period, now, viewer, R, 2_000, { q: "Dara" });
    expect(asked.some((a) => a.sql.includes("LIKE ?") && a.params.includes("%Dara%")), id).toBe(true);
  }
});

test("no filter adds nothing: deposits, withdrawals and staff adjustments read by the period alone, all three parts", async () => {
  await buildReport("finance", period, now, viewer, R, 2_000);
  const [rows] = asked;
  expect(rows.sql).toContain("WHERE d.created_at >= ? AND d.created_at < ? AND d.status IN ('pending','approved','rejected'))");
  expect(rows.sql).toContain("WHERE w.created_at >= ? AND w.created_at < ?)");
  expect(rows.sql).toContain("WHERE t.created_at >= ? AND t.created_at < ? AND t.type = 'adjust' AND t.amount <> 0) ORDER BY created_at DESC");
  expect(rows.params).toEqual([period.startMs, period.endMs, period.startMs, period.endMs, period.startMs, period.endMs]);
  asked.length = 0;
  await buildReport("bets", period, now, viewer, R, 2_000);
  expect(asked[0].sql).toContain("WHERE t.created_at >= ? AND t.created_at < ? ORDER BY t.id DESC");
  expect(asked[0].params).toEqual([period.startMs, period.endMs]);
});

test("the bets' status choices cover every status a game transaction can have, each once", async () => {
  const seen: string[] = [];
  for (const status of REPORT_FILTERS.bets?.statuses ?? []) {
    asked.length = 0;
    await buildReport("bets", period, now, viewer, R, 2_000, { status });
    const where = asked[0].sql.split(" WHERE ")[1]?.split(" ORDER BY ")[0] ?? "";
    seen.push(...[...where.matchAll(/'([A-Z]+)'/g)].map((m) => m[1]));
  }
  expect(seen.sort()).toEqual(Object.keys(R.bets.status).sort());
});

test("bets still waiting for their result: how many and what is staked, no result yet to show", async () => {
  const t = await buildReport("bets", period, now, viewer, R, 2_000, { status: "open" });
  expect(t.figures?.map((x) => x.key)).toEqual(["rows", "bet"]);
});

test("deposits and withdrawals: each withdrawal's row is marked to show apart (its words in red), deposits not", async () => {
  const row = { id: 1, ref: null, created_at: now, reviewed_at: null, status: "pending", amount: 1_000, bonus: 0, name: "Dara", phone: null, reviewer: null, note: null };
  answer = (sql) => (sql.includes("GROUP BY") ? [] : [{ ...row, kind: "deposit" }, { ...row, id: 2, kind: "withdraw" }, { ...row, id: 3, kind: "deposit" }]);
  const t = await buildReport("finance", period, now, viewer, R, 2_000);
  expect(t.rowTones).toEqual([null, "out", null]);
});

test("deposits and withdrawals: a refused row is void whatever its kind, other withdrawals and deductions out, each row's state for its badge", async () => {
  const row = { ref: null, created_at: now, reviewed_at: now, bonus: 0, name: "Dara", phone: null, reviewer: "bii", note: null };
  answer = (sql) =>
    sql.includes("GROUP BY")
      ? []
      : [
          { ...row, id: 1, kind: "deposit", status: "approved", amount: 2_000 },
          { ...row, id: 2, kind: "withdraw", status: "approved", amount: 20_000 },
          { ...row, id: 3, kind: "withdraw", status: "rejected", amount: 7_100 },
          { ...row, id: 4, kind: "deposit", status: "rejected", amount: 5_000 },
          { ...row, id: 5, kind: "withdraw", status: "pending", amount: 3_000 },
          { ...row, id: 6, kind: "deduct", status: "approved", amount: -1_000 },
        ];
  const t = await buildReport("finance", period, now, viewer, R, 2_000);
  expect(t.rowTones).toEqual([null, "out", "void", "void", "out", "out"]);
  expect(t.stateTones).toEqual(["done", "done", "refused", "refused", "wait", "done"]);
  expect(t.columns.find((c) => c.key === "status")?.state).toBe(true);
  // The words stay as they were: the CSV and every other reader get the same rows.
  expect(t.rows.map((r) => r.status)).toEqual(["อนุมัติ", "อนุมัติ", "ปฏิเสธ", "ปฏิเสธ", "รอตรวจ", "อนุมัติ"]);
});

test("staff credit adjustments are rows of the list: เติมมือ and หักมือ by who made them, the note they typed, deductions in red", async () => {
  const base = { created_at: now, reviewed_at: now, status: "approved", bonus: 0, name: "Dara", phone: null };
  answer = (sql) =>
    sql.includes("GROUP BY")
      ? []
      : [
          { ...base, kind: "add", id: 123, ref: "01900000-0000-7000-8000-00000000000f", amount: 1_000, reviewer: "Nok", note: "20.24" },
          // An adjustment from before references has none (never a deposit's old name).
          { ...base, kind: "deduct", id: 54, ref: null, amount: -1_000, reviewer: "lek", note: "KAT" },
        ];
  const t = await buildReport("finance", period, now, viewer, R, 2_000);
  expect(t.rows).toEqual([
    { at: now, kind: "เติมมือ", ref: "01900000-0000-7000-8000-00000000000f", name: "Dara", phone: "-", amount: 1_000, bonus: 0, status: "อนุมัติ", reviewer: "Nok", reviewedAt: now, note: "20.24" },
    { at: now, kind: "หักมือ", ref: "", name: "Dara", phone: "-", amount: -1_000, bonus: 0, status: "อนุมัติ", reviewer: "lek", reviewedAt: now, note: "KAT" },
  ]);
  expect(t.rowTones).toEqual([null, "out"]);
});

test("เติม/หักมือ alone: only adjustments read, their figures alone (no หักมือ without deductions), their amounts added up", async () => {
  answer = (sql) => (sql.includes("GROUP BY") ? [{ kind: "add", status: "approved", n: 3, amount: "5000", bonus: 0 }] : []);
  const t = await buildReport("finance", period, now, viewer, R, 2_000, { kind: "adjust" });
  expect(asked.some((a) => /FROM (deposits|withdrawals) /.test(a.sql))).toBe(false);
  expect(asked.every((a) => a.sql.includes("t.type = 'adjust'"))).toBe(true);
  expect(t.figures?.map((f) => [f.key, f.value, f.sub])).toEqual([["added", 5_000, "3 รายการ"]]);
  expect(t.totals).toEqual({ bonus: 0, amount: 5_000 });
  expect(t.columns.find((c) => c.key === "amount")?.total).toBe(true);
  expect(t.count).toBe(3);
});

test("a status other than approved leaves adjustments out; approved keeps them", async () => {
  await buildReport("finance", period, now, viewer, R, 2_000, { status: "pending" });
  expect(asked.some((a) => a.sql.includes("FROM transactions"))).toBe(false);
  asked.length = 0;
  await buildReport("finance", period, now, viewer, R, 2_000, { status: "approved" });
  expect(asked.some((a) => a.sql.includes("FROM transactions"))).toBe(true);
});

test("the transfer time typed as a note finds the top-up, and an amount finds it either way", async () => {
  await buildReport("finance", period, now, viewer, R, 2_000, { kind: "adjust", q: "20.24" });
  expect(asked).toHaveLength(2);
  for (const a of asked) {
    expect(a.sql).toContain("t.note LIKE ?");
    expect(a.sql).toContain("-t.amount = ?");
    expect(a.params).toContain("%20.24%");
    expect(a.params).toContain(20_240);
  }
});

test("the note column holds what staff typed: a staff deposit's reference and a payout's transfer reference beside the note", async () => {
  await buildReport("finance", period, now, viewer, R, 2_000);
  const [rows] = asked;
  expect(rows.sql).toContain("CONCAT_WS(' · ', d.staff_note, d.note) AS note");
  expect(rows.sql).toContain("CONCAT_WS(' · ', w.transfer_ref, w.note) AS note");
});

test("เติม/หักมือ with a status adjustments never have (waiting, refused): nothing read, nothing listed, no figures", async () => {
  for (const status of ["pending", "rejected"]) {
    asked.length = 0;
    const t = await buildReport("finance", period, now, viewer, R, 2_000, { kind: "adjust", status });
    expect(asked, status).toEqual([]);
    expect(t.rows).toEqual([]);
    expect(t.count).toBe(0);
    expect(t.figures).toEqual([]);
  }
});

test("a database without the staff note column (before migration 43): deposits still listed and searched, their note alone", async () => {
  staffNotes = false;
  await buildReport("finance", period, now, viewer, R, 2_000, { q: "Dara" });
  for (const a of asked) expect(a.sql).not.toContain("staff_note");
  expect(asked[0].sql).toContain("d.note");
});

test("the search reaches every note the list shows: a deposit's and a withdrawal's own beside what staff typed", async () => {
  await buildReport("finance", period, now, viewer, R, 2_000, { q: "ไม่ได้โบนัส" });
  const rows = asked.find((a) => a.sql.includes("ORDER BY created_at DESC"))?.sql ?? "";
  for (const col of ["d.note", "d.staff_note", "w.note", "w.transfer_ref", "t.note"]) expect(rows).toContain(`${col} LIKE ?`);
});
