import { beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_GUARD } from "@/domain/credit-guard";
import { q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { approveDeposit, HOLD_MS, lateBonus, lateTopUpBonus, releaseHeldAmounts, staffDeposit } from "./finance";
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

describe.skipIf(!hasTestDb)("a deposit staff credit by hand, with a promotion, on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  test("made and credited at once as an approval would: bonus, turnover, cap, the claim, and the reference staff typed", async () => {
    const id = await member("0833333333");
    const p = await promotion();
    const r = await staffDeposit(id, 100_00, { promotionId: p, bankAccountId: null, note: "ABA ref 777", actorId: 1, ip: null, now });
    expect(r).toMatchObject({ ok: true, held: false, bonus: 20_00, noBonus: null });
    expect(await user(id)).toEqual({ balance: 120_00, turnover_required: 360_00, condition_source: "promotion", condition_cap: 500_00 });
    const d = await q1<{ status: string; method: string; reviewed_by: number; staff_note: string }>(
      "SELECT status, method, reviewed_by, staff_note FROM deposits WHERE user_id = ?",
      id,
    );
    expect(d).toEqual({ status: "approved", method: "bank", reviewed_by: 1, staff_note: "ABA ref 777" });
    expect(await q1("SELECT 1 AS x FROM promotion_claims WHERE user_id = ?", id)).toBeTruthy();
  });

  test("nothing by hand for a member under a condition, and a promotion whose rules don't fit makes nothing", async () => {
    const p = await promotion();
    const bound = await member("0844444444");
    await staffDeposit(bound, 100_00, { promotionId: p, bankAccountId: null, note: "first", actorId: 1, ip: null, now });
    expect(await staffDeposit(bound, 100_00, { promotionId: null, bankAccountId: null, note: "second", actorId: 1, ip: null, now: now + 1 })).toMatchObject({ ok: false });
    // Once per member: the second time the promotion's own rule refuses it, and no deposit is made.
    const once = await member("0855555555");
    await staffDeposit(once, 100_00, { promotionId: p, bankAccountId: null, note: "first", actorId: 1, ip: null, now });
    await move(once, "balance", -120_00, "adjust", { note: "ทดสอบ", now: now + 1 });
    const again = await staffDeposit(once, 100_00, { promotionId: p, bankAccountId: null, note: "again", actorId: 1, ip: null, now: now + 2 });
    expect(again).toMatchObject({ ok: false });
    expect(Number((await q1<{ n: number }>("SELECT COUNT(*) AS n FROM deposits WHERE user_id = ?", once))?.n)).toBe(1);
  });

  test("money for the member's own QR deposit credits that deposit itself, so the gateway can't credit it again", async () => {
    const id = await member("0866666666");
    const qr = (
      await run(
        "INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 10000, 'expired', 'gateway', ?, ?)",
        id,
        now - 3_600_000,
        now - 2_700_000,
      )
    ).lastId;
    // Without saying which deposit the money is for, nothing is made.
    expect(await staffDeposit(id, 99_50, { promotionId: null, bankAccountId: null, note: "QR paid", actorId: 1, ip: null, now })).toMatchObject({ ok: false });
    const r = await staffDeposit(id, 99_50, { promotionId: null, bankAccountId: null, qrDepositId: qr, note: "QR paid", actorId: 1, ip: null, now });
    expect(r).toMatchObject({ ok: true, bonus: 0 });
    const rows = await q1<{ n: number }>("SELECT COUNT(*) AS n FROM deposits WHERE user_id = ?", id);
    expect(Number(rows?.n)).toBe(1);
    expect(await q1("SELECT status, amount, requested_amount FROM deposits WHERE id = ?", qr)).toEqual({ status: "approved", amount: 99_50, requested_amount: 100_00 });
  });

  test("the same form sent twice makes one deposit", async () => {
    const id = await member("0877777777");
    const key = "0194f1d2-7c3a-4b11-8000-0123456789ab";
    const first = await staffDeposit(id, 100_00, { promotionId: null, bankAccountId: null, key, note: "ABA 1", actorId: 1, ip: null, now });
    const second = await staffDeposit(id, 100_00, { promotionId: null, bankAccountId: null, key, note: "ABA 1", actorId: 1, ip: null, now: now + 1 });
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false });
    expect(Number((await q1<{ n: number }>("SELECT COUNT(*) AS n FROM deposits WHERE user_id = ?", id))?.n)).toBe(1);
  });
});

describe.skipIf(!hasTestDb)("a promotion judged on what the member asked, refusals said, and given late, on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  /** 50% up to 10 credits from 20 credits ($2 get $3), no turnover. */
  const twoGetThree = async () =>
    (
      await run(
        "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, turnover_x, once_per_user, active, sort, created_at) VALUES ('ฝาก 2 รับ 3', 'ทดสอบ', '', 50, 1000, 2000, 0, 1, 1, 1, ?)",
        now,
      )
    ).lastId;

  test("a QR that asked a few cents under the promotion's minimum still takes it, its bonus on what the member typed", async () => {
    const id = await member("0888888881");
    const p = await twoGetThree();
    const d = (
      await run(
        "INSERT INTO deposits (user_id, amount, requested_amount, promotion_id, status, method, created_at, expires_at) VALUES (?, 1970, 2000, ?, 'pending', 'gateway', ?, ?)",
        id,
        p,
        now,
        now + 900_000,
      )
    ).lastId;
    expect(await approveDeposit(d, null, now + 1000)).toMatchObject({ ok: true, bonus: 10_00, noBonus: null });
    expect((await user(id)).balance).toBe(19_70 + 10_00);
  });

  test("a deposit its promotion's rules refuse is credited, noted with why, and no claim kept", async () => {
    const id = await member("0888888882");
    const p = await twoGetThree();
    const d = await deposit(id, 15_00, p);
    const r = await approveDeposit(d, null, now + 1000);
    expect(r).toMatchObject({ ok: true, bonus: 0, noBonus: "rule" });
    const note = (await q1<{ note: string }>("SELECT note FROM deposits WHERE id = ?", d))?.note ?? "";
    expect(note.startsWith("ไม่ได้โบนัส: ")).toBe(true);
    expect(await q1("SELECT 1 AS x FROM promotion_claims WHERE deposit_id = ?", d)).toBeUndefined();
  });

  test("given late to a deposit credited without it: the bonus, the claim, the condition and the note", async () => {
    const id = await member("0888888883");
    const p = await twoGetThree();
    const d = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 2000, 'pending', 'bank', ?, ?)", id, now, now + 900_000)).lastId;
    await approveDeposit(d, null, now + 1000);
    const r = await lateBonus(id, d, { promotionId: p, note: "chose no promotion by mistake", actorId: 1, ip: null, now: now + 60_000 });
    expect(r).toMatchObject({ ok: true, bonus: 10_00 });
    expect(await user(id)).toMatchObject({ balance: 30_00, condition_source: "promotion" });
    expect(await q1("SELECT bonus, promotion_id FROM deposits WHERE id = ?", d)).toEqual({ bonus: 10_00, promotion_id: p });
    expect(await q1("SELECT 1 AS x FROM promotion_claims WHERE deposit_id = ?", d)).toBeTruthy();
    // Given once: the same deposit can't take it again.
    expect(await lateBonus(id, d, { promotionId: p, note: "again", actorId: 1, ip: null, now: now + 120_000 })).toMatchObject({ ok: false });
  });

  test("not to a deposit still held credit: it isn't in the balance the bonus would ride on", async () => {
    const id = await member("0888888885");
    const p = await twoGetThree();
    const d = (
      await run(
        "INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at, reviewed_at, held_at) VALUES (?, 2000, 'approved', 'bank', ?, ?, ?, ?)",
        id,
        now,
        now + 900_000,
        now + 1000,
        now + 1000,
      )
    ).lastId;
    expect(await lateBonus(id, d, { promotionId: p, note: "held one", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
  });

  test("a first-deposit promotion given late to the member's first deposit, though a second has been credited since", async () => {
    const id = await member("0888888886");
    const p = (
      await run(
        "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, turnover_x, once_per_user, active, sort, created_at, first_deposit_only) VALUES ('ฝากแรก', 'ทดสอบ', '', 50, 1000, 2000, 0, 1, 1, 1, ?, 1)",
        now,
      )
    ).lastId;
    const first = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 2000, 'pending', 'bank', ?, ?)", id, now, now + 900_000)).lastId;
    await approveDeposit(first, null, now + 1000);
    const second = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 3000, 'pending', 'bank', ?, ?)", id, now + 2000, now + 900_000)).lastId;
    await approveDeposit(second, null, now + 3000);
    expect(await lateBonus(id, first, { promotionId: p, note: "first deposit's bonus", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: true, bonus: 10_00 });
  });

  test("not once the member has withdrawn since the deposit was credited", async () => {
    const id = await member("0888888884");
    const p = await twoGetThree();
    const d = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 2000, 'pending', 'bank', ?, ?)", id, now, now + 900_000)).lastId;
    await approveDeposit(d, null, now + 1000);
    await run("INSERT INTO withdrawals (user_id, amount, bank_code, bank_account, bank_name, created_at) VALUES (?, 2000, 'aba', '000123456', 'TEST', ?)", id, now + 2000);
    expect(await lateBonus(id, d, { promotionId: p, note: "too late", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
  });
});

describe.skipIf(!hasTestDb)("a promotion's most deposit, and a staff deposit at the line asked first, on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  /** "ฝากเงิน $2 รับ $3" taking $2 only: 50% up to 10 credits, the minimum and the most deposit both 20 credits, turnover 10 times. */
  const twoOnly = async () =>
    (
      await run(
        "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, max_deposit, turnover_x, once_per_user, active, sort, created_at) VALUES ('ฝาก 2 รับ 3', 'ทดสอบ', '', 50, 1000, 2000, 2000, 10, 1, 1, 1, ?)",
        now,
      )
    ).lastId;

  test("by hand, any other amount with it makes nothing; the amount it takes is credited with its bonus", async () => {
    const id = await member("0811110001");
    const p = await twoOnly();
    expect(await staffDeposit(id, 100_00, { promotionId: p, bankAccountId: null, note: "ABA 10", actorId: 1, ip: null, now })).toMatchObject({ ok: false });
    expect(await q1("SELECT 1 AS x FROM deposits WHERE user_id = ?", id)).toBeUndefined();
    expect(await staffDeposit(id, 20_00, { promotionId: p, bankAccountId: null, note: "ABA 2", actorId: 1, ip: null, now: now + 1 })).toMatchObject({ ok: true, bonus: 10_00 });
    expect(await user(id)).toMatchObject({ balance: 30_00, turnover_required: 300_00 });
  });

  test("a member's deposit of another amount that arrives with it is credited without the bonus, noted with why", async () => {
    const id = await member("0811110002");
    const p = await twoOnly();
    const d = await deposit(id, 100_00, p);
    expect(await approveDeposit(d, null, now + 1000)).toMatchObject({ ok: true, bonus: 0, noBonus: "rule" });
    expect((await user(id)).balance).toBe(100_00);
  });

  test("credit at the line: nothing is made until staff say to credit it without the bonus, then it is, the note saying why", async () => {
    const id = await member("0811110003", 61_10);
    const p = await twoOnly();
    const asked = await staffDeposit(id, 20_00, { promotionId: p, bankAccountId: null, note: "ABA 2", actorId: 1, ip: null, now });
    expect(asked).toMatchObject({ ok: false, noBonus: { credit: 61_10, games: false } });
    expect(await q1("SELECT 1 AS x FROM deposits WHERE user_id = ?", id)).toBeUndefined();
    const r = await staffDeposit(id, 20_00, { promotionId: p, bankAccountId: null, note: "ABA 2", noBonusOk: true, actorId: 1, ip: null, now: now + 1 });
    expect(r).toMatchObject({ ok: true, bonus: 0, noBonus: "line" });
    expect(await user(id)).toMatchObject({ balance: 81_10, turnover_required: 0, condition_source: null });
    expect(await q1("SELECT note FROM deposits WHERE user_id = ?", id)).toEqual({ note: "ไม่ได้โบนัส: เครดิตถึงเส้นตอนยอดเข้า" });
  });

  test("under the line nothing is asked: the bonus is paid as before", async () => {
    const id = await member("0811110004", 2_00);
    const p = await twoOnly();
    expect(await staffDeposit(id, 20_00, { promotionId: p, bankAccountId: null, note: "ABA 2", actorId: 1, ip: null, now })).toMatchObject({ ok: true, bonus: 10_00 });
  });
});



describe.skipIf(!hasTestDb)("a promotion given late only to money untouched since, staff top-ups turned into deposits, on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("guard", { ...DEFAULT_GUARD, enabled: true, threshold: 300 }, now);
  });

  /** 50% up to 10 credits from 20 credits ($2 get $3), no turnover. */
  const twoGetThree = async () =>
    (
      await run(
        "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, turnover_x, once_per_user, active, sort, created_at) VALUES ('ฝาก 2 รับ 3', 'ทดสอบ', '', 50, 1000, 2000, 0, 1, 1, 1, ?)",
        now,
      )
    ).lastId;
  /** Staff's "เพิ่ม" of 20 credits, the bank's time as its note: its money record's id. */
  const topUp = async (id: number, at = now) => {
    await move(id, "balance", 20_00, "adjust", { note: "13.33", now: at, actorId: 1 });
    return Number((await q1<{ id: number }>("SELECT MAX(id) AS id FROM transactions WHERE user_id = ?", id))!.id);
  };
  /** An AMB stake taken from the main balance, as the member site's games write it (no money record). */
  const played = (id: number, at: number) =>
    run(
      "INSERT INTO game_txns (user_id, product_id, txn_id, round_id, game_code, play_info, status, kind, bet, debited, payout, credited, created_at, updated_at) VALUES (?, 'pg', ?, 'r1', 'g1', '', 'settled', 'bet', 100, 100, 0, 0, ?, ?)",
      id,
      `t${id}${at}`,
      at,
      at,
    );

  test("a top-up untouched since becomes a deposit with its promotion: credit rises by the bonus only, no points again, the deposit linked", async () => {
    const id = await member("0812220001");
    const p = await twoGetThree();
    const tx = await topUp(id);
    const r = await lateTopUpBonus(id, tx, { promotionId: p, bankAccountId: null, note: "chose เพิ่ม by mistake", actorId: 1, ip: null, now: now + 60_000 });
    expect(r).toMatchObject({ ok: true, bonus: 10_00 });
    expect((await user(id)).balance).toBe(30_00);
    expect(await q1("SELECT amount, status, promotion_id, bonus, topup_tx FROM deposits WHERE user_id = ?", id)).toEqual({ amount: 20_00, status: "approved", promotion_id: p, bonus: 10_00, topup_tx: tx });
    // The top-up came off, the deposit put it back: two records of 20 credits, opposite ways.
    expect(Number((await q1<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND type = 'adjust' AND amount = -2000", id))?.n)).toBe(1);
    // Turned once: the same top-up again is refused.
    expect(await lateTopUpBonus(id, tx, { promotionId: p, bankAccountId: null, note: "again", actorId: 1, ip: null, now: now + 120_000 })).toMatchObject({ ok: false });
  });

  test("a top-up the member played after is forfeited, and nothing changes", async () => {
    const id = await member("0812220002");
    const p = await twoGetThree();
    const tx = await topUp(id);
    await played(id, now + 1_000);
    expect(await lateTopUpBonus(id, tx, { promotionId: p, bankAccountId: null, note: "after play", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
    expect((await user(id)).balance).toBe(20_00);
    expect(await q1("SELECT 1 AS x FROM deposits WHERE user_id = ?", id)).toBeUndefined();
  });

  test("a top-up with money moved since (another top-up) is forfeited; the newest, untouched, may take it", async () => {
    const id = await member("0812220003");
    const p = await twoGetThree();
    const first = await topUp(id);
    const second = await topUp(id, now + 1_000);
    expect(await lateTopUpBonus(id, first, { promotionId: p, bankAccountId: null, note: "older", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
    // The line: 20 credits beside it (the first top-up) is over 3 credits, so even the newest gets no bonus.
    expect(await lateTopUpBonus(id, second, { promotionId: p, bankAccountId: null, note: "newest", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
  });

  test("a deposit the member played after is forfeited; one untouched takes its promotion as before", async () => {
    const p = await twoGetThree();
    const a = await member("0812220004");
    const da = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 2000, 'pending', 'bank', ?, ?)", a, now, now + 900_000)).lastId;
    await approveDeposit(da, null, now + 1000);
    await played(a, now + 2_000);
    expect(await lateBonus(a, da, { promotionId: p, note: "after play", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: false });
    const b = await member("0812220005");
    const db = (await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at) VALUES (?, 2000, 'pending', 'bank', ?, ?)", b, now, now + 900_000)).lastId;
    await approveDeposit(db, null, now + 1000);
    expect(await lateBonus(b, db, { promotionId: p, note: "untouched", actorId: 1, ip: null, now: now + 60_000 })).toMatchObject({ ok: true, bonus: 10_00 });
  });
});

describe.skipIf(!hasTestDb)("a closed bank deposit gives its held amount back, on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
  });

  test("a while after it closed, not before", async () => {
    const id = await member("0899999991");
    const old = (
      await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at, match_slot) VALUES (?, 2037, 'expired', 'bank', ?, ?, 1)", id, now - HOLD_MS * 3, now - HOLD_MS * 2)
    ).lastId;
    const recent = (
      await run("INSERT INTO deposits (user_id, amount, status, method, created_at, expires_at, match_slot) VALUES (?, 2041, 'expired', 'bank', ?, ?, 1)", id, now - 60_000, now - 1000)
    ).lastId;
    expect(await releaseHeldAmounts(now)).toBe(1);
    expect(await q1("SELECT match_slot FROM deposits WHERE id = ?", old)).toEqual({ match_slot: null });
    expect(await q1("SELECT match_slot FROM deposits WHERE id = ?", recent)).toEqual({ match_slot: 1 });
  });
});
