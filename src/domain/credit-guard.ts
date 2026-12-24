/**
 * The credit guard: while a member is under a condition (a promotion's bonus, claimed cashback, credit from an
 * activity), no new credit reaches their main balance, so new money never mixes with credit still under conditions.
 * They are free of it once their credit falls under the line staff set ("busted": the condition and the turnover
 * left are cleared), or, when staff allow it, once a promotion's or activity's turnover is done. Meanwhile deposits
 * and prizes wait as held credit ("เครดิตรอเติม"), which the member tops up themselves once free; credit the member
 * asks for (claims, coupons, the wheel, the shop, the welcome reward) is refused. Settings key `guard` (settings
 * page). Pure.
 *
 * The member site keeps a copy of this file (src/server/rules/credit-guard.ts there); change both together.
 */

export const GUARD_SOURCES = ["promotion", "cashback", "activity"] as const;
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
  sources: { promotion: true, cashback: true, activity: true },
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

/**
 * Whether the member is bound now. `credit`: the main balance, with Pussy888's and 918Kiss's credit when the main
 * balance alone is under the line; null when a game's could not be read (the member stays bound: never freed on a
 * guess).
 */
export function guardState(g: GuardSettings, m: { source: string | null; credit: number | null; turnover: number }): GuardState {
  if (!m.source) return { bound: false, release: null };
  if (!sourceOn(g, m.source)) return { bound: false, release: "off" };
  // Claimed cashback has no turnover of its own: only the line frees the member of it.
  if (g.turnoverFrees && m.source !== "cashback" && m.turnover <= 0) return { bound: false, release: "turnover" };
  if (m.credit !== null && m.credit < g.threshold) return { bound: false, release: "bust" };
  return { bound: true, release: null };
}

/**
 * Whether the games' credit has to be read to know: only when the main balance alone is under the line (the
 * games can only add to it). Bound by the main balance alone, or free for another reason: no need.
 */
export const needsGames = (g: GuardSettings, m: { source: string | null; main: number; turnover: number }) =>
  guardState(g, { source: m.source, credit: m.main, turnover: m.turnover }).release === "bust";
