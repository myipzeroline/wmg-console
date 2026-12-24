import "server-only";
import { q, q1, run, tx, withLock } from "@/server/db";
import { newGamePassword, openPassword, sealPassword } from "@/server/game-secret";
import {
  addPlayer,
  changePassword,
  gameStep,
  getOrder,
  getUser,
  movable,
  newOrderId,
  playerDays,
  PRODUCT_NAME,
  randomUserName,
  reportsReady,
  setPlayerEnabled,
  setScore,
  TransferApiError,
  TRANSFER_PRODUCTS,
  transferReady,
  type PlayerDay,
  type ScoreOutcome,
  type TransferProduct,
} from "@/server/transfer-api";
import { move } from "./wallet";

/**
 * Pussy888 and 918Kiss beside AMB's seamless games. AMB plays with the main balance itself; these keep
 * their own wallet, a game account per member and product. So credit is moved by hand, in from the main
 * balance and back out to it, by the member (member site) or by staff (back office). Nothing is pushed
 * into a game on its own, which would empty the balance AMB's games play with.
 *
 * Every move is a transfer_moves row written before the game is called, under a fresh order id:
 *  - in: the main balance is taken (ledger game_in, negative) in the same transaction as the row, so the
 *    money is always somewhere. If the game refuses, it is put back (game_in, positive).
 *  - out: nothing moves here until the game says it took the credit; then game_out (positive) is written.
 * An answer that never came ("unknown", or a row left "pending" by a crash) is settled later by
 * reconcileMoves, which asks the game about the order id instead of guessing.
 * One move per member at a time, across both products and both apps (a named lock).
 *
 * Amounts are website money in satang; transfer-api.ts converts them to the games' credits.
 *
 * Shared verbatim by the back office (src/server/services/transfer-games.ts) and the member site
 * (src/server/transfer-games.ts): `./wallet` is each app's own, everything else has the same path.
 */

export interface TransferAccountRow {
  user_id: number;
  product: TransferProduct;
  username: string;
  password_enc: string | null;
  status: "active" | "disabled";
  created_at: number;
  updated_at: number;
}

export interface TransferMoveRow {
  id: number;
  order_id: string;
  product: TransferProduct;
  user_id: number;
  username: string;
  /** satang: positive into the game, negative out of it */
  amount: number;
  reason: MoveReason;
  status: "pending" | "done" | "failed" | "unknown" | "returned";
  code: number | null;
  message: string | null;
  game_balance: number | null;
  ref: string | null;
  actor_id: number | null;
  checks: number;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
}

/** Who moved it: the member, staff on the member page, or the back office closing an account. */
export type MoveReason = "member" | "staff" | "close";

/** A pending row younger than this may still be waiting for the game's answer (setScore times out at 20 s). */
export const PENDING_GRACE = 90_000;
/** "No such order" from getOrder is only believed once the order is this old. */
export const NOT_FOUND_AFTER = 3 * 60_000;

const clip = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);
/** One move per member at a time; the credit guard holds it too while it reads the games' credit (credit-guard.ts). */
export const moveLock = (userId: number) => `wmg:transfer:${userId}`;

/* ---------- accounts ---------- */

export async function accountOf(userId: number, product: TransferProduct): Promise<TransferAccountRow | null> {
  return (await q1<TransferAccountRow>("SELECT * FROM transfer_accounts WHERE user_id = ? AND product = ?", userId, product)) ?? null;
}

export async function accountsOf(userId: number): Promise<TransferAccountRow[]> {
  return q<TransferAccountRow>("SELECT * FROM transfer_accounts WHERE user_id = ? ORDER BY product", userId);
}

export type EnsureResult =
  { ok: true; account: TransferAccountRow; created: boolean } | { ok: false; error: "off" | "member" | "api" | "busy"; message?: string };

/**
 * The member's account on the product, created when there is none yet. The username comes from the game
 * (RandomUserName); the password is made here and kept sealed. The row is written first and removed
 * again if the game refuses, so a crash in between leaves a row repairAccount can finish.
 */
export async function ensureAccount(userId: number, product: TransferProduct, now = Date.now()): Promise<EnsureResult> {
  if (!transferReady(product)) return { ok: false, error: "off" };
  const existing = await accountOf(userId, product);
  if (existing) return { ok: true, account: existing, created: false };
  const member = await q1<{ phone: string | null; role: string; status: string }>("SELECT phone, role, status FROM users WHERE id = ?", userId);
  if (!member || member.role !== "member" || member.status !== "active") return { ok: false, error: "member" };
  const r = await withLock(
    moveLock(userId),
    async (): Promise<EnsureResult> => {
      const again = await accountOf(userId, product);
      if (again) return { ok: true, account: again, created: false };
      let lastError = "";
      for (let attempt = 0; attempt < 3; attempt++) {
        let username: string;
        try {
          username = await randomUserName(product);
        } catch (error) {
          return { ok: false, error: "api", message: error instanceof Error ? error.message : String(error) };
        }
        const password = newGamePassword();
        const inserted = await run(
          "INSERT IGNORE INTO transfer_accounts (user_id, product, username, password_enc, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)",
          userId,
          product,
          username,
          sealPassword(product, userId, password),
          now,
          now,
        );
        if (inserted.changes === 0) {
          const mine = await accountOf(userId, product);
          if (mine) return { ok: true, account: mine, created: false };
          continue;
        }
        try {
          await addPlayer(product, { username, password, name: `M${userId}`, tel: member.phone ?? "", memo: `wmg uid ${userId}` });
          return { ok: true, account: (await accountOf(userId, product))!, created: true };
        } catch (error) {
          await run("DELETE FROM transfer_accounts WHERE user_id = ? AND product = ? AND username = ?", userId, product, username);
          lastError = error instanceof Error ? error.message : String(error);
          // -1: the name was taken between RandomUserName and addUser; try another.
          if (error instanceof TransferApiError && error.kind === "api" && error.code === -1) continue;
          return { ok: false, error: "api", message: lastError };
        }
      }
      return { ok: false, error: "api", message: lastError || "no free username" };
    },
    10,
  );
  return r.ran ? r.value : { ok: false, error: "busy" };
}

/** Make sure the game has the account this site recorded (after a crash between the row and addUser). */
export async function repairAccount(userId: number, product: TransferProduct): Promise<boolean> {
  const account = await accountOf(userId, product);
  if (!account) return false;
  if (await getUser(product, account.username)) return true;
  const kept = openPassword(product, userId, account.password_enc);
  const password = kept ?? newGamePassword();
  await addPlayer(product, { username: account.username, password, name: `M${userId}`, memo: `wmg uid ${userId}` });
  if (!kept) {
    await run(
      "UPDATE transfer_accounts SET password_enc = ?, updated_at = ? WHERE user_id = ? AND product = ?",
      sealPassword(product, userId, password),
      Date.now(),
      userId,
      product,
    );
  }
  return true;
}

/** The password the member signs in to the game's app with, or null when it cannot be read. */
export async function passwordOf(userId: number, product: TransferProduct): Promise<string | null> {
  const account = await accountOf(userId, product);
  return account ? openPassword(product, userId, account.password_enc) : null;
}

export type PasswordResult = { ok: true; password: string } | { ok: false; error: "none" | "unreadable" | "api"; message?: string };

/** A new password on the game (a made-up one unless given), kept sealed here. */
export async function setPassword(userId: number, product: TransferProduct, password = newGamePassword(), now = Date.now()): Promise<PasswordResult> {
  const account = await accountOf(userId, product);
  if (!account) return { ok: false, error: "none" };
  const old = openPassword(product, userId, account.password_enc);
  if (!old) return { ok: false, error: "unreadable" };
  try {
    await changePassword(product, account.username, old, password, { name: `M${userId}`, memo: `wmg uid ${userId}` });
  } catch (error) {
    return { ok: false, error: "api", message: error instanceof Error ? error.message : String(error) };
  }
  await run(
    "UPDATE transfer_accounts SET password_enc = ?, updated_at = ? WHERE user_id = ? AND product = ?",
    sealPassword(product, userId, password),
    now,
    userId,
    product,
  );
  return { ok: true, password };
}

/** Lock or unlock the account on the game (a locked player cannot sign in to the app). */
export async function setAccountEnabled(
  userId: number,
  product: TransferProduct,
  enabled: boolean,
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; error: "none" | "api"; message?: string }> {
  const account = await accountOf(userId, product);
  if (!account) return { ok: false, error: "none" };
  try {
    const after = await setPlayerEnabled(product, account.username, enabled);
    await run("UPDATE transfer_accounts SET status = ?, updated_at = ? WHERE user_id = ? AND product = ?", after ? "active" : "disabled", now, userId, product);
    return after === enabled ? { ok: true } : { ok: false, error: "api", message: "the game did not change the account" };
  } catch (error) {
    return { ok: false, error: "api", message: error instanceof Error ? error.message : String(error) };
  }
}

/* ---------- moving credit ---------- */

export type MoveError =
  /** the product is not configured */
  | "off"
  /** no account on the product */
  | "none"
  /** the account is locked */
  | "disabled"
  /** the member may not move money (suspended, closed) */
  | "member"
  /** not a positive whole number of credit hundredths */
  | "amount"
  /** not that much in the main balance */
  | "balance"
  /** another move of this member is under way */
  | "busy"
  /** a move of this member is waiting for the game's answer */
  | "open"
  /** the member is in a game: credit cannot be taken out */
  | "inGame"
  /** not that much credit in the game */
  | "insufficient"
  /** the agent's own credit cannot cover it */
  | "agent"
  /** the game refused or could not be reached */
  | "api";

export type MoveResult =
  | { ok: true; status: "done"; amount: number; gameBalance: number | null; orderId: string }
  /** sent, but the answer never came: the money is held until the game is asked (reconcileMoves) */
  | { ok: true; status: "unknown"; amount: number; orderId: string }
  | { ok: false; error: MoveError; message?: string };

type MoveOptions = { reason: MoveReason; actorId?: number | null; ip?: string | null; ref?: string | null; waitSeconds?: number };

/** Moves of this member still waiting for the game's answer (any product). */
export async function openMoves(userId: number): Promise<TransferMoveRow[]> {
  return q<TransferMoveRow>("SELECT * FROM transfer_moves WHERE user_id = ? AND status IN ('pending','unknown') ORDER BY id", userId);
}

/** Money taken from the main balance for a game but not confirmed there yet, satang. */
export async function inFlight(userId: number): Promise<number> {
  const r = await q1<{ s: number | string | null }>(
    "SELECT SUM(amount) AS s FROM transfer_moves WHERE user_id = ? AND status IN ('pending','unknown') AND amount > 0",
    userId,
  );
  return Number(r?.s ?? 0);
}

const note = (product: TransferProduct, what: "in" | "back" | "out" | "late") =>
  ({
    in: `โยกเงินเข้า ${PRODUCT_NAME[product]}`,
    back: `คืนเงิน: โยกเข้า ${PRODUCT_NAME[product]} ไม่สำเร็จ`,
    out: `โยกเงินออกจาก ${PRODUCT_NAME[product]}`,
    late: `โยกเงินออกจาก ${PRODUCT_NAME[product]} (ตรวจย้อนหลัง)`,
  })[what];

/**
 * Move `amount` satang from the main balance into the member's account on the product. The money leaves
 * the main balance with the row, so it is never in two places; a refusal puts it back at once.
 */
export async function moveIn(userId: number, product: TransferProduct, amount: number, opts: MoveOptions): Promise<MoveResult> {
  if (!transferReady(product)) return { ok: false, error: "off" };
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount % gameStep(product) !== 0) return { ok: false, error: "amount" };
  const account = await accountOf(userId, product);
  if (!account) return { ok: false, error: "none" };
  if (account.status !== "active") return { ok: false, error: "disabled" };
  const r = await withLock(
    moveLock(userId),
    async (): Promise<MoveResult> => {
      if ((await openMoves(userId)).length > 0) return { ok: false, error: "open" };
      const now = Date.now();
      const orderId = newOrderId(now);
      const reserved = await tx(async (): Promise<{ id: number } | MoveError> => {
        const u = await q1<{ balance: number; status: string; role: string }>("SELECT balance, status, role FROM users WHERE id = ? FOR UPDATE", userId);
        if (!u || u.role !== "member" || u.status !== "active") return "member";
        if (Number(u.balance) < amount) return "balance";
        const id = (
          await run(
            `INSERT INTO transfer_moves (order_id, product, user_id, username, amount, reason, status, ref, actor_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
            orderId,
            product,
            userId,
            account.username,
            amount,
            opts.reason,
            clip(opts.ref, 40),
            opts.actorId ?? null,
            now,
            now,
          )
        ).lastId;
        await move(userId, "balance", -amount, "game_in", { ref: orderId, note: note(product, "in"), now, actorId: opts.actorId ?? null });
        return { id: Number(id) };
      });
      if (typeof reserved === "string") return { ok: false, error: reserved };
      const outcome = await setScore(product, account.username, amount, orderId, opts.ip ?? undefined);
      return settleIn(reserved.id, outcome, Date.now());
    },
    opts.waitSeconds ?? 0,
  );
  return r.ran ? r.value : { ok: false, error: "busy" };
}

async function settleIn(id: number, outcome: ScoreOutcome, now: number): Promise<MoveResult> {
  const row = (await q1<TransferMoveRow>("SELECT * FROM transfer_moves WHERE id = ?", id))!;
  const amount = Number(row.amount);
  if (outcome.status === "done") {
    await run(
      "UPDATE transfer_moves SET status = 'done', code = ?, message = ?, game_balance = ?, updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('pending','unknown')",
      outcome.code,
      clip(outcome.message, 255),
      outcome.balance,
      now,
      now,
      id,
    );
    return { ok: true, status: "done", amount, gameBalance: outcome.balance, orderId: row.order_id };
  }
  if (outcome.status === "failed") {
    await returnIn(row, now, outcome.code, outcome.message);
    // Going in, "not enough credit" is the agent's: players' credit is taken from it.
    const error: MoveError = outcome.reason === "insufficient" ? "agent" : outcome.reason === "noAccount" ? "none" : "api";
    return { ok: false, error, message: outcome.message };
  }
  await run(
    "UPDATE transfer_moves SET status = 'unknown', code = ?, message = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
    outcome.code,
    clip(outcome.message, 255),
    now,
    id,
  );
  return { ok: true, status: "unknown", amount, orderId: row.order_id };
}

/** A move in the game did not apply: the money goes back to the main balance. */
async function returnIn(row: TransferMoveRow, now: number, code: number | null, message: string | null) {
  await tx(async () => {
    const changed = await run(
      "UPDATE transfer_moves SET status = 'returned', code = ?, message = ?, updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('pending','unknown')",
      code,
      clip(message, 255),
      now,
      now,
      row.id,
    );
    if (changed.changes === 1) await move(row.user_id, "balance", Number(row.amount), "game_in", { ref: row.order_id, note: note(row.product, "back"), now });
  });
}

/**
 * Move credit out of the member's account on the product into the main balance: `amount` satang, or
 * "all" of it that makes whole credit hundredths. Nothing moves here until the game confirms it took the
 * credit; a member in a game is refused (the game would refuse too).
 */
export async function moveOut(userId: number, product: TransferProduct, amount: number | "all", opts: MoveOptions): Promise<MoveResult> {
  if (!transferReady(product)) return { ok: false, error: "off" };
  if (amount !== "all" && (!Number.isSafeInteger(amount) || amount <= 0 || amount % gameStep(product) !== 0)) return { ok: false, error: "amount" };
  const account = await accountOf(userId, product);
  if (!account) return { ok: false, error: "none" };
  const r = await withLock(
    moveLock(userId),
    async (): Promise<MoveResult> => {
      if ((await openMoves(userId)).length > 0) return { ok: false, error: "open" };
      const member = await q1<{ status: string; role: string }>("SELECT status, role FROM users WHERE id = ?", userId);
      // Staff may still take credit back for a suspended member (to pay out or close the account).
      if (!member || member.role !== "member" || (opts.reason === "member" && member.status !== "active")) return { ok: false, error: "member" };
      let game;
      try {
        game = await getUser(product, account.username);
      } catch (error) {
        return { ok: false, error: "api", message: error instanceof Error ? error.message : String(error) };
      }
      if (!game) return { ok: false, error: "none" };
      if (game.inGame) return { ok: false, error: "inGame" };
      const take = amount === "all" ? movable(product, game.balance) : amount;
      if (take <= 0) return { ok: false, error: amount === "all" ? "insufficient" : "amount" };
      if (take > game.balance) return { ok: false, error: "insufficient" };
      const now = Date.now();
      const orderId = newOrderId(now);
      const id = (
        await run(
          `INSERT INTO transfer_moves (order_id, product, user_id, username, amount, reason, status, ref, actor_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
          orderId,
          product,
          userId,
          account.username,
          -take,
          opts.reason,
          clip(opts.ref, 40),
          opts.actorId ?? null,
          now,
          now,
        )
      ).lastId;
      const outcome = await setScore(product, account.username, -take, orderId, opts.ip ?? undefined);
      const at = Date.now();
      if (outcome.status === "failed") {
        await run(
          "UPDATE transfer_moves SET status = 'failed', code = ?, message = ?, updated_at = ?, finished_at = ? WHERE id = ? AND status = 'pending'",
          outcome.code,
          clip(outcome.message, 255),
          at,
          at,
          id,
        );
        const error: MoveError =
          outcome.reason === "inGame" ? "inGame" : outcome.reason === "insufficient" ? "insufficient" : outcome.reason === "noAccount" ? "none" : "api";
        return { ok: false, error, message: outcome.message };
      }
      if (outcome.status === "unknown") {
        await run(
          "UPDATE transfer_moves SET status = 'unknown', code = ?, message = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
          outcome.code,
          clip(outcome.message, 255),
          at,
          id,
        );
        return { ok: true, status: "unknown", amount: take, orderId };
      }
      await tx(async () => {
        const changed = await run(
          "UPDATE transfer_moves SET status = 'done', code = ?, message = ?, game_balance = ?, updated_at = ?, finished_at = ? WHERE id = ? AND status = 'pending'",
          outcome.code,
          clip(outcome.message, 255),
          outcome.balance,
          at,
          at,
          id,
        );
        if (changed.changes === 1)
          await move(userId, "balance", take, "game_out", { ref: orderId, note: note(product, "out"), now: at, actorId: opts.actorId ?? null });
      });
      return { ok: true, status: "done", amount: take, gameBalance: outcome.balance, orderId };
    },
    opts.waitSeconds ?? 0,
  );
  return r.ran ? r.value : { ok: false, error: "busy" };
}

/** Moves whose answer never came, settled by asking the game about the order. Returns how many were settled. */
export async function reconcileMoves(now = Date.now(), limit = 30): Promise<number> {
  // Only products whose orders can be looked up: without a report address staff settle them (settleByHand),
  // and their moves must not fill the batch and starve the others.
  const products = TRANSFER_PRODUCTS.filter((p) => transferReady(p) && reportsReady(p));
  if (products.length === 0) return 0;
  const rows = await q<TransferMoveRow>(
    "SELECT * FROM transfer_moves WHERE status IN ('pending','unknown') AND updated_at < ? AND product IN (?) ORDER BY id LIMIT ?",
    now - PENDING_GRACE,
    products,
    limit,
  );
  let settled = 0;
  for (const row of rows) {
    let exists: boolean;
    let after: number | null = null;
    try {
      const info = await getOrder(row.product, row.order_id);
      exists = info.exists;
      after = info.after;
    } catch (error) {
      await run(
        "UPDATE transfer_moves SET checks = checks + 1, message = ?, updated_at = ? WHERE id = ?",
        clip(error instanceof Error ? `getOrder: ${error.message}` : "getOrder failed", 255),
        now,
        row.id,
      );
      continue;
    }
    if (exists) {
      await tx(async () => {
        const changed = await run(
          "UPDATE transfer_moves SET status = 'done', game_balance = COALESCE(?, game_balance), checks = checks + 1, updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('pending','unknown')",
          after,
          now,
          now,
          row.id,
        );
        // A move out the game did apply: the credit left the game, so it belongs in the main balance.
        if (changed.changes === 1 && Number(row.amount) < 0) {
          await move(row.user_id, "balance", -Number(row.amount), "game_out", { ref: row.order_id, note: note(row.product, "late"), now });
        }
      });
      settled++;
    } else if (now - Number(row.created_at) >= NOT_FOUND_AFTER) {
      if (Number(row.amount) > 0) await returnIn(row, now, row.code, "the game has no such order");
      else
        await run(
          "UPDATE transfer_moves SET status = 'failed', checks = checks + 1, message = 'the game has no such order', updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('pending','unknown')",
          now,
          now,
          row.id,
        );
      settled++;
    } else {
      await run("UPDATE transfer_moves SET checks = checks + 1, updated_at = ? WHERE id = ?", now, row.id);
    }
  }
  return settled;
}

/**
 * Staff's verdict on a move the game never answered, after checking it in the game's own back office (for
 * a product whose order lookup is not available, or one the lookup keeps failing on). "done": the game
 * applied it (a move out then pays the main balance); "failed": it did not (a move in then gives the
 * money back). Only a move still waiting, past PENDING_GRACE, can be settled this way.
 */
export async function settleByHand(
  moveId: number,
  verdict: "done" | "failed",
  actorId: number,
  now = Date.now(),
): Promise<{ ok: true; row: TransferMoveRow } | { ok: false; error: "notFound" | "settled" | "tooSoon" }> {
  const row = await q1<TransferMoveRow>("SELECT * FROM transfer_moves WHERE id = ?", moveId);
  if (!row) return { ok: false, error: "notFound" };
  if (row.status !== "pending" && row.status !== "unknown") return { ok: false, error: "settled" };
  if (now - Number(row.updated_at) < PENDING_GRACE) return { ok: false, error: "tooSoon" };
  const amount = Number(row.amount);
  const by = `ตรวจโดยพนักงาน #${actorId}`;
  if (verdict === "failed" && amount > 0) {
    await returnIn(row, now, row.code, by);
  } else {
    await tx(async () => {
      const changed = await run(
        "UPDATE transfer_moves SET status = ?, message = ?, actor_id = COALESCE(actor_id, ?), updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('pending','unknown')",
        verdict,
        by,
        actorId,
        now,
        now,
        row.id,
      );
      if (changed.changes === 1 && verdict === "done" && amount < 0) {
        await move(row.user_id, "balance", -amount, "game_out", { ref: row.order_id, note: note(row.product, "late"), now, actorId });
      }
    });
  }
  return { ok: true, row: (await q1<TransferMoveRow>("SELECT * FROM transfer_moves WHERE id = ?", moveId))! };
}

/* ---------- balances ---------- */

export type GameBalance =
  | { product: TransferProduct; username: string; status: "active" | "disabled"; ok: true; balance: number; credits: number; inGame: boolean }
  /** the game could not be asked just now */
  | { product: TransferProduct; username: string; status: "active" | "disabled"; ok: false };

/** The member's credit in each game they have an account on, read live (in parallel). */
export async function balancesOf(userId: number): Promise<GameBalance[]> {
  const accounts = await accountsOf(userId);
  return Promise.all(
    accounts.map(async (a): Promise<GameBalance> => {
      const base = { product: a.product, username: a.username, status: a.status };
      if (!transferReady(a.product)) return { ...base, ok: false };
      try {
        const user = await getUser(a.product, a.username);
        return user ? { ...base, ok: true, balance: user.balance, credits: user.credits, inGame: user.inGame } : { ...base, ok: false };
      } catch {
        return { ...base, ok: false };
      }
    }),
  );
}

/* ---------- what members bet (the games' reports) ---------- */

/** Bangkok "YYYY-MM-DD" of an epoch ms, and the day before it. */
const bkkDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * A member's days on a product, as the game's report gives them: bets and the house result. Bets not
 * counted before come off the promotion turnover requirement, exactly once (counted_bets).
 */
export async function saveTransferDays(userId: number, product: TransferProduct, days: PlayerDay[], now = Date.now()) {
  for (const d of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) continue;
    await tx(async () => {
      const row = await q1<{ counted_bets: number }>(
        "SELECT counted_bets FROM transfer_game_days WHERE day_key = ? AND user_id = ? AND product = ? FOR UPDATE",
        d.day,
        userId,
        product,
      );
      if (!row && d.bets === 0 && d.houseWin === 0) return;
      const counted = Number(row?.counted_bets ?? 0);
      const delta = Math.max(0, d.bets - counted);
      await run(
        `INSERT INTO transfer_game_days (day_key, user_id, product, bets, house_win, counted_bets, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE bets = VALUES(bets), house_win = VALUES(house_win), counted_bets = GREATEST(counted_bets, VALUES(counted_bets)), synced_at = VALUES(synced_at)`,
        d.day,
        userId,
        product,
        d.bets,
        d.houseWin,
        Math.max(counted, d.bets),
        now,
      );
      if (delta > 0) await run("UPDATE users SET turnover_required = GREATEST(0, turnover_required - ?) WHERE id = ? AND turnover_required > 0", delta, userId);
    });
  }
}

/** One member's yesterday and today on every product they have an account on, read live (before a withdrawal checks turnover). */
export async function syncMemberDays(userId: number, now = Date.now()): Promise<void> {
  const today = bkkDay(now);
  const yesterday = bkkDay(now - 24 * 3_600_000);
  for (const a of await accountsOf(userId)) {
    if (!transferReady(a.product) || !reportsReady(a.product)) continue;
    await saveTransferDays(userId, a.product, await playerDays(a.product, a.username, yesterday, today), now);
  }
}
