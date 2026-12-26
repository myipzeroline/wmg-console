import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * The generic report's CSV (/reports/<id>/export): the report itself is stubbed (its builders have their own
 * tests); what is checked is the file the route makes of it: every row, then the totals and the summary the
 * screen shows, and a line saying so when the period had more rows than one file holds.
 */
let signedIn = true;
let permissions: string[] = ["reports.view", "reports.export"];
const viewer = () => ({ id: 5, username: "s", name: "s", roleId: null, roleName: null, permissions, isOwner: false, totpEnabled: false, mustChangePassword: false });
vi.mock("@/server/session", () => ({
  getEmployee: async () => (signedIn ? viewer() : null),
  employeeFor: async (need: string) => (signedIn && permissions.includes(need) ? viewer() : null),
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/i18n/server", () => ({ serverI18n: async () => ({ lang: "th", t: th }) }));
const audit = vi.fn();
vi.mock("@/server/services/audit", () => ({ audit: (...args: unknown[]) => audit(...args) }));

const range = { from: "2026-12-26", to: "2026-12-26", startMs: Date.UTC(2026, 11, 25, 17), endMs: Date.UTC(2026, 11, 26, 17), days: 1, bucket: "day", period: "today", whole: true };
let report = {
  meta: { id: "bets", title: "รายการเดิมพันเกมส์", description: "" },
  range,
  now: false,
  table: {
    columns: [
      { key: "name", label: "สมาชิก", kind: "text" },
      { key: "bet", label: "แทง", kind: "baht", total: true },
    ],
    rows: [{ name: "Dara", bet: 150_000 }],
    truncated: true,
  },
  totals: { bet: 900_000 },
  figures: [{ key: "web", label: "ได้เสีย (เว็บ)", value: 20_000, kind: "baht", signed: true }],
  count: 9,
  canExport: true,
  viewerId: 5,
};
vi.mock("@/server/data/reports", () => ({ getReport: async () => report }));

const { GET } = await import("@/app/[lang]/(panel)/reports/[report]/export/route");
const get = () => GET(new Request("http://console.test/reports/bets/export?period=today"), { params: Promise.resolve({ lang: "th", report: "bets" }) } as never);
const lines = async (res: Response) => (await res.text()).replace(/^﻿/, "").trim().split("\r\n");

beforeEach(() => {
  signedIn = true;
  permissions = ["reports.view", "reports.export"];
  audit.mockClear();
});

test("no staff session: not found; no right to export: forbidden, and nothing written", async () => {
  signedIn = false;
  expect((await get()).status).toBe(404);
  signedIn = true;
  permissions = ["reports.view"];
  expect((await get()).status).toBe(403);
  expect(audit).not.toHaveBeenCalled();
});

test("the file holds the rows, then the whole period's totals and the screen's summary, and says when it was cut", async () => {
  const res = await get();
  expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="report-bets-2026-12-26-2026-12-26.csv"');
  expect(await lines(res)).toEqual([
    "สมาชิก,แทง (USD)",
    "Dara,150.00",
    "",
    "รวม,900.00",
    "",
    "สรุป,รายการเดิมพันเกมส์,วันนี้ · 26 ธันวาคม 2569",
    "ได้เสีย (เว็บ) (USD),20.00,",
    "ไฟล์นี้มี 1 แถวแรกจากทั้งหมด 9 แถว เลือกช่วงให้สั้นลงเพื่อดาวน์โหลดครบ",
  ]);
  expect(audit).toHaveBeenCalledWith(5, "report.export", "bets", { from: "2026-12-26", to: "2026-12-26", rows: 1 });
});

test("a count read apart from the rows never calls a whole file cut", async () => {
  report = { ...report, table: { ...report.table, truncated: false } };
  expect((await lines(await get())).at(-1)).toBe("ได้เสีย (เว็บ) (USD),20.00,");
});

test("a file with every row of the period has no cut line", async () => {
  report = { ...report, count: 1, table: { ...report.table, truncated: false } };
  expect((await lines(await get())).at(-1)).toBe("ได้เสีย (เว็บ) (USD),20.00,");
});
