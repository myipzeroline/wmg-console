import "server-only";
import { q1, run, tx } from "@/server/db";

/** "held": credit waiting while a member is under the credit guard's condition (เครดิตรอเติม, credit-guard.ts) */
export type WalletKind = "balance" | "cashback" | "affiliate" | "held";

/**
 * Ledger types. With AMB's seamless wallet the games play with the main balance itself: money that reaches the main
 * wallet (a deposit, a bonus, a prize, a refund) is moved on into the game (`game_in`, negative), and
 * credit is taken back out of the game (`game_out`, positive) to pay a withdrawal or a deduction.
 */
export type TxType =
  | "deposit"
  | "bonus"
  | "withdraw"
  | "withdraw_refund"
  | "game_in"
  | "game_out"
  | "cashback_earn"
  | "cashback_claim"
  | "aff_earn"
  | "aff_transfer"
  | "voucher"
  | "adjust"
  /** credit won with points (lucky wheel, point shop) */
  | "game"
  /** paid once when a member reaches a VIP level */
  | "level_bonus"
  /** held credit topped up into the main balance: out of "held", into "balance", under one reference */
  | "held_release"
  /** credit above a withdrawal cap, cut when the member withdrew (the member site writes it, under the withdrawal's reference) */
  | "cap_cut";

export const WALLET_COLUMN: Record<WalletKind, string> = {
  balance: "balance",
  cashback: "cashback_balance",
  affiliate: "affiliate_balance",
  held: "held_balance",
};

export class InsufficientFundsError extends Error {
  constructor() {
    super("ยอดเงินไม่พอ");
  }
}

/**
 * Move money in or out of one wallet and write the ledger row.
 * amount is signed satang. Throws InsufficientFundsError instead of going negative.
 * The row lock taken by the UPDATE is held to the end of the surrounding transaction,
 * so the balance read back is exactly this movement's result.
 */
export async function move(
  userId: number,
  wallet: WalletKind,
  amount: number,
  type: TxType,
  { ref, note, now = Date.now(), actorId = null }: { ref?: string; note?: string; now?: number; actorId?: number | null } = {},
): Promise<number> {
  if (!Number.isInteger(amount) || amount === 0) throw new RangeError("amount must be a non-zero integer");
  const col = WALLET_COLUMN[wallet];
  return tx(async () => {
    const changed = await run(`UPDATE users SET ${col} = ${col} + ? WHERE id = ? AND ${col} + ? >= 0`, amount, userId, amount);
    if (changed.changes === 0) throw new InsufficientFundsError();
    const row = await q1<{ v: number }>(`SELECT ${col} AS v FROM users WHERE id = ?`, userId);
    await run(
      `INSERT INTO transactions (user_id, wallet, type, amount, balance_after, ref, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      wallet,
      type,
      amount,
      row!.v,
      ref?.slice(0, 40) ?? null,
      note?.slice(0, 255) ?? null,
      actorId,
      now,
    );
    return row!.v;
  });
}
