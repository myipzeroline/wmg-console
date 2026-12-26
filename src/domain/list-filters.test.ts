import { describe, expect, test } from "vitest";
import { bkkMs, dayStartMs } from "@/core/rules/time";
import { ledgerQuery, ledgerWhere, parseLedgerFilter, parseReferralFilter, referralQuery } from "./list-filters";

const today = "2026-11-27";
const ledger = { from: "2026-11-21T00:00", to: "2026-11-27T23:59", type: "", wallet: "", search: "", page: 1 } as const;

describe("the ledger filter", () => {
  test("starts with the last seven days", () => {
    expect(parseLedgerFilter({}, today)).toEqual(ledger);
  });

  test("the credit cut above a withdrawal cap is a kind of its own staff can filter by", () => {
    expect(parseLedgerFilter({ type: "cap_cut" }, today).type).toBe("cap_cut");
  });

  test("takes known types and wallets only", () => {
    expect(parseLedgerFilter({ type: "adjust", wallet: "cashback", q: " CP1 ", page: "2" }, today)).toMatchObject({ type: "adjust", wallet: "cashback", search: "CP1", page: 2 });
    expect(parseLedgerFilter({ type: "drop", wallet: "x", page: "-1" }, today)).toEqual(ledger);
  });

  test("covers whole Bangkok days and real members", () => {
    expect(ledgerWhere(ledger)).toEqual({
      sql: "u.is_simulated = 0 AND t.created_at >= ? AND t.created_at < ?",
      params: [dayStartMs("2026-11-21"), dayStartMs(today) + 86_400_000],
    });
  });

  test("searches the reference, phone and name literally", () => {
    const w = ledgerWhere({ ...ledger, type: "game_in", wallet: "balance", search: "a%" });
    expect(w.sql).toBe("u.is_simulated = 0 AND t.created_at >= ? AND t.created_at < ? AND t.type = ? AND t.wallet = ? AND (t.ref LIKE ? OR u.phone LIKE ? OR u.name LIKE ?)");
    expect(w.params.slice(2)).toEqual(["game_in", "balance", "%a\\%%", "%a\\%%", "%a\\%%"]);
  });

  test("keeps itself in links: whole days as days, else to the minute", () => {
    expect(ledgerQuery({ ...ledger, type: "game_out", page: 2 })).toBe("?from=2026-11-21&to=2026-11-27&type=game_out&page=2");
    expect(ledgerQuery({ ...ledger, from: "2026-11-27T08:00", to: "2026-11-27T19:59" })).toBe("?from=2026-11-27T08%3A00&to=2026-11-27T19%3A59");
  });

  test("takes a period to the minute, its last minute counted in full", () => {
    const f = parseLedgerFilter({ from: "2026-11-27T08:00", to: "2026-11-27T19:59" }, today);
    expect(f).toMatchObject({ from: "2026-11-27T08:00", to: "2026-11-27T19:59" });
    expect(ledgerWhere(f).params).toEqual([bkkMs(2026, 11, 27, 8), bkkMs(2026, 11, 27, 20)]);
    // Days alone still read as whole days; a chosen end alone keeps the other end's default.
    expect(parseLedgerFilter({ from: "2026-11-01", to: "2026-11-02" }, today)).toMatchObject({ from: "2026-11-01T00:00", to: "2026-11-02T23:59" });
    expect(parseLedgerFilter({ to: "2026-11-10T12:00" }, today)).toMatchObject({ from: "2026-11-04T00:00", to: "2026-11-10T12:00" });
  });

  test("swaps ends typed the wrong way round, each end's own minute or day still counted", () => {
    expect(parseLedgerFilter({ from: "2026-11-27T20:00", to: "2026-11-27T07:59" }, today)).toMatchObject({ from: "2026-11-27T07:59", to: "2026-11-27T20:00" });
    expect(parseLedgerFilter({ from: "2026-11-25", to: "2026-11-20" }, today)).toMatchObject({ from: "2026-11-20T00:00", to: "2026-11-25T23:59" });
    expect(parseLedgerFilter({ from: "2026-12-01" }, today)).toMatchObject({ from: "2026-11-27T00:00", to: "2026-12-01T23:59" });
  });
});

describe("the referral filter", () => {
  test("is a search and a page", () => {
    expect(parseReferralFilter({ q: " ก ", page: "3" })).toEqual({ search: "ก", page: 3 });
    expect(referralQuery({ search: "", page: 1 })).toBe("");
    expect(referralQuery({ search: "ก", page: 2 })).toBe("?q=%E0%B8%81&page=2");
  });
});
