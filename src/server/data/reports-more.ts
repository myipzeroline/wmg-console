import "server-only";
import { formatBaht } from "@/core/rules/money";
import { dayKey, dayStartMs } from "@/core/rules/time";
import { productName } from "@/domain/game-products";
import { MEMBER_EDIT_ACTIONS, memberEditOf, type EditField } from "@/domain/member-edits";
import { wholeDaysOf, type DateRange } from "@/domain/periods";
import { readSourceI18n, sourceName } from "@/domain/signup-sources";
import { deviceOf, maskTyped } from "@/domain/report-text";
import { isTransferGameId, TRANSFER_GAME_NAME } from "@/domain/transfer-games";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatMonth, formatNumber } from "@/i18n/format";
import { bankName } from "@/i18n/labels";
import { json, q, tolerateMissingTable } from "@/server/db";
import { contactView } from "@/server/contact-view";
import { can, type Employee } from "@/server/services/employee-auth";
import { AFFILIATE_TYPES, CASHBACK_TYPES, dayStartOf, sumGame, sumTx } from "@/server/stats/derive";
import type { RangeStats } from "@/server/stats/store";
import type { DayStats } from "@/server/stats/types";
import type { ReportTable } from "./reports";
import type { FigureKind, ReportFigure } from "@/domain/report-figures";
import { columnTotals } from "./report-sums";
import { narrowed, recordList } from "./report-lists";
import { join, like, type Where } from "@/domain/money-lists";
import { MEMBER_SEARCH, searchWhere, type ReportFilter } from "@/domain/report-filters";

/*
 * The reports the report menus added (domain/reports.ts): the monthly summary, what promotions and rewards
 * cost, the top depositors, where sign-ups come from, first deposits, members who never deposited, the
 * turnover still owed, staff edits of members, failed member sign-ins, point movements, and play by game
 * provider. Each returns a table the report page and the CSV draw. Simulated members are left out, as the
 * lists leave them out; phone and account numbers follow the viewer's contact permission.
 */

type ReportsDict = Dict["admin"]["reports"] & { lang: Locale; t: Dict };
const DAY_MS = 86_400_000;

const sum = <T>(rows: readonly T[], of: (x: T) => number) => rows.reduce((a, x) => a + of(x), 0);
const nextMonth = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/* ---------- headline figures (domain/report-figures.ts) ---------- */

/** One headline figure; `signed` for the website's own result, `sub` the line under it. */
export function figure(key: string, label: string, value: number | null, kind: FigureKind, o: { signed?: boolean; sub?: string } = {}): ReportFigure {
  return { key, label, value, kind, ...(o.signed ? { signed: true } : {}), ...(o.sub !== undefined ? { sub: o.sub } : {}) };
}

/** Sub-lines: "58 รายการ", "12 คน", "3 ครั้ง". */
export const entries = (R: ReportsDict, n: number) => fmt(R.adjust.tiles.entries, { n: formatNumber(n) });
export const people = (R: ReportsDict, n: number) => fmt(R.adjust.tiles.people, { n: formatNumber(n) });
export const times = (R: ReportsDict, n: number) => fmt(R.sum.times, { n: formatNumber(n) });
/** A share as a sub-line shows it ("12.5%"); nothing when there is nothing to divide by. */
export const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : null);

/**
 * A top list's figures (top players, top depositors): how many there are in the whole period (the line under it
 * says the table shows only the top when it does), then the money tiles of the table's members, each saying
 * so when they are only the top's.
 */
export function topFigures(R: ReportsDict, who: { key: string; label: string }, everyone: number, shown: number, money: ReportFigure[]): ReportFigure[] {
  const capped = everyone > shown;
  const top = fmt(R.sum.ofTop, { n: formatNumber(shown) });
  return [
    figure(who.key, who.label, everyone, "int", { sub: capped ? fmt(R.sum.shownTop, { n: formatNumber(shown) }) : undefined }),
    ...money.map((f) => (capped ? { ...f, sub: f.sub ? `${top} · ${f.sub}` : top } : f)),
  ];
}

/**
 * The daily and monthly reports' figures from their column totals: money in and out and the difference, play,
 * and the website's results (signed).
 */
export function dailyFigures(t: Record<string, number>, R: ReportsDict): ReportFigure[] {
  const c = R.daily.cols;
  const v = (k: string) => t[k] ?? 0;
  return [
    figure("deposits", c.deposits, v("deposits"), "baht"),
    figure("withdrawals", c.withdrawals, v("withdrawals"), "baht"),
    figure("cash", R.monthly.cols.cash, v("deposits") - v("withdrawals"), "baht", { signed: true }),
    figure("turnover", c.turnover, v("turnover"), "baht"),
    figure("ggr", c.ggr, v("ggr"), "baht", { signed: true }),
    figure("ngr", c.ngr, v("ngr"), "baht", { signed: true }),
  ];
}

/* ---------- money ---------- */

/** The daily report's figures summed per calendar month (the first and last only over the period's days). */
export function monthly(r: DateRange, s: RangeStats, R: ReportsDict): ReportTable {
  const c = R.monthly.cols;
  const months = new Map<string, { start: number; days: DayStats[] }>();
  for (let key = r.from.slice(0, 7); key <= r.to.slice(0, 7); key = nextMonth(key)) months.set(key, { start: dayStartMs(`${key}-01`), days: [] });
  for (const d of s.days) months.get(dayKey(dayStartOf(d._id)).slice(0, 7))?.days.push(d);
  const rows = [...months.values()].map(({ start, days }) => {
    const game = sumGame(days);
    const rewards = sumTx(days, ["bonus", "level_bonus", "voucher", "game", ...CASHBACK_TYPES, ...AFFILIATE_TYPES]);
    const deposits = sum(days, (d) => d.deposits.sum);
    const withdrawals = sum(days, (d) => d.withdrawals.sum);
    return {
      month: formatMonth(start, R.lang),
      turnover: game.bets,
      ggr: game.houseWin,
      bonus: sumTx(days, ["bonus", "level_bonus", "voucher"]),
      prizes: sumTx(days, ["game"]),
      cashback: sumTx(days, CASHBACK_TYPES),
      affiliate: sumTx(days, AFFILIATE_TYPES),
      ngr: game.houseWin - rewards,
      deposits,
      withdrawals,
      cash: deposits - withdrawals,
      members: sum(days, (d) => d.members),
      ftd: sum(days, (d) => d.ftd.n),
    };
  });
  const columns: ReportTable["columns"] = [
    { key: "month", label: c.month, kind: "text" },
    { key: "turnover", label: c.turnover, kind: "baht", total: true },
    { key: "ggr", label: c.ggr, kind: "baht", total: true, signed: true },
    { key: "bonus", label: c.bonus, kind: "baht", total: true },
    { key: "prizes", label: c.prizes, kind: "baht", total: true },
    { key: "cashback", label: c.cashback, kind: "baht", total: true },
    { key: "affiliate", label: c.affiliate, kind: "baht", total: true },
    { key: "ngr", label: c.ngr, kind: "baht", total: true, signed: true },
    { key: "deposits", label: c.deposits, kind: "baht", total: true },
    { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
    { key: "cash", label: c.cash, kind: "baht", total: true, signed: true },
    { key: "members", label: c.members, kind: "int", total: true },
    { key: "ftd", label: c.ftd, kind: "int", total: true },
  ];
  return { columns, rows, figures: dailyFigures(columnTotals(columns, rows), R), note: R.monthly.note };
}

/** What the website gives members besides game results, in the ledger's own types. */
const COST_TYPES = ["bonus", "voucher", "level_bonus", "game", "cashback_earn", "aff_earn", "adjust"] as const;

/** Each kind of cost of the period: how many times, to how many members, how much, and against the deposits. */
export async function expenses(r: DateRange, s: RangeStats, R: ReportsDict): Promise<ReportTable> {
  const c = R.expenses.cols;
  const rows = await q<{ type: string; n: number; members: number; total: number | null }>(
    `SELECT t.type, COUNT(*) AS n, COUNT(DISTINCT t.user_id) AS members, SUM(t.amount) AS total
     FROM transactions t JOIN users u ON u.id = t.user_id
     WHERE t.created_at >= ? AND t.created_at < ? AND t.type IN (?) AND u.is_simulated = 0
     GROUP BY t.type`,
    r.startMs,
    r.endMs,
    [...COST_TYPES],
  );
  // The deposits approved in the period, as the dashboard and the daily report count them.
  const deposits = sum(s.days, (d) => d.deposits.sum);
  const by = new Map(rows.map((x) => [x.type, x]));
  const label = R.t.ledger.tx as Record<string, string>;
  const total = sum(rows, (x) => Number(x.total ?? 0));
  const items = sum(rows, (x) => Number(x.n ?? 0));
  return {
    // Without deposits there is no share of them: the totals row leaves it empty, as the rows and the headline do.
    totals: { items, amount: total, ...(deposits > 0 ? { share: total / deposits } : {}) },
    columns: [
      { key: "type", label: c.type, kind: "text" },
      { key: "items", label: c.items, kind: "int", total: true },
      { key: "members", label: c.members, kind: "int" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "perMember", label: c.perMember, kind: "baht" },
      { key: "share", label: c.share, kind: "pct", total: true },
    ],
    figures: [
      figure("expenses", R.sum.expenses, total, "baht", { sub: entries(R, items) }),
      figure("deposits", R.sum.depositsInPeriod, deposits, "baht"),
      figure("share", c.share, deposits > 0 ? total / deposits : null, "pct"),
    ],
    rows: COST_TYPES.map((type) => {
      const x = by.get(type);
      const amount = Number(x?.total ?? 0);
      const members = Number(x?.members ?? 0);
      return {
        type: label[type] ?? type,
        items: Number(x?.n ?? 0),
        members,
        amount,
        perMember: members > 0 ? Math.round(amount / members) : null,
        share: deposits > 0 ? amount / deposits : null,
      };
    }),
    note: fmt(R.expenses.note, { deposits: `$${formatBaht(deposits, { decimals: "auto" })}` }),
  };
}

/** The 100 members who deposited the most in the period, with what they withdrew. */
export async function topMoney(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.topmoney.cols;
  const view = contactView(viewer);
  // By when they were approved. A deposit is approved within days of being made, a withdrawal within weeks:
  // those bounds keep the reads on the time index.
  const approved = "d.created_at >= ? AND d.created_at < ? AND d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ? AND u.is_simulated = 0";
  const bounds = [r.startMs - 7 * DAY_MS, r.endMs, r.startMs, r.endMs];
  const [top, [depositors]] = await Promise.all([
    q<{ user_id: number; name: string; phone: string | null; n: number; total: number; last: number }>(
      `SELECT d.user_id, u.name, u.phone, COUNT(*) AS n, SUM(d.amount) AS total, MAX(d.reviewed_at) AS last
       FROM deposits d JOIN users u ON u.id = d.user_id
       WHERE ${approved}
       GROUP BY d.user_id, u.name, u.phone ORDER BY total DESC, d.user_id LIMIT 100`,
      ...bounds,
    ),
    // Every member who deposited in the period, beyond the 100 listed.
    q<{ n: number }>(`SELECT COUNT(DISTINCT d.user_id) AS n FROM deposits d JOIN users u ON u.id = d.user_id WHERE ${approved}`, ...bounds),
  ]);
  const ids = top.map((x) => Number(x.user_id));
  const out = ids.length
    ? await q<{ user_id: number; n: number; total: number }>(
        `SELECT w.user_id, COUNT(*) AS n, SUM(w.amount) AS total FROM withdrawals w
         WHERE w.created_at >= ? AND w.created_at < ? AND w.status = 'approved' AND w.reviewed_at >= ? AND w.reviewed_at < ? AND w.user_id IN (?)
         GROUP BY w.user_id`,
        r.startMs - 30 * DAY_MS,
        r.endMs,
        r.startMs,
        r.endMs,
        ids,
      )
    : [];
  const wd = new Map(out.map((x) => [Number(x.user_id), x]));
  const deposited = sum(top, (x) => Number(x.total));
  const withdrawn = sum(out, (x) => Number(x.total));
  return {
    columns: [
      { key: "rank", label: c.rank, kind: "int" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "depositCount", label: c.depositCount, kind: "int", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "withdrawalCount", label: c.withdrawalCount, kind: "int", total: true },
      { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
      { key: "net", label: c.net, kind: "baht", total: true, signed: true },
      { key: "lastDeposit", label: c.lastDeposit, kind: "datetime" },
    ],
    figures: topFigures(R, { key: "members", label: R.adjust.tiles.members }, Math.max(Number(depositors?.n ?? 0), top.length), top.length, [
      figure("deposits", c.deposits, deposited, "baht", { sub: times(R, sum(top, (x) => Number(x.n))) }),
      figure("withdrawals", c.withdrawals, withdrawn, "baht", { sub: times(R, sum(out, (x) => Number(x.n))) }),
      figure("net", c.net, deposited - withdrawn, "baht", { signed: true }),
    ]),
    rows: top.map((x, i) => {
      const w = wd.get(Number(x.user_id));
      const deposits = Number(x.total);
      const withdrawals = Number(w?.total ?? 0);
      return {
        rank: i + 1,
        name: x.name,
        phone: view.phone(x.phone),
        depositCount: Number(x.n),
        deposits,
        withdrawalCount: Number(w?.n ?? 0),
        withdrawals,
        net: deposits - withdrawals,
        lastDeposit: Number(x.last),
      };
    }),
    note: R.topmoney.note,
  };
}

/* ---------- members ---------- */

/** Where a member came from, in words: their campaign link, else their referrer, else on their own. */
const sourceOf = (x: { campaign: string | null; referrer: string | null }, R: ReportsDict) =>
  x.campaign ?? (x.referrer ? `${R.sources.referral} · ${x.referrer}` : R.sources.direct);

/** Members who signed up in the period by where they came from, and how far each source got them. */
export async function sources(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.sources.cols;
  type Key = { campaign_id: number | null; referred: number };
  const [groups, sums] = await Promise.all([
    q<Key & { name: string | null; channel: string | null; signups: number; banked: number | null; deposited: number | null }>(
      `SELECT u.campaign_id, (u.upline1_id IS NOT NULL) AS referred, c.name, c.channel, COUNT(*) AS signups,
              SUM(u.bank_account IS NOT NULL AND u.bank_account <> '') AS banked,
              SUM(EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')) AS deposited
       FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id
       WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
       GROUP BY u.campaign_id, referred, c.name, c.channel`,
      r.startMs,
      r.endMs,
    ),
    q<Key & { total: number | null }>(
      `SELECT u.campaign_id, (u.upline1_id IS NOT NULL) AS referred, SUM(d.amount) AS total
       FROM users u JOIN deposits d ON d.user_id = u.id AND d.status = 'approved'
       WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
       GROUP BY u.campaign_id, referred`,
      r.startMs,
      r.endMs,
    ),
  ]);
  // A campaign is a source of its own whether or not its members also had a referrer.
  const keyOf = (g: Key) => (g.campaign_id !== null ? `c${g.campaign_id}` : Number(g.referred) ? "referral" : "direct");
  const channels = R.t.admin.content.campaigns.channels as Record<string, string>;
  const out = new Map<string, { source: string; channel: string | null; signups: number; banked: number; deposited: number; depositSum: number }>();
  for (const g of groups) {
    const k = keyOf(g);
    const row = out.get(k) ?? {
      source: g.campaign_id !== null ? (g.name ?? `#${g.campaign_id}`) : k === "referral" ? R.sources.referral : R.sources.direct,
      channel: g.campaign_id !== null && g.channel ? (channels[g.channel] ?? g.channel) : null,
      signups: 0,
      banked: 0,
      deposited: 0,
      depositSum: 0,
    };
    row.signups += Number(g.signups);
    row.banked += Number(g.banked ?? 0);
    row.deposited += Number(g.deposited ?? 0);
    out.set(k, row);
  }
  for (const x of sums) {
    const row = out.get(keyOf(x));
    if (row) row.depositSum += Number(x.total ?? 0);
  }
  const all = [...out.values()];
  return {
    columns: [
      { key: "source", label: c.source, kind: "text" },
      { key: "channel", label: c.channel, kind: "text" },
      { key: "signups", label: c.signups, kind: "int", total: true },
      { key: "banked", label: c.banked, kind: "int", total: true },
      { key: "deposited", label: c.deposited, kind: "int", total: true },
      { key: "rate", label: c.rate, kind: "pct" },
      { key: "depositSum", label: c.depositSum, kind: "baht", total: true },
    ],
    figures: sourceFigures(c, sum(all, (x) => x.signups), sum(all, (x) => x.banked), sum(all, (x) => x.deposited), sum(all, (x) => x.depositSum)),
    rows: all.sort((a, b) => b.signups - a.signups).map((x) => ({ ...x, rate: x.signups > 0 ? x.deposited / x.signups : null })),
    note: R.sources.note,
  };
}

/** Both source reports' figures: sign-ups (with a line under, if any), bank accounts, who deposited and at what rate, and how much. */
function sourceFigures(
  c: { signups: string; banked: string; deposited: string; rate: string; depositSum: string },
  signups: number,
  banked: number,
  deposited: number,
  depositSum: number,
  signupsSub?: string,
): ReportFigure[] {
  const rate = share(deposited, signups);
  return [
    figure("signups", c.signups, signups, "int", { sub: signupsSub }),
    figure("banked", c.banked, banked, "int"),
    figure("deposited", c.deposited, deposited, "int", { sub: rate === null ? undefined : `${c.rate} ${rate}` }),
    figure("depositSum", c.depositSum, depositSum, "baht"),
  ];
}

/** Members whose first deposit fell in the period. */
export async function firstDeposits(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.firstdeposits.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{
    name: string;
    phone: string | null;
    created_at: number;
    first_deposit_at: number;
    amount: number | null;
    campaign: string | null;
    referrer: string | null;
  }>(
    narrowed(
      {
        select: `u.name, u.phone, u.created_at, u.first_deposit_at, c.name AS campaign, ref.name AS referrer,
                 (SELECT d.amount FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved' ORDER BY d.reviewed_at, d.id LIMIT 1) AS amount`,
        from: "users u LEFT JOIN campaigns c ON c.id = u.campaign_id LEFT JOIN users ref ON ref.id = u.upline1_id",
        where: "u.role = 'member' AND u.is_simulated = 0 AND u.first_deposit_at >= ? AND u.first_deposit_at < ?",
        order: "u.first_deposit_at DESC",
        params: [r.startMs, r.endMs],
      },
      searchWhere(filter.q, MEMBER_SEARCH),
    ),
    limit,
    { sums: ["amount"] },
  );
  const amount = tally.sums.amount;
  return {
    figures: [
      figure("members", R.adjust.tiles.members, tally.n, "int"),
      figure("amount", c.amount, amount, "baht"),
      figure("average", R.sum.average, tally.n > 0 ? Math.round(amount / tally.n) : null, "baht"),
    ],
    totals: { amount },
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "hours", label: c.hours, kind: "int" },
      { key: "source", label: c.source, kind: "text" },
    ],
    rows: rows.map((x) => ({
      at: Number(x.first_deposit_at),
      name: x.name,
      phone: view.phone(x.phone),
      joined: Number(x.created_at),
      amount: x.amount === null ? null : Number(x.amount),
      hours: Math.max(0, Math.round((Number(x.first_deposit_at) - Number(x.created_at)) / 3_600_000)),
      source: sourceOf(x, R),
    })),
    truncated,
    note: R.firstdeposits.note,
  };
}

/** Members who signed up in the period and never had a deposit approved: a list to follow up. */
export async function noDeposit(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.nodeposit.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{
    name: string;
    phone: string | null;
    created_at: number;
    last_login_at: number | null;
    bank_code: string | null;
    bank_account: string | null;
    campaign: string | null;
    referrer: string | null;
  }>(
    narrowed(
      {
        select: `u.name, u.phone, u.created_at, u.last_login_at, u.bank_code, u.bank_account, c.name AS campaign, ref.name AS referrer,
                 (COALESCE(u.bank_code, '') <> '' AND COALESCE(u.bank_account, '') <> '') AS banked`,
        from: "users u LEFT JOIN campaigns c ON c.id = u.campaign_id LEFT JOIN users ref ON ref.id = u.upline1_id",
        where: `u.role = 'member' AND u.is_simulated = 0 AND u.closed_at IS NULL AND u.first_deposit_at IS NULL
                AND u.created_at >= ? AND u.created_at < ?
                AND NOT EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')`,
        order: "u.created_at DESC",
        params: [r.startMs, r.endMs],
      },
      searchWhere(filter.q, MEMBER_SEARCH),
    ),
    limit,
    { sums: ["banked"] },
  );
  const banks = R.t.ledger.banks;
  return {
    figures: [
      figure("members", R.adjust.tiles.members, tally.n, "int"),
      figure("banked", R.sum.banked, tally.sums.banked, "int"),
      figure("noBank", R.nodeposit.noBank, tally.n - tally.sums.banked, "int"),
    ],
    count: tally.n,
    columns: [
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "bank", label: c.bank, kind: "text" },
      { key: "lastLogin", label: c.lastLogin, kind: "datetime" },
      { key: "source", label: c.source, kind: "text" },
    ],
    rows: rows.map((x) => ({
      joined: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      bank: x.bank_code && x.bank_account ? `${banks[x.bank_code]?.short ?? x.bank_code} ${view.account(x.bank_account) ?? ""}`.trim() : R.nodeposit.noBank,
      lastLogin: x.last_login_at === null ? null : Number(x.last_login_at),
      source: sourceOf(x, R),
    })),
    truncated,
    note: R.nodeposit.note,
  };
}

/** Members who still owe a promotion's turnover before they can withdraw, as of now (no period). */
export async function turnover(viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.turnover.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{
    name: string;
    phone: string | null;
    turnover_required: number;
    balance: number;
    last_deposit: number | null;
    promotion: string | null;
    claimed_at: number | null;
  }>(
    narrowed(
      {
        select: `u.name, u.phone, u.turnover_required, u.balance,
                 (SELECT MAX(d.reviewed_at) FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved') AS last_deposit,
                 (SELECT p.title FROM promotion_claims pc JOIN promotions p ON p.id = pc.promotion_id WHERE pc.user_id = u.id ORDER BY pc.id DESC LIMIT 1) AS promotion,
                 (SELECT MAX(pc.created_at) FROM promotion_claims pc WHERE pc.user_id = u.id) AS claimed_at`,
        from: "users u",
        where: "u.role = 'member' AND u.is_simulated = 0 AND u.closed_at IS NULL AND u.turnover_required > 0",
        order: "u.turnover_required DESC, u.id",
        params: [],
      },
      searchWhere(filter.q, MEMBER_SEARCH),
    ),
    limit,
    { sums: ["turnover_required", "balance"] },
  );
  const t = { remaining: tally.sums.turnover_required, balance: tally.sums.balance };
  return {
    figures: [
      figure("members", R.adjust.tiles.members, tally.n, "int"),
      figure("remaining", c.remaining, t.remaining, "baht"),
      figure("balance", c.balance, t.balance, "baht"),
    ],
    totals: t,
    count: tally.n,
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "remaining", label: c.remaining, kind: "baht", total: true },
      { key: "balance", label: c.balance, kind: "baht", total: true },
      { key: "promotion", label: c.promotion, kind: "text" },
      { key: "claimedAt", label: c.claimedAt, kind: "datetime" },
      { key: "lastDeposit", label: c.lastDeposit, kind: "datetime" },
    ],
    rows: rows.slice(0, limit).map((x) => ({
      name: x.name,
      phone: view.phone(x.phone),
      remaining: Number(x.turnover_required),
      balance: Number(x.balance),
      promotion: x.promotion,
      claimedAt: x.claimed_at === null ? null : Number(x.claimed_at),
      lastDeposit: x.last_deposit === null ? null : Number(x.last_deposit),
    })),
    truncated,
    note: R.turnover.note,
  };
}

/** What the member edits report's kind filter keeps (closing and reopening are changes of status, as its tiles count them). */
const EDIT_KIND: Record<string, string> = {
  update: "a.action = 'member.update'",
  status: "a.action IN ('member.status', 'member.close', 'member.reopen')",
  password: "a.action = 'member.password'",
};
/** Audit lines about members (`a.target` "user:<id>") found by the member's name or phone. */
const editedMember = (q: string | undefined): Where | null =>
  q ? { sql: "a.target IN (SELECT CONCAT('user:', u.id) FROM users u WHERE u.name LIKE ? OR u.phone LIKE ?)", params: [like(q), like(q)] } : null;

/** Every staff change to a member's details, status or password in the period, from what to what. */
export async function memberEdits(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.memberedits.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{ action: string; detail: string | null; created_at: number; target: string; actor: string | null }>(
    narrowed(
      {
        // Each edit's kind as a count of its own (a status change, closing and reopening are all changes of status).
        select: `a.action, a.detail, a.created_at, a.target, COALESCE(e.username, e.name) AS actor, a.actor_id,
                 (a.action = 'member.update') AS k_update, (a.action IN ('member.status', 'member.close', 'member.reopen')) AS k_status,
                 (a.action = 'member.password') AS k_password`,
        from: "audit_log a LEFT JOIN employees e ON e.id = a.actor_id",
        where: "a.created_at >= ? AND a.created_at < ? AND a.action IN (?)",
        order: "a.created_at DESC, a.id DESC",
        params: [r.startMs, r.endMs, [...MEMBER_EDIT_ACTIONS]],
      },
      join([(filter.kind && EDIT_KIND[filter.kind]) || null, filter.staff ? { sql: "a.actor_id = ?", params: [filter.staff] } : null, editedMember(filter.q)]),
    ),
    limit,
    { sums: ["k_update", "k_status", "k_password"], distinct: ["target", "actor_id"] },
  );
  const kinds = R.t.admin.people.member.editKinds;
  // One kind of edit asked for: the other kinds' counts are 0, so their tiles are left out.
  const figures = [
    figure("rows", R.sum.rows, tally.n, "int", {
      sub: fmt(R.sum.peopleStaff, { n: formatNumber(tally.distinct.target), s: formatNumber(tally.distinct.actor_id) }),
    }),
    figure("update", kinds.update, tally.sums.k_update, "int"),
    figure("status", kinds.status, tally.sums.k_status, "int"),
    figure("password", kinds.password, tally.sums.k_password, "int"),
  ].filter((f) => f.key === "rows" || !filter.kind || f.key === filter.kind);
  const memberOf = (target: string) => Number(/^user:(\d+)$/.exec(target)?.[1] ?? 0);
  const ids = [...new Set(rows.map((x) => memberOf(x.target)).filter((id) => id > 0))];
  const people = ids.length ? await q<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM users WHERE id IN (?)", ids) : [];
  const byId = new Map(people.map((p) => [Number(p.id), p]));
  const mb = R.t.admin.people.member;
  const mm = R.t.admin.people.members;
  const shown = (field: EditField, v: string | null) =>
    field === "phone" ? view.phone(v) : field === "bank_account" ? view.account(v) : field === "bank_code" ? (v ? bankName(v, R.t) : null) : v;
  return {
    figures,
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "staff", label: c.staff, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "what", label: c.what, kind: "text" },
      { key: "changes", label: c.changes, kind: "text" },
    ],
    rows: rows.flatMap((x) => {
      const e = memberEditOf({ ...x, detail: json.parse<unknown>(x.detail, null) });
      if (!e) return [];
      const who = byId.get(memberOf(x.target));
      const status = e.status ? (e.status === "active" ? mm.active : e.status === "closed" ? mm.closed : mm.suspended) : null;
      const changes = [
        ...e.fields.map((f) => `${mb.editFields[f.field]}: ${shown(f.field, f.before) || "-"} → ${shown(f.field, f.after) || "-"}`),
        status,
        e.reason ? fmt(mb.editReason, { reason: e.reason }) : null,
      ].filter(Boolean);
      return [
        {
          at: e.at,
          staff: e.by,
          name: who?.name ?? x.target,
          phone: view.phone(who?.phone ?? null),
          what: mb.editKinds[e.kind],
          changes: changes.join("; ") || null,
        },
      ];
    }),
    truncated,
    note: R.memberedits.note,
  };
}

/** A table a newer migration adds (or the old system never had) reads as an empty report. */
const noTable = (e: unknown) => (e as { errno?: number }).errno === 1146;

/** Members' failed sign-ins and lockouts in the period (the member site writes them to auth_log). */
export async function signIns(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.signins.cols;
  const { rows, truncated, tally } = await recordList<{ created_at: number; event: string; identifier: string | null; ip: string | null; user_agent: string | null; name: string | null }>(
    narrowed(
      {
        select: `l.created_at, l.event, l.identifier, l.ip, l.user_agent, u.name, l.user_id AS uid,
                 (l.event = 'login_failed') AS failed, (l.event = 'login_locked') AS locked`,
        from: "auth_log l LEFT JOIN users u ON u.id = l.user_id",
        where: "l.created_at >= ? AND l.created_at < ? AND l.event IN ('login_failed', 'login_locked')",
        order: "l.created_at DESC, l.id DESC",
        params: [r.startMs, r.endMs],
      },
      join([filter.event ? { sql: "l.event = ?", params: [filter.event] } : null, searchWhere(filter.q, ["l.identifier", "l.ip"])]),
    ),
    limit,
    { sums: ["failed", "locked"], distinct: ["uid", "ip"] },
    { optional: noTable },
  );
  const full = can(viewer, "members.contact");
  const events = R.signins.events as Record<string, string>;
  return {
    figures: [
      // One event asked for: the other's count is 0.
      ...(filter.event === "login_locked" ? [] : [figure("failed", R.signins.events.login_failed, tally.sums.failed, "int")]),
      ...(filter.event === "login_failed" ? [] : [figure("locked", R.signins.events.login_locked, tally.sums.locked, "int")]),
      figure("members", R.adjust.tiles.members, tally.distinct.uid, "int"),
      figure("ips", R.sum.ips, tally.distinct.ip, "int"),
    ],
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "event", label: c.event, kind: "text" },
      { key: "typed", label: c.typed, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "ip", label: c.ip, kind: "text" },
      { key: "device", label: c.device, kind: "text" },
    ],
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      event: events[x.event] ?? x.event,
      typed: full ? (x.identifier ?? "-") : maskTyped(x.identifier),
      name: x.name ?? R.signins.unknown,
      ip: x.ip,
      device: deviceOf(x.user_agent),
    })),
    truncated,
    note: R.signins.note,
  };
}

/* ---------- promotions and activities ---------- */

/** What the points report's kind filter keeps: earned and spent by members themselves, and staff adjustments either way. */
const POINT_KIND: Record<string, string> = { earned: "m.amount > 0 AND m.kind <> 'adjust'", spent: "m.amount < 0 AND m.kind <> 'adjust'", adjust: "m.kind = 'adjust'" };

/** Every point movement of the period: earned, spent, adjusted by staff. */
export async function points(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.points.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{
    created_at: number;
    kind: string;
    amount: number;
    balance_after: number;
    note: string | null;
    ref: string | null;
    staff: string | null;
    name: string;
    phone: string | null;
  }>(
    narrowed(
      {
        select: `m.created_at, m.kind, m.amount, m.balance_after, m.note, m.ref, COALESCE(s.username, s.name) AS staff, u.name, u.phone,
                 m.user_id AS uid, GREATEST(m.amount, 0) AS gained, LEAST(m.amount, 0) AS spent`,
        from: "point_moves m JOIN users u ON u.id = m.user_id LEFT JOIN employees s ON s.id = m.actor_id",
        where: "m.created_at >= ? AND m.created_at < ? AND u.is_simulated = 0",
        order: "m.id DESC",
        params: [r.startMs, r.endMs],
      },
      join([(filter.kind && POINT_KIND[filter.kind]) || null, searchWhere(filter.q, MEMBER_SEARCH)]),
    ),
    limit,
    { sums: ["amount", "gained", "spent"], distinct: ["uid"] },
    { optional: noTable },
  );
  const kinds = R.t.admin.people.member.pointKinds as Record<string, string>;
  const s = tally.sums;
  return {
    figures: [
      // Earned or spent alone: the other is 0 and the net is the same figure; staff adjustments go both ways.
      ...(filter.kind === "spent" ? [] : [figure("gained", R.sum.gained, s.gained, "int")]),
      ...(filter.kind === "earned" ? [] : [figure("spent", R.sum.spent, s.spent, "int")]),
      ...(filter.kind === "earned" || filter.kind === "spent" ? [] : [figure("net", R.adjust.tiles.net, s.amount, "int")]),
      figure("rows", R.sum.rows, tally.n, "int", { sub: people(R, tally.distinct.uid) }),
    ],
    totals: { points: s.amount },
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "kind", label: c.kind, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
      { key: "balance", label: c.balance, kind: "int" },
      { key: "staff", label: c.staff, kind: "text" },
      { key: "note", label: c.note, kind: "text" },
    ],
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      kind: kinds[x.kind] ?? x.kind,
      points: Number(x.amount),
      balance: Number(x.balance_after),
      staff: x.staff,
      note: x.note ?? x.ref,
    })),
    truncated,
    note: R.points.note,
  };
}

/* ---------- games ---------- */

/**
 * Play per game provider, counted as the daily report counts it (game-stats.ts): settled bets and rewards by
 * when they settled, tips and transfers into games not at all; Pussy888 and 918Kiss from their daily reports,
 * so over the range's whole days only.
 */
export async function providers(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.providers.cols;
  const days = wholeDaysOf(r);
  const [amb, transfer] = await Promise.all([
    tolerateMissingTable(
      () =>
        q<{
          product_id: string;
          product: string | null;
          players: number;
          rounds: number | null;
          bets: number | null;
          taken: number | null;
          paid: number | null;
        }>(
          `SELECT t.product_id, MAX(p.name) AS product, COUNT(DISTINCT t.user_id) AS players, SUM(t.kind = 'bet') AS rounds,
                  SUM(CASE WHEN t.kind = 'bet' THEN t.debited ELSE 0 END) AS bets, SUM(t.debited) AS taken, SUM(t.credited) AS paid
           FROM game_txns t JOIN users u ON u.id = t.user_id LEFT JOIN game_products p ON p.product_id = t.product_id
           WHERE t.updated_at >= ? AND t.updated_at < ? AND t.status = 'SETTLED' AND t.kind IN ('bet', 'reward') AND u.is_simulated = 0
           GROUP BY t.product_id`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
    days
      ? tolerateMissingTable(
          () =>
            q<{ product: string; players: number; bets: number | null; house: number | null }>(
              `SELECT g.product, COUNT(DISTINCT g.user_id) AS players, SUM(g.bets) AS bets, SUM(g.house_win) AS house
               FROM transfer_game_days g JOIN users u ON u.id = g.user_id
               WHERE g.day_key >= ? AND g.day_key <= ? AND g.bets > 0 AND u.is_simulated = 0
               GROUP BY g.product`,
              days.from,
              days.to,
            ),
          [],
        )
      : [],
  ]);
  const rows = [
    ...amb.map((x) => {
      const bets = Number(x.bets ?? 0);
      const house = Number(x.taken ?? 0) - Number(x.paid ?? 0);
      return {
        provider: x.product ?? productName(x.product_id),
        players: Number(x.players),
        rounds: Number(x.rounds ?? 0),
        bets,
        payout: Number(x.paid ?? 0),
        houseWin: house,
      };
    }),
    ...transfer.map((x) => {
      const bets = Number(x.bets ?? 0);
      const house = Number(x.house ?? 0);
      return {
        provider: isTransferGameId(x.product) ? TRANSFER_GAME_NAME[x.product] : x.product,
        players: Number(x.players),
        rounds: null,
        bets,
        payout: bets - house,
        houseWin: house,
      };
    }),
  ]
    .sort((a, b) => b.bets - a.bets)
    .map((x) => ({ ...x, margin: x.bets > 0 ? x.houseWin / x.bets : null }));
  const bets = sum(rows, (x) => x.bets);
  const house = sum(rows, (x) => x.houseWin);
  return {
    columns: [
      { key: "provider", label: c.provider, kind: "text" },
      { key: "players", label: c.players, kind: "int" },
      { key: "rounds", label: c.rounds, kind: "int", total: true },
      { key: "bets", label: c.bets, kind: "baht", total: true },
      { key: "payout", label: c.payout, kind: "baht", total: true },
      { key: "houseWin", label: c.houseWin, kind: "baht", total: true, signed: true },
      { key: "margin", label: c.margin, kind: "pct", signed: true },
    ],
    figures: [
      figure("bets", c.bets, bets, "baht", { sub: fmt(R.sum.rounds, { n: formatNumber(sum(rows, (x) => x.rounds ?? 0)) }) }),
      figure("payout", c.payout, sum(rows, (x) => x.payout), "baht"),
      figure("houseWin", c.houseWin, house, "baht", { signed: true }),
      figure("margin", c.margin, bets > 0 ? house / bets : null, "pct", { signed: true }),
    ],
    rows,
    note: R.providers.note,
  };
}

/* ---------- each activity's own records, to check ---------- */

type Who = { name: string; phone: string | null };
const PERSON = [
  { key: "name", kind: "text" },
  { key: "phone", kind: "text" },
] as const;

/**
 * A member's activity records of the period from one table (`x`, its members `u`), newest first, simulated
 * members left out, with what they add up to and how many members they are (`uid`); `extra` narrows them (a report's filters).
 */
function activity<T>(
  r: DateRange,
  limit: number,
  list: { select: string; from: string; order: string },
  sums: string[],
  { distinct = [], column = "created_at", extra = null }: { distinct?: string[]; column?: string; extra?: Where | null } = {},
) {
  return recordList<T & Who>(
    narrowed(
      { select: `${list.select}, u.name, u.phone, x.user_id AS uid`, from: list.from, where: `x.${column} >= ? AND x.${column} < ? AND u.is_simulated = 0`, order: list.order, params: [r.startMs, r.endMs] },
      extra,
    ),
    limit,
    { sums, distinct: ["uid", ...distinct] },
    { optional: noTable },
  );
}

/** The columns of a record list: when, the member, then the report's own. */
function columnsOf(c: Record<string, string>, own: ReportTable["columns"]): ReportTable["columns"] {
  return [{ key: "at", label: c.at, kind: "datetime" }, ...PERSON.map((p) => ({ ...p, label: c[p.key] })), ...own];
}

/** A record list's first figure: how many, by how many members. */
const rowsFigure = (R: ReportsDict, t: { n: number; distinct: Record<string, number> }) => figure("rows", R.sum.rows, t.n, "int", { sub: people(R, t.distinct.uid) });

/** Every spin of the wheel: the points spent, the slot it stopped on, the credit won. */
export async function wheel(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.wheel.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; cost: number; slot: number; prize: number; ref: string | null }>(
    r,
    limit,
    { select: "x.created_at, x.cost, x.slot, x.prize, x.ref, (x.prize > 0) AS won", from: "wheel_spins x JOIN users u ON u.id = x.user_id", order: "x.id DESC" },
    ["cost", "prize", "won"],
    { extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  const s = tally.sums;
  const rate = share(s.won, tally.n);
  return {
    figures: [
      rowsFigure(R, tally),
      figure("cost", c.cost, s.cost, "int"),
      figure("prize", c.prize, s.prize, "baht"),
      figure("wins", R.sum.wins, s.won, "int", { sub: rate === null ? undefined : fmt(R.sum.winRate, { pct: rate }) }),
    ],
    totals: { cost: s.cost, prize: s.prize },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "cost", label: c.cost, kind: "int", total: true },
      { key: "slot", label: c.slot, kind: "text" },
      { key: "prize", label: c.prize, kind: "baht", total: true },
      { key: "ref", label: c.ref, kind: "text" },
    ]),
    rows: rows.map((x) => {
      const slot = fmt(R.wheel.slot, { n: Number(x.slot) + 1 });
      return {
        at: Number(x.created_at),
        name: x.name,
        phone: view.phone(x.phone),
        cost: Number(x.cost),
        slot: Number(x.prize) > 0 ? slot : `${slot} · ${R.wheel.miss}`,
        prize: Number(x.prize),
        ref: x.ref,
      };
    }),
    truncated,
    note: R.wheel.note,
  };
}

/** Every daily check-in: which day of the streak, the points given. */
export async function checkins(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.checkins.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; streak_day: number; points: number }>(
    r,
    limit,
    { select: "x.created_at, x.streak_day, x.points", from: "member_checkins x JOIN users u ON u.id = x.user_id", order: "x.id DESC" },
    ["points"],
    { extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  return {
    figures: [rowsFigure(R, tally), figure("points", c.points, tally.sums.points, "int")],
    totals: { points: tally.sums.points },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "day", label: c.day, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      day: fmt(R.checkins.day, { n: Number(x.streak_day) }),
      points: Number(x.points),
    })),
    truncated,
  };
}

/** A daily mission as staff read it: its kind and target, from the missions as set now. */
export type MissionLabel = { id: string; kind: string; target: number };

/** Every daily mission a member claimed: which one, the points given. */
export async function missions(r: DateRange, viewer: Employee, R: ReportsDict, set: readonly MissionLabel[], limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.missions.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; mission_id: string; points: number }>(
    r,
    limit,
    { select: "x.created_at, x.mission_id, x.points", from: "member_missions x JOIN users u ON u.id = x.user_id", order: "x.id DESC" },
    ["points"],
    { extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  const kinds = R.t.admin.content.activities.missionKinds as Record<string, string>;
  const byId = new Map(set.map((m) => [m.id, m]));
  const label = (id: string) => {
    const m = byId.get(id);
    if (!m) return fmt(R.missions.removed, { id });
    const kind = kinds[m.kind] ?? m.kind;
    return m.kind === "deposit" || m.kind === "play"
      ? `${kind} $${formatBaht(m.target, { decimals: "auto" })}`
      : m.kind === "spin"
        ? `${kind} ${m.target}`
        : kind;
  };
  return {
    figures: [rowsFigure(R, tally), figure("points", c.points, tally.sums.points, "int")],
    totals: { points: tally.sums.points },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "mission", label: c.mission, kind: "text" },
      { key: "points", label: c.points, kind: "int", total: true },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      mission: label(x.mission_id),
      points: Number(x.points),
    })),
    truncated,
  };
}

/** Every trade of points for credit in the point shop. */
export async function redemptions(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.redemptions.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; points: number; credit: number; ref: string | null }>(
    r,
    limit,
    { select: "x.created_at, x.points, x.credit, x.ref", from: "member_redemptions x JOIN users u ON u.id = x.user_id", order: "x.id DESC" },
    ["points", "credit"],
    { extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  const s = tally.sums;
  return {
    figures: [rowsFigure(R, tally), figure("points", c.points, s.points, "int"), figure("credit", c.credit, s.credit, "baht")],
    totals: { points: s.points, credit: s.credit },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "points", label: c.points, kind: "int", total: true },
      { key: "credit", label: c.credit, kind: "baht", total: true },
      { key: "ref", label: c.ref, kind: "text" },
    ]),
    rows: rows.map((x) => ({ at: Number(x.created_at), name: x.name, phone: view.phone(x.phone), points: Number(x.points), credit: Number(x.credit), ref: x.ref })),
    truncated,
  };
}

/** Every VIP level-up: the level reached, the turnover then, the bonus paid. */
export async function levelUps(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.levelups.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; level_name: string | null; level: number; bets: number; bonus: number }>(
    r,
    limit,
    { select: "x.created_at, x.level, x.name AS level_name, x.bets, x.bonus", from: "member_levels x JOIN users u ON u.id = x.user_id", order: "x.created_at DESC" },
    ["bonus"],
    { extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  return {
    figures: [rowsFigure(R, tally), figure("bonus", c.bonus, tally.sums.bonus, "baht")],
    totals: { bonus: tally.sums.bonus },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "level", label: c.level, kind: "text" },
      { key: "bets", label: c.bets, kind: "baht" },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      level: x.level_name ?? String(x.level),
      bets: Number(x.bets),
      bonus: Number(x.bonus),
    })),
    truncated,
  };
}

/** New members who finished the welcome missions and claimed the reward. */
export async function welcome(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.welcome.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ claimed_at: number; reward: number; created_at: number }>(
    r,
    limit,
    { select: "x.claimed_at, x.reward, u.created_at", from: "member_welcome x JOIN users u ON u.id = x.user_id", order: "x.claimed_at DESC" },
    ["reward"],
    { column: "claimed_at", extra: searchWhere(filter.q, MEMBER_SEARCH) },
  );
  return {
    figures: [figure("members", R.adjust.tiles.members, tally.n, "int"), figure("reward", c.reward, tally.sums.reward, "baht")],
    totals: { reward: tally.sums.reward },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "joined", label: c.joined, kind: "datetime" },
      { key: "reward", label: c.reward, kind: "baht", total: true },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.claimed_at),
      name: x.name,
      phone: view.phone(x.phone),
      joined: Number(x.created_at),
      reward: Number(x.reward),
    })),
    truncated,
  };
}

/** Every promotion bonus taken with a deposit: which promotion, the deposit, the bonus, the turnover owed. */
export async function promoClaims(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.promoclaims.cols;
  const view = contactView(viewer);
  // The turnover owed is (deposit + bonus) × the promotion's multiple as set now; the query works it out, so its total sums the same value.
  const { rows, truncated, tally } = await activity<{ created_at: number; bonus: number; title: string | null; deposit: number | null; turnover: number | null }>(
    r,
    limit,
    {
      select: `x.created_at, x.bonus, p.title, d.amount AS deposit,
               CASE WHEN d.amount IS NOT NULL AND p.turnover_x IS NOT NULL THEN (d.amount + x.bonus) * p.turnover_x END AS turnover`,
      from: "promotion_claims x JOIN users u ON u.id = x.user_id LEFT JOIN promotions p ON p.id = x.promotion_id LEFT JOIN deposits d ON d.id = x.deposit_id",
      order: "x.id DESC",
    },
    ["deposit", "bonus", "turnover"],
    { extra: join([filter.promo ? { sql: "x.promotion_id = ?", params: [filter.promo] } : null, searchWhere(filter.q, MEMBER_SEARCH)]) },
  );
  const s = tally.sums;
  return {
    figures: [rowsFigure(R, tally), figure("deposit", c.deposit, s.deposit, "baht"), figure("bonus", c.bonus, s.bonus, "baht"), figure("turnover", c.turnover, s.turnover, "baht")],
    totals: { deposit: s.deposit, bonus: s.bonus, turnover: s.turnover },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "promotion", label: c.promotion, kind: "text" },
      { key: "deposit", label: c.deposit, kind: "baht", total: true },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
      { key: "turnover", label: c.turnover, kind: "baht", total: true },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      promotion: x.title,
      deposit: x.deposit === null ? null : Number(x.deposit),
      bonus: Number(x.bonus),
      turnover: x.turnover === null ? null : Number(x.turnover),
    })),
    truncated,
    note: R.promoclaims.note,
  };
}

/** Every coupon used: its code, its value. */
export async function vouchers(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.vouchers.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await activity<{ created_at: number; code: string | null; value: number | null; note: string | null }>(
    r,
    limit,
    {
      select: "x.created_at, v.code, v.value, v.note, x.voucher_id",
      from: "voucher_redemptions x JOIN users u ON u.id = x.user_id LEFT JOIN vouchers v ON v.id = x.voucher_id",
      order: "x.created_at DESC",
    },
    ["value"],
    { distinct: ["voucher_id"], extra: searchWhere(filter.q, ["v.code", ...MEMBER_SEARCH]) },
  );
  return {
    figures: [rowsFigure(R, tally), figure("value", c.value, tally.sums.value, "baht"), figure("codes", R.sum.codes, tally.distinct.voucher_id, "int")],
    totals: { value: tally.sums.value },
    count: tally.n,
    columns: columnsOf(c, [
      { key: "code", label: c.code, kind: "text" },
      { key: "value", label: c.value, kind: "baht", total: true },
      { key: "note", label: c.note, kind: "text" },
    ]),
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      name: x.name,
      phone: view.phone(x.phone),
      code: x.code,
      value: x.value === null ? null : Number(x.value),
      note: x.note,
    })),
    truncated,
  };
}

/** Referral commission paid, one line per referrer per day of play (game-stats.ts writes it as AFF<day>). */
export async function commissions(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.commissions.cols;
  const view = contactView(viewer);
  const { rows, truncated, tally } = await recordList<{ created_at: number; amount: number; ref: string | null; name: string; phone: string | null; friends: number }>(
    narrowed(
      {
        select: `t.created_at, t.amount, t.ref, u.name, u.phone, t.user_id AS uid,
                 (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0) AS friends`,
        from: "transactions t JOIN users u ON u.id = t.user_id",
        where: "t.type = 'aff_earn' AND t.created_at >= ? AND t.created_at < ? AND u.is_simulated = 0",
        order: "t.id DESC",
        params: [r.startMs, r.endMs],
      },
      searchWhere(filter.q, MEMBER_SEARCH),
    ),
    limit,
    { sums: ["amount"], distinct: ["uid"] },
  );
  return {
    figures: [figure("amount", c.amount, tally.sums.amount, "baht", { sub: entries(R, tally.n) }), figure("referrers", c.name, tally.distinct.uid, "int")],
    totals: { amount: tally.sums.amount },
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "day", label: c.day, kind: "date" },
      { key: "friends", label: c.friends, kind: "int" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
    ],
    rows: rows.map((x) => {
      const day = /^AFF(\d{4}-\d{2}-\d{2})$/.exec(x.ref ?? "")?.[1];
      return {
        at: Number(x.created_at),
        name: x.name,
        phone: view.phone(x.phone),
        day: day ? dayStartMs(day) : null,
        friends: Number(x.friends),
        amount: Number(x.amount),
      };
    }),
    truncated,
    note: R.commissions.note,
  };
}

/**
 * Sign-up sources members named (the Sign-up sources page's list, picked at sign-up): the members who signed up
 * in the period per source, how many of them staff signed up, added a bank account and have deposited, and what
 * they deposited so far. Beside the campaign-link report (sources), which goes by the link clicked.
 */
export async function signupSources(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.signupsources.cols;
  type Key = { source_id: number | null };
  const [groups, sums] = await Promise.all([
    tolerateMissingTable(
      () =>
        q<Key & { name: string | null; i18n: string | null; signups: number; by_staff: number | null; banked: number | null; deposited: number | null }>(
          `SELECT u.signup_source_id AS source_id, s.name, s.i18n, COUNT(*) AS signups, SUM(u.created_by IS NOT NULL) AS by_staff,
                  SUM(u.bank_account IS NOT NULL AND u.bank_account <> '') AS banked,
                  SUM(EXISTS (SELECT 1 FROM deposits d WHERE d.user_id = u.id AND d.status = 'approved')) AS deposited
           FROM users u LEFT JOIN signup_sources s ON s.id = u.signup_source_id
           WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
           GROUP BY u.signup_source_id, s.name, s.i18n`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
    tolerateMissingTable(
      () =>
        q<Key & { total: number | null }>(
          `SELECT u.signup_source_id AS source_id, SUM(d.amount) AS total
           FROM users u JOIN deposits d ON d.user_id = u.id AND d.status = 'approved'
           WHERE u.role = 'member' AND u.is_simulated = 0 AND u.created_at >= ? AND u.created_at < ?
           GROUP BY u.signup_source_id`,
          r.startMs,
          r.endMs,
        ),
      [],
    ),
  ]);
  const total = new Map(sums.map((x) => [x.source_id === null ? null : Number(x.source_id), Number(x.total ?? 0)]));
  const rows = groups.map((g) => {
    const id = g.source_id === null ? null : Number(g.source_id);
    const signups = Number(g.signups);
    const deposited = Number(g.deposited ?? 0);
    return {
      source: id === null ? R.signupsources.none : g.name !== null ? sourceName({ name: g.name, i18n: readSourceI18n(g.i18n) }, R.lang) : `#${id}`,
      signups,
      byStaff: Number(g.by_staff ?? 0),
      banked: Number(g.banked ?? 0),
      deposited,
      rate: signups > 0 ? deposited / signups : null,
      depositSum: total.get(id) ?? 0,
    };
  });
  return {
    columns: [
      { key: "source", label: c.source, kind: "text" },
      { key: "signups", label: c.signups, kind: "int", total: true },
      { key: "byStaff", label: c.byStaff, kind: "int", total: true },
      { key: "banked", label: c.banked, kind: "int", total: true },
      { key: "deposited", label: c.deposited, kind: "int", total: true },
      { key: "rate", label: c.rate, kind: "pct" },
      { key: "depositSum", label: c.depositSum, kind: "baht", total: true },
    ],
    figures: sourceFigures(
      c,
      sum(rows, (x) => x.signups),
      sum(rows, (x) => x.banked),
      sum(rows, (x) => x.deposited),
      sum(rows, (x) => x.depositSum),
      `${c.byStaff} ${formatNumber(sum(rows, (x) => x.byStaff))}`,
    ),
    rows: rows.sort((a, b) => b.signups - a.signups),
    note: R.signupsources.note,
  };
}

/**
 * Referrers: every member who has referred someone, with what their friends (level 1) did in the period: who
 * signed up, who first deposited, how much they deposited and played; and the referral commission paid to the
 * referrer in the period. The member list filtered by a referrer (members?ref=<id>) lists the friends.
 */
export async function referrers(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.referrers.cols;
  const view = contactView(viewer);
  const days = { from: dayKey(r.startMs), to: dayKey(r.endMs - 1) };
  const { rows, truncated, tally } = await recordList<{
    id: number;
    name: string;
    phone: string | null;
    ref_code: string;
    friends: number;
    new_friends: number;
    first_deposits: number;
    friend_deposits: number | null;
    friend_bets: number | null;
    commission: number | null;
  }>(
    narrowed(
      {
        select: `u.id, u.name, u.phone, u.ref_code,
                 (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0) AS friends,
                 (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND f.created_at >= ? AND f.created_at < ?) AS new_friends,
                 (SELECT COUNT(*) FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND f.first_deposit_at >= ? AND f.first_deposit_at < ?) AS first_deposits,
                 (SELECT SUM(d.amount) FROM deposits d JOIN users f ON f.id = d.user_id
                   WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND d.status = 'approved' AND d.reviewed_at >= ? AND d.reviewed_at < ?) AS friend_deposits,
                 (SELECT SUM(s.bets) FROM game_daily_stats s JOIN users f ON f.id = s.user_id
                   WHERE f.upline1_id = u.id AND f.is_simulated = 0 AND s.day_key >= ? AND s.day_key <= ?) AS friend_bets,
                 (SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = u.id AND t.type = 'aff_earn' AND t.created_at >= ? AND t.created_at < ?) AS commission`,
        from: "users u",
        where: "u.role = 'member' AND u.is_simulated = 0 AND EXISTS (SELECT 1 FROM users f WHERE f.upline1_id = u.id AND f.is_simulated = 0)",
        order: "commission DESC, new_friends DESC, friends DESC, u.id DESC",
        params: [r.startMs, r.endMs, r.startMs, r.endMs, r.startMs, r.endMs, days.from, days.to, r.startMs, r.endMs],
      },
      searchWhere(filter.q, [...MEMBER_SEARCH, "u.ref_code"]),
    ),
    limit,
    { sums: ["friends", "new_friends", "first_deposits", "friend_deposits", "friend_bets", "commission"] },
  );
  const s = tally.sums;
  return {
    figures: [
      figure("referrers", c.name, tally.n, "int"),
      figure("newFriends", c.newFriends, s.new_friends, "int"),
      figure("firstDeposits", c.firstDeposits, s.first_deposits, "int"),
      figure("deposits", c.deposits, s.friend_deposits, "baht"),
      figure("bets", c.bets, s.friend_bets, "baht"),
      figure("commission", c.commission, s.commission, "baht"),
    ],
    totals: {
      friends: s.friends,
      newFriends: s.new_friends,
      firstDeposits: s.first_deposits,
      deposits: s.friend_deposits,
      bets: s.friend_bets,
      commission: s.commission,
    },
    count: tally.n,
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "code", label: c.code, kind: "text" },
      { key: "friends", label: c.friends, kind: "int", total: true },
      { key: "newFriends", label: c.newFriends, kind: "int", total: true },
      { key: "firstDeposits", label: c.firstDeposits, kind: "int", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "bets", label: c.bets, kind: "baht", total: true },
      { key: "commission", label: c.commission, kind: "baht", total: true },
    ],
    rows: rows.map((x) => ({
      name: x.name || `#${x.id}`,
      phone: view.phone(x.phone),
      code: x.ref_code,
      friends: Number(x.friends),
      newFriends: Number(x.new_friends),
      firstDeposits: Number(x.first_deposits),
      deposits: Number(x.friend_deposits ?? 0),
      bets: Number(x.friend_bets ?? 0),
      commission: Number(x.commission ?? 0),
    })),
    truncated,
    note: R.referrers.note,
  };
}
