import { beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_GUARD } from "@/domain/credit-guard";
import { q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { approveDeposit } from "./finance";
import { setSetting } from "./settings";
import { move } from "./wallet";

const now = Date.UTC(2026, 11, 26, 5, 0);

async function member(phone: string, balance = 0) {
  const id = (await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `R${phone.slice(-6)}`, now)).lastId;
  if (balance > 0) await move(id, "balance", balance, "deposit", { note: "ทดสอบ", now });
  return id;
}

/** 20% up to nothing, turnover 3 times, once per member, withdrawals capped at 5 times the deposit. */
const promotion = async () =>
  (
    await run(
      "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, turnover_x, once_per_user, active, sort, created_at, withdraw_cap_x) VALUES ('โปรทดสอบ', 'ทดสอบ', '', 20, 0, 0, 3, 1, 1, 1, ?, 5)",
      now,
    )
  ).lastId;

const deposit = async (userId: number, amount: number, promotionId: number) =>
  (await run("INSERT INTO deposits (user_id, amount, promotion_id, status, method, created_at, expires_at) VALUES (?, ?, ?, 'pending', 'bank', ?, ?)", userId, amount, promotionId, now, now + 900_000)).lastId;

const user = async (id: number) =>
  (await q1<{ balance: number; turnover_required: number; condition_source: string | null; condition_cap: number | null }>(
    "SELECT balance, turnover_required, condition_source, condition_cap FROM users WHERE id = ?",
    id,
  ))!;

describe.skipIf(!hasTestDb)("a deposit's promotion bonus and the line on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  test("under the line the bonus lands with its turnover, and the condition it starts keeps the cap: the deposit times the multiple", async () => {
    const id = await member("0811111111", 2_00);
    const p = await promotion();
    const d = await deposit(id, 100_00, p);
    expect(await approveDeposit(d, null, now + 1000)).toMatchObject({ ok: true, held: false });
    expect(await user(id)).toEqual({ balance: 122_00, turnover_required: 360_00, condition_source: "promotion", condition_cap: 500_00 });
    expect(await q1("SELECT 1 AS x FROM promotion_claims WHERE deposit_id = ?", d)).toBeTruthy();
  });

  test("at the line the deposit is credited in full without the bonus, and no claim is kept (a once-per-member promotion stays open)", async () => {
    const id = await member("0822222222", 3_00);
    const p = await promotion();
    const d = await deposit(id, 100_00, p);
    expect(await approveDeposit(d, null, now + 1000)).toMatchObject({ ok: true, held: false });
    expect(await user(id)).toEqual({ balance: 103_00, turnover_required: 0, condition_source: null, condition_cap: null });
    expect(await q1("SELECT 1 AS x FROM promotion_claims WHERE deposit_id = ?", d)).toBeUndefined();
    // (The member's phone is told with deposit_nobonus when push is set up and they turned it on.)
    expect(Number((await q1<{ bonus: number }>("SELECT bonus FROM deposits WHERE id = ?", d))?.bonus)).toBe(0);
  });
});
