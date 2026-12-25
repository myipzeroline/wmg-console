import { beforeEach, describe, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * The adjustment reports' CSV: the database is replaced by rows a test hands over, the session by a staff
 * member the test picks, the audit log by a spy.
 */
let answer: (sql: string) => unknown[] = () => [];
vi.mock("@/server/db", () => ({
  q: async (sql: string) => answer(sql),
  tolerateMissingTable: async <T,>(read: () => Promise<T>) => read(),
}));
let signedIn = true;
let permissions: string[] = ["reports.view", "reports.export"];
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

// The two routes as the browser reaches them: each checks the session and the right to export itself.
const ROUTES = {
  credit: await import("@/app/[lang]/(panel)/reports/adjustments/export/route"),
  points: await import("@/app/[lang]/(panel)/reports/point-adjustments/export/route"),
};

const SUMMARY = { n: 2, adds: 1, added: 5_000, deducts: 1, deducted: -1_500, members: 2 };
const ROWS = [
  { id: 2, at: 2_000, user_id: 3, name: "Dara", phone: "012345678", wallet: "held", amount: 5_000, after: 5_000, note: "ฝากไม่เข้า", staff: "admin1", ref: "0194f1d2-7c3a-7b11-8000-0123456789ab" },
  { id: 1, at: 1_000, user_id: 4, name: "Sok", phone: "098765432", wallet: "balance", amount: -1_500, after: 3_500, note: "=SUM(A1)", staff: null, ref: null },
];
const get = (kind: "credit" | "points", query = "") => ROUTES[kind].GET(new Request(`http://console.test/reports/x/export${query}`));
const lines = async (res: Response) => (await res.text()).replace(/^﻿/, "").trim().split("\r\n");

beforeEach(() => {
  signedIn = true;
  permissions = ["reports.view", "reports.export"];
  answer = (sql) => (sql.includes("COUNT(") ? [SUMMARY] : ROWS);
  audit.mockClear();
});

describe("the adjustment reports' CSV", () => {
  test.each(["credit", "points"] as const)("%s: no staff session: not found; no right to export: forbidden, and nothing read or written", async (kind) => {
    signedIn = false;
    expect((await get(kind)).status).toBe(404);
    signedIn = true;
    permissions = ["reports.view"];
    expect((await get(kind)).status).toBe(403);
    expect(audit).not.toHaveBeenCalled();
  });

  test("credit: each row with its reference, the credits staff typed and what they are in dollars, where the credit went (held credit or the main wallet); phones masked without the right to contact members; text never runs as a formula", async () => {
    const res = await get("credit", "?view=all&period=yesterday");
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="adjustments-credit-all-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv"$/);
    const [head, held, main] = await lines(res);
    expect(head).toBe("เวลา,เลขที่รายการ,สมาชิก,เบอร์โทร,จำนวนเครดิต,มูลค่า (USD),เครดิตก่อนปรับ,เครดิตหลังปรับ,เข้า,พนักงาน,เหตุผล");
    // 5,000 stored units are 50 credits, $5 at 10 credits a dollar.
    expect(held.split(",").slice(1)).toEqual(["0194f1d2-7c3a-7b11-8000-0123456789ab", "Dara", "012-xxx-678", "50.00", "5.00", "0.00", "50.00", "เครดิตรอเติม", "admin1", "ฝากไม่เข้า"]);
    // An adjustment from before references: an empty cell.
    expect(main.split(",").slice(1)).toEqual(["", "Sok", "098-xxx-432", "-15.00", "-1.50", "50.00", "35.00", "กระเป๋าหลัก", "", "'=SUM(A1)"]);
  });

  test("points: whole points, no wallet column", async () => {
    answer = (sql) => (sql.includes("COUNT(") ? [SUMMARY] : [{ ...ROWS[0], wallet: null, amount: 300, after: 1_300 }]);
    const [head, row] = await lines(await get("points"));
    expect(head).toBe("เวลา,สมาชิก,เบอร์โทร,จำนวน,ก่อนปรับ,หลังปรับ,พนักงาน,เหตุผล");
    expect(row.split(",").slice(1)).toEqual(["Dara", "012-xxx-678", "300", "1000", "1300", "admin1", "ฝากไม่เข้า"]);
  });

  test("every export is in the audit log: who, which report, the period, the view, the search and how many rows", async () => {
    await get("points", "?view=deduct&q=bonus&period=yesterday");
    expect(audit).toHaveBeenCalledTimes(1);
    const [actor, action, target, detail] = audit.mock.calls[0];
    expect([actor, action, target]).toEqual([5, "report.export", "point-adjustments"]);
    expect(detail).toMatchObject({ view: "deduct", q: "bonus", rows: 2 });
    expect(detail).toHaveProperty("from");
    expect(detail).toHaveProperty("to");
  });
});
