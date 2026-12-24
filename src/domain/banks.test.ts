import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BANKS, DEFAULT_BANK_LIST, bankByCode, bankList, memberBanks, moveInBankList, setBankOn } from "./banks";

const CAMBODIA = [
  "aba",
  "acleda",
  "wing",
  "canadia",
  "prasac",
  "sathapana",
  "hattha",
  "cpbank",
  "ppcb",
  "chipmong",
  "woori",
  "ftb",
  "vattanac",
  "phillip",
  "maybank",
  "cimb",
  "shinhan",
  "jtrust",
  "rhb",
  "bred",
];

describe("bank list", () => {
  test("knows Cambodia's 20 banks, each with its logo, every one on by default", () => {
    expect(BANKS.map((b) => b.code)).toEqual(CAMBODIA);
    expect(memberBanks(DEFAULT_BANK_LIST)).toEqual(CAMBODIA);
    for (const { code } of BANKS) expect(existsSync(join(process.cwd(), "public/static/banks", `${code}.webp`)), code).toBe(true);
  });

  test("a Thai bank saved before is no bank any more", () => {
    expect(bankByCode("kbank")).toBeUndefined();
    expect(memberBanks({ on: ["kbank", "scb"], order: ["kbank"] })).toEqual([]);
    expect(setBankOn(DEFAULT_BANK_LIST, "kbank", true)).toBeNull();
  });

  test("follows the stored order; banks it does not mention follow in list order", () => {
    const list = bankList({ on: ["acleda", "aba"], order: ["acleda", "wing"] });
    expect(list.slice(0, 3).map((b) => b.code)).toEqual(["acleda", "wing", "aba"]);
    expect(list.find((b) => b.code === "wing")?.on).toBe(false);
    expect(list.find((b) => b.code === "acleda")?.on).toBe(true);
    expect(list).toHaveLength(BANKS.length);
    expect(memberBanks({ on: ["aba", "acleda"], order: ["acleda"] })).toEqual(["acleda", "aba"]);
  });

  test("ignores unknown and repeated codes in a stored setting", () => {
    expect(
      bankList({ on: ["nope"], order: ["nope", "acleda", "acleda"] })
        .slice(0, 2)
        .map((b) => b.code),
    ).toEqual(["acleda", "aba"]);
    expect(memberBanks({ on: ["nope"], order: [] })).toEqual([]);
  });

  test("moves a bank one step and stops at the ends", () => {
    expect(moveInBankList(DEFAULT_BANK_LIST, "acleda", -1)?.slice(0, 2)).toEqual(["acleda", "aba"]);
    expect(moveInBankList(DEFAULT_BANK_LIST, "aba", 1)?.slice(0, 2)).toEqual(["acleda", "aba"]);
    expect(moveInBankList(DEFAULT_BANK_LIST, "aba", -1)).toEqual(BANKS.map((b) => b.code));
    expect(moveInBankList(DEFAULT_BANK_LIST, "bred", 1)?.at(-1)).toBe("bred");
    expect(moveInBankList(DEFAULT_BANK_LIST, "nope", 1)).toBeNull();
  });

  test("switches a bank on or off", () => {
    expect(setBankOn({ on: ["wing"], order: [] }, "aba", true)).toEqual(["aba", "wing"]);
    expect(setBankOn(DEFAULT_BANK_LIST, "aba", false)).toEqual(CAMBODIA.slice(1));
    expect(setBankOn(DEFAULT_BANK_LIST, "aba", true)).toEqual(CAMBODIA);
    expect(setBankOn(DEFAULT_BANK_LIST, "nope", true)).toBeNull();
  });
});
