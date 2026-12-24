import { describe, expect, test } from "vitest";
import { DEFAULT_GUARD, guardState, needsGames, readGuard, sourceOn } from "./credit-guard";

const on = { ...DEFAULT_GUARD, enabled: true, threshold: 1_000 };

describe("the credit guard's settings", () => {
  test("off until staff switch it on; the line defaults to $1 (1,000 units at 10 credits a dollar); only the line frees", () => {
    expect(DEFAULT_GUARD.enabled).toBe(false);
    expect(DEFAULT_GUARD.threshold).toBe(1_000);
    expect(DEFAULT_GUARD.sources).toEqual({ promotion: true, cashback: true, activity: true });
    expect(DEFAULT_GUARD.turnoverFrees).toBe(false);
  });

  test("read whatever is stored, falling back field by field", () => {
    expect(readGuard({ enabled: true, threshold: 5_000, sources: { cashback: false }, turnoverFrees: true })).toEqual({
      enabled: true,
      threshold: 5_000,
      sources: { promotion: true, cashback: false, activity: true },
      turnoverFrees: true,
    });
    expect(readGuard({ threshold: -1 }).threshold).toBe(DEFAULT_GUARD.threshold);
    expect(readGuard({ threshold: 1.5 }).threshold).toBe(DEFAULT_GUARD.threshold);
    expect(readGuard({ enabled: "yes", turnoverFrees: 1 })).toEqual(DEFAULT_GUARD);
    expect(readGuard(null)).toEqual(DEFAULT_GUARD);
  });

  test("a condition starts only for a source switched on, while the guard is on", () => {
    expect(sourceOn(on, "cashback")).toBe(true);
    expect(sourceOn({ ...on, sources: { ...on.sources, cashback: false } }, "cashback")).toBe(false);
    expect(sourceOn({ ...on, enabled: false }, "promotion")).toBe(false);
    expect(sourceOn(on, "lottery")).toBe(false);
    expect(sourceOn(on, null)).toBe(false);
  });
});

describe("whether a member is bound", () => {
  test("no condition: free, nothing to clear", () => {
    expect(guardState(on, { source: null, credit: 50_000, turnover: 9_000 })).toEqual({ bound: false, release: null });
  });

  test("a condition and credit at or above the line: bound, turnover done or not", () => {
    expect(guardState(on, { source: "promotion", credit: 1_000, turnover: 5_000 })).toEqual({ bound: true, release: null });
    expect(guardState(on, { source: "activity", credit: 80_000, turnover: 0 })).toEqual({ bound: true, release: null });
    expect(guardState(on, { source: "cashback", credit: 80_000, turnover: 0 })).toEqual({ bound: true, release: null });
  });

  test("credit under the line: freed, and its turnover cleared (busted)", () => {
    expect(guardState(on, { source: "promotion", credit: 999, turnover: 5_000 })).toEqual({ bound: false, release: "bust" });
    expect(guardState(on, { source: "cashback", credit: 0, turnover: 0 })).toEqual({ bound: false, release: "bust" });
  });

  test("when staff allow it, a promotion's or activity's turnover done frees the member whatever the credit", () => {
    const frees = { ...on, turnoverFrees: true };
    expect(guardState(frees, { source: "promotion", credit: 80_000, turnover: 0 })).toEqual({ bound: false, release: "turnover" });
    expect(guardState(frees, { source: "activity", credit: 80_000, turnover: 1 })).toEqual({ bound: true, release: null });
    // Claimed cashback has no turnover of its own: only the line frees the member of it.
    expect(guardState(frees, { source: "cashback", credit: 80_000, turnover: 0 })).toEqual({ bound: true, release: null });
  });

  test("credit that can't be read (a game that did not answer) keeps the member bound", () => {
    expect(guardState(on, { source: "promotion", credit: null, turnover: 5_000 })).toEqual({ bound: true, release: null });
  });

  test("the guard or the condition's source switched off: a stored condition is simply lifted", () => {
    expect(guardState({ ...on, enabled: false }, { source: "promotion", credit: 80_000, turnover: 5_000 })).toEqual({ bound: false, release: "off" });
    expect(guardState({ ...on, sources: { ...on.sources, cashback: false } }, { source: "cashback", credit: 80_000, turnover: 0 })).toEqual({ bound: false, release: "off" });
    expect(guardState(on, { source: "something-old", credit: 80_000, turnover: 0 })).toEqual({ bound: false, release: "off" });
  });

  test("the games' credit is read only when the main balance alone is under the line", () => {
    expect(needsGames(on, { source: "promotion", main: 500, turnover: 5_000 })).toBe(true);
    expect(needsGames(on, { source: "promotion", main: 5_000, turnover: 5_000 })).toBe(false);
    expect(needsGames(on, { source: null, main: 0, turnover: 0 })).toBe(false);
    expect(needsGames({ ...on, enabled: false }, { source: "promotion", main: 0, turnover: 0 })).toBe(false);
  });
});
