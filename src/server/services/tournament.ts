import "server-only";
import { placings, type TournamentSettings } from "@/domain/activities";
import { WEEK_GRACE_MS } from "@/domain/weekly-cashback";
import { addDays, dayStartMs } from "@/core/rules/time";
import { q, q1, run, tolerateMissingTable, tx } from "@/server/db";
import { giveCredit, guarded } from "./credit-guard";
import { getSetting } from "./settings";

/**
 * The weekly tournament's money side. Standings come from the daily stats summed from the games' transactions.
 * A week is settled by staff once it is over (and past the grace that lets late settlements arrive): its
 * places are written with the prizes as they are then, and each is then paid or skipped once, by staff.
 */

export type Placing = { userId: number; bets: number; rank: number; prize: number; name: string; phone: string | null };

/** A week's places as the standings are now (members who reached the minimum, most wagered first). */
export async function standings(weekKey: string, t: Pick<TournamentSettings, "prizes" | "minBets">): Promise<Placing[]> {
  const rows = await q<{ user_id: number; bets: number | string }>(
    `SELECT user_id, SUM(bets) AS bets FROM game_daily_stats WHERE day_key BETWEEN ? AND ?
     GROUP BY user_id HAVING SUM(bets) > 0 AND SUM(bets) >= ? ORDER BY SUM(bets) DESC, user_id LIMIT ?`,
    weekKey,
    addDays(weekKey, 6),
    t.minBets,
    t.prizes.length,
  );
  const places = placings(
    rows.map((r) => ({ userId: Number(r.user_id), bets: Number(r.bets) })),
    t,
  );
  if (places.length === 0) return [];
  const people = await q<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM users WHERE id IN (?)", places.map((p) => p.userId));
  const byId = new Map(people.map((p) => [Number(p.id), p]));
  return places.map((p) => ({ ...p, name: byId.get(p.userId)?.name ?? "", phone: byId.get(p.userId)?.phone ?? null }));
}

/** When a week can be settled: it is over, and the bets of its Sunday have had time to settle. */
export const settleFrom = (weekKey: string) => dayStartMs(addDays(weekKey, 7)) + WEEK_GRACE_MS;

export type Result = Placing & { id: number; week: string; status: "pending" | "paid" | "skipped"; note: string | null; decidedAt: number | null; staff: string | null };

/** The settled places of these weeks, newest week first (none before the back office's migration 21). */
export async function results(weekKeys: string[]): Promise<Result[]> {
  if (weekKeys.length === 0) return [];
  const rows = await tolerateMissingTable(
    () =>
      q<{
        id: number;
        week_key: string;
        place: number;
        user_id: number;
        bets: number;
        prize: number;
        status: Result["status"];
        note: string | null;
        decided_at: number | null;
        name: string;
        phone: string | null;
        staff: string | null;
      }>(
        `SELECT r.id, r.week_key, r.place, r.user_id, r.bets, r.prize, r.status, r.note, r.decided_at, u.name, u.phone, COALESCE(e.username, e.name) AS staff
         FROM tournament_results r JOIN users u ON u.id = r.user_id LEFT JOIN employees e ON e.id = r.decided_by
         WHERE r.week_key IN (?) ORDER BY r.week_key DESC, r.place`,
        weekKeys,
      ),
    [],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    week: r.week_key,
    rank: Number(r.place),
    userId: Number(r.user_id),
    bets: Number(r.bets),
    prize: Number(r.prize),
    status: r.status,
    note: r.note,
    decidedAt: r.decided_at === null ? null : Number(r.decided_at),
    name: r.name,
    phone: r.phone,
    staff: r.staff,
  }));
}

/** Write a finished week's places, with the prizes set now. Once per week: a second try finds it done. */
export async function settleWeek(weekKey: string, actorId: number, now = Date.now()): Promise<{ ok: true; places: number } | { ok: false; error: "early" | "done" | "empty" }> {
  if (now < settleFrom(weekKey)) return { ok: false, error: "early" };
  const t = (await getSetting("activities")).tournament;
  const places = await standings(weekKey, t);
  if (places.length === 0) return { ok: false, error: "empty" };
  try {
    return await tx(async () => {
      if (await q1("SELECT 1 FROM tournament_results WHERE week_key = ? LIMIT 1 FOR UPDATE", weekKey)) return { ok: false as const, error: "done" as const };
      for (const p of places) {
        await run(
          "INSERT INTO tournament_results (week_key, place, user_id, bets, prize, turnover_x, status, settled_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
          weekKey,
          p.rank,
          p.userId,
          p.bets,
          p.prize,
          t.turnoverX,
          actorId,
          now,
        );
      }
      return { ok: true as const, places: places.length };
    });
  } catch (error) {
    // Another member of staff settled it a moment ago.
    if ((error as { errno?: number }).errno === 1062) return { ok: false, error: "done" };
    throw error;
  }
}

/**
 * Pay one settled place: the prize into the member's main balance as an activity prize (with its turnover),
 * playable at once. The row moves from pending to paid in the same transaction, so it pays once.
 */
export async function payPlace(
  id: number,
  actorId: number,
  now = Date.now(),
): Promise<{ ok: true; userId: number; prize: number; week: string; rank: number; held: boolean } | { ok: false; error: "gone" | "inactive" }> {
  const owner = await q1<{ user_id: number }>("SELECT user_id FROM tournament_results WHERE id = ?", id);
  if (!owner) return { ok: false, error: "gone" };
  const userId = Number(owner.user_id);
  // The member's row is locked first; under a condition, the prize waits as held credit (credit-guard.ts).
  return guarded(
    userId,
    async (guard) => {
      const r = await q1<{ user_id: number; prize: number; turnover_x: number; week_key: string; place: number; status: string }>(
        "SELECT user_id, prize, turnover_x, week_key, place, status FROM tournament_results WHERE id = ? FOR UPDATE",
        id,
      );
      if (!r || r.status !== "pending" || Number(r.user_id) !== userId) return { ok: false as const, error: "gone" as const };
      const u = await q1<{ status: string }>("SELECT status FROM users WHERE id = ?", userId);
      if (u?.status !== "active") return { ok: false as const, error: "inactive" as const };
      const prize = Number(r.prize);
      await run("UPDATE tournament_results SET status = 'paid', decided_by = ?, decided_at = ? WHERE id = ?", actorId, now, id);
      const note = `รางวัลทัวร์นาเมนต์ อันดับ ${r.place} สัปดาห์ ${r.week_key}`;
      const into = await giveCredit(guard, userId, prize, "game", { ref: `TN${r.week_key}-${r.place}`, note, actorId, turnover: prize * Math.max(0, Number(r.turnover_x)), source: "activity" });
      return { ok: true as const, userId, prize, week: r.week_key, rank: Number(r.place), held: into === "held" };
    },
    { now },
  );
}

/** Decide not to pay a settled place (say, play that broke the rules), with the reason. */
export async function skipPlace(id: number, actorId: number, reason: string, now = Date.now()): Promise<boolean> {
  const changed = await run(
    "UPDATE tournament_results SET status = 'skipped', note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'",
    reason.trim().slice(0, 255) || null,
    actorId,
    now,
    id,
  );
  return changed.changes === 1;
}
