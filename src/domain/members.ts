/**
 * Closing a member account ("delete" in the back office) keeps every transaction; it is only allowed
 * when nothing is left that the member or the house would still owe, stakes still in play in a game
 * included (AMB seamless: a game may still settle them and pay into the balance), and credit still in
 * Pussy888 or 918Kiss (their own wallets) or on its way there.
 */
export interface CloseState {
  balance: number;
  cashback: number;
  affiliate: number;
  /** credit held for the member by the credit guard (เครดิตรอเติม), not topped up yet */
  held?: number;
  /** game bets taken from the balance and not settled, refunded or voided yet */
  openBets: number;
  /** deposits awaiting transfer or review */
  openDeposits: number;
  pendingWithdrawals: number;
  /** credit in the member's Pussy888 and 918Kiss accounts, satang (null: the games could not be asked) */
  gameCredit?: number | null;
  /** moves of credit to or from those games still waiting for the game's answer */
  openMoves?: number;
}

export type CloseBlocker = "balance" | "cashback" | "affiliate" | "held" | "bets" | "deposits" | "withdrawals" | "games" | "moves";

export function closeBlockers(s: CloseState): CloseBlocker[] {
  const out: CloseBlocker[] = [];
  if (s.balance !== 0) out.push("balance");
  if (s.cashback !== 0) out.push("cashback");
  if (s.affiliate !== 0) out.push("affiliate");
  if ((s.held ?? 0) !== 0) out.push("held");
  if (s.openBets > 0) out.push("bets");
  if (s.openDeposits > 0) out.push("deposits");
  if (s.pendingWithdrawals > 0) out.push("withdrawals");
  // Not knowing is not "empty": a game that could not be asked blocks too.
  if (s.gameCredit === null || (s.gameCredit ?? 0) > 0) out.push("games");
  if ((s.openMoves ?? 0) > 0) out.push("moves");
  return out;
}
