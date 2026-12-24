import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { allowedHrefs, landingPage } from "@/components/admin/nav-items";
import { addDays } from "@/core/rules/time";
import { tournamentWeek } from "@/domain/activities";
import { previousRange, resolveRange, type DateRange } from "@/domain/periods";
import type { Permission } from "@/domain/permissions";
import { formatDayMonth } from "@/i18n/format";
import { getI18n } from "@/i18n/rsc";
import { q, q1, tolerateMissingColumn, tolerateMissingTable } from "@/server/db";
import { listBankAccounts } from "@/server/services/banks";
import { can } from "@/server/services/employee-auth";
import { getSetting } from "@/server/services/settings";
import { settleFrom, standings } from "@/server/services/tournament";
import { activityBuckets, type ActivityBucket } from "@/server/stats/activities";
import { depositChannels, gatewayPayouts, gatewayRequests, moneyFlow } from "@/server/stats/flow";
import { rangeStats, type RangeStats } from "@/server/stats/store";
import { change, gameTotals, jobsStalled, liabilities, moneyTotals, queues } from "@/server/stats/summary";
import { transferDashboard } from "@/server/data/transfer-games";
import { requireEmployee } from "@/server/session";
import { contactView } from "./admin";
import { ambCreditNow } from "@/server/services/amb-credit";

/** Rows in each "latest" list. */
const LATEST = 8;

/** The payment gateways over the range: QR requests and gateway payouts, with each gateway's name and mode. */
async function gatewaySummary(range: DateRange) {
  const [gateways, requests, payouts] = await Promise.all([
    tolerateMissingColumn(
      () =>
        tolerateMissingTable(
          () =>
            q<{ id: number; name: string; mode: string; active: number }>(
              "SELECT id, name, mode, active FROM payment_gateways WHERE archived_at IS NULL ORDER BY sort, id",
            ),
          [],
        ),
      [],
    ),
    gatewayRequests(range),
    gatewayPayouts(range),
  ]);
  return {
    configured: gateways.length > 0,
    requests,
    payouts,
    gateways: gateways.map((g) => ({ id: Number(g.id), name: g.name, sandbox: g.mode === "sandbox", active: Number(g.active) === 1 })),
  };
}

/** The point activities over the range, in totals (the activities dashboard has them per hour or day). */
async function activitySummary(range: DateRange) {
  const { wheel, checkins, shop, missions, levels } = await activityBuckets(range);
  const sum = (m: Map<number, ActivityBucket>, f: keyof ActivityBucket) => [...m.values()].reduce((s, r) => s + r[f], 0);
  return {
    /** credit won on the wheel and paid by the shop */
    paid: sum(wheel, "b") + sum(shop, "b"),
    levelPaid: sum(levels, "b"),
    levelUps: sum(levels, "n"),
    given: sum(checkins, "a") + sum(missions, "a"),
    spent: sum(wheel, "a") + sum(shop, "a"),
    spins: sum(wheel, "n"),
    trades: sum(shop, "n"),
    checkins: sum(checkins, "n"),
    missions: sum(missions, "n"),
  };
}

/** This week's leaders, the prizes waiting to be paid, and whether last week waits to be settled. */
async function tournamentSummary(now: number) {
  const t = (await getSetting("activities")).tournament;
  const week = tournamentWeek(now);
  const last = addDays(week.key, -7);
  const [placed, waiting] = await Promise.all([
    t.enabled ? standings(week.key, t) : Promise.resolve([]),
    tolerateMissingTable(
      () =>
        q1<{ n: number | null; s: number | null; last: number | null }>(
          `SELECT SUM(status = 'pending') AS n, SUM(CASE WHEN status = 'pending' THEN prize ELSE 0 END) AS s, SUM(week_key = ?) AS last
           FROM tournament_results WHERE status = 'pending' OR week_key = ?`,
          last,
          last,
        ),
      null,
    ),
  ]);
  // Last week is over and nobody settled it: only worth a word when someone placed.
  const settleDue = t.enabled && Number(waiting?.last ?? 0) === 0 && now >= settleFrom(last) ? (await standings(last, t)).length > 0 : false;
  return {
    enabled: t.enabled,
    endsAt: week.endsAt,
    pool: t.prizes.reduce((s, p) => s + p, 0),
    places: t.prizes.length,
    placed: placed.length,
    top: placed.slice(0, 3),
    pending: { n: Number(waiting?.n ?? 0), sum: Number(waiting?.s ?? 0) },
    settleDue,
  };
}

type Person = { user_id: number; name: string; phone: string | null };

/** The latest deposits members made (waiting for staff, credited or refused; not requests never paid), newest first. */
async function latestDeposits() {
  type Row = Person & { id: number; amount: number; status: string; created_at: number; channel: string };
  const sql = (channel: string) =>
    `SELECT d.id, d.user_id, d.amount, d.status, d.created_at, ${channel} AS channel, u.name, u.phone
     FROM deposits d JOIN users u ON u.id = d.user_id WHERE d.status IN ('pending','approved','rejected') ORDER BY d.id DESC LIMIT ${LATEST}`;
  // Before the bank-notice (19) and gateway (17) columns every deposit was a transfer.
  return (
    (await tolerateMissingColumn(
      () => q<Row>(sql("CASE WHEN d.method = 'gateway' THEN 'qr' WHEN d.notice_id IS NOT NULL AND d.reviewed_by IS NULL THEN 'line' ELSE 'bank' END")),
      null,
    )) ?? (await q<Row>(sql("'bank'")))
  );
}

/** The latest withdrawals, newest first, with how they were paid. */
async function latestWithdrawals() {
  type Row = Person & { id: number; amount: number; status: string; created_at: number; method: string | null };
  const sql = (method: string) =>
    `SELECT w.id, w.user_id, w.amount, w.status, w.created_at, ${method} AS method, u.name, u.phone
     FROM withdrawals w JOIN users u ON u.id = w.user_id ORDER BY w.id DESC LIMIT ${LATEST}`;
  return (await tolerateMissingColumn(() => q<Row>(sql("w.payout_method")), null)) ?? (await q<Row>(sql("NULL")));
}

/** Credit staff added to (or took from) members by hand, newest first (migration 22 indexes it). */
async function latestAdjustments() {
  return q<Person & { id: number; amount: number; note: string | null; created_at: number; staff: string | null }>(
    `SELECT t.id, t.user_id, t.amount, t.note, t.created_at, u.name, u.phone, COALESCE(NULLIF(s.name, ''), s.username) AS staff
     FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN employees s ON s.id = t.actor_id
     WHERE t.type = 'adjust' ORDER BY t.created_at DESC LIMIT ${LATEST}`,
  );
}

/**
 * The overview, the back office's home page: what waits for staff now, money in and out over the period
 * (with the game's profit), the website's bank accounts, and the payment gateways, point activities and
 * tournament in short, with the latest deposits, withdrawals and staff top-ups. Each part only for staff
 * who may see it; a staff member who can't see the dashboard is sent to the first page they can open.
 */
export async function getOverview(input: { period?: string; from?: string; to?: string }) {
  const viewer = await requireEmployee();
  const has = (p: Permission) => can(viewer, p);
  if (!has("dashboard.view")) redirect(landingPage(allowedHrefs(has, viewer.isOwner)));
  const { lang } = await getI18n();
  await io();
  const now = Date.now();
  const range = resolveRange(input, now) ?? resolveRange({ period: "today" }, now)!;
  const show = {
    finance: has("finance.view"),
    game: has("games.manage"),
    money: has("finance.view") || has("members.view") || has("reports.view"),
    profit: has("reports.view"),
    flow: has("finance.view") || has("reports.view"),
    banks: has("banks.view"),
    activities: has("promotions.manage") || has("reports.view"),
    adjustments: has("reports.view") || has("audit.view"),
    // Pussy888 / 918Kiss: the agents' credit decides whether members can move money in
    transfer: has("games.manage") || has("finance.view"),
  };
  const none = Promise.resolve(null);
  const stats: Promise<[RangeStats, RangeStats] | null> = show.money ? Promise.all([rangeStats(range, now), rangeStats(previousRange(range), now)]) : none;
  const queue: Promise<Awaited<ReturnType<typeof queues>> | null> = show.finance || show.game ? queues() : none;
  // Everything is asked at once: none of it waits on the rest.
  // The AMB agent's credit: when it runs out, members can't play AMB's games (kept a minute).
  const amb = show.transfer ? ambCreditNow() : none;
  const [queued, , stalled, totals, flow, channels, accounts, owed, gateway, activities, tournament, deposits, withdrawals, adjustments, transfer] =
    await Promise.all([
      queue,
      none,
      jobsStalled(now),
      stats.then(async (s) =>
        s
          ? { money: [moneyTotals(s[0]), moneyTotals(s[1])] as const, game: show.profit ? await Promise.all([gameTotals(s[0]), gameTotals(s[1])]) : null }
          : null,
      ),
      show.flow ? moneyFlow(range, now, (ms) => formatDayMonth(ms, lang)) : none,
      show.flow ? depositChannels(range) : none,
      show.banks ? listBankAccounts() : none,
      show.profit ? liabilities() : none,
      show.flow ? gatewaySummary(range) : none,
      show.activities ? activitySummary(range) : none,
      show.activities ? tournamentSummary(now) : none,
      show.finance ? latestDeposits() : none,
      show.finance ? latestWithdrawals() : none,
      show.adjustments ? latestAdjustments() : none,
      show.transfer ? transferDashboard(range, now) : none,
    ]);

  const view = contactView(viewer);
  const who = (r: Person) => ({ userId: Number(r.user_id), name: r.name, phone: view.phone(r.phone) });
  const money = totals?.money;
  const game = totals?.game;
  return {
    serverNow: now,
    range,
    /** the automatic jobs have not run for 5 minutes */
    stalled,
    todo: queued && {
      deposits: show.finance ? queued.deposits : null,
      withdrawals: show.finance ? queued.withdrawals : null,
      transfers: show.game ? queued.openTransfers : null,
      /** Pussy888 / 918Kiss moves the game has not confirmed for 10 minutes (null: neither game set up) */
      transferStuck: show.game ? (transfer?.stuck ?? null) : null,
    },
    money: money && {
      deposits: money[0].deposits,
      withdrawals: money[0].withdrawals,
      net: money[0].deposits.sum - money[0].withdrawals.sum,
      newMembers: money[0].newMembers,
      firstDeposits: money[0].firstDeposits,
      change: {
        deposits: change(money[0].deposits.sum, money[1].deposits.sum),
        withdrawals: change(money[0].withdrawals.sum, money[1].withdrawals.sum),
        newMembers: change(money[0].newMembers, money[1].newMembers),
      },
    },
    game: game && { turnover: game[0].turnover, ggr: game[0].ggr, change: change(game[0].ggr, game[1].ggr) },
    flow,
    channels,
    // The website's own accounts: the last digits are enough to tell them apart here.
    accounts:
      accounts &&
      accounts.map((a) => ({
        id: a.id,
        kind: a.kind,
        bankCode: a.bankCode,
        last4: a.accountNo.slice(-4),
        accountName: a.accountName,
        balance: a.balance,
        active: a.active,
      })),
    owed: owed && owed.balance + owed.cashback + owed.affiliate + owed.held,
    gateway,
    activities,
    tournament: tournament && { ...tournament, top: tournament.top.map((p) => ({ ...p, phone: view.phone(p.phone) })) },
    deposits:
      deposits &&
      deposits.map((d) => ({
        id: Number(d.id),
        ...who(d),
        amount: Number(d.amount),
        status: d.status,
        at: Number(d.created_at),
        channel: d.channel as "qr" | "line" | "bank",
      })),
    withdrawals:
      withdrawals &&
      withdrawals.map((w) => ({
        id: Number(w.id),
        ...who(w),
        amount: Number(w.amount),
        status: w.status,
        at: Number(w.created_at),
        gateway: w.method === "gateway",
      })),
    adjustments:
      adjustments &&
      adjustments.map((a) => ({ id: Number(a.id), ...who(a), amount: Number(a.amount), note: a.note ?? "", at: Number(a.created_at), staff: a.staff })),
    /** Pussy888 / 918Kiss: the agents' credit, and the money members moved in and out over the period */
    transfer,
    /** pages the parts may link to */
    /** the AMB agent's credit (null when the viewer may not see it) */
    ambCredit: await amb,
    can: {
      members: has("members.view"),
      games: show.game,
      payments: show.banks,
      tournamentSettings: has("promotions.manage"),
      adjustmentsReport: has("reports.view"),
    },
  };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;
