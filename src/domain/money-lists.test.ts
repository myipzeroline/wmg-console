import { describe, expect, test } from "vitest";
import { bkkMs } from "@/core/rules/time";
import { DEPOSIT_VIEWS, depositWhere, listQuery, parseMoneyList, parseMoneySearch, withdrawalWhere, WITHDRAWAL_VIEWS, allWhere } from "./money-lists";

const now = bkkMs(2026, 12, 13, 15, 0);

describe("what staff typed in a money list's search box", () => {
  test("a deposit or withdrawal number finds that one, whatever its zeros or case", () => {
    expect(parseMoneySearch("DP000123", "DP")).toEqual({ text: "", id: 123, amount: null, refs: null });
    expect(parseMoneySearch("dp123", "DP")).toEqual({ text: "", id: 123, amount: null, refs: null });
    expect(parseMoneySearch("WD000045", "WD")).toEqual({ text: "", id: 45, amount: null, refs: null });
    // another list's number is just text here
    expect(parseMoneySearch("WD000045", "DP")).toEqual({ text: "WD000045", id: null, amount: null, refs: null });
  });

  test("an amount in dollars, with commas, a dollar sign or cents, is looked for as an amount in stored units (and as text)", () => {
    // 10 credits a dollar: $1 is 1,000 stored units.
    expect(parseMoneySearch("1,500", "DP")).toEqual({ text: "1,500", id: null, amount: 1_500_000, refs: null });
    expect(parseMoneySearch("$1,500.50", "DP")).toEqual({ text: "$1,500.50", id: null, amount: 1_500_500, refs: null });
    expect(parseMoneySearch("500", "DP")).toEqual({ text: "500", id: 500, amount: 500_000, refs: null });
  });

  test("a request's number or a gateway's reference pasted whole, with or without hyphens, is that one", () => {
    const id = "01a2797b-47f7-7638-81ac-1095a01a6d6e";
    expect(parseMoneySearch(` ${id.toUpperCase()} `, "DP")).toEqual({ text: "", id: null, amount: null, refs: [id, "01a2797b47f7763881ac1095a01a6d6e"] });
    expect(parseMoneySearch("01a2797b47f7763881ac1095a01a6d6e", "WD")?.refs).toEqual(["01a2797b47f7763881ac1095a01a6d6e", id]);
    // part of one is text
    expect(parseMoneySearch("1095a01a6d6e", "DP")).toEqual({ text: "1095a01a6d6e", id: null, amount: null, refs: null });
  });

  test("a phone, a name or a reference is text", () => {
    expect(parseMoneySearch("0812345678", "DP")).toEqual({ text: "0812345678", id: null, amount: null, refs: null });
    expect(parseMoneySearch("  สมชาย ใจดี ", "DP")).toEqual({ text: "สมชาย ใจดี", id: null, amount: null, refs: null });
    expect(parseMoneySearch("", "DP")).toBeNull();
  });
});

describe("a money list read from the address", () => {
  test("the view, the period (7 days unless chosen), the search, the page size (50 unless 25 or 100) and the page", () => {
    const f = parseMoneyList({ view: "credited", period: "30d", q: " DP12 ", per: "100", page: "3" }, DEPOSIT_VIEWS, "all", now);
    expect(f).toMatchObject({ view: "credited", search: "DP12", per: 100, page: 3 });
    expect(f.range.period).toBe("30d");
    const d = parseMoneyList({ view: "nope", per: "7", page: "-1" }, DEPOSIT_VIEWS, "review", now);
    expect(d).toMatchObject({ view: "review", search: "", per: 50, page: 1 });
    expect(d.range).toMatchObject({ period: "7d", from: "2026-12-07", to: "2026-12-13" });
  });

  test("links keep the view, period, search and page size, and start again at page 1", () => {
    const f = parseMoneyList({ view: "all", from: "2026-12-01", to: "2026-12-05", q: "สมชาย", per: "25", page: "2" }, DEPOSIT_VIEWS, "review", now);
    expect(listQuery(f, {})).toBe("?view=all&from=2026-12-01&to=2026-12-05&q=%E0%B8%AA%E0%B8%A1%E0%B8%8A%E0%B8%B2%E0%B8%A2&per=25&page=2");
    expect(listQuery(f, { view: "review", page: 1 })).toBe("?view=review&from=2026-12-01&to=2026-12-05&q=%E0%B8%AA%E0%B8%A1%E0%B8%8A%E0%B8%B2%E0%B8%A2&per=25");
    const plain = parseMoneyList({}, WITHDRAWAL_VIEWS, "pending", now);
    expect(listQuery(plain, {})).toBe("?view=pending&period=7d");
  });
});

describe("the deposits list as SQL", () => {
  const list = (params: Record<string, string>) => parseMoneyList(params, DEPOSIT_VIEWS, "all", now);

  test("waiting to be checked: every deposit waiting, whenever it came", () => {
    const w = depositWhere(list({ view: "review", period: "today" }));
    expect(w.deposits?.sql).toContain("d.status = 'pending'");
    expect(w.deposits?.sql).not.toContain("d.created_at");
  });

  test("each other view keeps to the period", () => {
    const credited = depositWhere(list({ view: "credited" }));
    expect(credited.deposits?.sql).toContain("d.status = 'approved'");
    expect(credited.deposits?.sql).toContain("d.created_at >= ? AND d.created_at < ?");
    expect(DEPOSIT_VIEWS).not.toContain("unmatched");
  });

  test("a deposit number finds it in any period", () => {
    const w = depositWhere(list({ view: "all", q: "DP000123" }));
    expect(w.deposits?.sql).toContain("d.id = ?");
    expect(w.deposits?.sql).not.toContain("d.created_at");
    expect(w.deposits?.params).toContain(123);
  });

  test("a deposit's number finds it in any period, also as the gateway's reference or transaction", () => {
    const w = depositWhere(list({ view: "all", q: "01a2797b-47f7-7638-81ac-1095a01a6d6e" }));
    expect(w.deposits?.sql).toContain("d.ref IN (?, ?)");
    expect(w.deposits?.sql).toContain("d.gateway_ref IN (?, ?)");
    expect(w.deposits?.sql).toContain("d.gateway_txn_id IN (?, ?)");
    expect(w.deposits?.sql).not.toContain("d.created_at");
    expect(w.deposits?.sql).not.toContain("LIKE");
    expect(w.deposits?.params).toContain("01a2797b47f7763881ac1095a01a6d6e");
  });

  test("an amount is matched exactly, names and references partly, without the period being lost", () => {
    const w = depositWhere(list({ view: "all", q: "1,500" }));
    expect(w.deposits?.sql).toContain("d.amount = ?");
    expect(w.deposits?.sql).toContain("d.created_at >= ?");
    expect(w.deposits?.params).toEqual(expect.arrayContaining([1_500_000, "%1,500%"]));
  });

  test("simulated members are never listed", () => {
    expect(depositWhere(list({})).deposits?.sql).toContain("u.is_simulated = 0");
  });

  test("the reference staff typed with a deposit they credited by hand is searched, once the column exists", () => {
    expect(depositWhere(list({ view: "all", q: "ABA 777" }), { staffNotes: true }).deposits?.sql).toContain("d.staff_note LIKE ?");
    expect(depositWhere(list({ view: "all", q: "ABA 777" })).deposits?.sql).not.toContain("staff_note");
  });
});

describe("the withdrawals list as SQL", () => {
  const list = (params: Record<string, string>) => parseMoneyList(params, WITHDRAWAL_VIEWS, "all", now);

  test("to pay: every withdrawal waiting, whenever asked; paid and refused within the period", () => {
    expect(withdrawalWhere(list({ view: "pending" })).sql).toContain("w.status = 'pending'");
    expect(withdrawalWhere(list({ view: "pending" })).sql).not.toContain("w.created_at");
    expect(withdrawalWhere(list({ view: "paid" })).sql).toContain("w.status = 'approved'");
    expect(withdrawalWhere(list({ view: "rejected" })).sql).toContain("w.created_at >= ?");
  });

  test("a withdrawal number finds it in any period; an account number or slip reference partly", () => {
    const w = withdrawalWhere(list({ q: "WD45" }));
    expect(w.sql).toContain("w.id = ?");
    expect(w.sql).not.toContain("w.created_at");
    const acc = withdrawalWhere(list({ q: "123-4" }));
    expect(acc.sql).toContain("w.bank_account LIKE ?");
    expect(acc.sql).toContain("w.transfer_ref LIKE ?");
    expect(acc.sql).toContain("w.ref LIKE ?");
  });

  test("its number, or the payout's reference, pasted whole: that one, in any period", () => {
    const w = withdrawalWhere(list({ view: "paid", q: "01a2797b-47f7-7638-81ac-1095a01a6d6e" }));
    expect(w.sql).toContain("w.ref IN (?, ?)");
    expect(w.sql).toContain("w.payout_ref IN (?, ?)");
    expect(w.sql).not.toContain("w.created_at");
  });
});

describe("every money movement, for the audit report", () => {
  test("each kind keeps to the period, and a kind can be shown alone", () => {
    const all = allWhere(parseMoneyList({}, ["all", "wallet", "game", "bank", "points"] as const, "all", now));
    expect(Object.keys(all).sort()).toEqual(["bank", "game", "points", "wallet"]);
    expect(all.wallet?.sql).toContain("t.created_at >= ? AND t.created_at < ?");
    const game = allWhere(parseMoneyList({ view: "game" }, ["all", "wallet", "game", "bank", "points"] as const, "all", now));
    expect(game.wallet).toBeNull();
    expect(game.game?.sql).toContain("g.created_at >= ?");
  });

  test("a search looks at members, references, notes and exact amounts", () => {
    const w = allWhere(parseMoneyList({ q: "500" }, ["all", "wallet", "game", "bank", "points"] as const, "all", now));
    expect(w.wallet?.sql).toContain("t.amount = ? OR t.amount = ?");
    expect(w.wallet?.params).toEqual(expect.arrayContaining([500_000, -500_000, "%500%"]));
    expect(w.bank?.sql).toContain("m.note LIKE ?");
  });

  test("a UUID is looked for with and without hyphens (compact ids are kept without, request numbers with)", () => {
    const w = allWhere(parseMoneyList({ q: "01a2797b-47f7-7638-81ac-1095a01a6d6e" }, ["all", "wallet", "game", "bank", "points"] as const, "all", now));
    expect(w.game?.params).toEqual(expect.arrayContaining(["%01a2797b-47f7-7638-81ac-1095a01a6d6e%", "%01a2797b47f7763881ac1095a01a6d6e%"]));
  });
});
