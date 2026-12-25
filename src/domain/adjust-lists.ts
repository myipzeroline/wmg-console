/**
 * The credit and points adjustment reports: every time staff added or took a member's credit or points by hand,
 * every member on one page. Read from the address like the money lists (period, search, page size, page), with
 * a view: all, added, deducted.
 */
import { uuidForms } from "@/domain/uuid";
import { unitsOfCreditText } from "@/lib/credits";
import { inRange, join, parseMoneySearch, searchEitherWay, type MoneyList, type Where } from "./money-lists";

export const ADJUST_VIEWS = ["all", "add", "deduct"] as const;
export type AdjustView = (typeof ADJUST_VIEWS)[number];
export type AdjustKind = "credit" | "points";

/** Each report's page (its CSV is `<page>/export`). The credit one keeps the old adjustments report's address. */
export const ADJUST_PATH: Record<AdjustKind, string> = { credit: "/reports/adjustments", points: "/reports/point-adjustments" };

/**
 * Where each kind is kept: credit in the wallets' ledger `t` (any wallet: credit the guard held is staff's
 * adjustment too), points in theirs `p`. Queries join the member as `u` and the staff member as `s`.
 */
const SOURCE = {
  credit: { a: "t", only: "t.type = 'adjust'" },
  points: { a: "p", only: "p.kind = 'adjust'" },
} as const;

const SIGN: Record<AdjustView, string | null> = { all: null, add: "> 0", deduct: "< 0" };

/** A number of points typed: whole digits, never a phone number. */
const pointsAmount = (s: string) => (/^\d{1,9}$/.test(s) && !/^0\d{8,9}$/.test(s) ? Number(s) : null);

/**
 * Credit typed as staff count it, in stored units: "500" or "1,000.5" credits; "$50" is dollars. Never a phone
 * number.
 */
const creditAmount = (s: string) => (s.startsWith("$") ? (parseMoneySearch(s, "DP")?.amount ?? null) : /^0\d{8,9}$/.test(s) ? null : unitsOfCreditText(s));

/**
 * One kind's adjustments of real members over the period and the search, whatever the view: what the tiles count.
 * A whole reference pasted (a member quotes the one their history shows) is found in any period, as a deposit's is.
 */
export function adjustScope(kind: AdjustKind, f: MoneyList<AdjustView>): Where {
  const { a, only } = SOURCE[kind];
  // The reference: a credit adjustment's, which the member's history shows them to quote.
  const cols = ["u.name", "u.phone", "u.username", "s.username", "s.name", `${a}.note`, `${a}.ref`];
  const anyPeriod = uuidForms(f.search).length === 2;
  return join([
    only,
    "u.is_simulated = 0",
    anyPeriod ? null : inRange(`${a}.created_at`, f.range),
    searchEitherWay(f.search, `${a}.amount`, cols, kind === "points" ? pointsAmount : creditAmount),
  ]);
}

/** The list's rows: the scope, and the view's side (added above zero, deducted below). */
export function adjustWhere(kind: AdjustKind, f: MoneyList<AdjustView>): Where {
  const sign = SIGN[f.view];
  return join([adjustScope(kind, f), sign && `${SOURCE[kind].a}.amount ${sign}`]);
}

export type AdjustSummary = { n: number; adds: number; added: number; deducts: number; deducted: number; net: number; members: number };

/** The tiles from the database's sums: text, or NULL over a period with nothing in it. */
export function adjustSummary(raw: Record<"n" | "adds" | "added" | "deducts" | "deducted" | "members", unknown>): AdjustSummary {
  const v = (x: unknown) => Number(x ?? 0) || 0;
  const added = v(raw.added);
  const deducted = v(raw.deducted);
  return { n: v(raw.n), adds: v(raw.adds), added, deducts: v(raw.deducts), deducted, net: added + deducted, members: v(raw.members) };
}

type Num = number | string;
/** An adjustment as read: the ledger row with its member and staff member (`wallet` null for points). */
export type AdjustRaw = {
  id: Num;
  at: Num;
  user_id: Num;
  name: string | null;
  phone: string | null;
  wallet: string | null;
  amount: Num;
  after: Num;
  note: string | null;
  staff: string | null;
  /** the adjustment's reference (credit adjustments made since they had one) */
  ref: string | null;
};
export type AdjustRow = {
  id: number;
  at: number;
  userId: number;
  name: string;
  phone: string | null;
  amount: number;
  before: number;
  after: number;
  /** went to the credit the guard holds (its before and after are that balance, not the main one) */
  held: boolean;
  staff: string | null;
  note: string;
  ref: string | null;
};

/** One adjustment as the pages show it, with the balance it started from; `phone` masks for this viewer. */
export function adjustRow(r: AdjustRaw, phone: (p: string | null) => string | null): AdjustRow {
  const amount = Number(r.amount);
  const after = Number(r.after);
  return {
    id: Number(r.id),
    at: Number(r.at),
    userId: Number(r.user_id),
    name: r.name ?? "",
    phone: phone(r.phone),
    amount,
    before: after - amount,
    after,
    held: r.wallet === "held",
    staff: r.staff,
    note: r.note ?? "",
    ref: r.ref ?? null,
  };
}
