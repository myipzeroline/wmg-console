import { expect, test } from "vitest";
import { figureText, toneOf } from "./report-figures";

// Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.

test("the website's results are green above zero and red below; anything else is red only below zero", () => {
  expect(toneOf(5, true)).toBe("good");
  expect(toneOf(-5, true)).toBe("bad");
  expect(toneOf(0, true)).toBe(null);
  expect(toneOf(5)).toBe(null);
  expect(toneOf(-5)).toBe("bad");
  expect(toneOf(null, true)).toBe(null);
  expect(toneOf(undefined)).toBe(null);
});

test("a figure as staff read it: dollars, credits, counts and shares, with '+' only on the website's results", () => {
  expect(figureText(125_000, "baht")).toBe("$125.00");
  expect(figureText(125_000, "baht", true)).toBe("+$125.00");
  expect(figureText(-125_000, "baht", true)).toBe("-$125.00");
  expect(figureText(-125_000, "baht")).toBe("-$125.00");
  expect(figureText(1234, "int")).toBe("1,234");
  expect(figureText(1234, "int", true)).toBe("+1,234");
  expect(figureText(-20, "int")).toBe("-20");
  expect(figureText(0.125, "pct", true)).toBe("+12.5%");
  expect(figureText(-0.05, "pct", true)).toBe("-5.0%");
  expect(figureText(50_000, "credits")).toBe("500");
  expect(figureText(50_000, "credits", true)).toBe("+500");
});

test("a figure that can't be worked out (no rows to average) reads '-'", () => {
  expect(figureText(null, "baht")).toBe("-");
  expect(figureText(null, "pct", true)).toBe("-");
});
