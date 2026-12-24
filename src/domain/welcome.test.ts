import { describe, expect, test } from "vitest";
import { DEFAULT_ACTIVITIES, welcomeDone, welcomeEndsAt, welcomeOpen, welcomeProblem } from "./activities";
import { readActivity } from "./activity-input";

const DAY = 86_400_000;

describe("the welcome missions", () => {
  test("start off: 50 credits with a turnover of 3, after a first deposit of 100 credits, within 7 days of signing up", () => {
    expect(DEFAULT_ACTIVITIES.welcome).toEqual({ enabled: false, reward: 50_00, turnoverX: 3, minDeposit: 100_00, withinDays: 7 });
    expect(welcomeProblem(DEFAULT_ACTIVITIES.welcome)).toBeNull();
  });

  test("a reward is whole cents up to $1,000; days up to a year; a first deposit in whole cents", () => {
    const w = DEFAULT_ACTIVITIES.welcome;
    expect(welcomeProblem({ ...w, reward: 0 })).toBe("reward");
    expect(welcomeProblem({ ...w, reward: 10_000_10 })).toBe("reward");
    expect(welcomeProblem({ ...w, reward: 50_55 })).toBe("reward");
    expect(welcomeProblem({ ...w, turnoverX: 51 })).toBe("turnover");
    expect(welcomeProblem({ ...w, minDeposit: 100_55 })).toBe("deposit");
    expect(welcomeProblem({ ...w, withinDays: 366 })).toBe("days");
  });

  test("open while switched on and within the member's days; no limit with 0 days", () => {
    const on = { ...DEFAULT_ACTIVITIES.welcome, enabled: true };
    const signedUp = Date.UTC(2026, 11, 20);
    expect(welcomeEndsAt(on, signedUp)).toBe(signedUp + 7 * DAY);
    expect(welcomeOpen(on, signedUp, signedUp + 7 * DAY - 1)).toBe(true);
    expect(welcomeOpen(on, signedUp, signedUp + 7 * DAY)).toBe(false);
    expect(welcomeOpen({ ...on, withinDays: 0 }, signedUp, signedUp + 400 * DAY)).toBe(true);
    expect(welcomeOpen({ ...on, enabled: false }, signedUp, signedUp)).toBe(false);
  });

  test("done with all three steps, in any order", () => {
    expect(welcomeDone({ bank: true, deposit: true, game: true })).toBe(true);
    expect(welcomeDone({ bank: true, deposit: false, game: true })).toBe(false);
  });

  test("its settings are read from what the page sends, as numbers", () => {
    expect(readActivity("welcome", { enabled: 1, reward: "5000", turnoverX: "2", minDeposit: 20000, withinDays: "14", extra: true })).toEqual({
      kind: "welcome",
      value: { enabled: true, reward: 5000, turnoverX: 2, minDeposit: 20000, withinDays: 14 },
    });
  });
});
