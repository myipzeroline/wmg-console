import { describe, expect, test } from "vitest";
import { memberFilterWhere, memberListHref, memberSearchWhere, parseMemberList } from "./member-list";

test("an empty address is the first page of everyone, newest first", () => {
  expect(parseMemberList({})).toEqual({ q: "", status: "all", sort: "joined", limit: 50, page: 1, ref: null, refLevel: 1, source: null });
});

test("unknown or repeated values fall back to the defaults", () => {
  expect(parseMemberList({ status: "x", sort: "id;drop", page: "-2", q: ["a", "b"] })).toEqual({
    q: "",
    status: "all",
    sort: "joined",
    limit: 50,
    page: 1,
    ref: null,
    refLevel: 1,
    source: null,
  });
  expect(parseMemberList({ page: "1.5" }).page).toBe(1);
});

test("the search is trimmed and capped", () => {
  expect(parseMemberList({ q: `  ${"a".repeat(60)} ` }).q).toBe("a".repeat(40));
});

test("links keep only what differs from the defaults", () => {
  const base = parseMemberList({});
  expect(memberListHref(base)).toBe("/members");
  expect(memberListHref({ ...base, q: "ก ข", status: "closed", sort: "balance", page: 3 })).toBe("/members?q=%E0%B8%81+%E0%B8%82&status=closed&sort=balance&page=3");
});

test("changing the filter or the order starts again at page 1", () => {
  const view = parseMemberList({ page: "4", sort: "bets" });
  expect(memberListHref(view, { status: "suspended" })).toBe("/members?status=suspended&sort=bets");
  expect(memberListHref(view, { page: 5 })).toBe("/members?sort=bets&page=5");
});

test("only the offered page sizes are accepted", () => {
  expect(parseMemberList({ limit: "100" }).limit).toBe(100);
  for (const limit of ["0", "5000", "-20", "20.0", "abc"]) expect(parseMemberList({ limit }).limit).toBe(50);
});

test("a new page size is kept in the address and starts again at page 1", () => {
  const view = parseMemberList({ page: "4" });
  expect(memberListHref(view, { limit: 20 })).toBe("/members?limit=20");
  expect(memberListHref({ ...view, limit: 20 }, { page: 2 })).toBe("/members?limit=20&page=2");
});

test("the list can be ordered by when the member's details were last changed", () => {
  expect(parseMemberList({ sort: "updated" }).sort).toBe("updated");
  expect(memberListHref(parseMemberList({}), { sort: "updated" })).toBe("/members?sort=updated");
});

describe("the search box", () => {
  test("nothing typed: no condition", () => {
    expect(memberSearchWhere("")).toBeNull();
  });

  test("words look in the phone, the name and the invite code", () => {
    expect(memberSearchWhere("สมชาย")).toEqual({
      sql: "(u.phone LIKE ? OR u.name LIKE ? OR u.ref_code = ?)",
      params: ["%สมชาย%", "%สมชาย%", "สมชาย"],
    });
  });

  test("a number of 4 digits or more also finds the bank account, typed with or without dashes and spaces", () => {
    const r = memberSearchWhere("123-4-56789 0");
    expect(r?.sql).toContain("REPLACE(REPLACE(u.bank_account, '-', ''), ' ', '') LIKE ?");
    expect(r?.params).toContain("%1234567890%");
    // the phone by its digits too: 081-234-5678 finds 0812345678
    expect(memberSearchWhere("081-234-5678")?.params.filter((p) => p === "%0812345678%")).toHaveLength(2);
  });

  test("too few digits, or letters mixed in, don't search accounts (they'd match almost everyone)", () => {
    expect(memberSearchWhere("123")?.sql).not.toContain("bank_account");
    expect(memberSearchWhere("abc1234")?.sql).not.toContain("bank_account");
  });

  test("LIKE wildcards typed in the box are taken literally", () => {
    expect(memberSearchWhere("50%_x")?.params[0]).toBe("%50\\%\\_x%");
  });
});

describe("one referrer's friends, one sign-up source", () => {
  test("read from the address; a level-2 view needs a referrer; source 0 is 'none given'", () => {
    expect(parseMemberList({ ref: "42" })).toMatchObject({ ref: 42, refLevel: 1 });
    expect(parseMemberList({ ref: "42", level: "2" })).toMatchObject({ ref: 42, refLevel: 2 });
    expect(parseMemberList({ level: "2" })).toMatchObject({ ref: null, refLevel: 1 });
    expect(parseMemberList({ ref: "0" }).ref).toBeNull();
    expect(parseMemberList({ ref: "x1" }).ref).toBeNull();
    expect(parseMemberList({ source: "0" }).source).toBe(0);
    expect(parseMemberList({ source: "3" }).source).toBe(3);
    expect(parseMemberList({ source: "-3" }).source).toBeNull();
  });

  test("kept in links, and a change of either starts again at page 1", () => {
    const view = parseMemberList({ ref: "42", level: "2", source: "3", page: "2" });
    expect(memberListHref(view, { page: 3 })).toBe("/members?ref=42&level=2&source=3&page=3");
    expect(memberListHref(view, { ref: null })).toBe("/members?source=3");
  });

  test("as a condition: the referrer at the level asked, the source or none", () => {
    expect(memberFilterWhere({ ref: null, refLevel: 1, source: null })).toBeNull();
    expect(memberFilterWhere({ ref: 42, refLevel: 1, source: null })).toEqual({ sql: "u.upline1_id = ?", params: [42] });
    expect(memberFilterWhere({ ref: 42, refLevel: 2, source: 3 })).toEqual({ sql: "u.upline2_id = ? AND u.signup_source_id = ?", params: [42, 3] });
    expect(memberFilterWhere({ ref: null, refLevel: 1, source: 0 })).toEqual({ sql: "u.signup_source_id IS NULL", params: [] });
  });
});
