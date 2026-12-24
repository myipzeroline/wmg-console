/**
 * Which deposit account a member is given when they start a bank-transfer deposit, as staff set it on the
 * bank accounts page. Accounts are tried in the order staff set; the member gets the first one that is in
 * use, shown at this time of day (Bangkok), open to the member's group and, while the daily cap is switched
 * on, still has room today for the amount. An account with nothing set is for everyone, all day, with no
 * cap: what every account did before these rules. Pure: callers read the rows and today's totals.
 *
 * The member site keeps a copy of this file (genz-app src/server/rules/deposit-accounts.ts) to choose the
 * account; the back office shows staff with it who is given which account. Change both together.
 */

import { unitsOfDollars } from "@/lib/credits";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Bangkok is UTC+7, with no daylight saving. */
const BKK = 7 * 60 * MINUTE;

/** A member is in exactly one group: the first of these that fits. */
export const MEMBER_GROUPS = ["new", "vip", "regular", "general"] as const;
export type MemberGroup = (typeof MEMBER_GROUPS)[number];
export const isMemberGroup = (v: unknown): v is MemberGroup => (MEMBER_GROUPS as readonly unknown[]).includes(v);

/** How members are sorted into groups, and whether accounts stop at their daily cap (settings key `depositRules`). */
export interface DepositRules {
  /** an account whose deposits today reach its cap is skipped until Bangkok midnight; the next one takes over */
  capOn: boolean;
  /** new: signed up at most this many days ago, or no deposit credited yet (0: only the latter) */
  newDays: number;
  /** VIP: at this VIP level or above (0 is the first tier); while levels are switched off nobody is */
  vipLevel: number;
  /** regular: at least this many deposits credited in the last `regularDays` days */
  regularCount: number;
  regularDays: number;
}

export const DEFAULT_DEPOSIT_RULES: DepositRules = { capOn: true, newDays: 7, vipLevel: 2, regularCount: 5, regularDays: 30 };

/** The numbers staff may set, inclusive. The highest VIP level is the last tier the levels page has. */
export const RULE_LIMITS = { newDays: [0, 365], regularCount: [1, 1000], regularDays: [1, 365] } as const;

const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const wholeOf = (v: unknown): number | null => {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return isWhole(n) ? n : null;
};
const within = (n: number | null, [min, max]: readonly [number, number]) => n !== null && n >= min && n <= max;

/** The stored setting, each malformed or missing field read as its default. */
export function readDepositRules(v: unknown): DepositRules {
  const s = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = (key: keyof typeof RULE_LIMITS) => {
    const n = wholeOf(s[key]);
    return within(n, RULE_LIMITS[key]) ? n! : DEFAULT_DEPOSIT_RULES[key];
  };
  const vip = wholeOf(s.vipLevel);
  return {
    capOn: typeof s.capOn === "boolean" ? s.capOn : DEFAULT_DEPOSIT_RULES.capOn,
    newDays: pick("newDays"),
    vipLevel: vip !== null && vip >= 0 && vip <= 99 ? vip : DEFAULT_DEPOSIT_RULES.vipLevel,
    regularCount: pick("regularCount"),
    regularDays: pick("regularDays"),
  };
}

/** Staff's group settings, checked. `tiers`: how many VIP levels there are. */
export function parseDepositRules(
  input: { capOn?: unknown; newDays?: unknown; vipLevel?: unknown; regularCount?: unknown; regularDays?: unknown },
  tiers: number,
): { ok: true; value: DepositRules } | { ok: false; error: keyof DepositRules } {
  if (typeof input?.capOn !== "boolean") return { ok: false, error: "capOn" };
  const newDays = wholeOf(input.newDays);
  if (!within(newDays, RULE_LIMITS.newDays)) return { ok: false, error: "newDays" };
  const vipLevel = wholeOf(input.vipLevel);
  if (vipLevel === null || vipLevel < 0 || vipLevel >= Math.max(1, tiers)) return { ok: false, error: "vipLevel" };
  const regularCount = wholeOf(input.regularCount);
  if (!within(regularCount, RULE_LIMITS.regularCount)) return { ok: false, error: "regularCount" };
  const regularDays = wholeOf(input.regularDays);
  if (!within(regularDays, RULE_LIMITS.regularDays)) return { ok: false, error: "regularDays" };
  return { ok: true, value: { capOn: input.capOn, newDays: newDays!, vipLevel, regularCount: regularCount!, regularDays: regularDays! } };
}

/** What a member's group is decided from. */
export interface MemberFacts {
  /** users.created_at */
  signedUpAt: number;
  /** deposits credited ever, and in the last `regularDays` days */
  credited: number;
  creditedRecently: number;
  /** VIP level (0 is the first tier); null while levels are switched off */
  level: number | null;
}

export function memberGroup(f: MemberFacts, r: DepositRules, now: number): MemberGroup {
  if (f.credited <= 0 || now - f.signedUpAt < r.newDays * DAY) return "new";
  if (f.level !== null && f.level >= r.vipLevel) return "vip";
  if (f.creditedRecently >= r.regularCount) return "regular";
  return "general";
}

/** A daily window, in minutes after Bangkok midnight. `until` before `from` runs across midnight. */
export interface ShowHours {
  from: number;
  until: number;
}

/** What staff set on one deposit account. */
export interface AccountRules {
  /** the groups given this account; null: every group */
  groups: MemberGroup[] | null;
  /** when it is shown; null: all day */
  hours: ShowHours | null;
  /** the most its deposits may add up to in one Bangkok day, in satang; null: no cap */
  dailyCap: number | null;
}

export const NO_RULES: AccountRules = { groups: null, hours: null, dailyCap: null };

/** The highest daily cap accepted, in baht. */
export const MAX_CAP_BAHT = 100_000_000;
const MINUTES_A_DAY = 24 * 60;
const isMinute = (n: number | null): n is number => n !== null && n >= 0 && n < MINUTES_A_DAY;

/** The columns rules are stored in (bank_accounts.show_groups, show_from, show_until, daily_cap). */
export interface StoredRules {
  show_groups: string | null;
  show_from: number | null;
  show_until: number | null;
  daily_cap: number | null;
}

/**
 * The rules of a bank_accounts row, anything malformed read as not set. A row read before the back office
 * has added the columns has none of them: no rules, as before.
 */
export function readAccountRules(row: { show_groups?: unknown; show_from?: unknown; show_until?: unknown; daily_cap?: unknown }): AccountRules {
  const parts = typeof row.show_groups === "string" ? row.show_groups.split(",") : [];
  const groups = MEMBER_GROUPS.filter((g) => parts.includes(g));
  const from = wholeOf(row.show_from);
  const until = wholeOf(row.show_until);
  const cap = wholeOf(row.daily_cap);
  return {
    groups: groups.length > 0 && groups.length < MEMBER_GROUPS.length ? groups : null,
    hours: isMinute(from) && isMinute(until) && from !== until ? { from, until } : null,
    dailyCap: cap !== null && cap > 0 && cap <= unitsOfDollars(MAX_CAP_BAHT) ? cap : null,
  };
}

export function storedAccountRules(r: AccountRules): StoredRules {
  return {
    show_groups: r.groups ? MEMBER_GROUPS.filter((g) => r.groups!.includes(g)).join(",") : null,
    show_from: r.hours?.from ?? null,
    show_until: r.hours?.until ?? null,
    daily_cap: r.dailyCap,
  };
}

/** The same rules, whatever order the groups were ticked in. */
export const sameRules = (a: AccountRules, b: AccountRules) => {
  const x = storedAccountRules(a);
  const y = storedAccountRules(b);
  return x.show_groups === y.show_groups && x.show_from === y.show_from && x.show_until === y.show_until && x.daily_cap === y.daily_cap;
};

/** "08:00" for 480. */
export const clockText = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** 480 for "08:00" or "8:00"; null for anything else. */
export function readClock(text: unknown): number | null {
  const m = typeof text === "string" ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export type AccountRulesInput = { groups?: unknown; allDay?: unknown; from?: unknown; until?: unknown; cap?: unknown };
export type RulesProblem = "groups" | "hours" | "cap";

/** Whole baht, with or without thousands separators: "100000", "100,000". */
const BAHT = /^(\d+|\d{1,3}(,\d{3})+)$/;

/**
 * Staff's form, checked: at least one group (all of them: everyone), all day or a from–until window that is
 * not empty, and a cap in whole baht (empty: none).
 */
export function parseAccountRules(input: AccountRulesInput): { ok: true; value: AccountRules } | { ok: false; error: RulesProblem } {
  const ticked = Array.isArray(input?.groups) ? MEMBER_GROUPS.filter((g) => (input.groups as unknown[]).includes(g)) : [];
  if (ticked.length === 0) return { ok: false, error: "groups" };
  let hours: ShowHours | null = null;
  if (input.allDay !== true) {
    const from = readClock(input.from);
    const until = readClock(input.until);
    if (from === null || until === null || from === until) return { ok: false, error: "hours" };
    hours = { from, until };
  }
  const text = typeof input.cap === "string" ? input.cap.trim() : input.cap == null ? "" : String(input.cap);
  let dailyCap: number | null = null;
  if (text !== "") {
    const baht = Number(text.replace(/,/g, ""));
    if (!BAHT.test(text) || !Number.isSafeInteger(baht) || baht < 1 || baht > MAX_CAP_BAHT) return { ok: false, error: "cap" };
    dailyCap = unitsOfDollars(baht);
  }
  return { ok: true, value: { groups: ticked.length === MEMBER_GROUPS.length ? null : ticked, hours, dailyCap } };
}

/** How far into its Bangkok day `ms` is, in ms. */
const intoDay = (ms: number) => (((ms + BKK) % DAY) + DAY) % DAY;
/** Minutes after Bangkok midnight at `ms`. */
export const bangkokMinute = (ms: number) => Math.floor(intoDay(ms) / MINUTE);
/** Epoch ms of the Bangkok midnight that started the day containing `ms`: where the daily cap starts counting. */
export const bangkokDayStart = (ms: number) => ms - intoDay(ms);

export function shownAt(hours: ShowHours | null, ms: number): boolean {
  if (!hours) return true;
  const m = bangkokMinute(ms);
  return hours.from < hours.until ? m >= hours.from && m < hours.until : m >= hours.from || m < hours.until;
}

/**
 * What counts against an account's daily cap: its deposits since Bangkok midnight that are credited, waiting
 * for staff, or still open for the member to pay. An open one keeps its room until it expires, so members
 * paying at the same moment cannot together go past the cap. The `?` is now (epoch ms).
 */
export const COUNTS_TODAY = "(status IN ('approved', 'pending') OR (status = 'awaiting' AND expires_at > ?))";

export interface DepositAccount {
  id: number;
  active: boolean;
  rules: AccountRules;
}

export const capApplies = (a: DepositAccount, r: DepositRules) => r.capOn && a.rules.dailyCap !== null;

/** No room today: the cap is reached, or `amount` (satang, the whole baht asked for) would go past it. */
export const isFull = (a: DepositAccount, r: DepositRules, used: number, amount = 0) =>
  capApplies(a, r) && (used >= a.rules.dailyCap! || used + Math.max(0, amount) > a.rules.dailyCap!);

export type Skip = "off" | "group" | "hours" | "full";

/**
 * Why `a` is not given to a member of `group` now, or null when it is. A null group skips that check (the
 * back office asking about the account itself). `used`: what the account has taken today (COUNTS_TODAY).
 */
export function skipReason(a: DepositAccount, group: MemberGroup | null, now: number, r: DepositRules, used: number, amount = 0): Skip | null {
  if (!a.active) return "off";
  if (group !== null && a.rules.groups !== null && !a.rules.groups.includes(group)) return "group";
  if (!shownAt(a.rules.hours, now)) return "hours";
  if (isFull(a, r, used, amount)) return "full";
  return null;
}

/** The account a member of `group` is given now for `amount` (0: any), from `accounts` in staff's order; null: none. */
export function pickAccount<A extends DepositAccount>(
  accounts: readonly A[],
  group: MemberGroup | null,
  now: number,
  r: DepositRules,
  used: (id: number) => number,
  amount = 0,
): A | null {
  return accounts.find((a) => skipReason(a, group, now, r, used(a.id), amount) === null) ?? null;
}

/** For staff: the account each group is given now. Null: that group cannot deposit by bank transfer now. */
export function accountByGroup<A extends DepositAccount>(
  accounts: readonly A[],
  now: number,
  r: DepositRules,
  used: (id: number) => number,
): Record<MemberGroup, A | null> {
  return Object.fromEntries(MEMBER_GROUPS.map((g) => [g, pickAccount(accounts, g, now, r, used)])) as Record<MemberGroup, A | null>;
}

/** Whether any account is kept from some group: only then does a member's group need working out. */
export const groupsMatter = (accounts: readonly DepositAccount[]) => accounts.some((a) => a.active && a.rules.groups !== null);
