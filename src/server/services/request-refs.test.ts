import { beforeEach, describe, expect, test } from "vitest";
import { q, q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { numberRequest, numberRequests } from "./request-refs";

const now = Date.UTC(2026, 11, 15, 5, 0);
const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function member(phone: string) {
  return (await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `R${phone.slice(-6)}`, now))
    .lastId;
}

/** A line the code from before wrote under a request's old name. */
const line = (userId: number, ref: string, amount: number) =>
  run("INSERT INTO transactions (user_id, wallet, type, amount, balance_after, ref, note, created_at) VALUES (?, 'balance', 'deposit', ?, ?, ?, '', ?)", userId, amount, amount, ref, now);

describe.skipIf(!hasTestDb)("request numbers on MariaDB", () => {
  beforeEach(resetDb);

  test("a request from before gets a UUIDv7 of its own time, and its lines are renamed with it", async () => {
    const userId = await member("0811111111");
    const id = (await run("INSERT INTO withdrawals (user_id, amount, bank_code, bank_account, bank_name, created_at) VALUES (?, 500_00, 'aba', '1234567890', 'ทดสอบ', ?)", userId, now)).lastId;
    await line(userId, `WD${String(id).padStart(6, "0")}`, -500_00);
    // (the member tables may hold other tests' requests from before too)
    expect(await numberRequests()).toBeGreaterThanOrEqual(1);
    const ref = (await q1<{ ref: string }>("SELECT ref FROM withdrawals WHERE id = ?", id))!.ref;
    expect(ref).toMatch(UUID7);
    expect(ref.replace(/-/g, "").slice(0, 12)).toBe(now.toString(16).padStart(12, "0"));
    expect(await q("SELECT ref FROM transactions WHERE user_id = ?", userId)).toEqual([{ ref }]);
    // nothing left to do the next time
    expect(await numberRequests()).toBe(0);
  });

  test("a gateway deposit keeps the reference the gateway knows it by", async () => {
    const userId = await member("0811111112");
    const gatewayRef = "01a2797b-47f7-7638-81ac-1095a01a6d6e";
    const id = (
      await run("INSERT INTO deposits (user_id, amount, status, method, gateway_ref, created_at, expires_at) VALUES (?, 50_00, 'approved', 'gateway', ?, ?, ?)", userId, gatewayRef, now, now)
    ).lastId;
    await line(userId, `DP${String(id).padStart(6, "0")}`, 50_00);
    expect(await numberRequest("DP", id)).toBe(gatewayRef);
    expect((await q1<{ ref: string }>("SELECT ref FROM transactions WHERE user_id = ?", userId))!.ref).toBe(gatewayRef);
  });

  test("an old name written after its request had a number is renamed too; one whose request is gone stays", async () => {
    const userId = await member("0811111113");
    const ref = "01a2798e-22e3-73ad-a746-fb9b9cdea30d";
    const id = (await run("INSERT INTO deposits (user_id, amount, status, ref, created_at, expires_at) VALUES (?, 50_00, 'approved', ?, ?, ?)", userId, ref, now, now)).lastId;
    await line(userId, `DP${String(id).padStart(6, "0")}`, 50_00);
    await line(userId, "DP999999", 10_00);
    expect(await numberRequests()).toBeGreaterThanOrEqual(1);
    expect((await q<{ ref: string }>("SELECT ref FROM transactions WHERE user_id = ? ORDER BY id", userId)).map((r) => r.ref)).toEqual([ref, "DP999999"]);
  });
});
