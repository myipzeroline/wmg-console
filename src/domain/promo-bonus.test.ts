import { describe, expect, test } from "vitest";
import {
  capMaxBelowMin,
  depositAmountProblem,
  depositPreview,
  isNoBonusNote,
  LATE_BONUS_DAYS,
  lateBonusProblem,
  maxDepositBelowMin,
  moneyTouched,
  noBonusNote,
  promoAmountProblem,
  promoBonus,
  promoCap,
  promoComboProblem,
  promoUnavailable,
  staffDepositProblem,
} from "./promo-bonus";

// Stored units: hundredths of a credit (500 credits = 50000).
const firstDeposit = { bonusPercent: 20, maxBonus: 500_00, turnoverX: 3, withdrawCapX: 5, withdrawCapMax: 0 };

describe("a promotion's bonus on a deposit", () => {
  test("the percent of the deposit, rounded down, up to the most it gives (0: no most)", () => {
    expect(promoBonus(500_00, firstDeposit)).toBe(100_00);
    expect(promoBonus(5_000_00, firstDeposit)).toBe(500_00);
    expect(promoBonus(5_000_00, { ...firstDeposit, maxBonus: 0 })).toBe(1_000_00);
    expect(promoBonus(333, { bonusPercent: 10, maxBonus: 0 })).toBe(33);
    expect(promoBonus(500_00, { bonusPercent: 0, maxBonus: 0 })).toBe(0);
  });
});

describe("what staff see before crediting a deposit with a promotion", () => {
  test("the bonus, the turnover on deposit + bonus, and the withdrawal cap on the deposit", () => {
    expect(depositPreview(500_00, firstDeposit)).toEqual({ bonus: 100_00, turnover: 1_800_00, cap: 2_500_00 });
  });

  test("no turnover or cap where the promotion sets none; nothing without a promotion", () => {
    expect(depositPreview(500_00, { ...firstDeposit, turnoverX: 0, withdrawCapX: 0 })).toEqual({ bonus: 100_00, turnover: 0, cap: null });
    expect(depositPreview(500_00, null)).toEqual({ bonus: 0, turnover: 0, cap: null });
  });
});

describe("a deposit staff credit by hand", () => {
  const limits = { min: 10_00, max: 100_000_00, accounts: [1, 2] };
  const ok = { units: 500_00, accountId: 1, viaGateway: false, qrLinked: false, note: "ABA ref 123456" };

  test("a positive amount in whole cents within the deposit limits, a receiving account of the site, and a reason", () => {
    expect(staffDepositProblem(ok, limits)).toBeNull();
    expect(staffDepositProblem({ ...ok, units: 0 }, limits)).toBe("amount");
    expect(staffDepositProblem({ ...ok, units: 500_05 }, limits)).toBe("amount");
    expect(staffDepositProblem({ ...ok, units: 5_00 }, limits)).toBe("range");
    expect(staffDepositProblem({ ...ok, units: 200_000_00 }, limits)).toBe("range");
    expect(staffDepositProblem({ ...ok, accountId: 9 }, limits)).toBe("account");
    expect(staffDepositProblem({ ...ok, accountId: null }, limits)).toBe("account");
    expect(staffDepositProblem({ ...ok, note: " ab " }, limits)).toBe("note");
  });

  test("with no receiving account set up, none is asked for, and none may be named", () => {
    expect(staffDepositProblem({ ...ok, accountId: null }, { ...limits, accounts: [] })).toBeNull();
    expect(staffDepositProblem({ ...ok, accountId: 4 }, { ...limits, accounts: [] })).toBe("account");
  });

  test("money that came through the payment gateway names no site account; an account and the gateway at once is refused", () => {
    expect(staffDepositProblem({ ...ok, accountId: null, viaGateway: true }, limits)).toBeNull();
    expect(staffDepositProblem({ ...ok, accountId: 1, viaGateway: true }, limits)).toBe("account");
  });

  test("money for the member's own QR deposit takes that deposit's account: none is chosen", () => {
    expect(staffDepositProblem({ ...ok, accountId: null, qrLinked: true }, limits)).toBeNull();
    expect(staffDepositProblem({ ...ok, accountId: 1, qrLinked: true }, limits)).toBe("account");
  });
});

describe("the amount of a deposit staff credit by hand, checked as it is typed", () => {
  const limits = { min: 10_00, max: 100_000_00 };

  test("whole cents within the deposit limits; else why not", () => {
    expect(depositAmountProblem(500_00, limits)).toBeNull();
    expect(depositAmountProblem(500_10, limits)).toBeNull();
    expect(depositAmountProblem(500_05, limits)).toBe("amount");
    expect(depositAmountProblem(0, limits)).toBe("amount");
    expect(depositAmountProblem(9_90, limits)).toBe("range");
    expect(depositAmountProblem(100_000_10, limits)).toBe("range");
  });
});

describe("a promotion's withdrawal cap", () => {
  test("the deposit times the multiple, a fixed most, or the tighter of the two; none when neither is set", () => {
    expect(promoCap(20_00, { withdrawCapX: 15, withdrawCapMax: 0 })).toBe(300_00);
    expect(promoCap(30_00, { withdrawCapX: 0, withdrawCapMax: 300_00 })).toBe(300_00);
    expect(promoCap(30_00, { withdrawCapX: 15, withdrawCapMax: 300_00 })).toBe(300_00);
    expect(promoCap(10_00, { withdrawCapX: 15, withdrawCapMax: 300_00 })).toBe(150_00);
    expect(promoCap(20_00, { withdrawCapX: 0, withdrawCapMax: 0 })).toBeNull();
  });

  test("the staff preview shows the same cap", () => {
    expect(depositPreview(30_00, { ...firstDeposit, withdrawCapX: 15, withdrawCapMax: 300_00 }).cap).toBe(300_00);
  });
});

test("a fixed withdrawal most below the promotion's minimum deposit can't be saved: no deposit could take it", () => {
  expect(capMaxBelowMin({ withdrawCapMax: 10_00, minDeposit: 20_00 })).toBe(true);
  expect(capMaxBelowMin({ withdrawCapMax: 20_00, minDeposit: 20_00 })).toBe(false);
  expect(capMaxBelowMin({ withdrawCapMax: 300_00, minDeposit: 20_00 })).toBe(false);
  expect(capMaxBelowMin({ withdrawCapMax: 0, minDeposit: 20_00 })).toBe(false);
});

describe("the deposit a promotion takes: its minimum, its most deposit, and its fixed withdrawal most", () => {
  // "ฝากเงิน $2 รับ $3": the minimum and the most are both $2 (20 credits), so $2 is the only deposit it takes.
  const exact = { minDeposit: 20_00, maxDeposit: 20_00, withdrawCapMax: 0 };

  test("a promotion whose minimum and most deposit are the same takes that amount only", () => {
    expect(promoAmountProblem(20_00, exact)).toBeNull();
    expect(promoAmountProblem(100_00, exact)).toBe("exact");
    expect(promoAmountProblem(20_10, exact)).toBe("exact");
    expect(promoAmountProblem(19_90, exact)).toBe("exact");
  });

  test("a most deposit above the minimum takes the deposits between them", () => {
    const range = { minDeposit: 20_00, maxDeposit: 50_00, withdrawCapMax: 0 };
    expect(promoAmountProblem(20_00, range)).toBeNull();
    expect(promoAmountProblem(50_00, range)).toBeNull();
    expect(promoAmountProblem(50_10, range)).toBe("max");
    expect(promoAmountProblem(19_90, range)).toBe("min");
  });

  test("no most deposit (0): the minimum and the fixed withdrawal most limit it, as before", () => {
    expect(promoAmountProblem(1_000_00, { minDeposit: 20_00, maxDeposit: 0, withdrawCapMax: 0 })).toBeNull();
    expect(promoAmountProblem(300_00, { minDeposit: 20_00, maxDeposit: 0, withdrawCapMax: 300_00 })).toBeNull();
    expect(promoAmountProblem(300_10, { minDeposit: 20_00, maxDeposit: 0, withdrawCapMax: 300_00 })).toBe("most");
  });

  test("both a most deposit and a fixed withdrawal most: the lower of the two says why", () => {
    expect(promoAmountProblem(60_00, { minDeposit: 20_00, maxDeposit: 100_00, withdrawCapMax: 50_00 })).toBe("most");
    expect(promoAmountProblem(60_00, { minDeposit: 20_00, maxDeposit: 50_00, withdrawCapMax: 300_00 })).toBe("max");
  });
});

test("a most deposit below the promotion's minimum can't be saved: no deposit could take it", () => {
  expect(maxDepositBelowMin({ maxDeposit: 10_00, minDeposit: 20_00 })).toBe(true);
  expect(maxDepositBelowMin({ maxDeposit: 20_00, minDeposit: 20_00 })).toBe(false);
  expect(maxDepositBelowMin({ maxDeposit: 0, minDeposit: 20_00 })).toBe(false);
});

test("a cap never goes below the deposit credited: a bank transfer's tail above the most is the member's own money", () => {
  expect(promoCap(300_00, { withdrawCapX: 0, withdrawCapMax: 300_00 }, 309_90)).toBe(309_90);
  expect(promoCap(20_00, { withdrawCapX: 15, withdrawCapMax: 0 }, 19_70)).toBe(300_00);
  expect(promoCap(20_00, { withdrawCapX: 0, withdrawCapMax: 0 }, 25_00)).toBeNull();
});

describe("a deposit credited without its promotion's bonus", () => {
  test("its note says why, and the deposits list knows it by its start", () => {
    expect(noBonusNote("โปรนี้ต้องฝากขั้นต่ำ 20 เครดิต")).toBe("ไม่ได้โบนัส: โปรนี้ต้องฝากขั้นต่ำ 20 เครดิต");
    expect(noBonusNote("x".repeat(300))).toHaveLength(255);
    expect(isNoBonusNote("ไม่ได้โบนัส: เครดิตถึงเส้นตอนยอดเข้า")).toBe(true);
    expect(isNoBonusNote("สร้างรายการใหม่แทน")).toBe(false);
    expect(isNoBonusNote(null)).toBe(false);
  });
});

describe("a promotion given late to a deposit already credited (ให้โปรย้อนหลัง)", () => {
  const day = 86_400_000;
  const now = 100 * day;
  const credited = { mine: true, status: "approved", bonus: 0, claimed: false, held: false, creditedAt: now - day };

  test("the member's credited deposit, no bonus and no claim on it, within the days allowed, its money untouched since", () => {
    expect(lateBonusProblem(credited, { now, touched: null })).toBeNull();
    expect(lateBonusProblem({ ...credited, creditedAt: now - LATE_BONUS_DAYS * day }, { now, touched: null })).toBeNull();
  });

  test("anything else is refused, and why", () => {
    expect(lateBonusProblem({ ...credited, mine: false }, { now, touched: null })).toBe("gone");
    expect(lateBonusProblem({ ...credited, status: "pending" }, { now, touched: null })).toBe("gone");
    expect(lateBonusProblem({ ...credited, bonus: 10_00 }, { now, touched: null })).toBe("gone");
    expect(lateBonusProblem({ ...credited, claimed: true }, { now, touched: null })).toBe("gone");
    expect(lateBonusProblem({ ...credited, creditedAt: now - LATE_BONUS_DAYS * day - 1 }, { now, touched: null })).toBe("old");
    // Still held credit (the member under a condition when it came): not in the balance a bonus would ride on.
    expect(lateBonusProblem({ ...credited, held: true }, { now, touched: null })).toBe("held");
    // The user's rule: played, or the balance moved since, and the late promotion is forfeited.
    expect(lateBonusProblem(credited, { now, touched: "played" })).toBe("played");
    expect(lateBonusProblem(credited, { now, touched: "changed" })).toBe("changed");
  });
});

describe("money still untouched since it came in, as a late promotion asks", () => {
  // 20 credits topped up onto nothing: 2,000 units right after it.
  const since = { played: false, later: false, balanceNow: 20_00, balanceAfter: 20_00 };

  test("no game played, no money record after it, the balance exactly as it was: untouched", () => {
    expect(moneyTouched(since)).toBeNull();
  });

  test("a game played since: forfeited, whatever the balance came back to", () => {
    expect(moneyTouched({ ...since, played: true })).toBe("played");
    expect(moneyTouched({ ...since, played: true, later: true })).toBe("played");
  });

  test("a withdrawal, a move into a game or more credit since, or the balance moved without a record: forfeited", () => {
    expect(moneyTouched({ ...since, later: true })).toBe("changed");
    expect(moneyTouched({ ...since, balanceNow: 18_50 })).toBe("changed");
    expect(moneyTouched({ ...since, balanceNow: 25_00 })).toBe("changed");
  });
});

test("a first-deposit promotion can't also ask for days away or a streak: no first deposit could meet them", () => {
  expect(promoComboProblem({ firstDepositOnly: true, awayDays: 30, streakDays: 0 })).toBe("firstAway");
  expect(promoComboProblem({ firstDepositOnly: true, awayDays: 0, streakDays: 7 })).toBe("firstStreak");
  expect(promoComboProblem({ firstDepositOnly: true, awayDays: 0, streakDays: 0 })).toBeNull();
  expect(promoComboProblem({ firstDepositOnly: false, awayDays: 30, streakDays: 7 })).toBeNull();
});

test("a first-deposit promotion isn't offered by hand to a member with a credited deposit", () => {
  expect(promoUnavailable({ firstDepositOnly: true }, { deposited: true })).toBe("firstOnly");
  expect(promoUnavailable({ firstDepositOnly: true }, { deposited: false })).toBeNull();
  expect(promoUnavailable({ firstDepositOnly: false }, { deposited: true })).toBeNull();
});

test("the staff preview for money of the member's own QR deposit: the bonus and cap on what they asked", () => {
  // $2 typed, the QR asked $1.97: 50% up to 10 credits pays the 10, turnover on what was credited plus the bonus.
  const p = { bonusPercent: 50, maxBonus: 10_00, turnoverX: 2, withdrawCapX: 0, withdrawCapMax: 300_00 };
  expect(depositPreview(19_70, p, 20_00)).toEqual({ bonus: 10_00, turnover: (19_70 + 10_00) * 2, cap: 300_00 });
});

