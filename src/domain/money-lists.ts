/**
 * The deposits and withdrawals lists and the all-transactions report: what to show (a view, a period, a
 * search, a page size, a page) read from the address, turned into SQL, and written back into links.
 */
import { rangeParams, resolveRange, type DateRange } from "@/domain/periods";
import { uuidForms } from "@/domain/uuid";
import { UNITS_PER_CENT } from "@/lib/credits";

type Params = Record<string, string | string[] | undefined>;
export type Where = { sql: string; params: (string | number)[] };

export const PER_PAGE = [25, 50, 100] as const;
const DEFAULT_PER = 50;

/** Deposits: waiting to be checked (deposits and money in to review), all, open, credited, money in without a deposit, refused or expired. */
export const DEPOSIT_VIEWS = ["review", "all", "awaiting", "credited", "closed"] as const;
export type DepositView = (typeof DEPOSIT_VIEWS)[number];
/** Withdrawals: waiting to be paid, all, paid, refused. */
export const WITHDRAWAL_VIEWS = ["pending", "all", "paid", "rejected"] as const;
export type WithdrawalView = (typeof WITHDRAWAL_VIEWS)[number];
/** Every money movement, or one kind: members' wallets, game transactions (AMB), the website's bank accounts, points. */
export const MOVE_KINDS = ["all", "wallet", "game", "bank", "points"] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export interface MoneyList<V extends string> {
  view: V;
  range: DateRange;
  search: string;
  per: number;
  page: number;
}

const text = (params: Params, key: string) => {
  const v = params[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s.trim() : "";
};

/** The list in the address; an unknown view is `fallback`, the period 7 days unless one was chosen. */
export function parseMoneyList<V extends string>(params: Params, views: readonly V[], fallback: V, now: number): MoneyList<V> {
  const asked = text(params, "view");
  const period = text(params, "period");
  const from = text(params, "from");
  const to = text(params, "to");
  const custom = from || to ? resolveRange({ from, to }, now) : null;
  const per = Number(text(params, "per"));
  const page = text(params, "page");
  return {
    view: (views as readonly string[]).includes(asked) ? (asked as V) : fallback,
    range: custom ?? resolveRange({ period: period || "7d" }, now)!,
    search: text(params, "q").slice(0, 60),
    per: (PER_PAGE as readonly number[]).includes(per) ? per : DEFAULT_PER,
    page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
}

/** The address of the list with some of it changed; a change of view, period, search or size starts at page 1. */
export function listQuery<V extends string>(f: MoneyList<V>, change: Partial<Pick<MoneyList<V>, "view" | "search" | "per" | "page">>): string {
  const p = new URLSearchParams();
  p.set("view", change.view ?? f.view);
  for (const [k, v] of Object.entries(rangeParams(f.range))) p.set(k, v);
  const search = change.search ?? f.search;
  if (search) p.set("q", search);
  const per = change.per ?? f.per;
  if (per !== DEFAULT_PER) p.set("per", String(per));
  const page = change.page ?? (change.view !== undefined || change.search !== undefined || change.per !== undefined ? 1 : f.page);
  if (page > 1) p.set("page", String(page));
  return `?${p}`;
}

/** The period and search fields kept by the period chips and the search form (each starts again at page 1). */
export function keepParams<V extends string>(f: MoneyList<V>, without: "period" | "search"): Record<string, string | undefined> {
  return {
    view: f.view,
    q: without === "search" ? undefined : f.search || undefined,
    per: f.per !== DEFAULT_PER ? String(f.per) : undefined,
    ...(without === "period" ? {} : rangeParams(f.range)),
  };
}

/* ---------- the search box ---------- */

export type MoneySearch = {
  /** for partial matches on names, phones, accounts and references ("" when the box held a number) */
  text: string;
  /** a deposit or withdrawal by its row: its old name (DP000123), or digits that could be one */
  id: number | null;
  /** an amount in satang, when the box held one */
  amount: number | null;
  /** a whole UUID (a request's number, or a gateway's reference) in both of its forms */
  refs: string[] | null;
};

const MONEY = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/** What staff typed: a request's number (a UUID, or its old name DP/WD…), an amount, or text; null when empty. */
export function parseMoneySearch(raw: string, prefix: "DP" | "WD"): MoneySearch | null {
  const s = raw.trim();
  if (!s) return null;
  const forms = uuidForms(s);
  if (forms.length === 2) return { text: "", id: null, amount: null, refs: forms };
  const numbered = new RegExp(`^${prefix}0*(\\d{1,9})$`, "i").exec(s);
  if (numbered) return { text: "", id: Number(numbered[1]), amount: null, refs: null };
  const money = MONEY.exec(s);
  // A phone number is not an amount (nor a list number).
  const phone = /^0\d{8,9}$/.test(s);
  const amount =
    money && !phone && money[1].replace(/,/g, "").length <= 9 ? (Number(money[1].replace(/,/g, "")) * 100 + Number((money[2] ?? "").padEnd(2, "0"))) * UNITS_PER_CENT : null;
  const id = /^\d{1,9}$/.test(s) && !phone ? Number(s) : null;
  return { text: s, id, amount, refs: null };
}

/** `%` and `_` typed by staff are themselves. */
export const like = (v: string) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** `(a = ? OR b LIKE ? …)` over the given columns, for the parts of the search that apply. */
export function anyOf(s: MoneySearch, cols: { id?: string; refs?: string[]; amount?: string[]; text?: string[] }): Where | null {
  const parts: string[] = [];
  const params: (string | number)[] = [];
  if (s.id !== null && cols.id) {
    parts.push(`${cols.id} = ?`);
    params.push(s.id);
  }
  if (s.refs !== null && cols.refs) {
    for (const c of cols.refs) {
      parts.push(`${c} IN (${s.refs.map(() => "?").join(", ")})`);
      params.push(...s.refs);
    }
  }
  if (s.amount !== null && cols.amount) {
    for (const c of cols.amount) {
      parts.push(`${c} = ?`);
      params.push(s.amount);
    }
  }
  if (s.text && cols.text) {
    for (const c of cols.text) {
      parts.push(`${c} LIKE ?`);
      params.push(like(s.text));
    }
  }
  return parts.length ? { sql: `(${parts.join(" OR ")})`, params } : null;
}

/** The parts that apply (null: none), all of them: `a AND b …` with their parameters in order. */
export const join = (parts: (Where | string | null)[]): Where => {
  const kept = parts.filter((p): p is Where | string => p !== null);
  return { sql: kept.map((p) => (typeof p === "string" ? p : p.sql)).join(" AND "), params: kept.flatMap((p) => (typeof p === "string" ? [] : p.params)) };
};

export const inRange = (col: string, r: DateRange): Where => ({ sql: `${col} >= ? AND ${col} < ?`, params: [r.startMs, r.endMs] });

/* ---------- deposits ---------- */

const DEPOSIT_STATUS: Record<DepositView, string | null> = {
  review: "d.status = 'pending'",
  all: "",
  awaiting: "d.status = 'awaiting'",
  credited: "d.status = 'approved'",
  closed: "d.status IN ('rejected','expired')",
};
/** A request's number or reference pasted whole, or its old name: found in any period. */
const exactly = (s: MoneySearch | null) => s !== null && s.text === "" && (s.id !== null || s.refs !== null);

/**
 * The deposits list: deposits `d` with their members `u` (`n`, money in matched to a deposit, came from LINE notices,
 * read no more). null: nothing for this view. The waiting views ignore the period (nothing waiting may hide), and so
 * does a deposit's number.
 */
/**
 * The deposits list over deposits `d`, members `u` and bank notices `n`. `staffNotes`: the column of what staff typed
 * with a deposit they credited by hand exists (migration 43), so a search reads it too.
 */
export function depositWhere(f: MoneyList<DepositView>, o: { staffNotes?: boolean } = {}): { deposits: Where | null } {
  const s = parseMoneySearch(f.search, "DP");
  const exact = exactly(s);
  const period = f.view !== "review" && !exact;
  const dStatus = DEPOSIT_STATUS[f.view];
  const dSearch =
    s &&
    anyOf(s, {
      id: "d.id",
      refs: ["d.ref", "d.gateway_ref", "d.gateway_txn_id"],
      amount: ["d.amount"],
      text: ["u.name", "u.phone", "d.ref", "d.gateway_txn_id", "d.gateway_ref", "n.from_name", "n.from_account", ...(o.staffNotes ? ["d.staff_note"] : [])],
    });
  return {
    deposits: dStatus === null ? null : join(["u.is_simulated = 0", dStatus || null, period ? inRange("d.created_at", f.range) : null, dSearch]),
  };
}

/* ---------- withdrawals ---------- */

const WITHDRAWAL_STATUS: Record<WithdrawalView, string> = {
  pending: "w.status = 'pending'",
  all: "",
  paid: "w.status = 'approved'",
  rejected: "w.status = 'rejected'",
};

/** The withdrawals list over withdrawals `w` and members `u`; waiting ones whenever asked for, and a withdrawal's number in any period. */
export function withdrawalWhere(f: MoneyList<WithdrawalView>): Where {
  const s = parseMoneySearch(f.search, "WD");
  const exact = exactly(s);
  const period = f.view !== "pending" && !exact;
  return join([
    "u.is_simulated = 0",
    WITHDRAWAL_STATUS[f.view] || null,
    period ? inRange("w.created_at", f.range) : null,
    s &&
      anyOf(s, {
        id: "w.id",
        refs: ["w.ref", "w.payout_ref", "w.payout_txn_id"],
        amount: ["w.amount"],
        text: ["u.name", "u.phone", "w.ref", "w.bank_account", "w.bank_name", "w.transfer_ref", "w.payout_txn_id", "w.payout_ref"],
      }),
  ]);
}

/* ---------- every money movement ---------- */

/**
 * The all-transactions report's parts over the period: members' wallets `t` (with `u`), what games did to
 * members' balances `g` (game_moves, with `u`), the website's bank accounts `m` (with accounts `a`), and points `p` (with `u`); null for a
 * kind not shown. A search looks at members, references and notes as typed, and at an amount either way.
 */
export function allWhere(f: MoneyList<MoveKind>): Record<Exclude<MoveKind, "all">, Where | null> {
  const part = (kind: Exclude<MoveKind, "all">, time: string, base: string | null, amount: string, cols: string[]): Where | null =>
    f.view !== "all" && f.view !== kind ? null : join([base, inRange(time, f.range), searchEitherWay(f.search, amount, cols)]);
  return {
    wallet: part("wallet", "t.created_at", "u.is_simulated = 0", "t.amount", ["u.name", "u.phone", "t.ref", "t.note"]),
    game: part("game", "g.created_at", "u.is_simulated = 0", "g.amount", ["u.name", "u.phone", "g.txn_id", "g.product_id", "g.request_id"]),
    bank: part("bank", "m.created_at", null, "m.amount", ["m.ref", "m.note", "a.account_no", "a.account_name"]),
    points: part("points", "p.created_at", "u.is_simulated = 0", "p.amount", ["u.name", "u.phone", "p.ref", "p.note"]),
  };
}

/** An amount of money typed (dollars), in stored units; null for anything else, a phone number among them. */
const moneyAmount = (s: string) => parseMoneySearch(s, "DP")?.amount ?? null;

/**
 * The search over one kind of movement: the text as typed, and an amount typed as a credit or a debit of it.
 * `amountOf` reads what was typed as an amount (money by default).
 */
export function searchEitherWay(raw: string, amountCol: string, cols: string[], amountOf: (s: string) => number | null = moneyAmount): Where | null {
  const s = raw.trim();
  if (!s) return null;
  const amount = amountOf(s);
  const parts: string[] = [];
  const params: (string | number)[] = [];
  if (amount !== null) {
    parts.push(`${amountCol} = ? OR ${amountCol} = ?`);
    params.push(amount, -amount);
  }
  // A UUID is looked for in both of its forms: some systems store it without hyphens, request numbers have them.
  for (const c of cols) {
    for (const form of uuidForms(s)) {
      parts.push(`${c} LIKE ?`);
      params.push(like(form));
    }
  }
  return { sql: `(${parts.join(" OR ")})`, params };
}
