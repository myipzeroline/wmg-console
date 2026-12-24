import { describe, expect, test } from "vitest";
import {
  accountByGroup,
  bangkokDayStart,
  bangkokMinute,
  clockText,
  DEFAULT_DEPOSIT_RULES,
  groupsMatter,
  isFull,
  memberGroup,
  NO_RULES,
  parseAccountRules,
  parseDepositRules,
  pickAccount,
  readAccountRules,
  readClock,
  readDepositRules,
  sameRules,
  shownAt,
  skipReason,
  storedAccountRules,
  type AccountRules,
  type DepositAccount,
  type DepositRules,
  type MemberFacts,
} from "./deposit-accounts";

const DAY = 24 * 60 * 60_000;
/** 2026-12-21 00:00 in Bangkok (2026-12-20 17:00 UTC). */
const MIDNIGHT = Date.UTC(2026, 11, 20, 17, 0);
/** The given Bangkok time on that day. */
const at = (h: number, m = 0) => MIDNIGHT + (h * 60 + m) * 60_000;
const rules: DepositRules = DEFAULT_DEPOSIT_RULES;
const account = (id: number, set: Partial<AccountRules> = {}, active = true): DepositAccount => ({ id, active, rules: { ...NO_RULES, ...set } });
const nothingUsed = () => 0;

describe("member groups", () => {
  const now = at(12);
  const settled: MemberFacts = { signedUpAt: now - 60 * DAY, credited: 3, creditedRecently: 1, level: 0 };

  test("new: signed up within the days set, or no deposit credited yet", () => {
    expect(memberGroup({ ...settled, signedUpAt: now - 6 * DAY }, rules, now)).toBe("new");
    expect(memberGroup({ ...settled, signedUpAt: now - 7 * DAY }, rules, now)).toBe("general");
    expect(memberGroup({ ...settled, credited: 0, creditedRecently: 0 }, rules, now)).toBe("new");
    // 0 days: only those who never had a deposit credited.
    expect(memberGroup({ ...settled, signedUpAt: now - 60_000 }, { ...rules, newDays: 0 }, now)).toBe("general");
  });

  test("checked in order, so a member is in one group only: new, VIP, regular, then general", () => {
    expect(memberGroup({ ...settled, level: 2 }, rules, now)).toBe("vip");
    expect(memberGroup({ ...settled, level: 4, creditedRecently: 20 }, rules, now)).toBe("vip");
    expect(memberGroup({ ...settled, creditedRecently: 5 }, rules, now)).toBe("regular");
    expect(memberGroup({ ...settled, creditedRecently: 4 }, rules, now)).toBe("general");
    // A big player in their first week is still new.
    expect(memberGroup({ ...settled, signedUpAt: now - DAY, level: 4, creditedRecently: 9 }, rules, now)).toBe("new");
  });

  test("with VIP levels switched off nobody is VIP", () => {
    expect(memberGroup({ ...settled, level: null, creditedRecently: 9 }, rules, now)).toBe("regular");
    expect(memberGroup({ ...settled, level: null }, rules, now)).toBe("general");
  });
});

describe("the group settings", () => {
  test("stored values are read field by field, falling back to the defaults", () => {
    expect(readDepositRules(undefined)).toEqual(DEFAULT_DEPOSIT_RULES);
    expect(readDepositRules({ capOn: false, newDays: 3, vipLevel: 1, regularCount: 10, regularDays: 14 })).toEqual({
      capOn: false,
      newDays: 3,
      vipLevel: 1,
      regularCount: 10,
      regularDays: 14,
    });
    expect(readDepositRules({ capOn: "yes", newDays: -1, vipLevel: 1.5, regularCount: 0, regularDays: 999 })).toEqual(DEFAULT_DEPOSIT_RULES);
  });

  test("staff's numbers are checked, the VIP level against the levels there are", () => {
    const ok = { capOn: true, newDays: "7", vipLevel: 2, regularCount: 5, regularDays: 30 };
    expect(parseDepositRules(ok, 5)).toEqual({ ok: true, value: { ...DEFAULT_DEPOSIT_RULES } });
    expect(parseDepositRules({ ...ok, newDays: 0 }, 5)).toMatchObject({ ok: true, value: { newDays: 0 } });
    expect(parseDepositRules({ ...ok, capOn: undefined }, 5)).toEqual({ ok: false, error: "capOn" });
    expect(parseDepositRules({ ...ok, newDays: 366 }, 5)).toEqual({ ok: false, error: "newDays" });
    expect(parseDepositRules({ ...ok, vipLevel: 5 }, 5)).toEqual({ ok: false, error: "vipLevel" });
    expect(parseDepositRules({ ...ok, vipLevel: 4 }, 5)).toMatchObject({ ok: true });
    expect(parseDepositRules({ ...ok, regularCount: 0 }, 5)).toEqual({ ok: false, error: "regularCount" });
    expect(parseDepositRules({ ...ok, regularDays: "2.5" }, 5)).toEqual({ ok: false, error: "regularDays" });
  });
});

describe("an account's rules", () => {
  test("staff's form: groups ticked (all of them is everyone), hours, and a cap in whole dollars (stored units at 10 credits a dollar)", () => {
    const all = ["new", "vip", "regular", "general"];
    expect(parseAccountRules({ groups: all, allDay: true, cap: "" })).toEqual({ ok: true, value: NO_RULES });
    expect(parseAccountRules({ groups: ["vip", "new"], allDay: false, from: "08:00", until: "22:30", cap: "100,000" })).toEqual({
      ok: true,
      value: { groups: ["new", "vip"], hours: { from: 480, until: 1350 }, dailyCap: 100_000_000 },
    });
    expect(parseAccountRules({ groups: all, allDay: false, from: "22:00", until: "6:00", cap: "500000" })).toMatchObject({
      ok: true,
      value: { hours: { from: 1320, until: 360 }, dailyCap: 500_000_000 },
    });
  });

  test("refused: no group, an empty or malformed window, a cap that is not whole dollars", () => {
    expect(parseAccountRules({ groups: [], allDay: true })).toEqual({ ok: false, error: "groups" });
    expect(parseAccountRules({ groups: ["vip"], allDay: false, from: "08:00", until: "08:00" })).toEqual({ ok: false, error: "hours" });
    expect(parseAccountRules({ groups: ["vip"], allDay: false, from: "24:00", until: "08:00" })).toEqual({ ok: false, error: "hours" });
    expect(parseAccountRules({ groups: ["vip"], allDay: false, from: "", until: "08:00" })).toEqual({ ok: false, error: "hours" });
    for (const cap of ["0", "1.5", "-5", "1,00", "100000001", "abc"])
      expect(parseAccountRules({ groups: ["vip"], allDay: true, cap })).toEqual({ ok: false, error: "cap" });
  });

  test("stored in four columns and read back; anything malformed or missing reads as not set", () => {
    const set: AccountRules = { groups: ["new", "general"], hours: { from: 1320, until: 360 }, dailyCap: 250_000_00 };
    const stored = storedAccountRules(set);
    expect(stored).toEqual({ show_groups: "new,general", show_from: 1320, show_until: 360, daily_cap: 250_000_00 });
    expect(readAccountRules(stored)).toEqual(set);
    // BIGINT may arrive as a string.
    expect(readAccountRules({ ...stored, daily_cap: "25000000" })).toEqual(set);
    expect(readAccountRules({})).toEqual(NO_RULES);
    expect(readAccountRules({ show_groups: "new,vip,regular,general", show_from: 600, show_until: 600, daily_cap: 0 })).toEqual(NO_RULES);
    expect(readAccountRules({ show_groups: "bogus", show_from: 1440, show_until: 10, daily_cap: -1 })).toEqual(NO_RULES);
  });

  test("the same rules whatever order the groups were ticked in", () => {
    expect(sameRules({ ...NO_RULES, groups: ["vip", "new"] }, { ...NO_RULES, groups: ["new", "vip"] })).toBe(true);
    expect(sameRules(NO_RULES, { ...NO_RULES, dailyCap: 1 })).toBe(false);
  });

  test("clock times", () => {
    expect(clockText(0)).toBe("00:00");
    expect(clockText(1350)).toBe("22:30");
    expect(readClock(" 7:05 ")).toBe(425);
    expect(readClock("7:5")).toBeNull();
  });
});

describe("Bangkok time", () => {
  test("minutes after midnight, and where the day starts", () => {
    expect(bangkokMinute(MIDNIGHT)).toBe(0);
    expect(bangkokMinute(at(23, 59))).toBe(1439);
    expect(bangkokDayStart(at(23, 59))).toBe(MIDNIGHT);
    expect(bangkokDayStart(at(24))).toBe(MIDNIGHT + DAY);
  });

  test("a window is from its start up to (not including) its end, across midnight when it ends earlier", () => {
    const day = { from: 480, until: 1320 };
    expect(shownAt(null, at(3))).toBe(true);
    expect(shownAt(day, at(7, 59))).toBe(false);
    expect(shownAt(day, at(8))).toBe(true);
    expect(shownAt(day, at(21, 59))).toBe(true);
    expect(shownAt(day, at(22))).toBe(false);
    const night = { from: 1320, until: 360 };
    expect(shownAt(night, at(23))).toBe(true);
    expect(shownAt(night, at(2))).toBe(true);
    expect(shownAt(night, at(6))).toBe(false);
    expect(shownAt(night, at(12))).toBe(false);
  });
});

describe("which account a member is given", () => {
  const now = at(12);

  test("the first account in staff's order that is in use, shown now, for the group and with room", () => {
    const list = [account(1, {}, false), account(2, { groups: ["vip"] }), account(3, { hours: { from: 1320, until: 360 } }), account(4), account(5)];
    expect(pickAccount(list, "new", now, rules, nothingUsed)?.id).toBe(4);
    expect(pickAccount(list, "vip", now, rules, nothingUsed)?.id).toBe(2);
    expect(pickAccount(list, "new", at(23), rules, nothingUsed)?.id).toBe(3);
  });

  test("an account whose deposits today reach its cap gives way to the next; the amount asked must fit", () => {
    const list = [account(1, { dailyCap: 100_000_00 }), account(2)];
    const used = (n: number) => (id: number) => (id === 1 ? n : 0);
    expect(pickAccount(list, "general", now, rules, used(99_000_00), 1_000_00)?.id).toBe(1);
    expect(pickAccount(list, "general", now, rules, used(99_000_00), 1_100_00)?.id).toBe(2);
    expect(pickAccount(list, "general", now, rules, used(100_000_00))?.id).toBe(2);
    // With the switch off, caps are not applied.
    expect(pickAccount(list, "general", now, { ...rules, capOn: false }, used(500_000_00), 1_000_00)?.id).toBe(1);
  });

  test("nothing left for a group: none, never another group's account", () => {
    const list = [account(1, { groups: ["vip"] }), account(2, { groups: ["new"], dailyCap: 50_000_00 })];
    expect(pickAccount(list, "general", now, rules, nothingUsed)).toBeNull();
    expect(pickAccount(list, "new", now, rules, () => 50_000_00)).toBeNull();
  });

  test("why an account is skipped, for staff", () => {
    const used = 10_000_00;
    expect(skipReason(account(1, {}, false), null, now, rules, 0)).toBe("off");
    expect(skipReason(account(1, { groups: ["vip"] }), "new", now, rules, 0)).toBe("group");
    expect(skipReason(account(1, { groups: ["vip"] }), null, now, rules, 0)).toBeNull();
    expect(skipReason(account(1, { hours: { from: 480, until: 600 } }), null, now, rules, 0)).toBe("hours");
    expect(skipReason(account(1, { dailyCap: used }), null, now, rules, used)).toBe("full");
    expect(isFull(account(1, { dailyCap: used }), rules, used - 1)).toBe(false);
    expect(isFull(account(1), rules, 10 ** 12, 10 ** 9)).toBe(false);
  });

  test("the account each group gets now, and whether groups matter at all", () => {
    const list = [account(1, { groups: ["new"] }), account(2, { groups: ["vip", "regular"] })];
    const byGroup = accountByGroup(list, now, rules, nothingUsed);
    expect(Object.fromEntries(Object.entries(byGroup).map(([g, a]) => [g, a?.id ?? null]))).toEqual({ new: 1, vip: 2, regular: 2, general: null });
    expect(groupsMatter(list)).toBe(true);
    expect(groupsMatter([account(1), account(2, { groups: ["vip"] }, false)])).toBe(false);
  });
});
