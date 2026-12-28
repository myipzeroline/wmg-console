import { describe, expect, test } from "vitest";
import { DEFAULT_GUARD } from "./credit-guard";
import { conditionView } from "./guard-view";

// The line at 3 credits (300 units), every source on; a promotion's condition with 300 credits of turnover on record.
const on = { ...DEFAULT_GUARD, enabled: true, threshold: 300 };
const promo = { source: "promotion", main: 500, turnover: 300_00, capped: false, games: false };

describe("a member's condition as the member page shows it, by the main balance alone", () => {
  test("credit at or above the line: still bound, its turnover stands", () => {
    expect(conditionView(on, promo)).toEqual({ status: "bound", turnoverGoes: false });
  });

  test("credit under the line, no game to ask: over, and its turnover goes at the next credit (a member who played their credit away)", () => {
    expect(conditionView(on, { ...promo, main: 200 })).toEqual({ status: "over", turnoverGoes: true });
  });

  test("credit under the line with a Pussy888 / 918Kiss account: the games' credit decides at the next action, nothing said to go yet", () => {
    expect(conditionView(on, { ...promo, main: 200, games: true })).toEqual({ status: "games", turnoverGoes: false });
  });

  test("over because the guard was switched off: the turnover on record stays, as the release keeps it", () => {
    expect(conditionView({ ...on, enabled: false }, { ...promo, main: 200 })).toEqual({ status: "over", turnoverGoes: false });
  });

  test("over because its turnover is done: nothing left to clear", () => {
    expect(conditionView({ ...on, turnoverFrees: true }, { ...promo, turnover: 0 })).toEqual({ status: "over", turnoverGoes: false });
  });
});
