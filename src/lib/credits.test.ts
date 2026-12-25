import { describe, expect, test } from "vitest";
import { unitsOfCreditText } from "./credits";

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
