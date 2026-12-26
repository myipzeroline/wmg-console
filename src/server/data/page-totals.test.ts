import { expect, test, vi } from "vitest";
import { pageTotals } from "./page-totals";

/*
 * A paged list's totals: the first page always counts them afresh; a later page of the same filter reuses them
 * for up to a minute, so turning pages doesn't count the whole filter again.
 */
const at = 1_000_000;

test("the first page always counts afresh", async () => {
  const load = vi.fn(async () => 1);
  await pageTotals("a", 1, load, at);
  await pageTotals("a", 1, load, at + 1);
  expect(load).toHaveBeenCalledTimes(2);
});

test("a later page of the same filter reuses what its first page counted, within a minute", async () => {
  const load = vi.fn().mockResolvedValueOnce("page one's").mockResolvedValueOnce("again");
  await pageTotals("b", 1, load, at);
  expect(await pageTotals("b", 2, load, at + 59_000)).toBe("page one's");
  expect(load).toHaveBeenCalledTimes(1);
});

test("a minute later, or with nothing counted yet, a later page counts afresh", async () => {
  const load = vi.fn().mockResolvedValueOnce("first").mockResolvedValueOnce("fresh").mockResolvedValueOnce("own");
  await pageTotals("c", 1, load, at);
  expect(await pageTotals("c", 2, load, at + 60_000)).toBe("fresh");
  expect(await pageTotals("never-seen", 3, load, at)).toBe("own");
});

test("another filter counts on its own", async () => {
  const load = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
  await pageTotals("d", 1, load, at);
  expect(await pageTotals("e", 2, load, at + 1)).toBe(2);
});

test("only the most recent 500 filters are kept", async () => {
  const load = vi.fn(async () => 0);
  for (let i = 0; i < 501; i++) await pageTotals(`f${i}`, 1, load, at);
  load.mockClear();
  await pageTotals("f0", 2, load, at + 1);
  await pageTotals("f500", 2, load, at + 1);
  expect(load).toHaveBeenCalledTimes(1);
});
