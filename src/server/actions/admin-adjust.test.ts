import { beforeEach, expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";

/*
 * Staff take credit off a member by hand ("ลด", adjustCreditAction). The database, the wallet and the credit guard are
 * stood in for: what is checked is the order the action does things in, since the guard (whose own release is tested
 * on MariaDB in services/credit-guard.test.ts) can only see credit that fell under its line once it is gone.
 */
const steps: string[] = [];
vi.mock("./gate", () => ({
  gate: async () => ({ viewer: { id: 7 }, ip: null, e: th.errors }),
  done: (message: string) => ({ ok: true, message }),
}));
vi.mock("@/server/db", () => ({
  q1: async () => ({ role: "member", status: "active" }),
  tx: async (work: () => Promise<unknown>) => work(),
  run: async () => ({ lastId: 0, affected: 0 }),
  q: async () => [],
  json: { parse: (_v: unknown, fallback: unknown) => fallback, str: (v: unknown) => JSON.stringify(v) },
  tolerateMissingColumn: async <T,>(read: () => Promise<T>) => read(),
}));
vi.mock("@/server/services/settings", () => ({
  getSettings: async () => ({ wallet: { adjustMin: 1, adjustMax: 1_000_000_00 } }),
  getSetting: async () => null,
  setSetting: async () => undefined,
}));
vi.mock("@/server/services/wallet", () => ({
  InsufficientFundsError: class extends Error {},
  move: async (_userId: number, wallet: string, amount: number) => void steps.push(`move ${wallet} ${amount}`),
}));
vi.mock("@/server/services/audit", () => ({ audit: async () => void steps.push("audit"), changes: () => ({}) }));
vi.mock("@/server/services/credit-guard", () => ({
  guarded: async <T,>(_userId: number, work: (g: { bound: boolean }) => Promise<T>) => (steps.push("guard"), work({ bound: false })),
  giveCredit: async () => "balance",
}));

const { adjustCreditAction } = await import("./admin");

beforeEach(() => {
  steps.length = 0;
});

test("credit taken off by hand settles the member's condition after it is gone, so credit under the line frees them at once", async () => {
  const r = await adjustCreditAction(5, -30_00, "ตัดเครดิตทดสอบ");
  expect(r).toMatchObject({ ok: true });
  expect(steps).toEqual(["move balance -3000", "audit", "guard"]);
});
