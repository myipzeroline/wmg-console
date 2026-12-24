import { describe, expect, test } from "vitest";
import { CREDITS_PER_DOLLAR } from "@/lib/credits";
import { formatBaht, formatCompactBaht } from "./money";

// Stored amounts are hundredths of a credit (src/lib/credits.ts); the back office shows them in dollars.
// Tests run at the default rate: 10 credits a dollar, so $1 is 1,000 stored units.
test("the tests run at 10 credits a dollar", () => {
  expect(CREDITS_PER_DOLLAR).toBe(10);
});

describe("formatBaht shows stored units in dollars", () => {
  test("always shows two decimals by default", () => {
    expect(formatBaht(5_000_000)).toBe("5,000.00");
    expect(formatBaht(5_000_370)).toBe("5,000.37");
    expect(formatBaht(-12_340)).toBe("-12.34");
    expect(formatBaht(0)).toBe("0.00");
  });
  test("1,000 credits are $100", () => {
    expect(formatBaht(100_000)).toBe("100.00");
  });
  test("auto drops .00 on whole dollars", () => {
    expect(formatBaht(5_000_000, { decimals: "auto" })).toBe("5,000");
    expect(formatBaht(5_000_370, { decimals: "auto" })).toBe("5,000.37");
  });
  test("a fraction of a cent (a bet of 0.15 credit) shows a third decimal", () => {
    expect(formatBaht(15)).toBe("0.015");
    expect(formatBaht(15, { decimals: "auto" })).toBe("0.015");
    expect(formatBaht(1_005)).toBe("1.005");
  });
  test("never drops the cents", () => {
    expect(formatBaht(5_000_370, { decimals: "never" })).toBe("5,000");
  });
  test("sign adds a plus to positive amounts", () => {
    expect(formatBaht(15_000, { sign: true })).toBe("+15.00");
    expect(formatBaht(-15_000, { sign: true })).toBe("-15.00");
  });
});

describe("formatCompactBaht shows whole dollars", () => {
  test("keeps small amounts in full and compacts large ones", () => {
    expect(formatCompactBaht(0)).toBe("0");
    expect(formatCompactBaht(950_000)).toBe("950");
    expect(formatCompactBaht(9_999_000)).toBe("9,999");
    expect(formatCompactBaht(10_000_000)).toBe("10K");
    expect(formatCompactBaht(12_940_000)).toBe("12.9K");
    expect(formatCompactBaht(1_250_000_000)).toBe("1.25M");
    expect(formatCompactBaht(125_000_000_000)).toBe("125M");
  });

  test("never shows 1,000K and keeps the sign", () => {
    expect(formatCompactBaht(999_960_000)).toBe("1M");
    expect(formatCompactBaht(-45_000_000)).toBe("-45K");
    expect(formatCompactBaht(-12_340)).toBe("-12");
  });

  test("keeps the zeros of a whole number of millions", () => {
    expect(formatCompactBaht(100_000_000_000)).toBe("100M");
    expect(formatCompactBaht(250_000_000_000)).toBe("250M");
    expect(formatCompactBaht(-1_000_000_000_000)).toBe("-1000M");
    expect(formatCompactBaht(10_000_000_000)).toBe("10M");
  });
});
