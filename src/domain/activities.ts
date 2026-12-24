import { addDays, bkkParts, dayKey, dayStartMs } from "@/core/rules/time";
import type { PointRule } from "./points";
import { isWholeCents, unitsOfCents, unitsOfDollars } from "@/lib/credits";

/**
 * Activities members play with their points to win credit: a lucky wheel, a daily check-in that earns
 * points, and a shop that trades points for credit. Credit won carries a turnover requirement (like a
 * promotion bonus) so depositing and withdrawing just to farm points does not pay. Credit lands in the
 * website wallet and is played with directly (AMB seamless wallet).
 */

/** Chances are whole basis points: 10,000 = 100%. */
export const CHANCE_TOTAL = 10_000;

export interface WheelPrize {
  /** satang; 0 = "try again" */
  amount: number;
  /** out of CHANCE_TOTAL */
  chance: number;
}

export interface WheelSettings {
  enabled: boolean;
  /** points per spin */
  cost: number;
  /** spins per member per day; 0 = no limit */
  dailyLimit: number;
  prizes: WheelPrize[];
  /** turnover multiple on credit won */
  turnoverX: number;
  /** credit paid by the wheel per day (satang); 0 = no cap */
  dailyBudget: number;
}

export const CHECKIN_DAYS = 7;

export interface CheckinSettings {
  enabled: boolean;
  /** points for days 1 to 7 of the streak */
  rewards: number[];
  /** off = any member may check in, whatever came in */
  requireDeposit: boolean;
  /** money that came in during the last N days (today included) counts */
  withinDays: number;
  /** satang that must have come in during that window */
  minDeposit: number;
}

export const SHOP_MAX_ITEMS = 12;

export interface ShopItem {
  /** stays with the package when staff reorder or delete others */
  id: string;
  points: number;
  /** satang */
  credit: number;
  /** redemptions of this package per day, all members; 0 = no limit */
  perDay: number;
  active: boolean;
}

export interface ShopSettings {
  enabled: boolean;
  items: ShopItem[];
  /** turnover multiple on credit redeemed */
  turnoverX: number;
  /** credit paid by the shop per day (satang); 0 = no cap */
  dailyBudget: number;
  /** redemptions per member per day; 0 = no limit */
  perMemberDaily: number;
  requireDeposit: boolean;
  withinDays: number;
  /** satang */
  minDeposit: number;
}

/** VIP levels: lifetime game wagers lift a member through the tiers, each with its own benefits. */
export const LEVEL_MAX_TIERS = 8;

export interface LevelTier {
  /** shown to members, e.g. "Gold" */
  name: string;
  /** lifetime wagers (satang) a member needs for this level; the first level is 0 */
  minBets: number;
  /** weekly cashback at this level, in basis points (500 = 5%); replaces rewards.cashbackBp */
  cashbackBp: number;
  /** withdrawals per day in total (satang); 0 = no limit beyond the wallet settings */
  withdrawDaily: number;
  /** credit paid once when a member reaches this level (satang) */
  bonus: number;
}

export interface LevelSettings {
  enabled: boolean;
  tiers: LevelTier[];
  /** turnover multiple on the level-up bonus */
  turnoverX: number;
}

/**
 * The welcome missions for a new member: a bank account added, a credited deposit of at least `minDeposit`, and a
 * first game played (any bet, or money moved into Pussy888 / 918Kiss), within `withinDays` of signing up (0: no
 * limit). Done, the member claims `reward` in credit once, with a turnover of `turnoverX` times the reward.
 * Members who signed up before staff switched it on take part while their days last.
 */
export interface WelcomeSettings {
  enabled: boolean;
  /** satang */
  reward: number;
  /** turnover multiple on the reward */
  turnoverX: number;
  /** satang a credited deposit must reach to count as the first deposit */
  minDeposit: number;
  /** days from sign-up to finish all three; 0 = no limit */
  withinDays: number;
}

export interface ActivitySettings {
  wheel: WheelSettings;
  checkin: CheckinSettings;
  shop: ShopSettings;
  levels: LevelSettings;
  missions: MissionSettings;
  tournament: TournamentSettings;
  welcome: WelcomeSettings;
}

/**
 * The recommended setup. The wheel, check-in, shop, daily missions and tournament stay off until the owner turns them on; VIP
 * levels start on, with the tiers the member site has always shown.
 */
export const DEFAULT_ACTIVITIES: ActivitySettings = {
  wheel: {
    enabled: false,
    cost: 10,
    dailyLimit: 5,
    prizes: [
      { amount: 0, chance: 3000 },
      { amount: 5_00, chance: 3500 },
      { amount: 10_00, chance: 2000 },
      { amount: 20_00, chance: 1000 },
      { amount: 50_00, chance: 400 },
      { amount: 200_00, chance: 90 },
      { amount: 1_000_00, chance: 10 },
    ],
    turnoverX: 1,
    dailyBudget: 0,
  },
  checkin: { enabled: false, rewards: [1, 1, 1, 1, 1, 1, 4], requireDeposit: true, withinDays: 7, minDeposit: 300_00 },
  shop: {
    enabled: false,
    items: [
      { id: "p50", points: 50, credit: 30_00, perDay: 0, active: true },
      { id: "p100", points: 100, credit: 70_00, perDay: 0, active: true },
      { id: "p200", points: 200, credit: 150_00, perDay: 0, active: true },
      { id: "p500", points: 500, credit: 400_00, perDay: 0, active: true },
    ],
    turnoverX: 1,
    dailyBudget: 5_000_00,
    perMemberDaily: 3,
    requireDeposit: true,
    withinDays: 30,
    minDeposit: 100_00,
  },
  levels: {
    enabled: true,
    turnoverX: 1,
    tiers: [
      { name: "Bronze", minBets: 0, cashbackBp: 500, withdrawDaily: 50_000_00, bonus: 0 },
      { name: "Silver", minBets: 20_000_00, cashbackBp: 600, withdrawDaily: 100_000_00, bonus: 88_00 },
      { name: "Gold", minBets: 100_000_00, cashbackBp: 700, withdrawDaily: 200_000_00, bonus: 288_00 },
      { name: "Platinum", minBets: 500_000_00, cashbackBp: 800, withdrawDaily: 500_000_00, bonus: 888_00 },
      { name: "Diamond", minBets: 2_000_000_00, cashbackBp: 1000, withdrawDaily: 0, bonus: 2_888_00 },
    ],
  },
  missions: {
    enabled: false,
    missions: [
      { id: "deposit", kind: "deposit", target: 300_00, points: 10, active: true },
      { id: "play", kind: "play", target: 1_000_00, points: 10, active: true },
      { id: "checkin", kind: "checkin", target: 1, points: 5, active: true },
    ],
  },
  tournament: {
    enabled: false,
    prizes: [3_000_00, 2_000_00, 1_000_00, 500_00, 500_00],
    minBets: 1_000_00,
    turnoverX: 1,
  },
  welcome: { enabled: false, reward: 50_00, turnoverX: 3, minDeposit: 100_00, withinDays: 7 },
};

/** The slot a roll in [0, CHANCE_TOTAL) lands on. */
export function pickPrize(prizes: WheelPrize[], roll: number): number {
  let acc = 0;
  for (let i = 0; i < prizes.length; i++) {
    acc += prizes[i].chance;
    if (roll < acc) return i;
  }
  return prizes.length - 1;
}

/** Average credit paid per spin, in satang. */
export const wheelAverage = (prizes: WheelPrize[]) => Math.round(prizes.reduce((sum, p) => sum + p.amount * p.chance, 0) / CHANCE_TOTAL);

/**
 * An average payout as a share of the deposits that earned the points it costs: with "฿100 → 1 point",
 * a 10-point spin stands for ฿1,000 deposited. Null when points are off.
 */
export function returnShare(average: number, cost: number, rule: PointRule): number | null {
  if (!rule.enabled || rule.points <= 0 || rule.every <= 0 || cost <= 0) return null;
  return average / ((cost * rule.every) / rule.points);
}

/**
 * The slot actually paid when only `remaining` satang of the day's budget is left (null = no cap):
 * the drawn one if affordable, else the largest affordable prize, else the first "try again".
 */
export function affordableSlot(prizes: WheelPrize[], slot: number, remaining: number | null): number {
  if (remaining === null || prizes[slot].amount <= remaining) return slot;
  let best = -1;
  for (let i = 0; i < prizes.length; i++) if (prizes[i].amount <= remaining && (best < 0 || prizes[i].amount > prizes[best].amount)) best = i;
  return best >= 0 ? best : slot;
}

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

/* ---------- welcome missions ---------- */

/** The welcome missions, in the order a new member does them. */
export const WELCOME_STEPS = ["bank", "deposit", "game"] as const;
export type WelcomeStep = (typeof WELCOME_STEPS)[number];
/** Which of the steps a member has done. */
export type WelcomeFacts = Record<WelcomeStep, boolean>;

/** The most a welcome reward may be: a typo of a zero too many should not pay out. */
export const WELCOME_MAX_REWARD = unitsOfDollars(1_000);

export function welcomeProblem(w: WelcomeSettings): "reward" | "turnover" | "deposit" | "days" | null {
  if (!whole(w.reward, unitsOfCents(1), WELCOME_MAX_REWARD) || !isWholeCents(w.reward)) return "reward";
  if (!whole(w.turnoverX, 0, 50)) return "turnover";
  if (!whole(w.minDeposit, 0, unitsOfDollars(100_000)) || !isWholeCents(w.minDeposit)) return "deposit";
  if (!whole(w.withinDays, 0, 365)) return "days";
  return null;
}

/** When a member's days for the welcome missions end (null: no limit). */
export const welcomeEndsAt = (w: Pick<WelcomeSettings, "withinDays">, createdAt: number): number | null =>
  w.withinDays === 0 ? null : createdAt + w.withinDays * 86_400_000;

/** Whether a member who signed up at `createdAt` may still do the welcome missions at `now`. */
export function welcomeOpen(w: Pick<WelcomeSettings, "enabled" | "withinDays">, createdAt: number, now: number): boolean {
  const ends = welcomeEndsAt(w, createdAt);
  return w.enabled && (ends === null || now < ends);
}

export const welcomeDone = (f: WelcomeFacts) => WELCOME_STEPS.every((s) => f[s]);

export function wheelProblem(w: WheelSettings): "cost" | "limit" | "prizes" | "chances" | "turnover" | "budget" | null {
  if (!whole(w.cost, 1, 100_000)) return "cost";
  if (!whole(w.dailyLimit, 0, 1_000)) return "limit";
  if (!Array.isArray(w.prizes) || w.prizes.length < 2 || w.prizes.length > 12) return "prizes";
  if (w.prizes.some((p) => !whole(p.amount, 0, unitsOfDollars(100_000)) || !whole(p.chance, 0, CHANCE_TOTAL))) return "prizes";
  if (w.prizes.reduce((s, p) => s + p.chance, 0) !== CHANCE_TOTAL) return "chances";
  if (!whole(w.turnoverX, 0, 50)) return "turnover";
  if (!whole(w.dailyBudget, 0, unitsOfDollars(100_000_000))) return "budget";
  return null;
}

/* ---------- daily check-in ---------- */

/** Which day of the 7-day streak today is, from the member's latest check-in. */
export function checkinDay(last: { dayKey: string; streakDay: number } | null, today: string): { claimed: boolean; day: number } {
  if (last?.dayKey === today) return { claimed: true, day: last.streakDay };
  if (last && last.dayKey === addDays(today, -1)) return { claimed: false, day: (last.streakDay % CHECKIN_DAYS) + 1 };
  return { claimed: false, day: 1 };
}

/** Start of the window whose incoming money counts. */
export const checkinSince = (now: number, withinDays: number) => dayStartMs(addDays(dayKey(now), -(withinDays - 1)));

/** Satang still to come in before this member may check in; 0 when nothing is asked for. */
export const checkinMissing = (c: Pick<CheckinSettings, "requireDeposit" | "minDeposit">, deposited: number) =>
  c.requireDeposit ? Math.max(0, c.minDeposit - deposited) : 0;

export function checkinProblem(c: CheckinSettings): "rewards" | "days" | "deposit" | null {
  if (!Array.isArray(c.rewards) || c.rewards.length !== CHECKIN_DAYS || c.rewards.some((p) => !whole(p, 1, 1_000))) return "rewards";
  if (!c.requireDeposit) return null;
  if (!whole(c.withinDays, 1, 90)) return "days";
  if (!whole(c.minDeposit, unitsOfCents(1), unitsOfDollars(100_000))) return "deposit";
  return null;
}

/**
 * What a full streak is worth if its points all go on the wheel, and that as a share of the deposits
 * it asks for over those 7 days.
 */
export function checkinEstimate(c: CheckinSettings, wheel: WheelSettings): { points: number; credit: number; share: number | null } {
  const points = c.rewards.reduce((s, p) => s + p, 0);
  const credit = wheel.cost > 0 ? Math.round((points / wheel.cost) * wheelAverage(wheel.prizes)) : 0;
  const needed = c.requireDeposit && c.withinDays > 0 ? (c.minDeposit * CHECKIN_DAYS) / c.withinDays : 0;
  return { points, credit, share: needed > 0 ? credit / needed : null };
}

/* ---------- point shop ---------- */

/** Whether a package pays more per point than the wheel does on average, so nobody would spin. */
export const beatsWheel = (item: Pick<ShopItem, "points" | "credit">, wheel: WheelSettings) =>
  item.points > 0 && wheel.cost > 0 && item.credit / item.points > wheelAverage(wheel.prizes) / wheel.cost;

export type RedeemBlock = { code: "deposit" | "points"; short: number } | { code: "limit" | "stock" | "budget" };

/** What a member has done and what the shop has paid today, as far as one package cares. */
export interface RedeemFacts {
  points: number;
  mineToday: number;
  /** of this package, all members */
  soldToday: number;
  /** satang, the whole shop */
  paidToday: number;
  /** satang that came in during the deposit window */
  deposited: number;
}

/** Why this member cannot redeem this package now, or null. The server and the screen both ask here. */
export function redeemBlock(shop: ShopSettings, item: ShopItem, f: RedeemFacts): RedeemBlock | null {
  const short = checkinMissing(shop, f.deposited);
  if (short > 0) return { code: "deposit", short };
  if (shop.perMemberDaily > 0 && f.mineToday >= shop.perMemberDaily) return { code: "limit" };
  if (item.perDay > 0 && f.soldToday >= item.perDay) return { code: "stock" };
  if (shop.dailyBudget > 0 && f.paidToday + item.credit > shop.dailyBudget) return { code: "budget" };
  if (f.points < item.points) return { code: "points", short: item.points - f.points };
  return null;
}

export const isShopId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{1,16}$/.test(v);

export function shopProblem(s: ShopSettings): "items" | "ids" | "empty" | "turnover" | "budget" | "limit" | "days" | "deposit" | null {
  if (!Array.isArray(s.items) || s.items.length > SHOP_MAX_ITEMS) return "items";
  if (s.items.some((i) => !isShopId(i.id)) || new Set(s.items.map((i) => i.id)).size !== s.items.length) return "ids";
  if (s.items.some((i) => !whole(i.points, 1, 1_000_000) || !whole(i.credit, unitsOfCents(1), unitsOfDollars(100_000)) || !whole(i.perDay, 0, 100_000))) return "items";
  if (s.enabled && !s.items.some((i) => i.active)) return "empty";
  if (!whole(s.turnoverX, 0, 50)) return "turnover";
  if (!whole(s.dailyBudget, 0, unitsOfDollars(100_000_000))) return "budget";
  if (!whole(s.perMemberDaily, 0, 100)) return "limit";
  if (!s.requireDeposit) return null;
  if (!whole(s.withinDays, 1, 90)) return "days";
  if (!whole(s.minDeposit, unitsOfCents(1), unitsOfDollars(100_000))) return "deposit";
  return null;
}

/* ---------- VIP levels ---------- */

/** The level (index into tiers) lifetime wagers reach: the last tier whose minimum is met. */
export function levelFor(tiers: readonly Pick<LevelTier, "minBets">[], bets: number): number {
  let level = 0;
  tiers.forEach((t, i) => {
    if (bets >= t.minBets) level = i;
  });
  return level;
}

/** A member's level: what their wagers reach, never below a level already reached (levels do not go down). */
export const memberLevelOf = (tiers: readonly Pick<LevelTier, "minBets">[], bets: number, reached: number) =>
  Math.max(0, Math.min(tiers.length - 1, Math.max(levelFor(tiers, bets), reached)));

export function levelsProblem(l: LevelSettings): "tiers" | "names" | "order" | "cashback" | "withdraw" | "bonus" | "turnover" | null {
  if (!Array.isArray(l.tiers) || l.tiers.length < 1 || l.tiers.length > LEVEL_MAX_TIERS) return "tiers";
  if (l.tiers.some((t) => typeof t.name !== "string" || !t.name.trim() || t.name.trim().length > 20)) return "names";
  if (l.tiers[0].minBets !== 0 || l.tiers.some((t, i) => !whole(t.minBets, 0, unitsOfDollars(100_000_000)) || (i > 0 && t.minBets <= l.tiers[i - 1].minBets))) return "order";
  if (l.tiers.some((t) => !whole(t.cashbackBp, 0, 5_000))) return "cashback";
  if (l.tiers.some((t) => !whole(t.withdrawDaily, 0, unitsOfDollars(100_000_000)) || !isWholeCents(t.withdrawDaily))) return "withdraw";
  if (l.tiers.some((t) => !whole(t.bonus, 0, unitsOfDollars(1_000_000)) || !isWholeCents(t.bonus))) return "bonus";
  if (!whole(l.turnoverX, 0, 50)) return "turnover";
  return null;
}

/* ---------- daily missions ---------- */

/**
 * Daily missions: goals a member reaches today for points, claimed one at a time. `deposit`: money
 * credited today (satang); `play`: game wagers today (satang, summed from the games' bets every few
 * minutes); `checkin`: checked in today (target 1); `spin`: lucky-wheel spins today. A day runs midnight
 * to midnight, Bangkok time.
 */
export const MISSION_KINDS = ["deposit", "play", "checkin", "spin"] as const;
export type MissionKind = (typeof MISSION_KINDS)[number];
export const MISSION_MAX = 6;
export const isMissionKind = (v: unknown): v is MissionKind => (MISSION_KINDS as readonly unknown[]).includes(v);

export interface Mission {
  /** stays with the mission when staff reorder or delete others */
  id: string;
  kind: MissionKind;
  /** deposit and play: satang; spin: spins; checkin: 1 */
  target: number;
  /** points for reaching it */
  points: number;
  active: boolean;
}

export interface MissionSettings {
  enabled: boolean;
  missions: Mission[];
}

export function missionsProblem(m: MissionSettings): "items" | "ids" | "kinds" | "targets" | "points" | "empty" | null {
  if (!Array.isArray(m.missions) || m.missions.length > MISSION_MAX) return "items";
  if (m.missions.some((x) => !isShopId(x.id)) || new Set(m.missions.map((x) => x.id)).size !== m.missions.length) return "ids";
  if (m.missions.some((x) => !isMissionKind(x.kind))) return "kinds";
  const targetOk = (x: Mission) => (x.kind === "checkin" ? x.target === 1 : x.kind === "spin" ? whole(x.target, 1, 100) : whole(x.target, unitsOfCents(1), unitsOfDollars(1_000_000)));
  if (m.missions.some((x) => !targetOk(x))) return "targets";
  if (m.missions.some((x) => !whole(x.points, 1, 100_000))) return "points";
  if (m.enabled && !m.missions.some((x) => x.active)) return "empty";
  return null;
}

/** What a member has done today, the facts each kind of mission is measured by (money in satang). */
export interface MissionFacts {
  deposited: number;
  bets: number;
  checkedIn: boolean;
  spins: number;
}

/** How far a member is with a mission today: progress toward its target (never past it), and whether it is reached. */
export function missionProgress(m: Pick<Mission, "kind" | "target">, f: MissionFacts): { value: number; done: boolean } {
  const value = m.kind === "deposit" ? f.deposited : m.kind === "play" ? f.bets : m.kind === "checkin" ? (f.checkedIn ? 1 : 0) : f.spins;
  return { value: Math.min(value, m.target), done: value >= m.target };
}

/** The missions members can do now: the active ones whose activity is on (no check-in mission while check-in is off). */
export const liveMissions = (a: Pick<ActivitySettings, "missions" | "checkin" | "wheel">): Mission[] =>
  a.missions.enabled ? a.missions.missions.filter((m) => m.active && (m.kind !== "checkin" || a.checkin.enabled) && (m.kind !== "spin" || a.wheel.enabled)) : [];

/* ---------- weekly tournament ---------- */

/**
 * A weekly race on game wagers (Monday to Sunday, Bangkok time, from the daily game figures). Staff set the
 * prize for each place; when the week is over, staff check the standings and pay them in the back office
 * (nothing pays by itself). Prize credit carries a turnover requirement like the other rewards.
 */
export const TOURNAMENT_MAX_PRIZES = 10;

export interface TournamentSettings {
  enabled: boolean;
  /** satang for 1st, 2nd, …; as many places are paid as there are prizes */
  prizes: number[];
  /** a member's wagers in the week must reach this to place (satang) */
  minBets: number;
  /** turnover multiple on prize credit */
  turnoverX: number;
}

export function tournamentProblem(t: TournamentSettings): "prizes" | "order" | "minimum" | "turnover" | null {
  if (!Array.isArray(t.prizes) || t.prizes.length < 1 || t.prizes.length > TOURNAMENT_MAX_PRIZES) return "prizes";
  if (t.prizes.some((p) => !whole(p, unitsOfCents(1), unitsOfDollars(1_000_000)))) return "prizes";
  if (t.prizes.some((p, i) => i > 0 && p > t.prizes[i - 1])) return "order";
  if (!whole(t.minBets, 0, unitsOfDollars(100_000_000))) return "minimum";
  if (!whole(t.turnoverX, 0, 50)) return "turnover";
  return null;
}

/** The tournament week containing `ms`: its Monday (the week's key), its Sunday, and when it ends. */
export function tournamentWeek(ms: number): { key: string; last: string; endsAt: number } {
  const { dow } = bkkParts(ms);
  const key = addDays(dayKey(ms), -((dow + 6) % 7));
  return { key, last: addDays(key, 6), endsAt: dayStartMs(addDays(key, 7)) };
}

/** The places a week's wagers give: the most first, from the minimum only, as many as there are prizes. A tie goes to the earlier member. */
export function placings<T extends { userId: number; bets: number }>(rows: readonly T[], t: Pick<TournamentSettings, "prizes" | "minBets">): (T & { rank: number; prize: number })[] {
  return rows
    .filter((r) => r.bets > 0 && r.bets >= t.minBets)
    .sort((a, b) => b.bets - a.bets || a.userId - b.userId)
    .slice(0, t.prizes.length)
    .map((r, i) => ({ ...r, rank: i + 1, prize: t.prizes[i] }));
}
