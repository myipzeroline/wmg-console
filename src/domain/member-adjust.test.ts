import { expect, test } from "vitest";
import { cleanAdjustInput, signedAdjust } from "./member-adjust";

test("the add/deduct switch decides the sign; credit is typed in credits and sent as stored units (hundredths of a credit)", () => {
  expect(signedAdjust("credit", "add", "500")).toBe(50_000);
  expect(signedAdjust("credit", "deduct", "500")).toBe(-50_000);
  expect(signedAdjust("points", "deduct", "10")).toBe(-10);
});

test("credit keeps two decimals exactly, points are whole numbers", () => {
  expect(signedAdjust("credit", "add", "12.50")).toBe(1_250);
  // Read from the digits: a float multiply would send 114.99… for 1.15 credits.
  expect(signedAdjust("credit", "add", "1.15")).toBe(115);
  expect(signedAdjust("credit", "deduct", "0.05")).toBe(-5);
  expect(signedAdjust("points", "add", "1.5")).toBeNull();
});

test("nothing, zero, and unreadable amounts cannot be saved", () => {
  for (const text of ["", "0", "0.00", ".", "1.2.3", "-5", "1.234"]) expect(signedAdjust("credit", "add", text)).toBeNull();
});

test("typing keeps digits only, plus a decimal point for credit", () => {
  expect(cleanAdjustInput("credit", "-1,000.5a")).toBe("1000.5");
  expect(cleanAdjustInput("points", "-1,000.5")).toBe("10005");
});
