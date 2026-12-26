import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * ธุรกรรมทั้งหมด's reader: members' wallet moves are the finance team's (the wallet ledger needs finance.view), so
 * staff who may see reports but not finance get the other parts only, on the page and in its CSV. The database is
 * replaced by empty answers; every query asked is kept to look at.
 */
const asked: string[] = [];
vi.mock("@/server/db", () => ({
  q: async (sql: string) => {
    asked.push(sql);
    return sql.startsWith("SELECT COUNT(*)") ? [{ n: 0, inflow: 0, outflow: 0 }] : [];
  },
  tolerateMissingTable: async <T,>(read: () => Promise<T>) => read(),
}));
let permissions: string[] = ["reports.view"];
vi.mock("@/server/session", () => ({
  requireEmployee: async () => ({ id: 5, username: "s", name: "s", roleId: null, roleName: null, permissions, isOwner: false, totpEnabled: false, mustChangePassword: false }),
}));
vi.mock("next/cache", () => ({ io: async () => undefined }));
vi.mock("@/i18n/server", () => ({ serverI18n: async () => ({ lang: "th", t: th }) }));

const { getAllMoves } = await import("./money");

beforeEach(() => {
  asked.length = 0;
  permissions = ["reports.view"];
});

test("without the right to see finance: no wallet tab, no wallet tile, and the wallet table is never read", async () => {
  const d = await getAllMoves({ period: "today" });
  expect(d.views).toEqual(["all", "game", "bank", "points"]);
  expect(d.figures.map((f) => f.key)).toEqual(["game", "bank", "points"]);
  expect(asked.some((sql) => /FROM transactions t/.test(sql))).toBe(false);
});

test("without it, the wallet tab asked for by its address shows nothing", async () => {
  const d = await getAllMoves({ view: "wallet", period: "today" });
  expect(d.rows).toEqual([]);
  expect(asked.some((sql) => /FROM transactions t/.test(sql))).toBe(false);
});

test("with the right to see finance: every part, the wallet first", async () => {
  permissions = ["reports.view", "finance.view"];
  const d = await getAllMoves({ period: "today" });
  expect(d.views).toEqual(["all", "wallet", "game", "bank", "points"]);
  expect(d.figures.map((f) => f.key)).toEqual(["wallet", "game", "bank", "points"]);
});

test("turning to page 2 of the same filter doesn't count its totals again", async () => {
  permissions = ["reports.view", "finance.view"];
  await getAllMoves({ period: "yesterday", q: "page-turn" });
  const counted = asked.filter((sql) => sql.startsWith("SELECT COUNT(*)")).length;
  asked.length = 0;
  await getAllMoves({ period: "yesterday", q: "page-turn", page: "2" });
  expect(counted).toBe(4);
  expect(asked.filter((sql) => sql.startsWith("SELECT COUNT(*)"))).toEqual([]);
});
