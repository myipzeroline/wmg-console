import "server-only";
import { GAME_READ_MS, gamesCreditOf, gamesWanted, guardState, readGuard, sourceOn, withinTime, type GameRead, type GuardSettings, type GuardSource, type Release } from "@/domain/credit-guard";
import { uuidv7 } from "@/domain/uuid";
import { inTx, q1, run, tolerateMissingColumn, tolerateMissingTable, tx, withLock } from "@/server/db";
import { getSetting } from "./settings";
import { getUser, transferReady } from "@/server/transfer-api";
import { balancesOf, inFlight, moveLock } from "./transfer-games";
import { move, type TxType } from "./wallet";

/*
 * The credit guard at work (its rules: domain/credit-guard.ts). Credit that reaches a member's main balance, other
 * than their own money coming back to it, goes through `guarded`: the member's row is locked, a condition they are
 * free of is lifted (busted: the turnover left goes with it), and the work learns whether they are still bound.
 * Bound, credit goes to held credit (`giveCredit`) or is refused (what the member asks for); the member tops held
 * credit up once free (`releaseHeld`), staff whenever they decide.
 *
 * Pussy888's and 918Kiss's credit counts only when the main balance alone is under the line; it is read under the
 * member's move lock, so no move into or out of a game falls between reading it and deciding. Work that judges a
 * bonus (`bonusFrom`) has it read whenever the main balance alone is under the line, so a member can't park credit
 * in a game to look empty. A bonus that starts a condition may bring a withdrawal cap, kept with the condition
 * (users.condition_cap, member_conditions.cap) until the condition ends.
 *
 * The member site keeps the same file (src/server/credit-guard.ts there), apart from its imports; change both
 * together.
 */

export const guardSettings = async (): Promise<GuardSettings> => readGuard(await getSetting("guard"));

/** The member's row as the guard reads it (stored units). */
export type GuardRow = {
  balance: number;
  turnover_required: number;
  condition_source: string | null;
  condition_note: string | null;
  condition_since: number | null;
  held_balance: number;
  held_turnover: number;
  held_source: string | null;
  held_note: string | null;
  /** the withdrawal cap the condition carries (stored units; migration 42), null for none */
  condition_cap: number | null;
};

const COLUMNS = "balance, turnover_required, condition_source, condition_note, condition_since, held_balance, held_turnover, held_source, held_note";
const num = (v: unknown) => Number(v ?? 0);
const missingColumn = (error: unknown) => (error as { errno?: number }).errno === 1054;

/**
 * The row, read as far as the schema goes: before the back office's migration 42 without the cap (none), before its
 * migration 39 the balance alone (no condition, nothing held). A missing cap column never hides the condition.
 */
async function readRow(userId: number, lock: boolean): Promise<GuardRow | undefined> {
  const tail = `FROM users WHERE id = ?${lock ? " FOR UPDATE" : ""}`;
  try {
    return await q1<GuardRow>(`SELECT ${COLUMNS}, condition_cap ${tail}`, userId);
  } catch (error) {
    if (!missingColumn(error)) throw error;
  }
  try {
    const r = await q1<Omit<GuardRow, "condition_cap">>(`SELECT ${COLUMNS} ${tail}`, userId);
    return r && { ...r, condition_cap: null };
  } catch (error) {
    if (!missingColumn(error)) throw error;
    const r = await q1<{ balance: number; turnover_required: number }>(`SELECT balance, turnover_required ${tail}`, userId);
    return r && { ...r, condition_source: null, condition_note: null, condition_since: null, held_balance: 0, held_turnover: 0, held_source: null, held_note: null, condition_cap: null };
  }
}

/** Whether the member has a Pussy888 or 918Kiss account (none before migration 33). */
const hasGameAccounts = (userId: number) => tolerateMissingTable(async () => !!(await q1("SELECT 1 AS x FROM transfer_accounts WHERE user_id = ? LIMIT 1", userId)), false);

/**
 * The member's credit in Pussy888 and 918Kiss with money on its way to them; null when a game did not answer, or not
 * within GAME_READ_MS. A game this site has no API for is left out (its credit can be neither read nor moved from
 * here), and an account the game no longer has holds none: balancesOf can't tell that from no answer, so the game is
 * asked again, as a withdrawal does.
 */
export async function gameCredit(userId: number): Promise<number | null> {
  const read = async () => {
    const [games, flying] = await Promise.all([balancesOf(userId), inFlight(userId)]);
    const reads = await Promise.all(
      games
        .filter((g) => transferReady(g.product))
        .map(async (g): Promise<GameRead> => {
          if (g.ok) return { state: "credit", credit: g.balance };
          try {
            const user = await getUser(g.product, g.username);
            return user ? { state: "credit", credit: user.balance } : { state: "gone" };
          } catch {
            return { state: "silent" };
          }
        }),
    );
    return gamesCreditOf(reads, flying);
  };
  return withinTime(read(), GAME_READ_MS, null);
}

/**
 * What `guarded` hands its work: whether the member is still bound; their credit as judged (the main balance, with
 * the games' when they were needed or a bonus is judged; null: a game did not answer); their row (a lifted condition
 * already cleared).
 */
export type Guard = { bound: boolean; credit: number | null; row: GuardRow; settings: GuardSettings; now: number };

/**
 * Run `work` in a transaction with the member's row locked and their condition settled. Called outside any
 * transaction; inside one (the caller's) the games' credit can't be read, and a member it would decide for stays
 * bound. `bonusFrom`: the work may give a bonus of this kind, so its credit is judged with the games' whenever the
 * main balance alone is under the line (domain/credit-guard bonusBlocked); `less`: a deposit already in that balance
 * the bonus is judged without (gamesWanted).
 */
export async function guarded<T>(
  userId: number,
  work: (guard: Guard) => Promise<T>,
  o: { now?: number; settings?: GuardSettings; wait?: number; bonusFrom?: GuardSource; less?: number } = {},
): Promise<T> {
  const settings = o.settings ?? (await guardSettings());
  const now = o.now ?? Date.now();
  const facts = (row: GuardRow) => ({ source: row.condition_source, main: num(row.balance), turnover: num(row.turnover_required), capped: row.condition_cap !== null });
  const decide = (games: number | null | undefined) =>
    tx(async () => {
      const row = await readRow(userId, true);
      if (!row) throw new Error(`member ${userId} not found`);
      const { main, turnover, capped } = facts(row);
      let credit: number | null = main;
      let state = guardState(settings, { source: row.condition_source, credit, turnover, capped });
      if (gamesWanted(settings, facts(row), o.bonusFrom, o.less)) {
        // Under the line by the main balance alone: the games' credit decides (unknown when not read: bound, and over
        // the line for a bonus).
        const extra = games !== undefined ? games : (await hasGameAccounts(userId)) ? null : 0;
        credit = extra === null ? null : main + extra;
        state = guardState(settings, { source: row.condition_source, credit, turnover, capped });
      }
      let settled = row;
      if (state.release) {
        await lift(userId, state.release, { now, credit, turnover });
        settled = { ...row, condition_source: null, condition_note: null, condition_since: null, condition_cap: null, turnover_required: state.release === "bust" ? 0 : turnover };
      }
      return work({ bound: state.bound, credit, row: settled, settings, now });
    });
  if (inTx()) return decide(undefined);
  const peek = await readRow(userId, false);
  if (!peek || !gamesWanted(settings, facts(peek), o.bonusFrom, o.less) || !(await hasGameAccounts(userId))) {
    return decide(undefined);
  }
  const r = await withLock(moveLock(userId), async () => decide(await gameCredit(userId)), o.wait ?? 10);
  // A move took too long to finish: the games' credit is unknown.
  return r.ran ? r.value : decide(null);
}

/** End the member's condition. Busted, or staff asking: the turnover left goes too. */
async function lift(userId: number, release: Release, at: { now: number; credit: number | null; turnover: number; actorId?: number | null; clearTurnover?: boolean }) {
  const clear = release === "bust" || at.clearTurnover === true;
  await run(`UPDATE users SET condition_source = NULL, condition_note = NULL, condition_since = NULL${clear ? ", turnover_required = 0" : ""} WHERE id = ?`, userId);
  // Its withdrawal cap ends with it (none to clear before migration 42).
  await tolerateMissingColumn(() => run("UPDATE users SET condition_cap = NULL WHERE id = ? AND condition_cap IS NOT NULL", userId), undefined);
  await tolerateMissingTable(
    () =>
      run(
        "UPDATE member_conditions SET ended_at = ?, ended_by = ?, credit_left = ?, turnover_cleared = ?, actor_id = ? WHERE user_id = ? AND ended_at IS NULL",
        at.now,
        release,
        at.credit,
        clear ? at.turnover : 0,
        at.actorId ?? null,
        userId,
      ),
    undefined,
  );
}

/**
 * Put the member under a condition (unless one is on already), with the withdrawal cap the credit that starts it
 * brings (stored units; null for none). Before migration 42 there is nowhere to keep a cap: it is left out.
 */
async function bind(userId: number, source: GuardSource, note: string | null, ref: string | null, now: number, cap: number | null) {
  const label = note ? note.slice(0, 120) : null;
  const changed = await run("UPDATE users SET condition_source = ?, condition_note = ?, condition_since = ? WHERE id = ? AND condition_source IS NULL", source, label, now, userId);
  if (changed.changes === 1) {
    const started = await run("INSERT INTO member_conditions (user_id, source, note, ref, started_at) VALUES (?, ?, ?, ?, ?)", userId, source, label, ref?.slice(0, 40) ?? null, now);
    // Written for every new condition, none included: a cap an older build left behind never carries over to it.
    await tolerateMissingColumn(() => run("UPDATE users SET condition_cap = ? WHERE id = ?", cap, userId), undefined);
    if (cap !== null) await tolerateMissingColumn(() => run("UPDATE member_conditions SET cap = ? WHERE id = ?", cap, started.lastId), undefined);
  }
}

/**
 * Credit for the member, inside `guarded`: into the main balance while they are free (credit from a source
 * switched on puts them under its condition, `label` naming it, `cap` its withdrawal cap), into held credit while
 * they are bound (its turnover and condition wait with it; a cap never: a bonus is not given while bound).
 * `turnover`: stored units the member must bet before withdrawing.
 */
export async function giveCredit(
  guard: Guard,
  userId: number,
  amount: number,
  type: TxType,
  o: { ref?: string; note?: string; actorId?: number | null; turnover?: number; source?: GuardSource | null; label?: string | null; cap?: number | null } = {},
): Promise<"balance" | "held"> {
  const into = guard.bound ? "held" : "balance";
  if (amount <= 0) return into;
  const turnover = Math.max(0, Math.floor(o.turnover ?? 0));
  const label = o.source ? (o.label ?? o.note ?? null) : null;
  await move(userId, into, amount, type, { ref: o.ref, note: o.note, now: guard.now, actorId: o.actorId ?? null });
  if (into === "balance") {
    if (turnover > 0) await run("UPDATE users SET turnover_required = turnover_required + ? WHERE id = ?", turnover, userId);
    if (o.source && sourceOn(guard.settings, o.source)) await bind(userId, o.source, label, o.ref ?? null, guard.now, o.cap ?? null);
  } else {
    await run(
      "UPDATE users SET held_turnover = held_turnover + ?, held_source = COALESCE(?, held_source), held_note = COALESCE(?, held_note) WHERE id = ?",
      turnover,
      o.source ?? null,
      label?.slice(0, 120) ?? null,
      userId,
    );
  }
  return into;
}

export type ReleaseResult =
  | { ok: true; amount: number; lifted: boolean }
  /** still bound: their credit (null: a game's could not be read) and the line it must fall under */
  | { ok: false; error: "bound"; credit: number | null; line: number }
  | { ok: false; error: "none" };

/**
 * Top the member's held credit up into their main balance (เติมเครดิต), with the turnover and condition it carries.
 * The member may only while free. `force`: staff, who lift a condition still on (and may clear the turnover left).
 */
export async function releaseHeld(
  userId: number,
  o: {
    now?: number;
    actorId?: number | null;
    force?: boolean;
    clearTurnover?: boolean;
    settings?: GuardSettings;
    /** written in the same transaction once done (staff: the audit log) */
    record?: (done: { amount: number; lifted: boolean; turnover: number }) => Promise<void>;
  } = {},
): Promise<ReleaseResult> {
  return guarded(
    userId,
    async (guard): Promise<ReleaseResult> => {
      const { row, now } = guard;
      let lifted = false;
      if (guard.bound) {
        if (!o.force) return { ok: false, error: "bound", credit: guard.credit, line: guard.settings.threshold };
        await lift(userId, "staff", { now, credit: guard.credit, turnover: num(row.turnover_required), actorId: o.actorId, clearTurnover: o.clearTurnover });
        lifted = true;
      } else if (o.force && o.clearTurnover && num(row.turnover_required) > 0) {
        await run("UPDATE users SET turnover_required = 0 WHERE id = ?", userId);
        lifted = true;
      }
      const held = num(row.held_balance);
      if (held <= 0) {
        if (!lifted) return { ok: false, error: "none" };
        await o.record?.({ amount: 0, lifted, turnover: 0 });
        return { ok: true, amount: 0, lifted };
      }
      const ref = uuidv7(now);
      const note = "เติมเครดิตรอเติม";
      await move(userId, "held", -held, "held_release", { ref, note, now, actorId: o.actorId ?? null });
      await move(userId, "balance", held, "held_release", { ref, note, now, actorId: o.actorId ?? null });
      await run("UPDATE users SET turnover_required = turnover_required + ?, held_turnover = 0, held_source = NULL, held_note = NULL WHERE id = ?", num(row.held_turnover), userId);
      if (row.held_source && sourceOn(guard.settings, row.held_source)) await bind(userId, row.held_source, row.held_note, ref, now, null);
      await run("UPDATE deposits SET released_at = ? WHERE user_id = ? AND held_at IS NOT NULL AND released_at IS NULL", now, userId);
      await o.record?.({ amount: held, lifted, turnover: num(row.held_turnover) });
      return { ok: true, amount: held, lifted };
    },
    { now: o.now, settings: o.settings },
  );
}
