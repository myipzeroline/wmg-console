import { describe, expect, test } from "vitest";
import { depositAmountProblem, depositPreview, promoBonus, staffDepositProblem } from "./promo-bonus";

// Stored units: hundredths of a credit (500 credits = 50000).
const firstDeposit = { bonusPercent: 20, maxBonus: 500_00, turnoverX: 3, withdrawCapX: 5 };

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
