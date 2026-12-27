/**
 * The credit guard: while a member is under a condition (a promotion's bonus, claimed cashback or referral earnings,
 * credit from an activity), no new credit reaches their main balance, so new money never mixes with credit still
 * under conditions.
 * They are free of it once their credit falls under the line staff set ("busted": the condition and the turnover
 * left are cleared), or, when staff allow it, once a promotion's or activity's turnover is done. Meanwhile deposits
 * and prizes wait as held credit ("เครดิตรอเติม"), which the member tops up themselves once free; credit the member
 * asks for (claims, coupons, the wheel, the shop, the welcome reward) is refused. Settings key `guard` (settings
 * page). Pure.
 *
 * With the guard on, a bonus (a deposit promotion's, a coupon, claimed cashback or referral earnings) goes only to a
 * member whose credit is under the line, and while a bonus's turnover is owed the member starts no deposit. A
 * withdrawal cap (อั้นถอน: the credit the bonus came with, a promotion's deposit, times the multiple staff set) is
 * kept with the condition the bonus starts; a withdrawal takes no more than the cap less what was withdrawn under
 * that condition, and what is above it is cut.
 *
 * The member site keeps a copy of this file (src/server/rules/credit-guard.ts there); change both together.
 */

export const GUARD_SOURCES = ["promotion", "cashback", "affiliate", "activity"] as const;
export type GuardSource = (typeof GUARD_SOURCES)[number];
export const isGuardSource = (v: unknown): v is GuardSource => (GUARD_SOURCES as readonly unknown[]).includes(v);

export interface GuardSettings {
  enabled: boolean;
  /** stored units: credit under this frees the member (busted) */
  threshold: number;
  /** which credit puts a member under a condition */
  sources: Record<GuardSource, boolean>;
  /** a promotion's or activity's turnover done frees the member too (off: only the line does) */
  turnoverFrees: boolean;
}

/** Off until staff switch it on; the line at $1 (10 credits at 10 credits a dollar); only the line frees. */
export const DEFAULT_GUARD: GuardSettings = {
  enabled: false,
  threshold: 1_000,
  sources: { promotion: true, cashback: true, affiliate: true, activity: true },
  turnoverFrees: false,
};

/** The highest line staff may set: a million dollars at 10 credits a dollar. */
export const GUARD_THRESHOLD_MAX = 1_000_000_000;

/** What is stored, field by field over the defaults. */
export function readGuard(v: unknown): GuardSettings {
  const s = (v && typeof v === "object" ? v : {}) as { enabled?: unknown; threshold?: unknown; sources?: unknown; turnoverFrees?: unknown };
  const threshold = typeof s.threshold === "number" && Number.isInteger(s.threshold) && s.threshold >= 0 && s.threshold <= GUARD_THRESHOLD_MAX ? s.threshold : DEFAULT_GUARD.threshold;
  const given = (s.sources && typeof s.sources === "object" ? s.sources : {}) as Record<string, unknown>;
  const sources = Object.fromEntries(GUARD_SOURCES.map((k) => [k, typeof given[k] === "boolean" ? given[k] : DEFAULT_GUARD.sources[k]])) as Record<GuardSource, boolean>;
  return { enabled: s.enabled === true, threshold, sources, turnoverFrees: s.turnoverFrees === true };
}

/** Credit from this source puts the member under a condition (the guard on, the source switched on). */
export const sourceOn = (g: GuardSettings, source: string | null | undefined): source is GuardSource => g.enabled && isGuardSource(source) && g.sources[source];

/**
 * Why a condition ended: "bust", the credit fell under the line (the turnover left is cleared with it);
 * "turnover", the condition's turnover is done; "off", the guard or the condition's source was switched off;
 * "staff", lifted by hand.
 */
export type Release = "bust" | "turnover" | "off" | "staff";
export type GuardState = { bound: boolean; release: Exclude<Release, "staff"> | null };

/** Claimed cashback and referral earnings have no turnover of their own: only the line frees the member of them. */
const NO_TURNOVER: readonly string[] = ["cashback", "affiliate"];

/**
 * Whether the member is bound now. `credit`: the main balance, with Pussy888's and 918Kiss's credit when the main
 * balance alone is under the line; null when a game's could not be read (the member stays bound: never freed on a
 * guess). `capped`: the condition carries a withdrawal cap, which turnover done must not end before the withdrawal.
 */
export function guardState(g: GuardSettings, m: { source: string | null; credit: number | null; turnover: number; capped?: boolean }): GuardState {
  if (!m.source) return { bound: false, release: null };
  if (!sourceOn(g, m.source)) return { bound: false, release: "off" };
  if (g.turnoverFrees && !m.capped && !NO_TURNOVER.includes(m.source) && m.turnover <= 0) return { bound: false, release: "turnover" };
  if (m.credit !== null && m.credit < g.threshold) return { bound: false, release: "bust" };
  return { bound: true, release: null };
}

/**
 * Whether the games' credit has to be read to know: only when the main balance alone is under the line (the
 * games can only add to it). Bound by the main balance alone, or free for another reason: no need.
 */
export const needsGames = (g: GuardSettings, m: { source: string | null; main: number; turnover: number; capped?: boolean }) =>
  guardState(g, { source: m.source, credit: m.main, turnover: m.turnover, capped: m.capped }).release === "bust";

/**
 * Whether the games' credit has to be read: as the condition needs it (`needsGames`), or, to judge a bonus of a kind
 * switched on (`bonusFrom`), whenever the main balance alone is under the line, condition or not. `less`: a deposit
 * already in the balance the bonus is judged without (a promotion given late): the games are read when the balance
 * less it is under the line.
 */
export const gamesWanted = (g: GuardSettings, m: { source: string | null; main: number; turnover: number; capped?: boolean }, bonusFrom?: GuardSource, less = 0) =>
  needsGames(g, m) || (bonusFrom !== undefined && sourceOn(g, bonusFrom) && m.main - Math.max(0, less) < g.threshold);

/**
 * Whether this kind of bonus is refused now: the guard and the kind are on and the member's credit (as `guardState`
 * takes it, the games' counted when the main balance alone is under the line) is at or above the line, or unknown.
 */
export const bonusBlocked = (g: GuardSettings, source: GuardSource, credit: number | null): boolean => sourceOn(g, source) && (credit === null || credit >= g.threshold);

/** Whether the member may not start a deposit now: bound, with a bonus's turnover still owed. */
export const depositBlocked = (g: GuardSettings, m: { source: string | null; credit: number; turnover: number; capped?: boolean }): boolean =>
  guardState(g, m).bound && m.turnover > 0;

/** The highest withdrawal-cap multiple staff may set (0: no cap). */
export const CAP_X_MAX = 1000;
export const isCapX = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= CAP_X_MAX;

/** The withdrawal cap (stored units) a bonus brings: its base times the multiple; null for none (0 times, or no base). */
export function withdrawCap(base: number, x: number): number | null {
  if (!isCapX(x) || x === 0 || !Number.isSafeInteger(base) || base <= 0) return null;
  return base * x;
}

/**
 * A withdrawal under a capped condition: the room left (the cap less what was withdrawn under the condition, plus the
 * member's own money refunded into the balance meanwhile from a withdrawal made before the condition began) and the
 * part of the balance above it, which is cut. All stored units.
 */
export function capCut(balance: number, cap: number, withdrawn: number, refunded = 0): { room: number; cut: number } {
  const room = Math.max(0, cap + Math.max(0, refunded) - Math.max(0, withdrawn));
  return { room, cut: Math.max(0, balance - room) };
}

/**
 * Whether a deposit is too much to take a promotion with a fixed withdrawal most (`most`, stored units; 0: none): a cap
 * below the deposit would cut the member's own money at withdrawal, so such a deposit takes no promotion. `amount`:
 * what the member asked to deposit (payments/rules askedAmount).
 */
export function depositOverMost(amount: number, most: number): boolean {
  return Number.isSafeInteger(most) && most > 0 && amount > most;
}

/**
 * Whether stored units can be the guard's line: whole, at least `least` (one withdrawal step: a member who withdraws
 * everything keeps less than that, so is always freed) and at most GUARD_THRESHOLD_MAX.
 */
export function isGuardLine(units: number, least: number): boolean {
  return Number.isSafeInteger(units) && units >= Math.max(1, least) && units <= GUARD_THRESHOLD_MAX;
}

/** A member's Pussy888 or 918Kiss account as read for their credit: what it holds, gone from the game (none), or silent. */
export type GameRead = { state: "credit"; credit: number } | { state: "gone" } | { state: "silent" };

/**
 * How long the guard waits for Pussy888's and 918Kiss's answers (ms). Each call has its own longer timeout, and an
 * account is asked twice when it looks gone; past this the credit is unknown, so a deposit's approval never waits
 * half a minute on a slow game (unknown keeps a member bound and takes no bonus, as a silent game does).
 */
export const GAME_READ_MS = 8_000;

/** What `work` settles with, or `late` if it takes longer than `ms`. */
export function withinTime<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** The games' credit with money on its way to them (stored units); null when a game did not answer (never guessed). */
export function gamesCreditOf(reads: readonly GameRead[], flying: number): number | null {
  let sum = flying;
  for (const r of reads) {
    if (r.state === "silent") return null;
    if (r.state === "credit") sum += r.credit;
  }
  return sum;
}
