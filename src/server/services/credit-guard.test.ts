import { beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_GUARD } from "@/domain/credit-guard";
import { q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { giveCredit, guarded } from "./credit-guard";
import { setSetting } from "./settings";
import { move } from "./wallet";

const now = Date.UTC(2026, 11, 26, 5, 0);

async function member(phone: string, balance = 0) {
  const id = (await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `R${phone.slice(-6)}`, now)).lastId;
  if (balance > 0) await move(id, "balance", balance, "deposit", { note: "ทดสอบ", now });
  return id;
}

const condition = async (id: number) =>
  (await q1<{ condition_source: string | null; condition_cap: number | null }>("SELECT condition_source, condition_cap FROM users WHERE id = ?", id))!;
const history = async (id: number) =>
  q1<{ source: string; cap: number | null; ended_by: string | null }>("SELECT source, cap, ended_by FROM member_conditions WHERE user_id = ? ORDER BY id DESC LIMIT 1", id);

describe.skipIf(!hasTestDb)("the credit guard's withdrawal cap on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    // The line at 3 credits (300 units), every source on.
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  test("a bonus given while free starts a condition that keeps its cap, on the member and in the history", async () => {
    const id = await member("0811111111");
    await guarded(id, (g) => giveCredit(g, id, 20_00, "bonus", { source: "promotion", label: "โปรทดสอบ", cap: 500_00, turnover: 60_00 }), { now });
    expect(await condition(id)).toEqual({ condition_source: "promotion", condition_cap: 500_00 });
    expect(await history(id)).toEqual({ source: "promotion", cap: 500_00, ended_by: null });
  });

  test("credit falling under the line lifts the condition and its cap; the history keeps what the cap was", async () => {
    const id = await member("0822222222");
    await guarded(id, (g) => giveCredit(g, id, 20_00, "bonus", { source: "promotion", cap: 500_00 }), { now });
    await move(id, "balance", -19_00, "adjust", { note: "ทดสอบ", now });
    const bound = await guarded(id, async (g) => g.bound, { now: now + 1 });
    expect(bound).toBe(false);
    expect(await condition(id)).toEqual({ condition_source: null, condition_cap: null });
    expect(await history(id)).toEqual({ source: "promotion", cap: 500_00, ended_by: "bust" });
  });

  test("no cap given, none kept; credit held while bound brings no cap along", async () => {
    const id = await member("0833333333");
    await guarded(id, (g) => giveCredit(g, id, 20_00, "cashback_claim", { source: "cashback" }), { now });
    expect(await condition(id)).toEqual({ condition_source: "cashback", condition_cap: null });
    const into = await guarded(id, (g) => giveCredit(g, id, 10_00, "bonus", { source: "promotion", cap: 900_00 }), { now: now + 1 });
    expect(into).toBe("held");
    expect(await condition(id)).toEqual({ condition_source: "cashback", condition_cap: null });
  });

  test("a condition started without a cap clears a cap an older build left behind, so it never carries over", async () => {
    const id = await member("0855555555");
    await run("UPDATE users SET condition_cap = ? WHERE id = ?", 900_00, id);
    await guarded(id, (g) => giveCredit(g, id, 20_00, "cashback_claim", { source: "cashback" }), { now });
    expect(await condition(id)).toEqual({ condition_source: "cashback", condition_cap: null });
  });

  test("judging a bonus: a member with no condition and no game account is judged by the main balance alone", async () => {
    const id = await member("0844444444", 2_00);
    const credit = await guarded(id, async (g) => g.credit, { now, bonusFrom: "promotion" });
    expect(credit).toBe(2_00);
  });
});
