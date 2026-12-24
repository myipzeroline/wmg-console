import { beforeEach, describe, expect, test } from "vitest";
import { run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { pendingCounts } from "./finance";

const now = Date.UTC(2026, 11, 23, 8, 0);

async function member(phone: string, simulated = false) {
  const id = (
    await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `P${phone.slice(-6)}`, now)
  ).lastId;
  if (simulated) await run("UPDATE users SET is_simulated = 1 WHERE id = ?", id);
  return id;
}
const deposit = (userId: number, status: string) =>
  run("INSERT INTO deposits (user_id, amount, status, created_at, expires_at) VALUES (?, 100_00, ?, ?, ?)", userId, status, now, now + 3_600_000);
const withdrawal = (userId: number, status: string, payout: string | null = null) =>
  run(
    "INSERT INTO withdrawals (user_id, amount, status, payout_status, bank_code, bank_account, bank_name, created_at) VALUES (?, 500_00, ?, ?, 'aba', '1234567890', 'ทดสอบ', ?)",
    userId,
    status,
    payout,
    now,
  );
const notice = (status: string, depositId: number | null, kind = "incoming") =>
  run(
    "INSERT INTO bank_notices (line_message_id, sender_mid, source, kind, amount, received_at, status, deposit_id) VALUES (?, 'U1', 'line', ?, 100_00, ?, ?, ?)",
    `m${Math.random().toString(36).slice(2, 12)}`,
    kind,
    now,
    status,
    depositId,
  );

describe.skipIf(!hasTestDb)("what the menu counts as not finished, on MariaDB", () => {
  beforeEach(resetDb);

  test("deposits waiting for the member's money or to check, and money in from LINE no deposit took; withdrawals not paid, a payout still out included", async () => {
    const a = await member("0812222201");
    const sim = await member("0812222202", true);
    const before = await pendingCounts(now);
    await deposit(a, "pending");
    await deposit(a, "pending");
    await deposit(a, "approved");
    await deposit(a, "rejected");
    await deposit(a, "awaiting"); // a QR the member has not paid yet: counted while it is still open
    await run("INSERT INTO deposits (user_id, amount, status, created_at, expires_at) VALUES (?, 100_00, 'awaiting', ?, ?)", a, now - 7_200_000, now - 3_600_000); // ran out of time
    await deposit(sim, "pending"); // simulated members are left out of the lists, so out of the count
    await notice("review", null); // money in that waits to be matched or closed
    await notice("review", 1); // already a deposit's
    await notice("ignored", null);
    await notice("review", null, "outgoing");
    await withdrawal(a, "pending");
    await withdrawal(a, "pending", "sending"); // out at the gateway: approved only once paid
    await withdrawal(a, "approved", "success");
    await withdrawal(a, "rejected");
    await withdrawal(sim, "pending");
    // (the member tables may hold other tests' rows: compare with the count before)
    const after = await pendingCounts(now);
    expect(after.deposits - before.deposits).toBe(4);
    expect(after.withdrawals - before.withdrawals).toBe(2);
  });
});
