import { describe, expect, test } from "vitest";
import { niceTicks } from "./charts";

/* A chart's value axis: every figure it draws is whole (stored units, counts), so are its ticks. */
describe("a chart's axis ticks", () => {
  test("small whole counts get whole, distinct ticks: a day with one check-in drew 0, 0, 1, 1, 1", () => {
    expect(niceTicks(0, 1)).toEqual([0, 1]);
    expect(niceTicks(0, 2)).toEqual([0, 1, 2]);
    expect(niceTicks(0, 3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(-1, 0)).toEqual([-1, 0]);
  });

  test("evenly spaced: ten is 0, 5, 10, never 0, 3, 5, 8, 10", () => {
    expect(niceTicks(0, 10)).toEqual([0, 5, 10]);
  });

  test("larger ranges keep their round steps", () => {
    expect(niceTicks(0, 100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(0, 100_000)).toEqual([0, 25_000, 50_000, 75_000, 100_000]);
    expect(niceTicks(-50, 100)).toEqual([-50, 0, 50, 100]);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
  });

  test("no range gives the same tick twice (each is a key on the page)", () => {
    for (let max = 1; max <= 500; max++) {
      const ticks = niceTicks(0, max);
      expect(new Set(ticks).size, `0..${max}: ${ticks.join(", ")}`).toBe(ticks.length);
    }
  });
});
