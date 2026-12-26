import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * ธุรกรรมทั้งหมด's CSV (/reports/all/export): the reader is stubbed (its parts and their totals have their own
 * tests); what is checked is the file: the moves, then each part's summary, and a cut line only when the reader
 * found more moves than one file holds.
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
const row = { key: "wallet:1", source: "wallet", at: Date.UTC(2026, 11, 26, 3), userId: 3, name: "Dara", phone: "012-xxx-678", kind: "deposit", wallet: "balance", amount: 150_000, after: 150_000, ref: "DP-1", note: null, status: null, staff: null, account: null };
let moves = {
  serverNow: Date.now(),
  filter: { range, view: "all", search: "", page: 1, per: 50 },
  older: false,
  members: true,
  canExport: true,
  figures: [{ key: "wallet", label: "กระเป๋าสมาชิก", value: 150_000, kind: "baht", sub: "เข้า $150.00 · ออก $0.00 · 1 รายการ" }],
  count: 3,
  rows: [row],
};
vi.mock("@/server/data/money", () => ({ getAllMoves: async () => moves }));

const { GET } = await import("@/app/[lang]/(panel)/reports/all/export/route");
const lines = async (res: Response) => (await res.text()).replace(/^﻿/, "").trim().split("\r\n");
const get = () => GET(new Request("http://console.test/reports/all/export?period=today"));

beforeEach(() => {
  permissions = ["reports.view", "reports.export"];
  audit.mockClear();
});

test("no right to export: forbidden, and nothing written", async () => {
  permissions = ["reports.view"];
  expect((await get()).status).toBe(403);
  expect(audit).not.toHaveBeenCalled();
});

test("the moves, then each part's summary; no totals line, since the parts don't add together", async () => {
  const all = await lines(await get());
  expect(all.slice(2)).toEqual(["", "สรุป,ธุรกรรมทั้งหมด,วันนี้ · 26 ธันวาคม 2569", "กระเป๋าสมาชิก (USD),150.00,เข้า $150.00 · ออก $0.00 · 1 รายการ"]);
});

test("a cut line only when the reader found more moves than one file holds, not because a count read apart is higher", async () => {
  moves = { ...moves, older: true, count: 50_001 };
  expect((await lines(await get())).at(-1)).toBe('"ไฟล์นี้มี 1 แถวแรกจากทั้งหมด 50,001 แถว เลือกช่วงให้สั้นลงเพื่อดาวน์โหลดครบ"');
});
