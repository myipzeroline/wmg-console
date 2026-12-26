import { expect, test } from "vitest";
import { cellText, cellTone, showsTopTotals } from "./report-cells";

// Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.

test("money reads in dollars; the website's results carry their '+'", () => {
  expect(cellText(125_000, "baht", "th")).toBe("125");
  expect(cellText(125_500, "baht", "th")).toBe("125.50");
  expect(cellText(125_000, "baht", "th", true)).toBe("+125");
  expect(cellText(-125_000, "baht", "th", true)).toBe("-125");
  expect(cellText(0.125, "pct", "th", true)).toBe("+12.5%");
  expect(cellText(1234, "int", "th")).toBe("1,234");
});

test("an empty cell reads '-'", () => {
  expect(cellText(null, "baht", "th")).toBe("-");
  expect(cellText("", "text", "th")).toBe("-");
});

test("below zero is red in every number column, not only money; above zero is green only for the website's results", () => {
  expect(cellTone(-3, "int")).toBe("bad");
  expect(cellTone(-0.1, "pct")).toBe("bad");
  expect(cellTone(-500, "credits")).toBe("bad");
  expect(cellTone(5, "int")).toBe(null);
  expect(cellTone(5, "baht", true)).toBe("good");
  expect(cellTone(-5, "baht", true)).toBe("bad");
  expect(cellTone("-5", "text")).toBe(null);
  expect(cellTone(null, "baht", true)).toBe(null);
});

test("the totals row repeats under the header once a table runs past 15 rows", () => {
  expect(showsTopTotals(15)).toBe(false);
  expect(showsTopTotals(16)).toBe(true);
});
