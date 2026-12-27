/**
 * The filters of the list reports (/reports/<id>): which ones each report takes, read from the address and checked
 * (a value not among a report's choices is ignored, so the report is not filtered by it), and written back into
 * links. Every value reaches SQL as a parameter; the builders turn them into their WHERE (rows and totals alike).
 * The summary reports (the whole site's figures) take none.
 */
import { like, type Where } from "@/domain/money-lists";
import type { ReportId } from "@/domain/reports";

export type ReportFilter = { kind?: string; status?: string; event?: string; product?: string; promo?: number; staff?: number; q?: string };

/** What a report can be filtered by: its views (kinds or events), a status, a game provider, a promotion, a staff member, a search. */
export type FilterSpec = {
  kinds?: readonly string[];
  statuses?: readonly string[];
  events?: readonly string[];
  product?: true;
  promo?: true;
  staff?: true;
  search?: true;
};

const SEARCH: FilterSpec = { search: true };

export const REPORT_FILTERS: Partial<Record<ReportId, FilterSpec>> = {
  // Staff credit adjustments ("adjust": the member page's add and deduct) are always done, so "approved" only.
  finance: { kinds: ["deposit", "withdraw", "adjust"], statuses: ["pending", "approved", "rejected"], search: true },
  // Settled, waiting for the result, gone back, and the tips and moves in and out of a game: every status, each once.
  bets: { product: true, statuses: ["settled", "open", "back", "moves"], search: true },
  points: { kinds: ["earned", "spent", "adjust"], search: true },
  promoclaims: { promo: true, search: true },
  vouchers: SEARCH,
  memberedits: { kinds: ["update", "status", "password"], staff: true, search: true },
  signins: { events: ["login_failed", "login_locked"], search: true },
  wheel: SEARCH,
  checkins: SEARCH,
  missions: SEARCH,
  redemptions: SEARCH,
  levelups: SEARCH,
  welcome: SEARCH,
  commissions: SEARCH,
  weeklycashback: SEARCH,
  firstdeposits: SEARCH,
  nodeposit: SEARCH,
  turnover: SEARCH,
  referrers: SEARCH,
};

/** The longest search kept, as the lists keep it. */
export const SEARCH_MAX = 60;

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").trim();
const ID = /^[1-9]\d{0,8}$/;
/** A game provider's code as the games store it (letters, digits, _ and -). */
const PRODUCT = /^[A-Za-z0-9_-]{1,40}$/;

/** A report's filters in the address, checked against its choices; what it does not take is left out. */
export function parseReportFilter(id: ReportId, params: Params): ReportFilter {
  const spec = REPORT_FILTERS[id];
  if (!spec) return {};
  const f: ReportFilter = {};
  const among = (key: string, list: readonly string[] | undefined) => {
    const v = first(params[key]);
    return list?.includes(v) ? v : undefined;
  };
  const kind = among("kind", spec.kinds);
  if (kind) f.kind = kind;
  const event = among("event", spec.events);
  if (event) f.event = event;
  const status = among("status", spec.statuses);
  if (status) f.status = status;
  const product = first(params.product);
  if (spec.product && PRODUCT.test(product)) f.product = product;
  const promo = first(params.promo);
  if (spec.promo && ID.test(promo)) f.promo = Number(promo);
  const staff = first(params.staff);
  if (spec.staff && ID.test(staff)) f.staff = Number(staff);
  const q = first(params.q).slice(0, SEARCH_MAX).trim();
  if (spec.search && q) f.q = q;
  return f;
}

const KEYS = ["kind", "event", "status", "product", "promo", "staff", "q"] as const;

/** The filter's address parameters: only what is set. */
export function filterParams(f: ReportFilter): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KEYS) {
    const v = f[k];
    if (v !== undefined && v !== "") out[k] = String(v);
  }
  return out;
}

export type FilterChoice = { id: string; label: string };
/** Each filter's choices with their words: the report's own (kinds, events, statuses) and those read from the database. */
export type FilterChoices = {
  kinds?: FilterChoice[];
  events?: FilterChoice[];
  statuses?: FilterChoice[];
  products?: FilterChoice[];
  promos?: FilterChoice[];
  staff?: FilterChoice[];
};

const CHOICES_OF = { kind: "kinds", event: "events", status: "statuses", product: "products", promo: "promos", staff: "staff" } as const;

/** The filter without a provider, promotion or staff member that is not among the database's choices (typed into the address). */
export function withinChoices(f: ReportFilter, choices: FilterChoices): ReportFilter {
  const out = { ...f };
  for (const k of ["product", "promo", "staff"] as const) {
    if (out[k] !== undefined && !choices[CHOICES_OF[k]]?.some((c) => c.id === String(out[k]))) delete out[k];
  }
  return out;
}

/** The filters set, in words ("ถอน · ปฏิเสธ · ค้นหา "Dara""): each by its choice's label, then the search in `searched` ({q}). */
export function filterText(f: ReportFilter, choices: FilterChoices, searched: string): string {
  const parts = (Object.keys(CHOICES_OF) as (keyof typeof CHOICES_OF)[]).flatMap((k) => {
    const v = f[k];
    const label = v === undefined ? undefined : choices[CHOICES_OF[k]]?.find((c) => c.id === String(v))?.label;
    return label ? [label] : [];
  });
  const q = f.q;
  if (q) parts.push(searched.replace("{q}", () => q));
  return parts.join(" · ");
}

/**
 * A search over `cols` (what was typed found anywhere in them, % and _ as themselves) and `exact` (equal to it, as a
 * pasted id): `(a LIKE ? OR b LIKE ? OR c = ?)`; null without a search.
 */
export function searchWhere(q: string | undefined, cols: readonly string[], exact: readonly string[] = []): Where | null {
  if (!q || cols.length + exact.length === 0) return null;
  return {
    sql: `(${[...cols.map((c) => `${c} LIKE ?`), ...exact.map((c) => `${c} = ?`)].join(" OR ")})`,
    params: [...cols.map(() => like(q)), ...exact.map(() => q)],
  };
}

/** A member's name and phone, as every list report searches them (its members `u`). */
export const MEMBER_SEARCH = ["u.name", "u.phone"] as const;
