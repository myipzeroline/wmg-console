import { expect, test } from "vitest";
import { changedRows, creditsChangeText, creditsText, money, toSatang } from "./confirm";

test("dollars typed in a form become stored units (hundredths of a credit, 10 credits a dollar) as the server converts them", () => {
  expect(toSatang("50")).toBe(50_000);
  expect(toSatang("-5.05")).toBe(-5_050);
  expect(toSatang(" 1,000 ")).toBe(1_000_000);
  expect(toSatang("")).toBeNull();
  expect(toSatang("abc")).toBeNull();
  expect(toSatang("0")).toBe(0);
});

test("only the fields that changed are listed, in their original order", () => {
  expect(
    changedRows<unknown>([
      { label: "Name", before: "A", after: "A" },
      { label: "Phone", before: "0811111111", after: "0822222222" },
      { label: "Limit", before: 100, after: 200 },
      { label: "On", before: true, after: true },
    ]),
  ).toEqual([
    { label: "Phone", before: "0811111111", after: "0822222222" },
    { label: "Limit", before: 100, after: 200 },
  ]);
});

test("amounts in a confirmation carry the dollar sign, with + or - when the direction matters", () => {
  expect(money(50_000)).toBe("$50.00");
  expect(money(-50_050)).toBe("-$50.05");
  expect(money(150_000, true)).toBe("+$150.00");
  expect(money(-1_000, true)).toBe("-$1.00");
  expect(money(0, true)).toBe("$0.00");
});

test("credit staff type shows as credits with what it is in dollars: signed when the direction matters, a sub-cent third decimal kept", () => {
  expect(creditsText(50_000, "{n} เครดิต", true)).toBe("+500 เครดิต ($50.00)");
  expect(creditsText(-5, "{n} credits", true)).toBe("-0.05 credits ($0.005)");
  expect(creditsText(100_050, "{n} credits")).toBe("1,000.5 credits ($100.05)");
});

test("a balance before and after an adjustment, in credits then dollars", () => {
  expect(creditsChangeText(100_000, 150_000, "{n} เครดิต")).toBe("1,000 → 1,500 เครดิต ($100.00 → $150.00)");
});
