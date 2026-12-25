import { describe, expect, test } from "vitest";
import { bkkMs } from "@/core/rules/time";
import { ADJUST_VIEWS, adjustRow, adjustScope, adjustSummary, adjustWhere } from "./adjust-lists";
import { parseMoneyList } from "./money-lists";

const now = bkkMs(2026, 12, 25, 15, 0);
const list = (params: Record<string, string> = {}) => parseMoneyList(params, ADJUST_VIEWS, "all", now);

describe("what an adjustment report reads", () => {
  test("credit: what staff added or took by hand, real members only, over the period, whichever wallet it went to", () => {
    const w = adjustScope("credit", list({ period: "yesterday" }));
    expect(w.sql).toContain("t.type = 'adjust'");
    expect(w.sql).toContain("u.is_simulated = 0");
    expect(w.sql).toContain("t.created_at >= ? AND t.created_at < ?");
    // credit the guard held (wallet "held") is staff's adjustment too
    expect(w.sql).not.toContain("t.wallet");
    expect(w.params).toEqual([bkkMs(2026, 12, 24, 0, 0), bkkMs(2026, 12, 25, 0, 0)]);
  });

  test("points: the points staff added or took, none of the points members earn or spend", () => {
    const w = adjustScope("points", list({ period: "yesterday" }));
    expect(w.sql).toContain("p.kind = 'adjust'");
    expect(w.sql).toContain("u.is_simulated = 0");
    expect(w.sql).toContain("p.created_at >= ? AND p.created_at < ?");
    expect(w.params).toEqual([bkkMs(2026, 12, 24, 0, 0), bkkMs(2026, 12, 25, 0, 0)]);
  });
});

describe("the views: everything, what was added, what was taken", () => {
  test.each([
    ["credit", "add", "t.amount > 0"],
    ["credit", "deduct", "t.amount < 0"],
    ["points", "add", "p.amount > 0"],
    ["points", "deduct", "p.amount < 0"],
  ] as const)("%s, %s: the list keeps %s; the tiles count the whole period", (kind, view, sign) => {
    const f = list({ view });
    expect(adjustWhere(kind, f).sql).toContain(sign);
    expect(adjustScope(kind, f).sql).not.toContain(sign);
  });

  test("all: both signs", () => {
    expect(adjustWhere("credit", list({ view: "all" })).sql).not.toMatch(/t\.amount [<>] 0/);
    expect(adjustWhere("points", list()).sql).not.toMatch(/p\.amount [<>] 0/);
  });

  test("a view from an old or broken link is all", () => {
    expect(list({ view: "bonus" }).view).toBe("all");
  });
});

describe("the search: the member, the staff member, the reason, or an amount either way", () => {
  test("credit: the member's name, phone or username, the staff member's username or name, the reason, the reference; credits as an amount added or taken", () => {
    const w = adjustScope("credit", list({ q: "50" }));
    for (const col of ["u.name", "u.phone", "u.username", "s.username", "s.name", "t.note", "t.ref"]) expect(w.sql).toContain(`${col} LIKE ?`);
    expect(w.sql).toContain("t.amount = ? OR t.amount = ?");
    // Staff count credit in credits: 50 credits are 5,000 stored units.
    expect(w.params).toEqual(expect.arrayContaining([5_000, -5_000, "%50%"]));
    expect(w.params).not.toContain(50_000);
  });

  test("credit: a dollar sign in front reads the amount as dollars (10 credits a dollar: $50 is 50,000 stored units)", () => {
    const w = adjustScope("credit", list({ q: "$50" }));
    expect(w.params).toEqual(expect.arrayContaining([50_000, -50_000]));
    expect(w.params).not.toContain(5_000);
  });

  test("a whole reference pasted (as members copy it from their history) is found in any period, in either of its forms", () => {
    for (const q of ["0194F1D2-7C3A-7B11-8000-0123456789AB", "0194f1d27c3a7b1180000123456789ab"]) {
      const w = adjustScope("credit", list({ q, period: "yesterday" }));
      expect(w.sql).not.toContain("t.created_at >= ?");
      expect(w.sql).toContain("t.ref LIKE ?");
      expect(w.params).toEqual(expect.arrayContaining(["%0194f1d2-7c3a-7b11-8000-0123456789ab%", "%0194f1d27c3a7b1180000123456789ab%"]));
    }
  });

  test("anything short of a whole reference still searches the period only", () => {
    expect(adjustScope("credit", list({ q: "0194f1d2", period: "yesterday" })).sql).toContain("t.created_at >= ? AND t.created_at < ?");
  });

  test("credit: credits with decimals and thousands, read exactly", () => {
    expect(adjustScope("credit", list({ q: "1,000.5" })).params).toEqual(expect.arrayContaining([100_050, -100_050]));
  });

  test("points: a number is that many points added or taken, not dollars", () => {
    const w = adjustScope("points", list({ q: "500" }));
    for (const col of ["u.name", "u.phone", "u.username", "s.username", "s.name", "p.note"]) expect(w.sql).toContain(`${col} LIKE ?`);
    expect(w.sql).toContain("p.amount = ? OR p.amount = ?");
    expect(w.params).toEqual(expect.arrayContaining([500, -500, "%500%"]));
    expect(w.params).not.toContain(500_000);
  });

  test("a phone number is text, never an amount", () => {
    for (const kind of ["credit", "points"] as const) {
      const w = adjustScope(kind, list({ q: "012345678" }));
      expect(w.sql).not.toContain("amount = ?");
      expect(w.params).toContain("%012345678%");
    }
  });

  test("% and _ typed are themselves", () => {
    expect(adjustScope("points", list({ q: "a%_b" })).params).toContain("%a\\%\\_b%");
  });
});

describe("the tiles", () => {
  test("a period with nothing in it counts zeros (the database sums nothing to NULL)", () => {
    expect(adjustSummary({ n: 0, adds: null, added: null, deducts: null, deducted: null, members: 0 })).toEqual({
      n: 0,
      adds: 0,
      added: 0,
      deducts: 0,
      deducted: 0,
      net: 0,
      members: 0,
    });
  });

  test("what was added and what was taken, summed by the database as text, and the net", () => {
    expect(adjustSummary({ n: 3, adds: "2", added: "15000", deducts: "1", deducted: "-5000", members: 2 })).toEqual({
      n: 3,
      adds: 2,
      added: 15_000,
      deducts: 1,
      deducted: -5_000,
      net: 10_000,
      members: 2,
    });
  });
});

describe("a row", () => {
  const mask = (p: string | null) => (p ? `···${p.slice(-3)}` : null);

  test("credit the guard held: marked held, with the held balance before and after", () => {
    const r = adjustRow({ id: 7, at: 1_000, user_id: 3, name: "Dara", phone: "012345678", wallet: "held", amount: 5_000, after: 5_000, note: "ฝากไม่เข้า", staff: "admin1", ref: "0194f1d2-7c3a-7b11-8000-0123456789ab" }, mask);
    expect(r).toEqual({ id: 7, at: 1_000, userId: 3, name: "Dara", phone: "···678", amount: 5_000, before: 0, after: 5_000, held: true, staff: "admin1", note: "ฝากไม่เข้า", ref: "0194f1d2-7c3a-7b11-8000-0123456789ab" });
  });

  test("a deduction from the main balance, as the database returns it: before is what the member had", () => {
    const r = adjustRow({ id: "8", at: "2000", user_id: "3", name: "Dara", phone: null, wallet: "balance", amount: "-1500", after: "3500", note: null, staff: null, ref: null }, mask);
    // Adjustments made before they had a reference keep none.
    expect(r).toEqual({ id: 8, at: 2_000, userId: 3, name: "Dara", phone: null, amount: -1_500, before: 5_000, after: 3_500, held: false, staff: null, note: "", ref: null });
  });

  test("points have no wallet: never held", () => {
    const r = adjustRow({ id: 9, at: 3_000, user_id: 4, name: "Sok", phone: null, wallet: null, amount: 200, after: 1_200, note: "event", staff: "admin2", ref: null }, mask);
    expect(r).toMatchObject({ amount: 200, before: 1_000, after: 1_200, held: false });
  });
});
