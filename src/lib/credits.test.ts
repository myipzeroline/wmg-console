import { describe, expect, test } from "vitest";
import { unitsOfCreditText, WITHDRAW_STEP, withdrawableUnits, withdrawAll, withdrawLeast } from "./credits";

describe("credits as staff type them, in stored units (hundredths of a credit)", () => {
  test.each([
    ["500", 50_000],
    ["1,000.5", 100_050],
    ["0.05", 5],
    [".5", 50],
    ["12.", 1_200],
    // A float multiply gives 114.99… and 28.99…: the digits are read, not multiplied.
    ["1.15", 115],
    ["0.29", 29],
  ])("%s credits are %i units", (text, units) => {
    expect(unitsOfCreditText(text)).toBe(units);
  });

  test.each(["", "0", "0.00", ".", "1.2.3", "-5", "1.234", "$5", "1234567890"])("%j is not an amount of credit", (text) => {
    expect(unitsOfCreditText(text)).toBeNull();
  });
});

test("the most of a balance a withdrawal can take: down to a whole $0.10 (one credit at $1 = 10 credits)", () => {
  expect(WITHDRAW_STEP).toBe(100);
  expect(withdrawableUnits(12_345)).toBe(12_300);
  expect(withdrawableUnits(12_300)).toBe(12_300);
  expect(withdrawableUnits(99)).toBe(0);
});

describe("a withdrawal of everything: the whole balance in $0.10 steps, within the limits", () => {
  // 60 credits at least, 50,000 at most per withdrawal, as the site is set now.
  const limits = { min: 6_000, max: 5_000_000 };

  test("all of it, less than one credit ($0.10) left behind", () => {
    expect(withdrawAll(123_400, limits)).toEqual({ ok: true, units: 123_400, capped: null });
    expect(withdrawAll(123_459, limits)).toEqual({ ok: true, units: 123_400, capped: null });
    // 71.3 credits pay $7.10 and 70.3 credits $7.00: the 0.3 credit stays in the wallet.
    expect(withdrawAll(7_130, limits)).toEqual({ ok: true, units: 7_100, capped: null });
    expect(withdrawAll(7_030, limits)).toEqual({ ok: true, units: 7_000, capped: null });
  });

  test("under the minimum, or nothing: not enough", () => {
    expect(withdrawAll(5_000, limits)).toEqual({ ok: false, short: "balance" });
    expect(withdrawAll(0, limits)).toEqual({ ok: false, short: "balance" });
    // No minimum set: still at least the $0.10 a withdrawal goes out in.
    expect(withdrawAll(99, { min: 0, max: 5_000_000 })).toEqual({ ok: false, short: "balance" });
    expect(withdrawAll(100, { min: 0, max: 5_000_000 })).toEqual({ ok: true, units: 100, capped: null });
  });

  test("above the maximum per withdrawal: the maximum in whole steps, the rest for the next one", () => {
    expect(withdrawAll(6_000_000, limits)).toEqual({ ok: true, units: 5_000_000, capped: "max" });
    expect(withdrawAll(6_000_000, { ...limits, max: 5_000_050 })).toEqual({ ok: true, units: 5_000_000, capped: "max" });
  });

  test("the VIP day's limit: what is left of it in whole steps, or nothing when that is under the minimum", () => {
    expect(withdrawAll(123_400, { ...limits, left: 100_000 })).toEqual({ ok: true, units: 100_000, capped: "day" });
    expect(withdrawAll(123_400, { ...limits, left: 100_050 })).toEqual({ ok: true, units: 100_000, capped: "day" });
    expect(withdrawAll(123_400, { ...limits, left: 200_000 })).toEqual({ ok: true, units: 123_400, capped: null });
    expect(withdrawAll(123_400, { ...limits, left: 3_000 })).toEqual({ ok: false, short: "day" });
    expect(withdrawAll(123_400, { ...limits, left: 0 })).toEqual({ ok: false, short: "day" });
    expect(withdrawAll(123_400, { ...limits, left: null })).toEqual({ ok: true, units: 123_400, capped: null });
  });
});

test("the least a withdrawal can be: the minimum set, up to a whole $0.10 step, and never under one step", () => {
  expect(withdrawLeast(6_000)).toBe(6_000);
  expect(withdrawLeast(6_050)).toBe(6_100);
  expect(withdrawLeast(0)).toBe(100);
  expect(withdrawLeast(5)).toBe(100);
});
