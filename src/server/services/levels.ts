import "server-only";
import { levelFor, memberLevelOf, type LevelSettings, type LevelTier } from "@/domain/activities";
import { addDays, dayKey } from "@/core/rules/time";
import { q, q1, run } from "@/server/db";
import { giveCredit, guarded, guardSettings } from "./credit-guard";
import { getSetting } from "./settings";

/**
 * VIP levels (settings: activities.levels). A member's level follows their lifetime wagers in the games
 * (game_daily_stats, summed from AMB's transactions) and never goes down. Reaching a level writes a row in
 * member_levels and pays that level's bonus once, into the main balance the games play with.
 */

export type LevelFacts = { bets: number; reached: number };

/** Lifetime wagers and the highest level already reached, per member. */
export async function levelFacts(userIds: readonly number[]): Promise<Map<number, LevelFacts>> {
  const out = new Map<number, LevelFacts>(userIds.map((id) => [id, { bets: 0, reached: 0 }]));
  if (userIds.length === 0) return out;
  const [bets, reached] = await Promise.all([
    q<{ user_id: number; s: number | string | null }>("SELECT user_id, SUM(bets) AS s FROM game_daily_stats WHERE user_id IN (?) GROUP BY user_id", [...userIds]),
    q<{ user_id: number; l: number | null }>("SELECT user_id, MAX(level) AS l FROM member_levels WHERE user_id IN (?) GROUP BY user_id", [...userIds]),
  ]);
  for (const r of bets) out.get(Number(r.user_id))!.bets = Number(r.s ?? 0);
  for (const r of reached) out.get(Number(r.user_id))!.reached = Number(r.l ?? 0);
  return out;
}

/** The level index for facts already read. */
export const levelIndex = (levels: LevelSettings, f: LevelFacts) => memberLevelOf(levels.tiers, f.bets, f.reached);

/** A member's VIP level now, or null while levels are switched off. */
export async function memberLevel(userId: number): Promise<{ index: number; tier: LevelTier; bets: number; next: LevelTier | null } | null> {
  const { levels } = await getSetting("activities");
  if (!levels.enabled || levels.tiers.length === 0) return null;
  const f = (await levelFacts([userId])).get(userId)!;
  const index = levelIndex(levels, f);
  return { index, tier: levels.tiers[index], bets: f.bets, next: levels.tiers[index + 1] ?? null };
}

const DAY = 86_400_000;
let lastFullPass = 0;

/**
 * Members whose wagers reached a higher level: record each level reached and pay its bonus (with the
 * levels' turnover multiple), then push it into the game. Looks at the members who played yesterday or
 * today, and at everyone once a day (so lowered thresholds reach members who stopped playing). Safe to
 * run again: a level is recorded, and its bonus paid, once per member. Returns how many members moved up.
 */
export async function promoteMembers(now = Date.now()): Promise<number> {
  const { levels } = await getSetting("activities");
  if (!levels.enabled || levels.tiers.length < 2) return 0;
  const full = now - lastFullPass >= DAY;
  const since = full ? "0000-00-00" : addDays(dayKey(now), -1);
  const rows = await q<{ user_id: number; bets: number | string; reached: number | null }>(
    `SELECT s.user_id, SUM(s.bets) AS bets, (SELECT MAX(l.level) FROM member_levels l WHERE l.user_id = s.user_id) AS reached
     FROM game_daily_stats s JOIN users u ON u.id = s.user_id AND u.role = 'member' AND u.status = 'active'
     WHERE s.user_id IN (SELECT DISTINCT user_id FROM game_daily_stats WHERE day_key >= ?)
     GROUP BY s.user_id HAVING SUM(s.bets) >= ?`,
    since,
    levels.tiers[1].minBets,
  );
  if (full) lastFullPass = now;
  let moved = 0;
  const rules = await guardSettings();
  for (const r of rows) {
    const userId = Number(r.user_id);
    const bets = Number(r.bets);
    const target = levelFor(levels.tiers, bets);
    const reached = Number(r.reached ?? 0);
    if (target <= reached) continue;
    // A member under a condition gets the bonus as held credit, topped up once they are free (credit-guard.ts).
    const bonus = await guarded(userId, async (guard) => {
      const u = await q1<{ status: string }>("SELECT status FROM users WHERE id = ?", userId);
      if (u?.status !== "active") return null;
      let total = 0;
      let added = 0;
      for (let level = reached + 1; level <= target; level++) {
        const tier = levels.tiers[level];
        // The row first: a level already recorded (another run, another replica) pays nothing again.
        const ins = await run(
          "INSERT IGNORE INTO member_levels (user_id, level, name, bets, bonus, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          userId,
          level,
          tier.name.slice(0, 40),
          bets,
          tier.bonus,
          now,
        );
        if (ins.changes !== 1) continue;
        added++;
        total += tier.bonus;
      }
      if (added === 0) return null;
      if (total > 0) {
        const note = `โบนัสเลื่อนระดับ ${levels.tiers[target].name}`;
        await giveCredit(guard, userId, total, "level_bonus", { ref: `LV${target}`, note, turnover: total * Math.max(0, levels.turnoverX), source: "activity" });
      }
      return total;
    }, { now, settings: rules });
    if (bonus === null) continue;
    moved++;
  }
  return moved;
}

/** The latest level-ups for the back office. */
export async function recentLevelUps(limit = 20) {
  const rows = await q<{ user_id: number; level: number; name: string; bets: number; bonus: number; created_at: number; member: string; phone: string | null }>(
    `SELECT l.user_id, l.level, l.name, l.bets, l.bonus, l.created_at, u.name AS member, u.phone
     FROM member_levels l JOIN users u ON u.id = l.user_id ORDER BY l.created_at DESC, l.level DESC LIMIT ?`,
    limit,
  );
  return rows.map((r) => ({
    userId: Number(r.user_id),
    level: Number(r.level),
    name: r.name,
    bets: Number(r.bets),
    bonus: Number(r.bonus),
    at: Number(r.created_at),
    member: r.member,
    phone: r.phone,
  }));
}
