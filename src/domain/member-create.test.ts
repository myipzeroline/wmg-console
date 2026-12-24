import { describe, expect, test } from "vitest";
import { cleanNewMember, passwordFrom, PASSWORD_ALPHABET, referrerSearch, welcomeMessage, WELCOME_LANGS, wouldLoop } from "./member-create";

const base = { phone: "012 345 678", password: "abcd1234" };

describe("a member signed up by staff", () => {
  test("phone and password are enough; the phone is kept as members' phones are", () => {
    expect(cleanNewMember(base)).toEqual({
      ok: true,
      value: { phone: "012345678", password: "abcd1234", name: "", bank: null, referrerId: null, sourceId: null, note: null, ownPassword: false },
    });
    expect(cleanNewMember({ ...base, phone: "+855 97 123 4567" })).toMatchObject({ ok: true, value: { phone: "0971234567" } });
  });

  test("the phone must be a Cambodian mobile and the password 4 to 64 characters, as on the member site", () => {
    expect(cleanNewMember({ ...base, phone: "023 123 456" })).toEqual({ ok: false, error: "phone" });
    expect(cleanNewMember({ ...base, password: "abc" })).toEqual({ ok: false, error: "password" });
    expect(cleanNewMember({ ...base, password: "x".repeat(65) })).toEqual({ ok: false, error: "password" });
  });

  test("a bank account is all three parts or none", () => {
    expect(cleanNewMember({ ...base, bankCode: "aba", bankAccount: "000 123 456", bankName: "SOK DARA" })).toMatchObject({
      ok: true,
      value: { bank: { code: "aba", account: "000123456", name: "SOK DARA" } },
    });
    expect(cleanNewMember({ ...base, bankCode: "aba" })).toEqual({ ok: false, error: "bankPartial" });
    expect(cleanNewMember({ ...base, bankCode: "kbank", bankAccount: "000123456", bankName: "SOK DARA" })).toEqual({ ok: false, error: "bank" });
    expect(cleanNewMember({ ...base, bankCode: "aba", bankAccount: "1234", bankName: "SOK DARA" })).toEqual({ ok: false, error: "account" });
    expect(cleanNewMember({ ...base, bankCode: "aba", bankAccount: "000123456", bankName: "S" })).toEqual({ ok: false, error: "accountName" });
  });

  test("a name, a referrer, a source, a note and the member's own password are optional", () => {
    expect(cleanNewMember({ ...base, name: "  Sok Dara  ", referrerId: 12, sourceId: 3, note: " walked in ", ownPassword: true })).toMatchObject({
      ok: true,
      value: { name: "Sok Dara", referrerId: 12, sourceId: 3, note: "walked in", ownPassword: true },
    });
    expect(cleanNewMember({ ...base, name: "S" })).toEqual({ ok: false, error: "name" });
    expect(cleanNewMember({ ...base, referrerId: 0 })).toEqual({ ok: false, error: "referrer" });
    expect(cleanNewMember({ ...base, sourceId: -1 })).toEqual({ ok: false, error: "source" });
    expect(cleanNewMember({ ...base, note: "x".repeat(256) })).toEqual({ ok: false, error: "note" });
  });
});

describe("a password made for the member", () => {
  test("eight characters a customer can read out without mixing up 0/O or 1/l", () => {
    const p = passwordFrom(new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253]));
    expect(p).toHaveLength(8);
    for (const ch of p) expect(PASSWORD_ALPHABET).toContain(ch);
    expect(PASSWORD_ALPHABET).not.toMatch(/[0O1lI]/);
  });
});

describe("finding the referrer a customer names", () => {
  test("a phone number by its digits, however it is written, +855 included", () => {
    expect(referrerSearch("012 345 678", "wmg")).toMatchObject({ phone: "012345678" });
    expect(referrerSearch("+855 12 345 678", "wmg")).toMatchObject({ phone: "012345678" });
    expect(referrerSearch("345678", "wmg")).toMatchObject({ phoneDigits: "345678" });
  });

  test("a member number, a game username, an invite code, or part of a name", () => {
    expect(referrerSearch("#42", "wmg")).toMatchObject({ id: 42 });
    expect(referrerSearch("wmg000042", "wmg")).toMatchObject({ id: 42 });
    expect(referrerSearch("k7m2pq", "wmg")).toMatchObject({ code: "K7M2PQ", name: "k7m2pq" });
    expect(referrerSearch("  Sok  ", "wmg")).toMatchObject({ name: "Sok" });
    expect(referrerSearch(" ", "wmg")).toBeNull();
  });
});

describe("a referrer that would make a loop", () => {
  test("the member themself, or one of the member's own referees, can't be their referrer", () => {
    expect(wouldLoop(7, { id: 7, upline1Id: null, upline2Id: null })).toBe(true);
    expect(wouldLoop(7, { id: 9, upline1Id: 7, upline2Id: null })).toBe(true);
    expect(wouldLoop(7, { id: 9, upline1Id: 8, upline2Id: 7 })).toBe(true);
    expect(wouldLoop(7, { id: 9, upline1Id: 8, upline2Id: 3 })).toBe(false);
  });
});

describe("the message staff send the customer", () => {
  test("the site, the phone to sign in with and the password, in the customer's language", () => {
    expect(welcomeMessage("en", { brand: "WinMega", site: "https://wmg8.net", phone: "012345678", password: "k7m2pq4x", ownPassword: true })).toBe(
      "Welcome to WinMega!\nSite: https://wmg8.net\nPhone: 012345678\nPassword: k7m2pq4x\nWhen you first sign in, set a password of your own.",
    );
    for (const lang of WELCOME_LANGS) {
      const text = welcomeMessage(lang, { brand: "WinMega", site: null, phone: "012345678", password: "abcd", ownPassword: false });
      expect(text, lang).toContain("012345678");
      expect(text, lang).toContain("abcd");
      expect(text, lang).toContain("WinMega");
      expect(text.split("\n"), lang).toHaveLength(4);
    }
  });
});
