import { beforeEach, describe, expect, test } from "vitest";
import { dayStartMs } from "@/core/rules/time";
import th from "@/i18n/locales/th";
import { run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { cashSummary } from "./cash-summary";

/*
 * The day's money on MariaDB itself: what was paid by hand split from what a gateway paid (the SQL mirrors
 * domain/withdrawals leftToPay), the statuses and times that count, simulated members left out, and each staff
 * member's part. Only against a test database (ALLOW_DB_RESET), never a shared one.
 */
const R = { ...th.admin.reports, lang: "th" as const, t: th };
const day = { from: "2026-12-26", to: "2026-12-26", startMs: dayStartMs("2026-12-26"), endMs: dayStartMs("2026-12-27"), days: 1, bucket: "day" as const, period: "today" as const, whole: true };
const at = dayStartMs("2026-12-26") + 10 * 3_600_000;
const viewer = { id: 1, username: "s", name: "s", roleId: null, roleName: null, permissions: ["reports.view", "members.contact"], isOwner: false, totpEnabled: false, mustChangePassword: false };

const staff = (id: number, username: string) =>
  run("INSERT INTO employees (id, username, password_hash, name, employee_role_id, created_at) VALUES (?, ?, 'x', ?, 1, 1)", id, username, username);
async function member(phone: string, simulated = false) {
  const id = (await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `C${phone.slice(-6)}`, at)).lastId;
  if (simulated) await run("UPDATE users SET is_simulated = 1 WHERE id = ?", id);
  return id;
}
const deposit = (userId: number, amount: number, reviewedBy: number | null, status = "approved") =>
  run(
    "INSERT INTO deposits (user_id, amount, status, created_at, expires_at, reviewed_at, reviewed_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
    userId,
    amount,
    status,
    at - 60_000,
    at + 3_600_000,
    status === "approved" ? at : null,
    reviewedBy,
  );
const withdrawal = (userId: number, amount: number, o: { status?: string; method?: string | null; payout?: string | null; paid?: number | null; by?: number | null }) =>
  run(
    `INSERT INTO withdrawals (user_id, amount, status, payout_method, payout_status, payout_paid, bank_code, bank_account, bank_name, created_at, reviewed_at, reviewed_by)
     VALUES (?, ?, ?, ?, ?, ?, 'aba', '1234567890', 'ทดสอบ', ?, ?, ?)`,
    userId,
    amount,
    o.status ?? "approved",
    o.method ?? null,
    o.payout ?? null,
    o.paid ?? null,
    at - 60_000,
    (o.status ?? "approved") === "approved" ? at : null,
    o.by ?? null,
  );
const adjust = (userId: number, amount: number, actorId: number) =>
  run("INSERT INTO transactions (user_id, wallet, type, amount, balance_after, ref, note, actor_id, created_at) VALUES (?, 'balance', 'adjust', ?, 0, NULL, '', ?, ?)", userId, amount, actorId, at);

describe.skipIf(!hasTestDb)("the day's money on MariaDB", () => {
  beforeEach(resetDb);

  test("by hand and by gateway split as the payout rule says, what moved by itself in no row, simulated members and what waits apart", async () => {
    await staff(7, "nok");
    await staff(9, "aom");
    const a = await member("0812223301");
    const sim = await member("0812223302", true);
    await deposit(a, 100_000, null); // credited by itself
    await deposit(a, 40_000, 7); // approved by nok
    await deposit(sim, 999_000, 7); // a simulated member's: left out
    await deposit(a, 5_000, null, "pending"); // waits: no money moved
    await withdrawal(a, 100_000, { method: "manual", payout: "partial_success", paid: 60_000, by: 7 }); // the gateway paid 60,000, nok the rest
    await withdrawal(a, 50_000, { method: "gateway", payout: "success", paid: 50_000, by: 9 }); // all by the gateway, sent by aom
    await withdrawal(a, 20_000, { method: null, by: 7 }); // from before gateways: by hand
    await withdrawal(sim, 777_000, { method: "manual", by: 7 }); // a simulated member's: left out
    await withdrawal(a, 30_000, { status: "pending", method: "gateway", payout: "sending" }); // still out at the gateway: waits
    await adjust(a, 30_000, 7);
    await adjust(a, -5_000, 7);

    const t = await cashSummary(day, at + 3_600_000, viewer, R, 2_000);
    expect(Object.fromEntries((t.figures ?? []).map((f) => [f.key, f.value]))).toEqual({
      deposits: 140_000,
      withdrawals: 170_000,
      net: -30_000,
      auto: 100_000,
      byStaff: 40_000,
      gateway: 110_000,
      byHand: 60_000,
      added: 30_000,
      deducted: 5_000,
      pendingDeposits: 1,
      pendingWithdrawals: 1,
    });
    expect(t.rows).toEqual([
      { staff: "nok", deposits: 40_000, depositsN: 1, byHand: 60_000, byHandN: 2, gateway: 60_000, gatewayN: 0, added: 30_000, addedN: 1, deducted: 5_000, deductedN: 1 },
      { staff: "aom", deposits: 0, depositsN: 0, byHand: 0, byHandN: 0, gateway: 50_000, gatewayN: 1, added: 0, addedN: 0, deducted: 0, deductedN: 0 },
    ]);
    // Every item one by one, each kind adding up to its figure (out as minus): the partial payout in two items, simulated members and what waits out.
    const [items] = t.parts ?? [];
    const K = R.cashsummary.items.kinds;
    const of = (kind: string) => items.rows.filter((x) => x.kind === kind).reduce((n, x) => n + Number(x.amount), 0);
    expect([of(K.auto), of(K.staff), of(K.gateway), of(K.hand), of(K.added), of(K.deducted)]).toEqual([100_000, 40_000, -110_000, -60_000, 30_000, -5_000]);
    expect(items.rows).toHaveLength(8);
    expect(items.count).toBe(8);
    expect(items.truncated).toBe(false);
  });
});
