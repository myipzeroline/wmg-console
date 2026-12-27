import "server-only";
import { jobsStalled } from "@/server/stats/summary";
import { io } from "next/cache";
import { maskAccount } from "@/domain/banks";
import type { Identity } from "@/domain/blocklist";
import {
  allWhere,
  DEPOSIT_VIEWS,
  depositWhere,
  MOVE_KINDS,
  parseMoneyList,
  WITHDRAWAL_VIEWS,
  withdrawalWhere,
  type MoveKind,
  type Where,
} from "@/domain/money-lists";
import { requestRef } from "@/domain/reference";
import { moveFigures, type MoveTally } from "@/domain/move-figures";
import { serverI18n } from "@/i18n/server";
import { canPayByHand, canRefund, leftToPay, payoutInFlight } from "@/domain/withdrawals";
import { q, tolerateMissingColumn, tolerateMissingTable } from "@/server/db";
import { activeGateways } from "@/server/payments/gateways";
import { blockedAmong } from "@/server/services/blocklist";
import { payoutAccounts } from "@/server/services/banks";
import { isNoBonusNote } from "@/domain/promo-bonus";
import { depositsAwaiting, depositsWaiting, withdrawalsWaiting } from "@/server/services/finance";
import { can } from "@/server/services/employee-auth";
import { payoutGateways } from "@/server/services/payouts";
import { requireEmployee } from "@/server/session";
import { contactView } from "@/server/contact-view";
import { pageTotals } from "./page-totals";
import { gatewayLogoSrc } from "./payments";

type Params = Record<string, string | string[] | undefined>;

/** One page of keys from a union of parts (each `SELECT 'k' AS k, id, at …`), newest first, and one more to know if there is an older page. */
async function pageOf<K extends string>(parts: { k: K; sql: string; where: Where }[], per: number, page: number) {
  if (parts.length === 0) return [];
  return q<{ k: K; id: number; at: number }>(
    `${parts.map((p) => `SELECT '${p.k}' AS k, ${p.sql} WHERE ${p.where.sql}`).join(" UNION ALL ")} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`,
    ...parts.flatMap((p) => p.where.params),
    per + 1,
    (page - 1) * per,
  );
}

const ids = <K extends string>(keys: { k: K; id: number }[], k: K) => keys.filter((x) => x.k === k).map((x) => Number(x.id));

/* ---------- deposits ---------- */

type DepositRow = {
  id: number;
  ref: string | null;
  user_id: number;
  amount: number;
  bonus: number | null;
  promotion_id: number | null;
  status: "awaiting" | "pending" | "approved" | "rejected" | "expired";
  /** migration 41: what the member typed (shown only) and what the QR asked them to pay */
  requested_amount: number | null;
  pay_amount: number | null;
  /** migration 39: credited to the member's held credit (credit guard), and when they topped it up */
  held_at: number | null;
  released_at: number | null;
  method: string | null;
  slip: string | null;
  note: string | null;
  created_at: number;
  reviewed_at: number | null;
  reviewed_by: number | null;
  gateway_txn_id: string | null;
  gateway_status: string | null;
  g_name: string | null;
  g_mode: string | null;
  g_provider: string | null;
  g_logo: string | null;
  a_bank: string | null;
  a_no: string | null;
  a_name: string | null;
  reviewer: string | null;
  name: string;
  phone: string | null;
  u_bank: string | null;
  u_account: string | null;
  u_bank_name: string | null;
  n_id: number | null;
  n_amount: number | null;
  n_at: number | null;
  from_name: string | null;
  from_account: string | null;
  from_bank: string | null;
};

/**
 * The deposits list: deposits members made, each with the money that came in for it (from LINE, or the QR
 * payment), and money in from LINE no deposit took, newest first. It opens on what waits to be checked while
 * anything does. Staff check, credit, refuse and match from the list itself.
 */
/** Whether deposits have the column of what staff typed with one they credited by hand (migration 43); once true, kept. */
let staffNotesSeen = false;
async function staffNotesReady(): Promise<boolean> {
  if (!staffNotesSeen) staffNotesSeen = await tolerateMissingColumn(async () => (await q("SELECT staff_note FROM deposits LIMIT 0"), true), false);
  return staffNotesSeen;
}

export async function getDepositsPage(params: Params) {
  const viewer = await requireEmployee("finance.view");
  await io();
  const now = Date.now();
  // What waits, counted as the menu counts it.
  const [toCheck, awaiting] = await Promise.all([depositsWaiting(), depositsAwaiting(now)]);
  const filter = parseMoneyList(params, DEPOSIT_VIEWS, toCheck > 0 ? "review" : "all", now);
  const w = depositWhere(filter, { staffNotes: await staffNotesReady() });
  const keys = await pageOf(
    [
      ...(w.deposits
        ? [
            {
              k: "d" as const,
              sql: "d.id AS id, d.created_at AS at FROM deposits d JOIN users u ON u.id = d.user_id LEFT JOIN bank_notices n ON n.deposit_id = d.id",
              where: w.deposits,
            },
          ]
        : []),
    ],
    filter.per,
    filter.page,
  );
  const shown = keys.slice(0, filter.per);
  const dIds = ids(shown, "d");
  const [deposits] = await Promise.all([
    dIds.length
      ? q<DepositRow>(
          `SELECT d.id, d.ref, d.user_id, d.amount, d.bonus, d.promotion_id, d.status, d.method, d.slip, d.note, d.created_at, d.reviewed_at, d.reviewed_by,
             d.held_at, d.released_at, d.requested_amount, d.pay_amount,
             d.gateway_txn_id, d.gateway_status, g.name AS g_name, g.mode AS g_mode, g.provider AS g_provider, g.logo AS g_logo,
             a.bank_code AS a_bank, a.account_no AS a_no, a.account_name AS a_name, COALESCE(e.username, e.name) AS reviewer,
             u.name, u.phone, u.bank_code AS u_bank, u.bank_account AS u_account, u.bank_name AS u_bank_name,
             n.id AS n_id, n.amount AS n_amount, n.received_at AS n_at, n.from_name, n.from_account, n.from_bank
           FROM deposits d JOIN users u ON u.id = d.user_id
           LEFT JOIN bank_notices n ON n.deposit_id = d.id LEFT JOIN payment_gateways g ON g.id = d.gateway_id
           LEFT JOIN bank_accounts a ON a.id = d.bank_account_id LEFT JOIN employees e ON e.id = d.reviewed_by
           WHERE d.id IN (?)`,
          dIds,
        )
      : Promise.resolve([]),
  ]);
  // What staff typed with a deposit they credited by hand (migration 43; none before it).
  const staffNotes = new Map(
    (dIds.length ? await tolerateMissingColumn(() => q<{ id: number; staff_note: string }>("SELECT id, staff_note FROM deposits WHERE id IN (?) AND staff_note IS NOT NULL", dIds), []) : []).map(
      (r) => [Number(r.id), r.staff_note] as const,
    ),
  );

  // Members on the blocklist get a warning beside their deposits (checked on their real details).
  const people = new Map<number, Identity>(
    deposits.map((d) => [Number(d.user_id), { phone: d.phone, bankCode: d.u_bank, bankAccount: d.u_account, name: d.name, bankName: d.u_bank_name }]),
  );
  const blocked = people.size ? await blockedAmong(people) : new Set<number>();

  const view = contactView(viewer);
  const byId = { d: new Map(deposits.map((d) => [Number(d.id), d])) };
  const toDeposit = (d: DepositRow) => {
    const gateway = d.method === "gateway";
    return {
      kind: "deposit" as const,
      id: Number(d.id),
      ref: requestRef("DP", Number(d.id), d.ref),
      userId: Number(d.user_id),
      member: d.name,
      phone: view.phone(d.phone),
      blocked: blocked.has(Number(d.user_id)),
      status: d.status,
      /** how the money came in: a QR payment, matched from the bank's LINE message, or checked by staff */
      // A deposit staff credited by hand from the member page (not a QR deposit of the member's) says so.
      channel: gateway ? ("qr" as const) : d.n_id !== null ? ("line" as const) : staffNotes.has(Number(d.id)) ? ("staff" as const) : ("bank" as const),
      amount: Number(d.amount),
      /** what the member typed, when it differs from the deposit (credited: the deposit; a promotion: this, payments/rules askedAmount) */
      typed: d.requested_amount !== null && Number(d.requested_amount) !== Number(d.amount) ? Number(d.requested_amount) : null,
      /** what the QR asked them to pay (null: a bank transfer, or a gateway that asks the amount itself) */
      toPay: d.pay_amount === null ? null : Number(d.pay_amount),
      bonus: Number(d.bonus ?? 0),
      promo: d.promotion_id !== null,
      /** credited to held credit while the member was under a condition (credit guard): still waiting, or topped up */
      held: d.held_at === null ? null : d.released_at === null ? ("waiting" as const) : ("released" as const),
      /** what came in, when the bank reported it */
      received: d.n_amount === null ? null : Number(d.n_amount),
      payer: d.from_name || d.from_account ? { name: d.from_name, account: d.from_account, bank: d.from_bank } : null,
      // The member's own account, by its last digits (the full number is on their page, for staff who may see it).
      memberBank: { code: d.u_bank, account: d.u_account ? `··${d.u_account.replace(/\D/g, "").slice(-4)}` : null, name: d.u_bank_name },
      to: gateway
        ? {
            kind: "gateway" as const,
            name: d.g_name ?? "-",
            sandbox: d.g_mode === "sandbox",
            logo: d.g_provider ? gatewayLogoSrc(d.g_provider, d.g_logo) : null,
          }
        : d.a_bank
          ? { kind: "bank" as const, bankCode: d.a_bank, last4: (d.a_no ?? "").slice(-4), name: d.a_name ?? "" }
          : null,
      txn: d.gateway_txn_id,
      gatewayStatus: d.gateway_status,
      slip: d.slip,
      note: d.note,
      /** a deposit staff credited by hand (the member page's "ฝาก (พร้อมโปร)"): what they typed with it, the bank's reference */
      staffNote: staffNotes.get(Number(d.id)) ?? null,
      /** credited without its promotion's bonus: why (the guard's line, an unread game, or the promotion's own rules) */
      noBonus: d.status === "approved" && isNoBonusNote(d.note) ? d.note : null,
      createdAt: Number(d.created_at),
      creditedAt: d.status === "approved" ? Number(d.reviewed_at ?? d.n_at ?? d.created_at) : null,
      receivedAt: d.n_at === null ? null : Number(d.n_at),
      reviewer: d.reviewed_by === null ? null : d.reviewer,
    };
  };
  const rows: ReturnType<typeof toDeposit>[] = [];
  for (const k of shown) {
    const d = byId.d.get(Number(k.id));
    if (d) rows.push(toDeposit(d));
  }
  return {
    serverNow: now,
    /** the background jobs (crediting paid QR deposits among them) have not run in 5 minutes */
    stalled: await jobsStalled(now),
    filter,
    toCheck,
    /** still waiting for the member's money (a QR not paid yet), before they run out of time */
    awaiting,
    older: keys.length > filter.per,
    rows,
    can: { deposit: can(viewer, "finance.deposit"), members: can(viewer, "members.view") },
  };
}

export type DepositsPage = Awaited<ReturnType<typeof getDepositsPage>>;
export type DepositListRow = DepositsPage["rows"][number];

/* ---------- withdrawals ---------- */

type WithdrawalRow = {
  id: number;
  ref: string | null;
  user_id: number;
  amount: number;
  status: "pending" | "approved" | "rejected";
  bank_code: string;
  bank_account: string;
  bank_name: string;
  note: string | null;
  created_at: number;
  reviewed_at: number | null;
  reviewed_by: number | null;
  payout_method: "manual" | "gateway" | null;
  payout_status: string | null;
  payout_ref: string | null;
  payout_txn_id: string | null;
  payout_at: number | null;
  payout_paid: number | null;
  payout_fee: number | null;
  slip: string | null;
  transfer_ref: string | null;
  g_name: string | null;
  g_mode: string | null;
  g_provider: string | null;
  g_logo: string | null;
  f_bank: string | null;
  f_no: string | null;
  reviewer: string | null;
  name: string;
  phone: string | null;
  u_bank: string | null;
  u_account: string | null;
  u_bank_name: string | null;
};

/**
 * The withdrawals list, newest first; it opens on what waits to be paid while anything does. Staff pay (by a
 * payment gateway or by hand) and refuse from the list itself; only staff who pay see full account numbers.
 */
export async function getWithdrawalsPage(params: Params) {
  const viewer = await requireEmployee("finance.view");
  await io();
  const now = Date.now();
  // What waits, counted as the menu counts it.
  const toPay = await withdrawalsWaiting();
  const filter = parseMoneyList(params, WITHDRAWAL_VIEWS, toPay > 0 ? "pending" : "all", now);
  const keys = await pageOf(
    [{ k: "w" as const, sql: "w.id AS id, w.created_at AS at FROM withdrawals w JOIN users u ON u.id = w.user_id", where: withdrawalWhere(filter) }],
    filter.per,
    filter.page,
  );
  const shown = keys.slice(0, filter.per);
  const wIds = ids(shown, "w");
  const payer = can(viewer, "finance.withdraw");
  const [rows, gateways, payFrom, cuts] = await Promise.all([
    wIds.length
      ? q<WithdrawalRow>(
          `SELECT w.id, w.ref, w.user_id, w.amount, w.status, w.bank_code, w.bank_account, w.bank_name, w.note, w.created_at, w.reviewed_at, w.reviewed_by,
             w.payout_method, w.payout_status, w.payout_ref, w.payout_txn_id, w.payout_at, w.payout_paid, w.payout_fee, w.slip, w.transfer_ref,
             g.name AS g_name, g.mode AS g_mode, g.provider AS g_provider, g.logo AS g_logo, f.bank_code AS f_bank, f.account_no AS f_no, COALESCE(e.username, e.name) AS reviewer,
             u.name, u.phone, u.bank_code AS u_bank, u.bank_account AS u_account, u.bank_name AS u_bank_name
           FROM withdrawals w JOIN users u ON u.id = w.user_id
           LEFT JOIN payment_gateways g ON g.id = w.payout_gateway_id LEFT JOIN bank_accounts f ON f.id = w.paid_from_id
           LEFT JOIN employees e ON e.id = w.reviewed_by
           WHERE w.id IN (?)`,
          wIds,
        )
      : Promise.resolve([]),
    // Gateways that can pay (each waiting row keeps the ones that serve its member, bank and amount).
    payer ? tolerateMissingTable(() => activeGateways(), []) : Promise.resolve([]),
    payer ? payoutAccounts() : Promise.resolve([]),
    // Credit the member site cut above a withdrawal cap as the withdrawal was made (migration 42; none before it).
    wIds.length
      ? tolerateMissingColumn(() => q<{ id: number; cap_cut: number }>("SELECT id, cap_cut FROM withdrawals WHERE id IN (?) AND cap_cut > 0", wIds), [])
      : Promise.resolve([]),
  ]);
  const cutOf = new Map(cuts.map((c) => [Number(c.id), Number(c.cap_cut)]));
  const people = new Map<number, Identity>(
    rows.map((w) => [Number(w.user_id), { phone: w.phone, bankCode: w.u_bank, bankAccount: w.u_account, name: w.name, bankName: w.u_bank_name }]),
  );
  const blocked = people.size ? await blockedAmong(people) : new Set<number>();
  const view = contactView(viewer);
  const byId = new Map(rows.map((w) => [Number(w.id), w]));
  return {
    serverNow: now,
    /** the background jobs have not run in 5 minutes */
    stalled: await jobsStalled(now),
    filter,
    toPay,
    older: keys.length > filter.per,
    can: { withdraw: payer, members: can(viewer, "members.view") },
    /** website accounts a withdrawal can be paid from (only for staff who pay) */
    payFrom: payFrom.map((a) => ({ id: a.id, bankCode: a.bankCode, last4: a.accountNo.slice(-4), accountName: a.accountName })),
    rows: shown.flatMap((k) => {
      const w = byId.get(Number(k.id));
      if (!w) return [];
      const track = {
        status: w.status,
        amount: Number(w.amount),
        payout_method: w.payout_method,
        payout_status: w.payout_status,
        payout_at: w.payout_at === null ? null : Number(w.payout_at),
        payout_paid: w.payout_paid === null ? null : Number(w.payout_paid),
      };
      const hand = canPayByHand(track, now);
      return [
        {
          id: Number(w.id),
          ref: requestRef("WD", Number(w.id), w.ref),
          userId: Number(w.user_id),
          member: w.name,
          phone: view.phone(w.phone),
          blocked: blocked.has(Number(w.user_id)),
          status: w.status,
          amount: Number(w.amount),
          to: { bankCode: w.bank_code, account: payer ? w.bank_account : maskAccount(w.bank_account), name: w.bank_name },
          method: w.payout_method,
          gateway:
            w.payout_method === "gateway"
              ? {
                  name: w.g_name ?? "-",
                  sandbox: w.g_mode === "sandbox",
                  logo: w.g_provider ? gatewayLogoSrc(w.g_provider, w.g_logo) : null,
                  status: w.payout_status,
                  txn: w.payout_txn_id ?? w.payout_ref,
                }
              : null,
          paidFrom: w.f_bank ? { bankCode: w.f_bank, last4: (w.f_no ?? "").slice(-4) } : null,
          paid: w.payout_paid === null ? null : Number(w.payout_paid),
          fee: w.payout_fee === null ? null : Number(w.payout_fee),
          /** credit cut above the member's withdrawal cap with this withdrawal (never paid; null for none) */
          capCut: cutOf.get(Number(w.id)) ?? null,
          transferRef: w.transfer_ref,
          slip: w.slip,
          note: w.note,
          createdAt: Number(w.created_at),
          doneAt: w.status === "pending" ? null : Number(w.payout_at ?? w.reviewed_at ?? w.created_at),
          reviewer: w.reviewer,
          /** paid by hand after the gateway also paid: someone must get the money back */
          paidTwice: w.payout_method === "manual" && w.payout_status === "success",
          payout:
            w.status === "pending"
              ? {
                  status: track.payout_status,
                  paid: track.payout_paid,
                  inFlight: payoutInFlight(track, now),
                  canHand: hand,
                  canRefund: canRefund(track, now),
                  owed: leftToPay(track),
                  gateways:
                    payer && hand && track.payout_status !== "partial_success"
                      ? payoutGateways(gateways, { phone: w.phone, bank_code: w.bank_code, amount: Number(w.amount) }).map((g) => ({
                          id: g.id,
                          name: g.name,
                          sandbox: g.mode === "sandbox",
                          logo: gatewayLogoSrc(g.provider, g.logo),
                        }))
                      : [],
                }
              : null,
        },
      ];
    }),
  };
}

export type WithdrawalsPage = Awaited<ReturnType<typeof getWithdrawalsPage>>;

/* ---------- every money movement ---------- */

type MoveRow = {
  id: number;
  at: number;
  user_id: number | null;
  name: string | null;
  phone: string | null;
  kind: string;
  wallet: string | null;
  amount: number;
  after: number | null;
  ref: string | null;
  note: string | null;
  status: string | null;
  staff: string | null;
  bank_code: string | null;
  account_no: string | null;
};

/** One part of the money: its table with what a filter reads (`from`), its signed amount, its page keys, its rows by id. */
type MovePart = { from: string; amount: string; keys: string; rows: string };
const movePart = (alias: string, from: string): Omit<MovePart, "rows"> => ({ from, amount: `${alias}.amount`, keys: `${alias}.id AS id, ${alias}.created_at AS at FROM ${from}` });

const MOVE_PARTS: Record<Exclude<MoveKind, "all">, MovePart> = {
  wallet: {
    ...movePart("t", "transactions t JOIN users u ON u.id = t.user_id"),
    rows: `SELECT t.id, t.created_at AS at, t.user_id, u.name, u.phone, t.type AS kind, t.wallet, t.amount, t.balance_after AS after, t.ref, t.note, NULL AS status,
             COALESCE(s.username, s.name) AS staff, NULL AS bank_code, NULL AS account_no
           FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN employees s ON s.id = t.actor_id WHERE t.id IN (?)`,
  },
  // What AMB's game callbacks did to members' main balances (bet, settle, refund ...): `note` carries the
  // product, `status` the part a rollback or void could not take back (satang, as text), if any.
  game: {
    ...movePart("g", "game_moves g JOIN users u ON u.id = g.user_id"),
    rows: `SELECT g.id, g.created_at AS at, g.user_id, u.name, u.phone, g.action AS kind, NULL AS wallet, g.amount, g.balance_after AS after,
             g.txn_id AS ref, g.product_id AS note, CASE WHEN g.shortfall > 0 THEN CAST(g.shortfall AS CHAR) ELSE NULL END AS status,
             NULL AS staff, NULL AS bank_code, NULL AS account_no
           FROM game_moves g JOIN users u ON u.id = g.user_id WHERE g.id IN (?)`,
  },
  bank: {
    ...movePart("m", "bank_account_moves m JOIN bank_accounts a ON a.id = m.account_id"),
    rows: `SELECT m.id, m.created_at AS at, NULL AS user_id, a.account_name AS name, NULL AS phone, m.kind, NULL AS wallet, m.amount, m.balance_after AS after,
             m.ref, m.note, NULL AS status, COALESCE(s.username, s.name) AS staff, a.bank_code, a.account_no
           FROM bank_account_moves m JOIN bank_accounts a ON a.id = m.account_id LEFT JOIN employees s ON s.id = m.actor_id WHERE m.id IN (?)`,
  },
  points: {
    ...movePart("p", "point_moves p JOIN users u ON u.id = p.user_id"),
    rows: `SELECT p.id, p.created_at AS at, p.user_id, u.name, u.phone, p.kind, NULL AS wallet, p.amount, p.balance_after AS after, p.ref, p.note, NULL AS status,
             COALESCE(s.username, s.name) AS staff, NULL AS bank_code, NULL AS account_no
           FROM point_moves p JOIN users u ON u.id = p.user_id LEFT JOIN employees s ON s.id = p.actor_id WHERE p.id IN (?)`,
  },
};

const PART_KEYS = MOVE_KINDS.filter((k): k is Exclude<MoveKind, "all"> => k !== "all");

/**
 * Every money movement in the system over a period, newest first, for checking: members' wallets, what the
 * games took and paid, the website's bank accounts and points, searchable and paged. `limit` (the CSV) reads up
 * to that many rows from the first page instead.
 */
export async function getAllMoves(params: Params, limit?: number) {
  const viewer = await requireEmployee("reports.view");
  await io();
  const now = Date.now();
  const filter = parseMoneyList(params, MOVE_KINDS, "all", now);
  const w = allWhere(filter);
  // Members' wallet moves are the finance team's, as the wallet ledger is: without finance.view, the other parts only.
  const wallets = can(viewer, "finance.view");
  const mayShow = (k: Exclude<MoveKind, "all">) => k !== "wallet" || wallets;
  // A table the old system never had (points before they existed) reads as empty.
  const present = await Promise.all(
    PART_KEYS.map((k) =>
      tolerateMissingTable(
        async () => (
          await q(
            `SELECT 1 FROM ${k === "wallet" ? "transactions" : k === "game" ? "game_moves" : k === "bank" ? "bank_account_moves" : "point_moves"} LIMIT 0`,
          ),
          true
        ),
        false,
      ),
    ),
  );
  const parts = PART_KEYS.flatMap((k, i) => (w[k] && present[i] && mayShow(k) ? [{ k, sql: MOVE_PARTS[k].keys, where: w[k] }] : []));
  const per = limit ?? filter.per;
  // What each part in view adds up to over the whole filter, beside the page of rows: counted afresh on the
  // first page (and in the CSV); a later page of the same filter reuses it for a minute.
  const tallyKey = `moves:${JSON.stringify(parts.map((p) => [p.k, p.where.sql, p.where.params]))}`;
  const [keys, tallied, { t }] = await Promise.all([
    pageOf(parts, per, limit ? 1 : filter.page),
    pageTotals(tallyKey, limit ? 1 : filter.page, () =>
      Promise.all(
        parts.map(async (p) => {
          const m = MOVE_PARTS[p.k];
          const [x] = await q<{ n: number; inflow: number | null; outflow: number | null }>(
            `SELECT COUNT(*) AS n, SUM(GREATEST(${m.amount}, 0)) AS inflow, SUM(LEAST(${m.amount}, 0)) AS outflow FROM ${m.from} WHERE ${p.where.sql}`,
            ...p.where.params,
          );
          return [p.k, { n: Number(x?.n ?? 0), inflow: Number(x?.inflow ?? 0), outflow: Number(x?.outflow ?? 0) }] as const;
        }),
      ),
    ),
    serverI18n(),
  ]);
  const tallies = Object.fromEntries(tallied) as Partial<Record<Exclude<MoveKind, "all">, MoveTally>>;
  const shown = keys.slice(0, per);
  const fetched = await Promise.all(PART_KEYS.map((k) => (ids(shown, k).length ? q<MoveRow>(MOVE_PARTS[k].rows, ids(shown, k)) : Promise.resolve([]))));
  const byKey = new Map(PART_KEYS.flatMap((k, i) => fetched[i].map((r) => [`${k}:${Number(r.id)}`, r] as const)));
  const view = contactView(viewer);
  return {
    serverNow: now,
    filter,
    older: keys.length > per,
    members: can(viewer, "members.view"),
    canExport: can(viewer, "reports.export"),
    /** the tabs this viewer may open */
    views: MOVE_KINDS.filter((k) => k === "all" || mayShow(k)),
    figures: moveFigures(tallies, filter.view, t),
    /** every move of the filter: more than the rows when a file was cut */
    count: tallied.reduce((s, [, x]) => s + x.n, 0),
    rows: shown.flatMap((k) => {
      const r = byKey.get(`${k.k}:${Number(k.id)}`);
      if (!r) return [];
      return [
        {
          key: `${k.k}:${Number(r.id)}`,
          source: k.k,
          at: Number(r.at),
          userId: r.user_id === null ? null : Number(r.user_id),
          name: r.name ?? "",
          phone: view.phone(r.phone),
          kind: r.kind,
          wallet: r.wallet,
          amount: Number(r.amount),
          after: r.after === null ? null : Number(r.after),
          ref: r.ref,
          note: r.note,
          status: r.status,
          staff: r.staff,
          account: r.bank_code ? { bankCode: r.bank_code, last4: (r.account_no ?? "").slice(-4) } : null,
        },
      ];
    }),
  };
}

export type AllMoves = Awaited<ReturnType<typeof getAllMoves>>;
