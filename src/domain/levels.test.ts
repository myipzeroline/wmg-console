import { describe, expect, test } from "vitest";
import { DEFAULT_ACTIVITIES, levelFor, levelsProblem, memberLevelOf, type LevelSettings } from "./activities";
import { activityProblem, readActivity } from "./activity-input";

const levels = DEFAULT_ACTIVITIES.levels;
const tiers = levels.tiers;

describe("VIP levels", () => {
  test("start on, with the five tiers the member site has always shown", () => {
    expect(levels.enabled).toBe(true);
    expect(tiers.map((t) => t.name)).toEqual(["Bronze", "Silver", "Gold", "Platinum", "Diamond"]);
    expect(tiers.map((t) => t.minBets / 100)).toEqual([0, 20_000, 100_000, 500_000, 2_000_000]);
    expect(tiers.map((t) => t.cashbackBp / 100)).toEqual([5, 6, 7, 8, 10]);
    expect(tiers.map((t) => t.bonus / 100)).toEqual([0, 88, 288, 888, 2_888]);
    expect(levelsProblem(levels)).toBeNull();
  });

  test("lifetime wagers reach the last tier whose minimum they meet", () => {
    expect(levelFor(tiers, 0)).toBe(0);
    expect(levelFor(tiers, 19_999_99)).toBe(0);
    expect(levelFor(tiers, 20_000_00)).toBe(1);
    expect(levelFor(tiers, 499_999_99)).toBe(2);
    expect(levelFor(tiers, 9_000_000_00)).toBe(4);
  });

  test("a level already reached is kept when thresholds go up, and never points past the last tier", () => {
    expect(memberLevelOf(tiers, 0, 2)).toBe(2);
    expect(memberLevelOf(tiers, 600_000_00, 1)).toBe(3);
    expect(memberLevelOf(tiers.slice(0, 2), 0, 4)).toBe(1);
  });

  test("settings: the first level starts at $0 and each level asks for more than the one before", () => {
    const at = (patch: Partial<LevelSettings>): LevelSettings => ({ ...levels, ...patch });
    expect(levelsProblem(at({ tiers: [] }))).toBe("tiers");
    expect(levelsProblem(at({ tiers: Array.from({ length: 9 }, (_, i) => ({ ...tiers[0], name: `L${i}`, minBets: i * 100 })) }))).toBe("tiers");
    expect(levelsProblem(at({ tiers: [{ ...tiers[0], name: " " }] }))).toBe("names");
    expect(levelsProblem(at({ tiers: [{ ...tiers[0], minBets: 100 }] }))).toBe("order");
    expect(levelsProblem(at({ tiers: [tiers[0], { ...tiers[1], minBets: 0 }] }))).toBe("order");
    expect(levelsProblem(at({ tiers: [{ ...tiers[0], cashbackBp: 5_001 }] }))).toBe("cashback");
    expect(levelsProblem(at({ tiers: [{ ...tiers[0], withdrawDaily: 10_05 }] }))).toBe("withdraw");
    expect(levelsProblem(at({ tiers: [{ ...tiers[0], bonus: 88_55 }] }))).toBe("bonus");
    expect(levelsProblem(at({ turnoverX: 51 }))).toBe("turnover");
  });

  test("the page's input keeps only known fields, trims names, and reports too many tiers", () => {
    const read = readActivity("levels", {
      enabled: 1,
      turnoverX: "2",
      tiers: [{ name: "  Gold  ", minBets: "0", cashbackBp: 700, withdrawDaily: 0, bonus: 0, extra: "x" }],
    });
    expect(read).toEqual({ kind: "levels", value: { enabled: true, turnoverX: 2, tiers: [{ name: "Gold", minBets: 0, cashbackBp: 700, withdrawDaily: 0, bonus: 0 }] } });
    const many = readActivity("levels", { ...levels, tiers: Array.from({ length: 12 }, (_, i) => ({ ...tiers[0], name: `L${i}`, minBets: i * 100 })) });
    expect(many && activityProblem(many)).toBe("tiers");
  });
});
