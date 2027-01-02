import { describe, expect, test } from "vitest";
import { TRANSFER_PRODUCTS } from "@/server/transfer-api";
import { cleanLink, DEFAULT_TRANSFER_GAMES, parseMoveBaht, readTransferGames, TRANSFER_GAME_IDS, wholeBaht, withdrawHold } from "./transfer-games";

test("the screens' product list is the API's, in the same order", () => {
  expect([...TRANSFER_GAME_IDS]).toEqual([...TRANSFER_PRODUCTS]);
});

test("download links: http(s) addresses only, a bare host gets https", () => {
  expect(cleanLink("m.thai918kiss.com")).toBe("https://m.thai918kiss.com/");
  expect(cleanLink(" https://download.pussy888.com/ ")).toBe("https://download.pussy888.com/");
  expect(cleanLink("javascript:alert(1)")).toBe("");
  expect(cleanLink("ftp://x.test")).toBe("");
  expect(cleanLink("localhost")).toBe("");
  expect(cleanLink("")).toBe("");
});

test("each game is played on the web from any phone by default: Pussy888 at pussy888.mobi, 918Kiss at 918h5game.com", () => {
  expect(readTransferGames(undefined).pussy888.web).toBe("https://pussy888.mobi/");
  expect(readTransferGames(undefined).kiss918.web).toBe("https://918h5game.com/");
  // A setting saved before the web link existed keeps its own links and gets the default web one.
  expect(readTransferGames({ kiss918: { shown: true, android: "https://a.test/x", ios: "https://a.test/x", lowCredit: 500_00 } }).kiss918.web).toBe("https://918h5game.com/");
  expect(readTransferGames({ kiss918: { web: "918h5game.com" } }).kiss918.web).toBe("https://918h5game.com/");
  expect(readTransferGames({ kiss918: { web: "javascript:x" } }).kiss918.web).toBe("");
  expect(readTransferGames({ kiss918: { web: "" } }).kiss918.web).toBe("");
});

test("the stored setting is read product by product; anything missing is the default, an emptied link stays empty", () => {
  expect(readTransferGames(undefined)).toEqual(DEFAULT_TRANSFER_GAMES);
  expect(readTransferGames({ kiss918: { shown: false, android: "https://a.test/x", ios: "", web: "", lowCredit: 500_00 } })).toEqual({
    pussy888: DEFAULT_TRANSFER_GAMES.pussy888,
    kiss918: { shown: false, android: "https://a.test/x", ios: "", web: "", lowCredit: 500_00 },
  });
  expect(readTransferGames({ pussy888: { android: "javascript:x" } }).pussy888.android).toBe("");
  // A switch that is not a true/false (an older setting, a bad save) leaves the game shown.
  expect(readTransferGames({ pussy888: { shown: "no" }, kiss918: null }).pussy888.shown).toBe(true);
  expect(readTransferGames({ kiss918: null }).kiss918).toEqual(DEFAULT_TRANSFER_GAMES.kiss918);
  // The low-credit line: whole satang from 0 (no alerts) to the ceiling; anything else is the default.
  expect(readTransferGames({ pussy888: { lowCredit: 0 } }).pussy888.lowCredit).toBe(0);
  for (const bad of [-1, 1.5, "100", 10_000_000_01]) expect(readTransferGames({ pussy888: { lowCredit: bad } }).pussy888.lowCredit).toBe(10_000_00);
});

test("amounts move in whole baht from ฿10 (one credit at 10 baht a credit)", () => {
  expect(parseMoveBaht("500")).toBe(500_00);
  expect(parseMoveBaht("1,000")).toBe(1_000_00);
  expect(parseMoveBaht(10)).toBe(10_00);
  expect(parseMoveBaht("9")).toBeNull();
  expect(parseMoveBaht("10.5")).toBeNull();
  expect(parseMoveBaht("-50")).toBeNull();
  expect(parseMoveBaht("abc")).toBeNull();
  expect(parseMoveBaht("1000001")).toBeNull();
  expect(wholeBaht(123_45)).toBe(123);
});

describe("what holds a withdrawal of everything back: the members' credit in Pussy888 and 918Kiss", () => {
  test("nothing in the games, or no account the game still has: nothing holds it back", () => {
    expect(withdrawHold([], 0)).toBeNull();
    expect(withdrawHold([{ product: "pussy888", state: "empty" }, { product: "kiss918", state: "gone" }], 0)).toBeNull();
    expect(withdrawHold([{ product: "kiss918", state: "credit", credit: 0 }], 0)).toBeNull();
  });

  test("a move in or out not finished comes first, whatever the games say", () => {
    expect(withdrawHold([{ product: "kiss918", state: "credit", credit: 15_000 }], 1)).toEqual({ why: "moving" });
  });

  test("credit held is named with its sum, before a game that did not answer, so the member knows what to move", () => {
    expect(
      withdrawHold(
        [
          { product: "pussy888", state: "credit", credit: 15_000 },
          { product: "kiss918", state: "silent" },
        ],
        0,
      ),
    ).toEqual({ why: "credit", products: ["pussy888"], credit: 15_000 });
    expect(
      withdrawHold(
        [
          { product: "pussy888", state: "credit", credit: 1_000 },
          { product: "kiss918", state: "credit", credit: 2_000 },
        ],
        0,
      ),
    ).toEqual({ why: "credit", products: ["pussy888", "kiss918"], credit: 3_000 });
  });

  test("a game that did not answer, with nothing held elsewhere: not now", () => {
    expect(withdrawHold([{ product: "pussy888", state: "empty" }, { product: "kiss918", state: "silent" }], 0)).toEqual({ why: "silent", product: "kiss918" });
  });
});
