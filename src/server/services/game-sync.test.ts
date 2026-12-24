import { beforeEach, describe, expect, test, vi } from "vitest";
import { q, q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { AmbError } from "@/server/amb";
import { syncCatalog, syncDue } from "./game-sync";

const amb = vi.hoisted(() => ({ products: vi.fn(), games: vi.fn() }));
vi.mock("@/server/amb", async (original) => ({
  ...(await original<typeof import("@/server/amb")>()),
  ambProducts: amb.products,
  ambGames: amb.games,
}));

const day = 86_400_000;
const hour = 3_600_000;

test("a sync is due without a successful one in 24 hours", () => {
  expect([syncDue(null, day), syncDue(1, day), syncDue(1, day + 1)]).toEqual([true, false, true]);
});

test("after an attempt that brought no games, the next one waits an hour", () => {
  expect([syncDue(null, hour, 1), syncDue(null, hour + 1, 1), syncDue(1, day + 1, day)]).toEqual([false, true, false]);
});

// Needs a disposable database (TEST_DATABASE_URL, see src/test/db.ts).
describe.skipIf(!hasTestDb)("catalog sync on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await run("DELETE FROM game_catalog");
    await run("DELETE FROM game_products");
    amb.products.mockResolvedValue(["PGSOFT", "JILI"]);
    amb.games.mockImplementation(async (id: string) => [{ code: `${id}-1`, name: "Sugar Rush", type: "SLOT" }]);
  });

  test("keeps staff's switch, tab and logo, and marks what is no longer offered", async () => {
    await syncCatalog(1_000);
    await run("UPDATE game_products SET enabled = 0, category = 'card', logo = 'game-a.webp' WHERE product_id = 'PGSOFT'");
    amb.products.mockResolvedValue(["PGSOFT"]);
    await syncCatalog(2_000);
    expect(await q("SELECT product_id, enabled, available, category, grp, logo, games FROM game_products ORDER BY product_id")).toMatchObject([
      { product_id: "JILI", available: 0 },
      { product_id: "PGSOFT", enabled: 0, available: 1, category: "card", grp: "slot", logo: "game-a.webp", games: 1 },
    ]);
    expect(await q("SELECT code, search FROM game_catalog WHERE product_id = 'PGSOFT'")).toEqual([{ code: "PGSOFT-1", search: "sugarrushpgsoft1" }]);
  });

  test("marks a product synced only when its games arrived", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    amb.games.mockImplementation(async (id: string) => {
      if (id === "JILI") throw new Error("401");
      return [{ code: "g" }];
    });
    // No answer from AMB (here a plain error): left as it was, the failure noted.
    expect(await syncCatalog(5_000)).toEqual({ products: 2, games: 1, failed: ["JILI"], closed: [], refusedIp: null });
    expect(await q1("SELECT synced_at, available, sync_failed_at FROM game_products WHERE product_id = 'JILI'")).toMatchObject({
      synced_at: null,
      available: 1,
      sync_failed_at: 5_000,
    });
  });

  test("closes a provider AMB refuses to list games for (asked twice), and opens it once its games are read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    amb.products.mockResolvedValue(["PGSOFT", "JILI", "CQ9"]);
    amb.games.mockImplementation(async (id: string) => {
      if (id === "JILI") throw new AmbError("AMB /seamless/games failed: HTTP 200, code 900", null, "answer", 900);
      return [{ code: `${id}-1` }];
    });
    expect(await syncCatalog(5_000)).toMatchObject({ failed: ["JILI"], closed: ["JILI"] });
    expect(amb.games.mock.calls.filter(([id]) => id === "JILI")).toHaveLength(2);
    expect(await q1("SELECT available, sync_error FROM game_products WHERE product_id = 'JILI'")).toMatchObject({ available: 0, sync_error: expect.stringContaining("code 900") });
    // Still listed by AMB, still closed while its games can't be read; open again once they can.
    amb.games.mockImplementation(async (id: string) => [{ code: `${id}-1` }]);
    expect(await syncCatalog(6_000)).toMatchObject({ failed: [], closed: [] });
    expect(await q1("SELECT available, sync_error, games FROM game_products WHERE product_id = 'JILI'")).toEqual({ available: 1, sync_error: null, games: 1 });
  });

  test("changes nothing when the aggregator lists no products", async () => {
    await syncCatalog(1_000);
    amb.products.mockResolvedValue([]);
    await expect(syncCatalog(2_000)).rejects.toThrow("no products");
    expect(await q("SELECT product_id FROM game_products WHERE available = 1")).toHaveLength(2);
  });
});
