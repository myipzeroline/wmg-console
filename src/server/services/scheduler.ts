import "server-only";
import { payWeeklyCashback } from "./weekly-cashback";
import { hostname } from "node:os";
import { outsideTx, q1, run, tolerateMissingColumn, tolerateMissingTable, withLock } from "@/server/db";
import { pruneEmployeeSessions } from "./employee-auth";
import { expireDeposits } from "./finance";
import { syncIfDue } from "./game-sync";
import { payReferralCommission, SYNC_EVERY, syncGameStats } from "./game-stats";
import { promoteMembers } from "./levels";
import { pruneRateLimits } from "./ratelimit";
import { rollupStats } from "@/server/stats/rollup";
import { sealAudit, verifyAudit } from "./audit";
import { processPaymentEvents, reconcileGatewayDeposits } from "./payments";
import { processPayoutEvents, reconcilePayouts } from "./payouts";
import { matchBankNotices, readBankMessages, releaseHeldAmounts } from "./bank-notices";
import { sendTelegramTick } from "./telegram";
import { pushWaiting, sendBroadcastTick, sendPushTick } from "./push";
import { reconcileMoves } from "./transfer-games";
import { syncTransferStats, transferAlerts, TRANSFER_SYNC_EVERY } from "./transfer-stats";

/**
 * Background work: expire deposits, credit deposits paid through a payment gateway or matched from the banks'
 * LINE notifications (and tell the staff's Telegram), copy AMB SuperAPI's game catalog (daily), settle
 * Pussy888 and 918Kiss credit moves and read their reports, sum the games' transactions into daily figures, pay referral commission and weekly cashback, seal the audit log, and clean
 * up old rows. Every app instance runs the timer, but MariaDB named locks let only one of them do each kind of
 * work at a time. The lock names are server-wide (not per database): they start with wmg-console so a site
 * sharing the MariaDB server never waits on these.
 */
type State = {
  timer?: ReturnType<typeof setInterval>;
  payTimer?: ReturnType<typeof setInterval>;
  lastTick: number;
  lastPrune: number;
  lastStats?: number;
  lastVerify?: number;
  lastGameStats?: number;
  lastTransferStats?: number;
  ticking: boolean;
  gaming: boolean;
  paying?: boolean;
  banking?: boolean;
  telegramming?: boolean;
  pushing?: boolean;
  transferring?: boolean;
};
const state = ((globalThis as unknown as { __genzScheduler?: State }).__genzScheduler ??= {
  lastTick: 0,
  lastPrune: 0,
  ticking: false,
  gaming: false,
});

export const LOCK_NAME = "wmg-console:scheduler";
const GAME_LOCK = "wmg-console:game";
const PAY_LOCK = "wmg-console:payments";
const BANK_LOCK = "wmg-console:bank-notices";
const TELEGRAM_LOCK = "wmg-console:telegram";
const PUSH_LOCK = "wmg-console:push";
const TRANSFER_LOCK = "wmg-console:transfer-games";
/** Set SCHEDULER=off to run this instance without background work. */
export const schedulerEnabled = () => process.env.SCHEDULER !== "off";

const TICK_MS = 20_000;
/** Between ticks, how often to look for payment-gateway news: a paid deposit is credited within seconds. */
const PAY_WATCH_MS = 3_000;
const PRUNE_EVERY = 60 * 60_000;
/** Dashboard and report summaries in MongoDB (no-op without MongoDB). */
const STATS_EVERY = 60_000;
/** Full walk of the audit hash chain (sealing runs every tick). */
const VERIFY_EVERY = 6 * 60 * 60_000;

/** Run one job; log a failure instead of letting it stop the jobs after it. */
async function job(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    console.error(`[scheduler] ${name} failed:`, error instanceof Error ? error.message : error);
  }
}

export async function tick(now = Date.now()) {
  if (state.ticking) return;
  state.ticking = true;
  try {
    const r = await withLock(LOCK_NAME, async () => {
      await job("weekly cashback", () => payWeeklyCashback(now));
      await job("referral commission", () => payReferralCommission(now));
      await job("deposit expiry", () => expireDeposits(now));
      // Before migration 19 there are no held amounts.
      await job("held deposit amounts", () => tolerateMissingColumn(() => releaseHeldAmounts(now), 0));
      if (now - state.lastPrune > PRUNE_EVERY) {
        await job("pruning", async () => {
          await pruneEmployeeSessions(now);
          await pruneRateLimits(now);
          state.lastPrune = now;
        });
      }
      await job("audit sealing", () => sealAudit(now));
      if (now - (state.lastVerify ?? 0) >= VERIFY_EVERY) {
        state.lastVerify = now;
        await job("audit verification", () => verifyAudit(now));
      }
      if (now - (state.lastStats ?? 0) >= STATS_EVERY) {
        state.lastStats = now;
        // Summaries are rebuilt on read when stale, so a failure here only costs speed, never numbers.
        await job("stats rollup", () => rollupStats(now));
      }
      await run(
        "INSERT INTO system_status (name, `value`, updated_at) VALUES ('scheduler', ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_at = VALUES(updated_at)",
        JSON.stringify({ host: hostname(), pid: process.pid }),
        now,
      );
    });
    if (r.ran) state.lastTick = now;
  } finally {
    state.ticking = false;
  }
  // The game catalog and payment-gateway calls can be slow: each runs under its own lock so they never hold up the jobs above.
  void gameTick(now).catch((error) => console.error("[scheduler] games", error));
  void paymentTick(now).catch((error) => console.error("[scheduler] payments", error));
  // Catch up on bank messages of the last two days (a LINE connection that was down), and Telegram.
  void bankTick(now).catch((error) => console.error("[scheduler] bank notices", error));
  void telegramTick(now).catch((error) => console.error("[scheduler] telegram", error));
  void pushTick(now).catch((error) => console.error("[scheduler] push", error));
  void transferTick(now).catch((error) => console.error("[scheduler] pussy888 / 918kiss", error));
}

/**
 * Pussy888 and 918Kiss: moves of credit whose answer never came, settled by asking the game (every tick),
 * and the members' bets from the games' reports (every few minutes). Under their own lock: the games'
 * API can be slow. Tables missing before migration 33: nothing to do.
 */
export async function transferTick(now = Date.now()) {
  if (state.transferring) return;
  state.transferring = true;
  try {
    await withLock(TRANSFER_LOCK, async () => {
      await job("pussy888 / 918kiss moves", () => tolerateMissingTable(() => reconcileMoves(now), 0));
      if (now - (state.lastTransferStats ?? 0) >= TRANSFER_SYNC_EVERY) {
        state.lastTransferStats = now;
        await job("pussy888 / 918kiss bets", () => tolerateMissingTable(() => syncTransferStats(now), {}));
        await job("pussy888 / 918kiss alerts", () => tolerateMissingTable(() => transferAlerts(now), 0));
      }
    });
  } finally {
    state.transferring = false;
  }
}

/** Members' phone notifications and staff broadcasts; under their own lock, so a slow push service holds up nothing else. */
export async function pushTick(now = Date.now()) {
  if (state.pushing) return;
  state.pushing = true;
  try {
    await withLock(PUSH_LOCK, async () => {
      await job("push notifications", () => tolerateMissingTable(() => sendPushTick(now), 0));
      await job("push broadcast", () => tolerateMissingTable(() => sendBroadcastTick(now), 0));
    });
  } finally {
    state.pushing = false;
  }
}

/** Between ticks: a notification due or a broadcast going out is sent within seconds. */
export async function pushWatch(now = Date.now()) {
  if (state.pushing) return;
  if (await pushWaiting(now)) void pushTick(now).catch((error) => console.error("[scheduler] push", error));
}

/** Bank notifications from LINE: read the new messages, then match notices to deposits (crediting them). */
export async function bankTick(now = Date.now(), freshOnly = false) {
  if (state.banking) return;
  state.banking = true;
  try {
    await withLock(BANK_LOCK, async () => {
      await job("bank messages", () => tolerateMissingTable(() => tolerateMissingColumn(() => readBankMessages(now, freshOnly), 0), 0));
      await job("bank matching", () => tolerateMissingTable(() => tolerateMissingColumn(() => matchBankNotices(now), 0), 0));
    });
  } finally {
    state.banking = false;
  }
}

/** Telegram messages due; under their own lock, so a slow Telegram never holds up crediting. */
export async function telegramTick(now = Date.now()) {
  if (state.telegramming) return;
  state.telegramming = true;
  try {
    await withLock(TELEGRAM_LOCK, async () => {
      await job("telegram", () => tolerateMissingTable(() => sendTelegramTick(now), 0));
    });
  } finally {
    state.telegramming = false;
  }
}

/** One cheap query every few seconds: a fresh bank message to read, a notice to match, or a Telegram message due. */
export async function bankWatch(now = Date.now()) {
  if (state.banking && state.telegramming) return;
  const work = await tolerateMissingTable(
    () =>
      tolerateMissingColumn(
        () =>
          q1<{ b: number; t: number }>(
            `SELECT (EXISTS (SELECT 1 FROM bank_notices WHERE status = 'new')
                  OR EXISTS (SELECT 1 FROM line_messages m
                             JOIN bank_accounts a ON a.notify_mid = m.mid AND a.notify_source IS NOT NULL AND a.archived_at IS NULL
                             WHERE m.sent_at >= ? AND NOT EXISTS (SELECT 1 FROM bank_notices n WHERE n.line_message_id = m.message_id))) AS b,
                    EXISTS (SELECT 1 FROM telegram_outbox WHERE status = 'pending' AND next_at <= ?) AS t`,
            now - 10 * 60_000,
            now,
          ),
        undefined,
      ),
    undefined,
  );
  if (Number(work?.b) === 1) void bankTick(now, true).catch((error) => console.error("[scheduler] bank notices", error));
  if (Number(work?.t) === 1) void telegramTick(now).catch((error) => console.error("[scheduler] telegram", error));
}

/** Payment-gateway deposits: callbacks to act on, and open payins to ask the gateway about. */
export async function paymentTick(now = Date.now()) {
  if (state.paying) return;
  state.paying = true;
  try {
    await withLock(PAY_LOCK, async () => {
      await job("gateway callbacks", () => processPaymentEvents(now));
      await job("gateway deposits", () => reconcileGatewayDeposits(now));
      await job("gateway payout callbacks", () => processPayoutEvents(now));
      await job("gateway payouts", () => reconcilePayouts(now));
    });
  } finally {
    state.paying = false;
  }
}

/**
 * The game catalog from AMB SuperAPI (once a day, and straight away on a new install), then the daily
 * figures summed from the games' transactions, and the VIP levels fresh wagers may lift members to.
 */
export async function gameTick(now = Date.now()) {
  if (state.gaming) return;
  state.gaming = true;
  try {
    await withLock(GAME_LOCK, async () => {
      await job("game catalog", () => syncIfDue(now));
      if (now - (state.lastGameStats ?? 0) >= SYNC_EVERY) {
        state.lastGameStats = now;
        await job("game daily figures", () => syncGameStats(now));
        // Fresh wagers can lift members to a new VIP level (and pay its bonus).
        await job("VIP levels", () => promoteMembers(now));
      }
    });
  } finally {
    state.gaming = false;
  }
}

/**
 * One cheap query every few seconds; the payment job runs only when a callback is waiting or a deposit
 * asks to be checked (tables missing before migration 17: nothing to do).
 */
export async function paymentWatch(now = Date.now()) {
  if (state.paying) return;
  const work = await tolerateMissingTable(
    () =>
      tolerateMissingColumn(
        () =>
          q1<{ w: number }>(
            `SELECT (EXISTS (SELECT 1 FROM payment_events WHERE processed_at IS NULL AND kind = 'payin')
                  OR EXISTS (SELECT 1 FROM deposits WHERE method = 'gateway' AND gateway_checked_at IS NULL)) AS w`,
          ),
        undefined,
      ),
    undefined,
  );
  // Withdrawals sent to a gateway (migration 18): asked on their own, so a database before it still runs the rest.
  const payouts =
    Number(work?.w) === 1
      ? undefined
      : await tolerateMissingColumn(
          () =>
            q1<{ w: number }>(
              `SELECT (EXISTS (SELECT 1 FROM payment_events WHERE processed_at IS NULL AND kind = 'payout')
                    OR EXISTS (SELECT 1 FROM withdrawals WHERE payout_ref IS NOT NULL AND payout_checked_at IS NULL)) AS w`,
            ),
          undefined,
        );
  if (Number(work?.w) === 1 || Number(payouts?.w) === 1) await paymentTick(now);
}

/** Start the timer once per process (called from instrumentation at server start). */
export function startScheduler() {
  if (state.timer || !schedulerEnabled()) return;
  // Never inherit a request's transaction context.
  outsideTx(() => {
    state.timer = setInterval(() => {
      tick().catch((error) => console.error("[scheduler] tick failed", error));
    }, TICK_MS);
    state.timer.unref?.();
    state.payTimer = setInterval(() => {
      paymentWatch().catch((error) => console.error("[scheduler] payment watch failed", error));
      bankWatch().catch((error) => console.error("[scheduler] bank watch failed", error));
      pushWatch().catch((error) => console.error("[scheduler] push watch failed", error));
    }, PAY_WATCH_MS);
    state.payTimer.unref?.();
    tick().catch((error) => console.error("[scheduler] first tick failed", error));
  });
}

export const schedulerState = () => ({ running: !!state.timer, lastTick: state.lastTick });
