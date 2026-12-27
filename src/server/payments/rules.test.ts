import { describe, expect, test } from "vitest";
import { askedAmount, BANK_TAIL_MAX } from "./rules";

// Stored units: hundredths of a credit ($1 = 10 credits: $2 = 20_00).
describe("what the member asked to deposit, where the site moved the amount to keep it unique", () => {
  test("a QR a few cents under what they typed: what they typed ($2 typed, the QR asked $1.97)", () => {
    expect(askedAmount(19_70, 20_00)).toBe(20_00);
  });

  test("a bank transfer's tail of whole cents on top: what they typed", () => {
    expect(BANK_TAIL_MAX).toBe(9_90);
    expect(askedAmount(20_00 + 3_70, 20_00)).toBe(20_00);
    expect(askedAmount(20_00 + BANK_TAIL_MAX, 20_00)).toBe(20_00);
  });

  test("more than that either way is what arrived, not a shave or a tail: the deposit itself", () => {
    expect(askedAmount(15_00, 20_00)).toBe(15_00);
    expect(askedAmount(20_00 + BANK_TAIL_MAX + 10, 20_00)).toBe(20_00 + BANK_TAIL_MAX + 10);
  });

  test("nothing typed, or the same: the deposit", () => {
    expect(askedAmount(20_00, null)).toBe(20_00);
    expect(askedAmount(20_00, undefined)).toBe(20_00);
    expect(askedAmount(20_00, 20_00)).toBe(20_00);
  });
});
