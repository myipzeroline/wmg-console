import { describe, expect, test } from "vitest";
import { unitsOfCreditText, withdrawableUnits, withdrawAll } from "./credits";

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

test("the most of a balance a withdrawal can take: down to a whole cent", () => {
  expect(withdrawableUnits(12_345)).toBe(12_340);
  expect(withdrawableUnits(12_340)).toBe(12_340);
  expect(withdrawableUnits(9)).toBe(0);
});

describe("a withdrawal of everything: the whole balance down to the cent, within the limits", () => {
  // 60 credits at least, 50,000 at most per withdrawal, as the site is set now.
  const limits = { min: 6_000, max: 5_000_000 };

  test("all of it, less than 0.1 credit left behind", () => {
    expect(withdrawAll(123_450, limits)).toEqual({ ok: true, units: 123_450, capped: null });
    expect(withdrawAll(123_459, limits)).toEqual({ ok: true, units: 123_450, capped: null });
  });

  test("under the minimum, or nothing: not enough", () => {
    expect(withdrawAll(5_000, limits)).toEqual({ ok: false, short: "balance" });
    expect(withdrawAll(0, limits)).toEqual({ ok: false, short: "balance" });
    // No minimum set: still at least the cent a transfer carries.
    expect(withdrawAll(5, { min: 0, max: 5_000_000 })).toEqual({ ok: false, short: "balance" });
  });

  test("above the maximum per withdrawal: the maximum, the rest for the next one", () => {
    expect(withdrawAll(6_000_000, limits)).toEqual({ ok: true, units: 5_000_000, capped: "max" });
  });

  test("the VIP day's limit: what is left of it, or nothing when that is under the minimum", () => {
    expect(withdrawAll(123_450, { ...limits, left: 100_000 })).toEqual({ ok: true, units: 100_000, capped: "day" });
    expect(withdrawAll(123_450, { ...limits, left: 200_000 })).toEqual({ ok: true, units: 123_450, capped: null });
    expect(withdrawAll(123_450, { ...limits, left: 3_000 })).toEqual({ ok: false, short: "day" });
    expect(withdrawAll(123_450, { ...limits, left: 0 })).toEqual({ ok: false, short: "day" });
    expect(withdrawAll(123_450, { ...limits, left: null })).toEqual({ ok: true, units: 123_450, capped: null });
  });
});
