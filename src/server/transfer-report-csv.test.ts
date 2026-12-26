import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * Pussy888's report CSV: the game's report is stubbed (its reader has its own checks); what is checked is the file
 * the route makes of it: the moves, then the whole filter's money moved in and out, as the strip reads it.
 * Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.
 */
let permissions: string[] = ["reports.view", "reports.export"];
const viewer = () => ({ id: 5, username: "s", name: "s", roleId: null, roleName: null, permissions, isOwner: false, totpEnabled: false, mustChangePassword: false });
vi.mock("@/server/session", () => ({
  getEmployee: async () => viewer(),
  employeeFor: async (need: string) => (permissions.includes(need) ? viewer() : null),
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/i18n/server", () => ({ serverI18n: async () => ({ lang: "th", t: th }) }));
const audit = vi.fn();
vi.mock("@/server/services/audit", () => ({ audit: (...args: unknown[]) => audit(...args) }));

const range = { from: "2026-12-26", to: "2026-12-26", startMs: Date.UTC(2026, 11, 25, 17), endMs: Date.UTC(2026, 11, 26, 17), days: 1, bucket: "day", period: "today", whole: true };
const move = { createdAt: Date.UTC(2026, 11, 26, 3), name: "Dara", phone: "012-xxx-678", username: "wmg1", amount: 100_000, status: "done", reason: "member", staff: null, orderId: "O1", message: null };
let report = {
  product: "pussy888",
  name: "Pussy888",
  reports: true,
  filter: { range, view: "all", search: "", page: 1, per: 50 },
  canExport: true,
  rows: [move, { ...move, name: "Sok", amount: -20_000, status: "failed", orderId: "O2" }],
  older: true,
  totals: { into: 300_000, out: 120_000, net: 180_000, moves: 4, members: 2 },
  play: { days: [], bets: 500_000, houseWin: 50_000 },
};
vi.mock("@/server/data/transfer-games", () => ({ getTransferGameReport: async () => report }));

const { GET } = await import("@/app/[lang]/(panel)/reports/pussy888/export/route");
const lines = async (res: Response) => (await res.text()).replace(/^﻿/, "").trim().split("\r\n");

beforeEach(() => {
  permissions = ["reports.view", "reports.export"];
  audit.mockClear();
});

test("the moves with what each moved when it went through, the total of those under them, then what the whole filter moved, the play from the game's reports, and a word that the file was cut", async () => {
  const all = await lines(await GET(new Request("http://console.test/reports/pussy888/export?period=today")));
  expect(all[0].split(",").slice(5, 7)).toEqual(["จำนวน (USD)", "ยอดที่สำเร็จ (USD)"]);
  expect(all.slice(1, 3).map((l) => l.split(",").slice(5, 7))).toEqual([
    ["100.00", "100.00"],
    ["-20.00", ""],
  ]);
  expect(all[4]).toBe("รวม,,,,,,180.00,,,,");
  expect(all.slice(5)).toEqual([
    "",
    "สรุป,รายงาน Pussy888,วันนี้ · 26 ธันวาคม 2569",
    "โยกเข้าเกมส์ (USD),300.00,2 สมาชิก",
    "โยกออกจากเกมส์ (USD),120.00,",
    "คงอยู่ในเกมส์ (สุทธิ) (USD),180.00,",
    "จำนวนรายการ,4,",
    "ยอดเล่น (USD),500.00,",
    "กำไรเว็บ (USD),50.00,",
    "ไฟล์นี้มี 2 แถวแรกจากทั้งหมด 4 แถว เลือกช่วงให้สั้นลงเพื่อดาวน์โหลดครบ",
  ]);
});

test("a count read apart from the moves never calls a whole file cut", async () => {
  report = { ...report, older: false };
  expect((await lines(await GET(new Request("http://console.test/reports/pussy888/export")))).at(-1)).toBe("กำไรเว็บ (USD),50.00,");
});

test("a game whose reports can't be read: no play lines", async () => {
  report = { ...report, older: false, reports: false };
  expect((await lines(await GET(new Request("http://console.test/reports/pussy888/export")))).at(-1)).toBe("จำนวนรายการ,4,");
});

test("a file with every move has no cut line", async () => {
  report = { ...report, older: false, reports: true, totals: { ...report.totals, moves: 2 } };
  expect((await lines(await GET(new Request("http://console.test/reports/pussy888/export")))).at(-1)).toBe("กำไรเว็บ (USD),50.00,");
});
