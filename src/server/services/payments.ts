import "server-only";
import { closeEnough, paidAmount } from "@/server/payments/rules";
import { formatBaht } from "@/core/rules/money";
import { SITE_CURRENCY } from "@/lib/credits";
import { q, q1, run, tolerateMissingColumn } from "@/server/db";
import { gatewayById, type Gateway } from "@/server/payments/gateways";
import { providerOf, type Payin } from "@/server/payments/providers";
import { approveDeposit } from "./finance";

/**
 * Deposits paid through a payment gateway. The member site creates the payin and stores each signed
 * callback in payment_events; here every callback only asks for its deposit to be checked again, and
 * the check asks the gateway itself (GET), so what credits money is always the gateway's own answer:
 * a forged, repeated or out-of-order callback can at most cause one more look.
 *
 * The same check runs on its own for every open gateway deposit (callbacks get lost), and for a while
 * after one expired, because a payment verified late can still turn an expired payin into a paid one.
 */

const OPEN_EVERY = 60_000;
const LATE_EVERY = 5 * 60_000;
/** how long after expiry a paid-late payin is still looked for */
const LATE_FOR = 2 * 60 * 60_000;
/** a deposit the gateway never heard of (the create never got through) is closed after this */
const LOST_AFTER = 15 * 60_000;
/** an open deposit the gateway cannot be asked about is closed this long after it expired */
const UNREACHABLE_AFTER = 30 * 60_000;
const BATCH = 20;

export type DepositStep = "credit" | "close" | "note" | "mismatch";

/** What a payin's state does to its deposit. Only a paid payin for exactly this amount, in the site's currency, credits anything. */
export function nextDepositStep(deposit: { status: string; amount: number }, payin: Payin): DepositStep {
  const open = deposit.status === "awaiting" || deposit.status === "pending";
  if (payin.state === "paid") {
    // Approved deposits are never credited twice; a staff rejection stands.
    if (!open && deposit.status !== "expired") return "note";
    // Credited with what the member paid: a gateway that keeps open amounts unique moves them by a few cents.
    const paid = paidAmount(payin);
    return payin.currency === SITE_CURRENCY && (paid === deposit.amount || closeEnough(deposit.amount, paid)) ? "credit" : "mismatch";
  }
  if (payin.state === "open") return "note";
  return open ? "close" : "note";
}

type GatewayDeposit = {
  id: number;
  user_id: number;
  amount: number;
  status: string;
  gateway_id: number;
  gateway_ref: string | null;
  gateway_txn_id: string | null;
  created_at: number;
  expires_at: number;
};
const COLUMNS = "id, user_id, amount, status, gateway_id, gateway_ref, gateway_txn_id, created_at, expires_at";

const touch = (id: number, now: number) => run("UPDATE deposits SET gateway_checked_at = ? WHERE id = ?", now, id);

const close = (id: number, note: string) =>
  run("UPDATE deposits SET status = 'expired', note = ? WHERE id = ? AND status IN ('awaiting','pending')", note.slice(0, 255), id);

/** Act on what the gateway says about one deposit's payin. Returns what happened, for the log. */
async function apply(d: GatewayDeposit, payin: Payin, now: number): Promise<string> {
  if (d.gateway_ref && payin.ref && payin.ref !== d.gateway_ref) {
    await touch(d.id, now);
    return `payin ${payin.txnId} belongs to ${payin.ref}, not ${d.gateway_ref}`;
  }
  const step = nextDepositStep(d, payin);
  let result: string = step;
  if (step === "credit") {
    // The deposit is what the member paid (the QR's amount, the bank's word on what arrived), not what they typed,
    // which stays beside it with the QR's amount, only to be shown (migration 41).
    const paid = paidAmount(payin);
    await tolerateMissingColumn(
      () =>
        run(
          "UPDATE deposits SET requested_amount = COALESCE(requested_amount, amount), pay_amount = COALESCE(pay_amount, ?) WHERE id = ?",
          payin.payAmount ?? null,
          d.id,
        ),
      undefined,
    );
    if (paid !== d.amount) await run("UPDATE deposits SET amount = ? WHERE id = ? AND status IN ('awaiting','pending','expired')", paid, d.id);
    const r = await approveDeposit(d.id, null, now, null, { gateway: true });
    // The main balance is what the games play with (AMB seamless wallet): credited is playable.
    result = r.ok ? "credited" : `not credited: ${r.error}`;
  } else if (step === "close") {
    await close(d.id, `ชำระไม่สำเร็จ (${payin.status})`);
    result = "closed";
  } else if (step === "mismatch") {
    result = `held: gateway says ${payin.amount} ${payin.currency}, deposit is ${d.amount} ${SITE_CURRENCY}`;
    console.warn(`[payments] deposit ${d.id} ${result}`);
    // Paid, but not what was asked: staff decide. It joins the deposits to check (the menu's count, the alerts).
    const paidText = paidAmount(payin) >= 0 ? `${formatBaht(paidAmount(payin))} ${payin.currency || "?"}` : payin.currency || "?";
    await run(
      "UPDATE deposits SET status = 'pending', note = ? WHERE id = ? AND status = 'awaiting'",
      `ชำระแล้วแต่ยอดไม่ตรง: ระบบชำระเงินแจ้ง ${paidText}`.slice(0, 255),
      d.id,
    );
  }
  const expires = payin.expiresAt ?? 0;
  await run(
    `UPDATE deposits SET gateway_status = ?, gateway_txn_id = COALESCE(gateway_txn_id, ?), gateway_checked_at = ?,
       pay_url = IF(status IN ('awaiting','pending'), COALESCE(?, pay_url), pay_url),
       expires_at = IF(status IN ('awaiting','pending') AND ? > 0, ?, expires_at)
     WHERE id = ?`,
    payin.status.slice(0, 20),
    payin.txnId,
    now,
    payin.payUrl,
    expires,
    expires,
    d.id,
  );
  return result;
}

/** Each stored payin callback marks its deposit for an immediate check (reconcileGatewayDeposits does the checking). */
export async function processPaymentEvents(now = Date.now()): Promise<number> {
  const events = await q<{ id: number; gateway_id: number; txn_id: string; merchant_ref: string | null }>(
    "SELECT id, gateway_id, txn_id, merchant_ref FROM payment_events WHERE processed_at IS NULL AND kind = 'payin' ORDER BY id LIMIT 100",
  );
  for (const e of events) {
    const d = await q1<{ id: number }>(
      "SELECT id FROM deposits WHERE method = 'gateway' AND gateway_id = ? AND (gateway_txn_id = ? OR gateway_ref = ?) ORDER BY id DESC LIMIT 1",
      e.gateway_id,
      e.txn_id,
      e.merchant_ref ?? "",
    );
    if (d) await run("UPDATE deposits SET gateway_checked_at = NULL WHERE id = ?", d.id);
    await run("UPDATE payment_events SET processed_at = ?, result = ? WHERE id = ?", now, d ? `check deposit ${d.id}` : "no matching deposit", e.id);
  }
  return events.length;
}

/** Ask the gateway about deposits that need it: marked by a callback, open, or recently expired. */
export async function reconcileGatewayDeposits(now = Date.now()): Promise<number> {
  const rows = await q<GatewayDeposit>(
    `SELECT ${COLUMNS} FROM deposits
     WHERE method = 'gateway' AND (
       gateway_checked_at IS NULL
       OR (status IN ('awaiting','pending') AND gateway_checked_at < ?)
       OR (status = 'expired' AND expires_at > ? AND gateway_checked_at < ?
           AND (gateway_status IS NULL OR gateway_status IN ('pending','processing','expired'))))
     ORDER BY gateway_checked_at IS NOT NULL, gateway_checked_at, id
     LIMIT ${BATCH}`,
    now - OPEN_EVERY,
    now - LATE_FOR,
    now - LATE_EVERY,
  );
  const gateways = new Map<number, Promise<Gateway | null>>();
  let checked = 0;
  for (const d of rows) {
    if (!gateways.has(d.gateway_id)) gateways.set(d.gateway_id, gatewayById(d.gateway_id));
    const gw = await gateways.get(d.gateway_id)!;
    const provider = gw ? providerOf(gw.provider) : null;
    const open = d.status === "awaiting" || d.status === "pending";
    if (!gw?.creds || !provider) {
      // No usable keys (gateway deleted, or another GAME_SECRET_KEY): nothing can be checked.
      if (open && now > Number(d.expires_at) + UNREACHABLE_AFTER) await close(d.id, "หมดเวลา (ตรวจสอบกับระบบชำระเงินไม่ได้)");
      await touch(d.id, now);
      continue;
    }
    const r = await provider.getPayin(gw.creds, { txnId: d.gateway_txn_id, ref: d.gateway_ref ?? "" });
    if (!r.ok) {
      if (open && now > Number(d.expires_at) + UNREACHABLE_AFTER) await close(d.id, "หมดเวลา (ตรวจสอบกับระบบชำระเงินไม่ได้)");
      await touch(d.id, now);
      continue;
    }
    if (!r.payin) {
      // The gateway never got the payin (the create failed on the way): give the create time, then close.
      if (open && now - Number(d.created_at) > LOST_AFTER) await close(d.id, "ไม่พบรายการที่ระบบชำระเงิน");
      await touch(d.id, now);
      continue;
    }
    const result = await apply(d, r.payin, now);
    if (result !== "note") console.info(`[payments] deposit ${d.id}: ${r.payin.status} → ${result}`);
    checked++;
  }
  return checked;
}
