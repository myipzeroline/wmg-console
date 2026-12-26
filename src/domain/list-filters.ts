/** Filters of the back office's list pages: read from the address, turned into SQL, written back into links. */
import { addDays, dayKey, MINUTE, minuteKey } from "@/core/rules/time";
import { rangeEdge } from "@/domain/periods";

export const LIST_PAGE = 50;

type Params = Record<string, string | string[] | undefined>;

const reader = (params: Params) => (key: string) => {
  const v = params[key];
  return typeof v === "string" ? v.trim() : "";
};
const pageOf = (v: string) => (/^[1-9]\d{0,8}$/.test(v) ? Number(v) : 1);
/** `%` and `_` typed by staff are themselves. */
const likeText = (v: string) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const query = (entries: [string, string][]) => {
  const p = new URLSearchParams(entries.filter(([, v]) => v));
  return p.size ? `?${p}` : "";
};
const pageEntry = (page: number): [string, string] => ["page", page > 1 ? String(page) : ""];

/* ---------- the ledger ---------- */

export const TX_TYPES = [
  "deposit", "bonus", "withdraw", "withdraw_refund", "game_in", "game_out", "cashback_earn",
  "cashback_claim", "aff_earn", "aff_transfer", "voucher", "adjust", "game", "level_bonus", "held_release", "cap_cut",
] as const;
export const WALLETS = ["balance", "cashback", "affiliate", "held"] as const;

export interface LedgerFilter {
  /** the first and the last minute shown, Bangkok "YYYY-MM-DDTHH:MM" (the last counted in full) */
  from: string;
  to: string;
  type: (typeof TX_TYPES)[number] | "";
  wallet: (typeof WALLETS)[number] | "";
  search: string;
  page: number;
}

/**
 * The ledger's filter in the address. The period's ends are days or minutes (periods.ts rangeEdge): to the end
 * of today and from 6 days before its end unless chosen; ends typed the wrong way round are swapped.
 */
export function parseLedgerFilter(params: Params, today: string): LedgerFilter {
  const text = reader(params);
  const to = rangeEdge(text("to"), "to") !== null ? text("to") : today;
  const from = rangeEdge(text("from"), "from") !== null ? text("from") : addDays(dayKey(rangeEdge(to, "to")! - 1), -6);
  const ordered = rangeEdge(from, "from")! < rangeEdge(to, "to")!;
  const start = ordered ? rangeEdge(from, "from")! : rangeEdge(to, "from")!;
  const end = ordered ? rangeEdge(to, "to")! : rangeEdge(from, "to")!;
  return {
    from: minuteKey(start),
    to: minuteKey(end - MINUTE),
    type: TX_TYPES.find((t) => t === text("type")) ?? "",
    wallet: WALLETS.find((w) => w === text("wallet")) ?? "",
    search: text("q").slice(0, 40),
    page: pageOf(text("page")),
  };
}

/** The WHERE clause over transactions `t` and users `u`. */
export function ledgerWhere(f: LedgerFilter): { sql: string; params: (string | number)[] } {
  const parts = ["u.is_simulated = 0", "t.created_at >= ? AND t.created_at < ?"];
  const params: (string | number)[] = [rangeEdge(f.from, "from") ?? 0, rangeEdge(f.to, "to") ?? 0];
  if (f.type) {
    parts.push("t.type = ?");
    params.push(f.type);
  }
  if (f.wallet) {
    parts.push("t.wallet = ?");
    params.push(f.wallet);
  }
  if (f.search) {
    parts.push("(t.ref LIKE ? OR u.phone LIKE ? OR u.name LIKE ?)");
    const like = likeText(f.search);
    params.push(like, like, like);
  }
  return { sql: parts.join(" AND "), params };
}

/** The period's ends in links: days when it is whole days, else minutes. */
const ledgerEnds = (f: LedgerFilter): [string, string] =>
  f.from.endsWith("T00:00") && f.to.endsWith("T23:59") ? [f.from.slice(0, 10), f.to.slice(0, 10)] : [f.from, f.to];

export const ledgerQuery = (f: LedgerFilter) => {
  const [from, to] = ledgerEnds(f);
  return query([["from", from], ["to", to], ["type", f.type], ["wallet", f.wallet], ["q", f.search], pageEntry(f.page)]);
};

/* ---------- referrals ---------- */

export interface ReferralFilter {
  search: string;
  page: number;
}

export function parseReferralFilter(params: Params): ReferralFilter {
  const text = reader(params);
  return { search: text("q").slice(0, 40), page: pageOf(text("page")) };
}

export const referralQuery = (f: ReferralFilter) => query([["q", f.search], pageEntry(f.page)]);
