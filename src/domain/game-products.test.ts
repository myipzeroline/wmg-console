import { describe, expect, test } from "vitest";
import { ambUsername, categoryOf, categoryOfType, defaultCategory, defaultSort, isProductId, productName, searchKey, userIdOf, closesOnFailure } from "./game-products";

test("products fall into the lobby's tabs", () => {
  expect(defaultCategory("PGSOFT")).toBe("slot");
  expect(defaultCategory("SAGAME")).toBe("casino");
  expect(defaultCategory("SBO")).toBe("sport");
  expect(defaultCategory("KINGMAKER")).toBe("card");
  expect(defaultCategory("AMBPOKER")).toBe("poker");
  expect(defaultCategory("KENO")).toBe("lotto");
  // A product the list does not know yet goes by its games' type, else slots.
  expect(defaultCategory("NEWVENDOR", "SLOT")).toBe("slot");
  expect(defaultCategory("NEWVENDOR", "LIVECASINO")).toBe("casino");
  expect(defaultCategory("NEWVENDOR", "FISHING")).toBe("fishing");
  expect(defaultCategory("NEWVENDOR")).toBe("slot");
  // Some known names still go by their games' type.
  expect(defaultCategory("MINILUCK", "TABLE")).toBe("card");
  expect(defaultCategory("MINILUCK")).toBe("slot");
  // The list wins over a type for the products it is sure of.
  expect(defaultCategory("PGSOFT", "FISHING")).toBe("slot");
});

test("game types name a tab or nothing", () => {
  expect(categoryOfType("EGAMES")).toBe("slot");
  expect(categoryOfType("Live")).toBe("casino");
  expect(categoryOfType("SPORTBOOK")).toBe("sport");
  expect(categoryOfType("POKER")).toBe("poker");
  expect(categoryOfType("LOTTO")).toBe("lotto");
  expect(categoryOfType("CARD")).toBe("card");
  expect(categoryOfType("ARCADE")).toBeNull();
  expect(categoryOfType(null)).toBeNull();
});

test("staff's tab wins, then the one stored at sync", () => {
  expect(categoryOf({ productId: "PGSOFT", grp: "slot", category: "fishing" })).toBe("fishing");
  expect(categoryOf({ productId: "PGSOFT", grp: "card", category: null })).toBe("card");
  expect(categoryOf({ productId: "PGSOFT", grp: "other", category: "nonsense" })).toBe("slot");
});

test("names, order, ids and search keys", () => {
  expect(productName("PRAGMATIC_LIVECASINO")).toBe("Pragmatic Play LiveCasino");
  expect(productName("NEWVENDOR")).toBe("NEWVENDOR");
  expect(defaultSort("PGSOFT")).toBeLessThan(defaultSort("SAGAME"));
  expect(defaultSort("NEWVENDOR")).toBe(1000);
  expect([isProductId("PG_SOFT1"), isProductId("bad id"), isProductId(""), isProductId(5)]).toEqual([true, false, false, false]);
  expect(searchKey("Sugar Rush X™")).toBe("sugarrushx");
  expect(searchKey("ไก่ชน 2!")).toBe("ไก่ชน2");
});

test("a member's game username maps back to exactly that member", () => {
  expect(ambUsername("gz", 123)).toBe("gz000123");
  expect(ambUsername("gz", 1234567)).toBe("gz1234567");
  expect(userIdOf("gz", "gz000123")).toBe(123);
  expect(userIdOf("gz", "GZ000123")).toBe(123);
  expect(userIdOf("gz", "gz1234567")).toBe(1234567);
  expect(userIdOf("gz", "cp000123")).toBeNull();
  expect(userIdOf("gz", "gz0000123")).toBeNull();
  expect(userIdOf("gz", "gz000000")).toBeNull();
  expect(userIdOf("gz", "gz12a")).toBeNull();
  expect(userIdOf("gz", 42)).toBeNull();
});

describe("closing a provider whose games can't be read", () => {
  test("only when AMB answered with an error, and while most providers synced", () => {
    expect(closesOnFailure("answer", 26, 128)).toBe(true);
    expect(closesOnFailure("unreachable", 1, 128)).toBe(false);
    expect(closesOnFailure("refused", 1, 128)).toBe(false);
    expect(closesOnFailure(null, 1, 128)).toBe(false);
    expect(closesOnFailure("answer", 64, 128)).toBe(false);
  });
});
