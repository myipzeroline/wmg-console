/**
 * The member list's address: search, status tab, order (always highest or newest first), page, and the filters
 * for one referrer's friends (level 1, or level 2: their friends' friends) and one sign-up source (0: none given).
 */

export const MEMBER_STATUSES = ["all", "active", "suspended", "closed"] as const;
export const MEMBER_SORTS = ["joined", "balance", "bets", "login", "updated"] as const;
/** Rows per page staff can choose; the first is the default. */
export const MEMBER_PAGE_SIZES = [50, 20, 100, 200] as const;

export type MemberStatusFilter = (typeof MEMBER_STATUSES)[number];
export type MemberSort = (typeof MEMBER_SORTS)[number];

export interface MemberListView {
  q: string;
  status: MemberStatusFilter;
  sort: MemberSort;
  limit: number;
  page: number;
  /** only the members this member referred (null: everyone) */
  ref: number | null;
  /** 1: referred by `ref` directly; 2: by one of `ref`'s own referees */
  refLevel: 1 | 2;
  /** only the members who named this sign-up source; 0: those who named none (null: everyone) */
  source: number | null;
}

const oneOf = <T extends string>(list: readonly T[], value: unknown): T => list.find((x) => x === value) ?? list[0];

const idOf = (v: unknown, zero = false): number | null => {
  if (typeof v !== "string" || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n > 0 || (zero && n === 0) ? n : null;
};

export function parseMemberList(params: Record<string, string | string[] | undefined>): MemberListView {
  const page = Number(params.page);
  const ref = idOf(params.ref);
  return {
    q: typeof params.q === "string" ? params.q.trim().slice(0, 40) : "",
    status: oneOf(MEMBER_STATUSES, params.status),
    sort: oneOf(MEMBER_SORTS, params.sort),
    limit: MEMBER_PAGE_SIZES.find((n) => String(n) === params.limit) ?? MEMBER_PAGE_SIZES[0],
    page: Number.isInteger(page) && page > 0 ? page : 1,
    ref,
    refLevel: ref !== null && params.level === "2" ? 2 : 1,
    source: idOf(params.source, true),
  };
}

/** The address for this view with `change` applied; anything but a page change goes back to page 1. */
export function memberListHref(view: MemberListView, change: Partial<MemberListView> = {}): string {
  const next = { ...view, ...(Object.keys(change).length > 0 ? { page: 1 } : {}), ...change };
  const query = new URLSearchParams();
  if (next.q) query.set("q", next.q);
  if (next.status !== "all") query.set("status", next.status);
  if (next.sort !== "joined") query.set("sort", next.sort);
  if (next.limit !== MEMBER_PAGE_SIZES[0]) query.set("limit", String(next.limit));
  if (next.ref !== null) query.set("ref", String(next.ref));
  if (next.ref !== null && next.refLevel === 2) query.set("level", "2");
  if (next.source !== null) query.set("source", String(next.source));
  if (next.page > 1) query.set("page", String(next.page));
  const s = query.toString();
  return s ? `/members?${s}` : "/members";
}

/** LIKE's own wildcards typed in the box, taken literally. */
const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The search box as a condition on users u: the phone, the name or the invite code; and when it is a number of
 * 4 digits or more (dashes and spaces allowed), the phone and the bank account by their digits, so
 * 123-4-56789-0 finds an account saved as 1234567890 and the other way round. Null when nothing is typed.
 */
export function memberSearchWhere(q: string): { sql: string; params: string[] } | null {
  if (!q) return null;
  const like = `%${literal(q)}%`;
  const parts = ["u.phone LIKE ?", "u.name LIKE ?", "u.ref_code = ?"];
  const params = [like, like, q.toUpperCase()];
  const digits = q.replace(/[\s-]/g, "");
  if (/^\d{4,}$/.test(digits)) {
    parts.push("u.phone LIKE ?", "REPLACE(REPLACE(u.bank_account, '-', ''), ' ', '') LIKE ?");
    params.push(`%${digits}%`, `%${digits}%`);
  }
  return { sql: `(${parts.join(" OR ")})`, params };
}

/** The referrer and source filters as a condition on users u; null when neither is set. */
export function memberFilterWhere(view: Pick<MemberListView, "ref" | "refLevel" | "source">): { sql: string; params: number[] } | null {
  const parts: string[] = [];
  const params: number[] = [];
  if (view.ref !== null) {
    parts.push(view.refLevel === 2 ? "u.upline2_id = ?" : "u.upline1_id = ?");
    params.push(view.ref);
  }
  if (view.source === 0) parts.push("u.signup_source_id IS NULL");
  else if (view.source !== null) {
    parts.push("u.signup_source_id = ?");
    params.push(view.source);
  }
  return parts.length ? { sql: parts.join(" AND "), params } : null;
}
