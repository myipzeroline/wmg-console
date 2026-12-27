import { afterEach, describe, expect, test, vi } from "vitest";
import { bonusBlocked, CAP_X_MAX, capCut, DEFAULT_GUARD, depositBlocked, depositOverMost, GUARD_THRESHOLD_MAX, GAME_READ_MS, gamesCreditOf, gamesWanted, guardState, isCapX, isGuardLine, needsGames, readGuard, sourceOn, withdrawCap, withinTime } from "./credit-guard";

const on = { ...DEFAULT_GUARD, enabled: true, threshold: 1_000 };

describe("the credit guard's settings", () => {
  test("off until staff switch it on; the line defaults to $1 (1,000 units at 10 credits a dollar); only the line frees", () => {
    expect(DEFAULT_GUARD.enabled).toBe(false);
    expect(DEFAULT_GUARD.threshold).toBe(1_000);
    expect(DEFAULT_GUARD.sources).toEqual({ promotion: true, cashback: true, affiliate: true, activity: true });
    expect(DEFAULT_GUARD.turnoverFrees).toBe(false);
  });

  test("read whatever is stored, falling back field by field", () => {
    expect(readGuard({ enabled: true, threshold: 5_000, sources: { cashback: false }, turnoverFrees: true })).toEqual({
      enabled: true,
      threshold: 5_000,
      sources: { promotion: true, cashback: false, affiliate: true, activity: true },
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
    // Claimed cashback and referral earnings have no turnover of their own: only the line frees the member of them.
    expect(guardState(frees, { source: "cashback", credit: 80_000, turnover: 0 })).toEqual({ bound: true, release: null });
    expect(guardState(frees, { source: "affiliate", credit: 80_000, turnover: 0 })).toEqual({ bound: true, release: null });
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

describe("a withdrawal cap keeps its condition", () => {
  const frees = { ...on, turnoverFrees: true };

  test("turnover done does not free a member whose condition carries a cap: the cap would end before the withdrawal", () => {
    expect(guardState(frees, { source: "promotion", credit: 80_000, turnover: 0, capped: true })).toEqual({ bound: true, release: null });
    expect(guardState(frees, { source: "promotion", credit: 80_000, turnover: 0, capped: false })).toEqual({ bound: false, release: "turnover" });
  });

  test("a capped condition still ends under the line, and when its source is switched off", () => {
    expect(guardState(frees, { source: "promotion", credit: 999, turnover: 0, capped: true })).toEqual({ bound: false, release: "bust" });
    expect(guardState({ ...frees, enabled: false }, { source: "promotion", credit: 80_000, turnover: 0, capped: true })).toEqual({ bound: false, release: "off" });
  });

  test("the games are read for a capped condition whose turnover is done when the main balance alone is under the line", () => {
    expect(needsGames(frees, { source: "promotion", main: 500, turnover: 0, capped: true })).toBe(true);
    expect(needsGames(frees, { source: "promotion", main: 500, turnover: 0 })).toBe(false);
  });
});

describe("no bonus at or above the line", () => {
  const line = { ...on, threshold: 300 };

  test("credit under the line may take a bonus; at the line, above it, or unknown (a game silent) may not", () => {
    expect(bonusBlocked(line, "promotion", 299)).toBe(false);
    expect(bonusBlocked(line, "promotion", 300)).toBe(true);
    expect(bonusBlocked(line, "cashback", 80_000)).toBe(true);
    expect(bonusBlocked(line, "affiliate", null)).toBe(true);
  });

  test("only while the guard and that kind of credit are switched on", () => {
    expect(bonusBlocked({ ...line, enabled: false }, "promotion", 80_000)).toBe(false);
    expect(bonusBlocked({ ...line, sources: { ...line.sources, affiliate: false } }, "affiliate", 80_000)).toBe(false);
  });
});

describe("no new deposit while a bonus's turnover is owed", () => {
  test("bound with turnover owed: refused; bound with the turnover done: a deposit waits as held credit instead", () => {
    expect(depositBlocked(on, { source: "promotion", credit: 50_000, turnover: 1 })).toBe(true);
    expect(depositBlocked(on, { source: "activity", credit: 50_000, turnover: 500 })).toBe(true);
    expect(depositBlocked(on, { source: "cashback", credit: 50_000, turnover: 0 })).toBe(false);
  });

  test("credit under the line frees the member (busted), so they may deposit; nor does it hold with the guard off or no condition", () => {
    expect(depositBlocked(on, { source: "promotion", credit: 999, turnover: 5_000 })).toBe(false);
    expect(depositBlocked({ ...on, enabled: false }, { source: "promotion", credit: 50_000, turnover: 5_000 })).toBe(false);
    expect(depositBlocked(on, { source: null, credit: 50_000, turnover: 5_000 })).toBe(false);
  });
});

describe("the withdrawal cap's figures", () => {
  test("the cap is the base times the multiple; none for 0 times or nothing to base it on", () => {
    expect(withdrawCap(10_000, 5)).toBe(50_000);
    expect(withdrawCap(10_000, 0)).toBeNull();
    expect(withdrawCap(0, 5)).toBeNull();
  });

  test("a whole multiple from 0 to the most allowed", () => {
    expect(CAP_X_MAX).toBe(1000);
    for (const ok of [0, 1, 1000]) expect(isCapX(ok)).toBe(true);
    for (const no of [1001, -1, 1.5, "5", null, Number.NaN]) expect(isCapX(no)).toBe(false);
  });

  test("what is above the room left is cut: the cap less what was withdrawn under the condition", () => {
    expect(capCut(80_000, 50_000, 0)).toEqual({ room: 50_000, cut: 30_000 });
    expect(capCut(20_000, 50_000, 40_000)).toEqual({ room: 10_000, cut: 10_000 });
    expect(capCut(30_000, 50_000, 0)).toEqual({ room: 50_000, cut: 0 });
    expect(capCut(30_000, 50_000, 60_000)).toEqual({ room: 0, cut: 30_000 });
  });
});

describe("when the games' credit is read", () => {
  test("for a bonus of a kind switched on, whenever the main balance alone is under the line, condition or not", () => {
    expect(gamesWanted(on, { source: null, main: 500, turnover: 0 }, "promotion")).toBe(true);
    expect(gamesWanted(on, { source: null, main: 5_000, turnover: 0 }, "promotion")).toBe(false);
    expect(gamesWanted({ ...on, sources: { ...on.sources, cashback: false } }, { source: null, main: 500, turnover: 0 }, "cashback")).toBe(false);
    expect(gamesWanted({ ...on, enabled: false }, { source: null, main: 0, turnover: 0 }, "promotion")).toBe(false);
    // A bonus judged without a deposit already in the balance (a promotion given late): the games are read when the
    // balance less that deposit is under the line, 918Kiss's credit counted.
    expect(gamesWanted(on, { source: null, main: 2_100, turnover: 0 }, "promotion")).toBe(false);
    expect(gamesWanted(on, { source: null, main: 2_100, turnover: 0 }, "promotion", 2_000)).toBe(true);
    expect(gamesWanted(on, { source: null, main: 5_000, turnover: 0 }, "promotion", 2_000)).toBe(false);
  });

  test("without a bonus, only as the condition needs it", () => {
    expect(gamesWanted(on, { source: null, main: 500, turnover: 0 })).toBe(false);
    expect(gamesWanted(on, { source: "promotion", main: 500, turnover: 5_000 })).toBe(true);
  });
});

describe("the member's own money under a cap", () => {
  test("own money refunded under the condition, from a withdrawal made before it began, is room on top of the cap", () => {
    // Cap 500: a withdrawal of 1,000 from before the condition was turned down and refunded into the balance.
    expect(capCut(1_500_00, 500_00, 0, 1_000_00)).toEqual({ room: 1_500_00, cut: 0 });
    expect(capCut(2_000_00, 500_00, 0, 1_000_00)).toEqual({ room: 1_500_00, cut: 500_00 });
    expect(capCut(2_000_00, 500_00, 200_00, 1_000_00)).toEqual({ room: 1_300_00, cut: 700_00 });
  });
});

describe("the games' credit as the guard counts it", () => {
  test("what each game answered, with money on its way to them; an account the game no longer has holds none", () => {
    expect(gamesCreditOf([{ state: "credit", credit: 500 }, { state: "gone" }], 200)).toBe(700);
    expect(gamesCreditOf([], 0)).toBe(0);
  });

  test("a game that did not answer leaves it unknown, never guessed", () => {
    expect(gamesCreditOf([{ state: "credit", credit: 500 }, { state: "silent" }], 0)).toBeNull();
  });
});

describe("reading the games' credit takes so long at most", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("an answer in time is the answer", async () => {
    await expect(withinTime(Promise.resolve(700), GAME_READ_MS, null)).resolves.toBe(700);
  });

  test("a game slower than that leaves it unknown, so no deposit waits half a minute on it", async () => {
    vi.useFakeTimers();
    const slow = withinTime(new Promise<number>(() => {}), GAME_READ_MS, null);
    vi.advanceTimersByTime(GAME_READ_MS);
    await expect(slow).resolves.toBeNull();
    expect(GAME_READ_MS).toBe(8_000);
  });
});

describe("a deposit too much for a promotion's fixed withdrawal most", () => {
  // A cap below the deposit would cut the member's own money at withdrawal: such a deposit doesn't take the promotion.
  test("above the most it is refused; at it or under, taken; with no most, never refused", () => {
    expect(depositOverMost(300_00, 300_00)).toBe(false);
    expect(depositOverMost(20_00, 300_00)).toBe(false);
    expect(depositOverMost(300_10, 300_00)).toBe(true);
    expect(depositOverMost(5_000_00, 0)).toBe(false);
  });
});

describe("the line the guard's settings may set", () => {
  // At least one withdrawal step ($0.10, one credit): a member who withdraws everything keeps less, so is always freed.
  test("whole units from one withdrawal step up to the most", () => {
    expect(isGuardLine(3_00, 1_00)).toBe(true);
    expect(isGuardLine(1_00, 1_00)).toBe(true);
    expect(isGuardLine(99, 1_00)).toBe(false);
    expect(isGuardLine(0, 1_00)).toBe(false);
    expect(isGuardLine(1.5, 1)).toBe(false);
    expect(isGuardLine(GUARD_THRESHOLD_MAX + 1, 1_00)).toBe(false);
  });
});
