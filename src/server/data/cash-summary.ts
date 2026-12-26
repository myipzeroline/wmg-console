import "server-only";
import type { DateRange } from "@/domain/periods";
import type { ReportFigure } from "@/domain/report-figures";
import { q } from "@/server/db";
import { depositsWaiting, withdrawalsWaiting } from "@/server/services/finance";
import type { ReportCell, ReportColumn, ReportsDict, ReportTable } from "./reports";
import { entries, figure, times } from "./reports-more";

/*
 * The day's money (/reports/cashsummary): what came in and went out in the period, how (by itself or by staff), the
 * credit staff added and took, and each staff member's part. Deposits and withdrawals count when they were approved
 * or paid, when the money moved (as the dashboard counts them); adjustments when staff made them (as the adjustments
 * report reads them). Simulated members are left out, as the lists leave them out.
 */

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** A withdrawal's part paid by hand: all of it, or what a gateway's partial payout left (domain/withdrawals leftToPay; the tests hold them together). */
export const BY_HAND = "CASE WHEN w.payout_status = 'partial_success' THEN GREATEST(0, w.amount - COALESCE(w.payout_paid, 0)) ELSE w.amount END";
/** Paid by staff: marked so, or approved before payments through gateways existed. */
export const HAND = "COALESCE(w.payout_method, 'manual') = 'manual'";

type Staffed = { staff: number | null };
type Row = { staff: string; deposits: number; depositsN: number; byHand: number; byHandN: number; gateway: number; gatewayN: number; added: number; addedN: number; deducted: number; deductedN: number };
const AMOUNTS = ["deposits", "byHand", "gateway", "added", "deducted"] as const;

export async function cashSummary(r: DateRange, now: number, R: ReportsDict): Promise<ReportTable> {
  const W = R.cashsummary;
  const period = [r.startMs, r.endMs];
  // What waits is about now: shown only when the period reaches it.
  const live = r.endMs > now;
  const [deposits, withdrawals, adjusts, waiting] = await Promise.all([
    q<Staffed & { n: number; amount: number | null }>(
      `SELECT d.reviewed_by AS staff, COUNT(*) AS n, SUM(d.amount) AS amount
       FROM deposits d JOIN users u ON u.id = d.user_id
       WHERE d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ? AND u.is_simulated = 0
       GROUP BY d.reviewed_by`,
      ...period,
    ),
    q<Staffed & { hand: number; n: number; amount: number | null; by_hand: number | null }>(
      `SELECT w.reviewed_by AS staff, (${HAND}) AS hand, COUNT(*) AS n, SUM(w.amount) AS amount,
              SUM(CASE WHEN ${HAND} THEN ${BY_HAND} ELSE 0 END) AS by_hand
       FROM withdrawals w JOIN users u ON u.id = w.user_id
       WHERE w.status = 'approved' AND w.reviewed_at >= ? AND w.reviewed_at < ? AND u.is_simulated = 0
       GROUP BY w.reviewed_by, hand`,
      ...period,
    ),
    q<Staffed & { adds: number | null; added: number | null; deducts: number | null; deducted: number | null }>(
      `SELECT t.actor_id AS staff, SUM(t.amount > 0) AS adds, SUM(CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END) AS added,
              SUM(t.amount < 0) AS deducts, SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END) AS deducted
       FROM transactions t JOIN users u ON u.id = t.user_id
       WHERE t.type = 'adjust' AND t.created_at >= ? AND t.created_at < ? AND u.is_simulated = 0
       GROUP BY t.actor_id`,
      ...period,
    ),
    // As the deposits and withdrawals lists count what waits (money in from LINE no deposit took included).
    live ? Promise.all([depositsWaiting(), withdrawalsWaiting()]) : null,
  ]);

  // Each staff member's part; what came in by itself or was confirmed with no one is in the figures only.
  const people = new Map<number, Omit<Row, "staff">>();
  const of = (id: number | null) => {
    if (id === null || id === undefined) return null;
    let row = people.get(Number(id));
    if (!row) {
      row = { deposits: 0, depositsN: 0, byHand: 0, byHandN: 0, gateway: 0, gatewayN: 0, added: 0, addedN: 0, deducted: 0, deductedN: 0 };
      people.set(Number(id), row);
    }
    return row;
  };
  const sum = { deposits: 0, depositsN: 0, auto: 0, autoN: 0, byHand: 0, byHandN: 0, gateway: 0, gatewayN: 0, added: 0, addedN: 0, deducted: 0, deductedN: 0 };
  for (const d of deposits) {
    const [n, amount] = [num(d.n), num(d.amount)];
    sum.deposits += amount;
    sum.depositsN += n;
    const row = of(d.staff);
    if (row) {
      row.deposits += amount;
      row.depositsN += n;
    } else {
      sum.auto += amount;
      sum.autoN += n;
    }
  }
  for (const w of withdrawals) {
    const [n, amount, hand] = [num(w.n), num(w.amount), num(w.by_hand)];
    const row = of(w.staff);
    if (num(w.hand)) {
      // Paid by hand; a gateway's partial payout before it is the gateway's money, counted where it was finished.
      sum.byHand += hand;
      sum.byHandN += n;
      sum.gateway += amount - hand;
      if (row) {
        row.byHand += hand;
        row.byHandN += n;
        row.gateway += amount - hand;
      }
    } else {
      sum.gateway += amount;
      sum.gatewayN += n;
      if (row) {
        row.gateway += amount;
        row.gatewayN += n;
      }
    }
  }
  for (const a of adjusts) {
    const row = of(a.staff);
    const [adds, added, deducts, deducted] = [num(a.adds), num(a.added), num(a.deducts), num(a.deducted)];
    sum.added += added;
    sum.addedN += adds;
    sum.deducted += deducted;
    sum.deductedN += deducts;
    if (row) {
      row.added += added;
      row.addedN += adds;
      row.deducted += deducted;
      row.deductedN += deducts;
    }
  }
  const withdrawn = sum.byHand + sum.gateway;
  const withdrawnN = sum.byHandN + sum.gatewayN;

  const ids = [...people.keys()];
  const names = ids.length ? await q<{ id: number; name: string }>("SELECT id, COALESCE(username, name) AS name FROM employees WHERE id IN (?)", ids) : [];
  const nameOf = new Map(names.map((x) => [Number(x.id), x.name]));
  const handled = (x: Omit<Row, "staff">) => AMOUNTS.reduce((s, k) => s + x[k], 0);
  const rows: Row[] = [...people.entries()]
    .sort((a, b) => handled(b[1]) - handled(a[1]) || a[0] - b[0])
    .map(([id, x]) => ({ staff: nameOf.get(id) ?? `#${id}`, ...x }));

  const group = (g: string, f: ReportFigure): ReportFigure => ({ ...f, group: g });
  const c = W.cols;
  const columns: ReportColumn[] = [
    { key: "staff", label: c.staff, kind: "text" },
    { key: "deposits", label: c.deposits, kind: "baht", total: true },
    { key: "depositsN", label: c.depositsN, kind: "int", total: true },
    { key: "byHand", label: c.byHand, kind: "baht", total: true },
    { key: "byHandN", label: c.byHandN, kind: "int", total: true },
    { key: "gateway", label: c.gateway, kind: "baht", total: true },
    { key: "gatewayN", label: c.gatewayN, kind: "int", total: true },
    { key: "added", label: c.added, kind: "baht", total: true },
    { key: "addedN", label: c.addedN, kind: "int", total: true },
    { key: "deducted", label: c.deducted, kind: "baht", total: true },
    { key: "deductedN", label: c.deductedN, kind: "int", total: true },
  ];
  return {
    figures: [
      group(W.groups.money, figure("deposits", W.deposits, sum.deposits, "baht", { sub: entries(R, sum.depositsN) })),
      group(W.groups.money, figure("withdrawals", W.withdrawals, withdrawn, "baht", { sub: entries(R, withdrawnN) })),
      group(W.groups.money, figure("net", W.net, sum.deposits - withdrawn, "baht", { signed: true })),
      group(W.groups.deposits, figure("auto", W.auto, sum.auto, "baht", { sub: entries(R, sum.autoN) })),
      group(W.groups.deposits, figure("byStaff", W.byStaff, sum.deposits - sum.auto, "baht", { sub: entries(R, sum.depositsN - sum.autoN) })),
      group(W.groups.withdrawals, figure("gateway", W.gateway, sum.gateway, "baht", { sub: entries(R, sum.gatewayN) })),
      group(W.groups.withdrawals, figure("byHand", W.byHand, sum.byHand, "baht", { sub: entries(R, sum.byHandN) })),
      group(W.groups.adjust, figure("added", W.added, sum.added, "baht", { sub: times(R, sum.addedN) })),
      group(W.groups.adjust, figure("deducted", W.deducted, sum.deducted, "baht", { sub: times(R, sum.deductedN) })),
      ...(waiting
        ? [
            group(W.groups.waiting, figure("pendingDeposits", W.pendingDeposits, waiting[0], "int")),
            group(W.groups.waiting, figure("pendingWithdrawals", W.pendingWithdrawals, waiting[1], "int")),
          ]
        : []),
    ],
    columns,
    rows: rows as unknown as Record<string, ReportCell>[],
    // Money that came in by itself is in the figures and in no staff member's row.
    empty: W.noStaff,
    note: W.note,
  };
}
