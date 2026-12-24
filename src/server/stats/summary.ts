import "server-only";
import { q1 } from "@/server/db";
import { sumGame, sumMoney } from "@/server/stats/derive";
import type { RangeStats } from "@/server/stats/store";

/*
 * Figures the dashboards share (the overview and the bank accounts dashboard), so both show the same
 * numbers. Amounts are satang. Callers check the viewer's permissions.
 */

/** Play over the range from the daily game figures (see server/stats). */
export async function gameTotals(s: RangeStats) {
  const g = sumGame(s.days);
  return { turnover: g.bets, ggr: g.houseWin, players: await s.players() };
}

export function moneyTotals(s: RangeStats) {
  const m = sumMoney(s.days);
  return { deposits: m.deposits, withdrawals: m.withdrawals, newMembers: m.members, firstDeposits: m.ftd.n };
}

/** What waits for staff now: deposits to check, withdrawals to pay, and game money a rollback or void could not take back. */
export async function queues() {
  const r = await q1<{ dn: number; ds: number | null; wn: number; ws: number | null; open: number }>(
    `SELECT
       (SELECT COUNT(*) FROM deposits WHERE status = 'pending') AS dn,
       (SELECT SUM(amount) FROM deposits WHERE status = 'pending') AS ds,
       (SELECT COUNT(*) FROM withdrawals WHERE status = 'pending') AS wn,
       (SELECT SUM(amount) FROM withdrawals WHERE status = 'pending') AS ws,
       (SELECT COUNT(*) FROM game_moves WHERE shortfall > 0 AND created_at >= ?) AS open`,
    Date.now() - 24 * 60 * 60_000,
  );
  return {
    deposits: { n: Number(r?.dn ?? 0), sum: Number(r?.ds ?? 0) },
    withdrawals: { n: Number(r?.wn ?? 0), sum: Number(r?.ws ?? 0) },
    /** game moves in the last 24 hours that could not take back all they should (see the games page) */
    openTransfers: Number(r?.open ?? 0),
  };
}

/** Money members hold in the website's wallets (the games play with the main balance itself). */
export async function liabilities() {
  const r = await q1<{ b: number | null; c: number | null; a: number | null; h: number | null; n: number }>(
    `SELECT SUM(balance) AS b, SUM(cashback_balance) AS c, SUM(affiliate_balance) AS a, SUM(held_balance) AS h, COUNT(*) AS n
     FROM users WHERE role = 'member' AND is_simulated = 0`,
  );
  // held: credit the credit guard holds for members under a condition (migration 39), theirs all the same
  return { balance: Number(r?.b ?? 0), cashback: Number(r?.c ?? 0), affiliate: Number(r?.a ?? 0), held: Number(r?.h ?? 0), members: Number(r?.n ?? 0) };
}

/**
 * Whether the automatic jobs (crediting paid QR deposits, matching bank notices, pushing credit into
 * games) have run in the last 5 minutes. Only a problem is shown, never the machinery.
 */
export async function jobsStalled(now: number): Promise<boolean> {
  const r = await q1<{ updated_at: number }>("SELECT updated_at FROM system_status WHERE name = 'scheduler'");
  return !r || now - Number(r.updated_at) > 5 * 60_000;
}

/** The change from the period before, as a fraction (null when there was nothing before to compare with). */
export const change = (now: number, before: number) => (before === 0 ? (now === 0 ? 0 : null) : (now - before) / Math.abs(before));
