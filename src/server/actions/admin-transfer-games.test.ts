import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * Staff set a game's links on the Pussy888 / 918Kiss page (saveTransferGameAction). The database and the settings
 * store are stood in for (nothing saved yet: every link is the default); what is checked is what gets saved.
 */
const saved: { key: string; value: Record<string, { web?: string }> }[] = [];
vi.mock("./gate", () => ({
  gate: async () => ({ viewer: { id: 7 }, ip: null, e: th.errors }),
  done: (message: string) => ({ ok: true, message }),
}));
vi.mock("@/server/db", () => ({
  q1: async () => null,
  tx: async (work: () => Promise<unknown>) => work(),
  run: async () => ({ lastId: 0, affected: 0 }),
  q: async () => [],
  json: { parse: (_v: unknown, fallback: unknown) => fallback, str: (v: unknown) => JSON.stringify(v) },
  tolerateMissingColumn: async <T,>(read: () => Promise<T>) => read(),
}));
vi.mock("@/server/services/settings", () => ({
  getSettings: async () => ({ transferGames: undefined }),
  getSetting: async () => null,
  setSetting: async (key: string, value: Record<string, { web?: string }>) => void saved.push({ key, value }),
}));
vi.mock("@/server/services/audit", () => ({ audit: async () => undefined, changes: () => ({}) }));

const { saveTransferGameAction } = await import("./admin");
const KISS = { shown: true, android: "https://m.thai918kiss.com/", ios: "https://m.thai918kiss.com/", lowCredit: 1_000 };

beforeEach(() => {
  saved.length = 0;
});

test("a new web link alone is saved, a bare host made https", async () => {
  const r = await saveTransferGameAction("kiss918", { ...KISS, web: "h5.example.com/play" });
  expect(r).toMatchObject({ ok: true });
  expect(saved).toHaveLength(1);
  expect(saved[0].key).toBe("transferGames");
  expect(saved[0].value.kiss918.web).toBe("https://h5.example.com/play");
  expect(saved[0].value.pussy888.web).toBe("https://pussy888.mobi/");
});

test("a web link that is not an http(s) address is refused on its own box, and nothing is saved", async () => {
  const r = await saveTransferGameAction("kiss918", { ...KISS, web: "javascript:alert(1)" });
  expect(r).toMatchObject({ ok: false, fieldErrors: { web: th.errors.transfer.link } });
  expect(saved).toEqual([]);
});

test("the same links as before save nothing", async () => {
  const r = await saveTransferGameAction("kiss918", { ...KISS, web: "https://918h5game.com/" });
  expect(r).toMatchObject({ ok: true, message: th.errors.transfer.unchanged });
  expect(saved).toEqual([]);
});
