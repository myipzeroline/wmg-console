import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";
import { FILE_ROWS } from "@/domain/reports";

/*
 * The members' wallet ledger's CSV (/transactions/export): the database is replaced by rows a test hands over,
 * the session by a staff member the test picks, the audit log by a spy.
 * Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.
 */
let answer: (sql: string) => unknown[] = () => [];
vi.mock("@/server/db", () => ({ q: async (sql: string) => answer(sql) }));
let signedIn = true;
let permissions: string[] = ["finance.view", "reports.view", "reports.export"];
const viewer = () => ({ id: 5, username: "s", name: "s", roleId: null, roleName: null, permissions, isOwner: false, totpEnabled: false, mustChangePassword: false });
vi.mock("@/server/session", () => ({
  getEmployee: async () => (signedIn ? viewer() : null),
  employeeFor: async (need: string) => (signedIn && permissions.includes(need) ? viewer() : null),
  requireEmployee: async () => viewer(),
}));
vi.mock("next/cache", () => ({ io: async () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/i18n/server", () => ({ serverI18n: async () => ({ lang: "th", t: th }) }));
const audit = vi.fn();
vi.mock("@/server/services/audit", () => ({ audit: (...args: unknown[]) => audit(...args) }));

const { GET } = await import("@/app/[lang]/(panel)/transactions/export/route");

const at = Date.UTC(2026, 11, 26, 3, 0); // 10:00 Bangkok
const ROWS = [
  { id: 2, user_id: 3, wallet: "balance", type: "deposit", amount: 150_000, balance_after: 150_000, ref: "DP-1", note: null, created_at: at, name: "Dara", phone: "012345678", staff: null },
  { id: 1, user_id: 4, wallet: "cashback", type: "withdraw", amount: -50_000, balance_after: 10_000, ref: null, note: "=SUM(A1)", created_at: at, name: "Sok", phone: "098765432", staff: "admin1" },
];
// The whole filter, counted a moment apart from the rows (a move came in between): not a cut file.
const SUMMARY = { n: 9, members: 4, money_in: "400000", money_out: "-120000" };
const get = (query = "?from=2026-12-26&to=2026-12-26") => GET(new Request(`http://console.test/transactions/export${query}`));
const lines = async (res: Response) => (await res.text()).replace(/^﻿/, "").trim().split("\r\n");

beforeEach(() => {
  signedIn = true;
  permissions = ["finance.view", "reports.view", "reports.export"];
  answer = (sql) => (sql.includes("COUNT(*)") ? [SUMMARY] : ROWS);
  audit.mockClear();
});

test("no staff session: not found; no right to export, or no right to see the ledger: forbidden, and nothing written", async () => {
  signedIn = false;
  expect((await get()).status).toBe(404);
  signedIn = true;
  permissions = ["finance.view", "reports.view"];
  expect((await get()).status).toBe(403);
  permissions = ["reports.view", "reports.export"];
  expect((await get()).status).toBe(403);
  expect(audit).not.toHaveBeenCalled();
});

test("every row of the filter, then the net under the amounts and the summary of the whole filter", async () => {
  const res = await get();
  expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
  expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="transactions-2026-12-26-2026-12-26.csv"');
  expect(await lines(res)).toEqual([
    "เวลา,สมาชิก,เบอร์โทร,ประเภทรายการ,กระเป๋า,จำนวน (USD),คงเหลือ (USD),อ้างอิง,หมายเหตุ,พนักงาน",
    "2026-12-26 10:00:00,Dara,012-xxx-678,ฝากเงิน,กระเป๋าหลัก,150.00,150.00,DP-1,,",
    "2026-12-26 10:00:00,Sok,098-xxx-432,ถอนเงิน,ยอดเสียคืน,-50.00,10.00,,'=SUM(A1),admin1",
    "",
    "รวม,,,,,280.00,,,,",
    "",
    "สรุป,เงินเข้า-ออกกระเป๋าสมาชิก,26 ธันวาคม 2569",
    "เงินเข้า (USD),400.00,",
    "เงินออก (USD),-120.00,",
    "สุทธิ (USD),280.00,",
    "สมาชิก,4,9 รายการ",
  ]);
  expect(audit).toHaveBeenCalledWith(5, "report.export", "transactions", { from: "2026-12-26", to: "2026-12-26", type: undefined, wallet: undefined, q: undefined, rows: 2 });
});

test("a word on the last line when the filter had more rows than one file holds", async () => {
  const many = Array.from({ length: FILE_ROWS + 1 }, (_, i) => ({ ...ROWS[0], id: i + 1 }));
  answer = (sql) => (sql.includes("COUNT(*)") ? [{ ...SUMMARY, n: FILE_ROWS + 1 }] : many);
  const all = await lines(await get());
  expect(all.at(-1)).toBe('"ไฟล์นี้มี 50,000 แถวแรกจากทั้งหมด 50,001 แถว เลือกช่วงให้สั้นลงเพื่อดาวน์โหลดครบ"');
});

test("the ledger page: turning to page 2 of the same filter doesn't count its totals again", async () => {
  const { getLedger } = await import("@/server/data/ledger");
  let counted = 0;
  answer = (sql) => {
    if (sql.includes("COUNT(*)")) {
      counted++;
      return [SUMMARY];
    }
    return ROWS;
  };
  await getLedger({ from: "2026-12-20", to: "2026-12-26", q: "page-turn" });
  await getLedger({ from: "2026-12-20", to: "2026-12-26", q: "page-turn", page: "2" });
  expect(counted).toBe(1);
});
