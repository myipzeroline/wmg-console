import { expect, test } from "vitest";
import { filterParams, filterText, parseReportFilter, REPORT_FILTERS, searchWhere, withinChoices } from "./report-filters";

test("a report reads only its own filters from the address, trimmed, and nothing it does not offer", () => {
  expect(parseReportFilter("finance", { kind: "withdraw", status: "rejected", q: "  Dara " })).toEqual({ kind: "withdraw", status: "rejected", q: "Dara" });
  expect(parseReportFilter("finance", { kind: "x", status: "paid" })).toEqual({});
  // Staff credit adjustments are a kind of their own.
  expect(parseReportFilter("finance", { kind: "adjust" })).toEqual({ kind: "adjust" });
  // Not its filter: the bets report has no kind, the sign-ins report has events.
  expect(parseReportFilter("bets", { kind: "deposit" })).toEqual({});
  expect(parseReportFilter("signins", { event: "login_locked", kind: "withdraw" })).toEqual({ event: "login_locked" });
});

test("a promotion or a staff member is a whole number above 0 and a provider a plain code, anything else ignored", () => {
  expect(parseReportFilter("promoclaims", { promo: "12abc" })).toEqual({});
  expect(parseReportFilter("promoclaims", { promo: "12" })).toEqual({ promo: 12 });
  expect(parseReportFilter("promoclaims", { promo: "0" })).toEqual({});
  expect(parseReportFilter("memberedits", { staff: "7", kind: "password" })).toEqual({ staff: 7, kind: "password" });
  expect(parseReportFilter("bets", { product: "PG; DROP" })).toEqual({});
  expect(parseReportFilter("bets", { product: "PGSOFT", status: "back" })).toEqual({ product: "PGSOFT", status: "back" });
});

test("a search is cut to 60 characters, a blank one is none, and of a repeated value the first counts", () => {
  expect(parseReportFilter("wheel", { q: "x".repeat(80) }).q).toHaveLength(60);
  expect(parseReportFilter("wheel", { q: "   " })).toEqual({});
  expect(parseReportFilter("finance", { kind: ["deposit", "withdraw"] })).toEqual({ kind: "deposit" });
});

test("the summary reports take no filter at all", () => {
  expect(REPORT_FILTERS.daily).toBeUndefined();
  expect(parseReportFilter("daily", { kind: "deposit", q: "Dara", status: "approved" })).toEqual({});
});

test("a filter's address holds only what is set, and reads back the same", () => {
  const f = { kind: "withdraw", status: "rejected", q: "50%_" };
  expect(filterParams(f)).toEqual({ kind: "withdraw", status: "rejected", q: "50%_" });
  expect(parseReportFilter("finance", filterParams(f))).toEqual(f);
  expect(parseReportFilter("bets", filterParams({ product: "PGSOFT", status: "open" }))).toEqual({ product: "PGSOFT", status: "open" });
  expect(filterParams({ promo: 12, staff: 3 })).toEqual({ promo: "12", staff: "3" });
  expect(filterParams({})).toEqual({});
});

test("a provider, promotion or staff member not among the choices is dropped; the rest stays", () => {
  const choices = { products: [{ id: "PGSOFT", label: "PG Soft" }], promos: [{ id: "9", label: "Welcome 100%" }] };
  expect(withinChoices({ product: "NOPE", promo: 9, q: "x" }, choices)).toEqual({ promo: 9, q: "x" });
  expect(withinChoices({ product: "PGSOFT", promo: 4 }, choices)).toEqual({ product: "PGSOFT" });
});

test("a search over columns is LIKE on each, and % and _ typed are themselves", () => {
  expect(searchWhere(undefined, ["u.name"])).toBeNull();
  expect(searchWhere("50%_", ["u.name", "u.phone"])).toEqual({ sql: "(u.name LIKE ? OR u.phone LIKE ?)", params: ["%50\\%\\_%", "%50\\%\\_%"] });
});

test("the filters in words: each one set by its choice's label, then the search", () => {
  const choices = { kinds: [{ id: "withdraw", label: "ถอน" }], statuses: [{ id: "rejected", label: "ปฏิเสธ" }], staff: [{ id: "3", label: "nok" }] };
  expect(filterText({ kind: "withdraw", status: "rejected", staff: 3, q: "Dara" }, choices, 'ค้นหา "{q}"')).toBe('ถอน · ปฏิเสธ · nok · ค้นหา "Dara"');
  expect(filterText({ q: "$&" }, choices, 'ค้นหา "{q}"')).toBe('ค้นหา "$&"');
  expect(filterText({}, choices, 'ค้นหา "{q}"')).toBe("");
});
