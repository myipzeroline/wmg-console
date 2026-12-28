import "server-only";
import { io } from "next/cache";
import { maskPhone } from "@/domain/banks";
import { bucketsOf, resolveRange, type DateRange } from "@/domain/periods";
import { q } from "@/server/db";
import { staffSignInCounts } from "@/server/logs";
import { sumGame, sumTx, AFFILIATE_TYPES, CASHBACK_TYPES, rewardsEarned } from "@/server/stats/derive";
import { rangeStats, type RangeStats } from "@/server/stats/store";
import { can, type Employee } from "@/server/services/employee-auth";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatDayMonth, formatNumber } from "@/i18n/format";
import { serverI18n } from "@/i18n/server";
import { requireEmployee } from "@/server/session";
import { requestRef } from "@/domain/reference";
import { FILE_ROWS, NOW_REPORTS, OPENING_PERIOD, REPORT_EXTRA, SCREEN_ROWS, type ReportId } from "@/domain/reports";
import type { ReportFigure } from "@/domain/report-figures";
import { money } from "@/domain/confirm";
import { columnTotals } from "./report-sums";
import { narrowed, recordList } from "./report-lists";
import { anyOf, inRange, join, parseMoneySearch, type Where } from "@/domain/money-lists";
import { filterChoices } from "./report-filters";
import { cashSummary } from "./cash-summary";
import { staffNotesReady } from "./staff-notes";
import { filterText, MEMBER_SEARCH, parseReportFilter, searchWhere, withinChoices, type ReportFilter } from "@/domain/report-filters";
import { dailyFigures, entries, figure, people, times, topFigures } from "./reports-more";

export { columnTotals } from "./report-sums";
export { dailyFigures } from "./reports-more";
import { checkins, commissions, expenses, firstDeposits, levelUps, memberEdits, missions, monthly, noDeposit, points, promoClaims, providers, redemptions, referrers, signIns, signupSources, sources, topMoney, turnover, vouchers, welcome, wheel } from "./reports-more";
import { getSettings } from "@/server/services/settings";
import { ambPrefix } from "@/server/amb";
import { ambUsername, productName } from "@/domain/game-products";
import { addDays, dayStartMs } from "@/core/rules/time";
import { tournamentWeek } from "@/domain/activities";
import { activityBuckets, NONE } from "@/server/stats/activities";
import { results as tournamentResults } from "@/server/services/tournament";
import { formatBaht } from "@/core/rules/money";

/** `credits`: stored units shown as credits, as staff type a member's credit adjustment (no unit in a CSV header). */
export type ColumnKind = "text" | "int" | "baht" | "credits" | "pct" | "datetime" | "date";
export interface ReportColumn {
  key: string;
  label: string;
  kind: ColumnKind;
  /** sum this column into the totals row */
  total?: boolean;
  /** the website's profit or loss, or its net cash: green above zero, red below (domain/report-figures.ts) */
  signed?: boolean;
  /** a request's state: drawn on the page as a badge in its row's stateTones colour (plain words in the CSV) */
  state?: boolean;
}
export type ReportCell = string | number | null;
/**
 * How a row stands out on the page: "out", money going out (a withdrawal among deposits), its words in red; "void", a
 * request refused, so no money moved: its words muted and its money struck through.
 */
export type RowTone = "out" | "void";
/** A request's state as its badge shows it, in the deposits and withdrawals lists' colours: done, waiting, refused. */
export type StateTone = "done" | "wait" | "refused";
export interface ReportTable {
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  note?: string;
  truncated?: boolean;
  /** the headline figures above the table, over the whole period */
  figures?: ReportFigure[];
  /** the totalled columns over the whole period, when the rows may be cut (else summed from the rows) */
  totals?: Record<string, number>;
  /** how many rows the whole period has, when the rows may be cut */
  count?: number;
  /** each row's tone on the page, by its index (none: plain); the CSV leaves it out */
  rowTones?: (RowTone | null)[];
  /** each row's state badge for the column marked `state`, by its index (none: plain words); the CSV leaves it out */
  stateTones?: (StateTone | null)[];
  /** what the table says with no rows, when the report says it better than "no data" (figures above may hold money) */
  empty?: string;
  /** further tables under this one, each with its title (the day's items under the staff table); the CSV holds them after it */
  parts?: ReportPart[];
}

/** A further table of a report, under its main one: its own title, rows (at most the report's limit) and note. */
export interface ReportPart {
  key: string;
  title: string;
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  rowTones?: (RowTone | null)[];
  /** more rows were found than it holds */
  truncated?: boolean;
  /** how many rows the whole period has, when they may be cut */
  count?: number;
  empty?: string;
  note?: string;
}

/** Report words plus what the builders need to name days in the request's language. */
export type ReportsDict = Dict["admin"]["reports"] & { lang: Locale; t: Dict };


/** Reports with game figures that hold Pussy888's and 918Kiss's play, which their reports give per whole day only. */
const PART_DAY_GAMES: readonly ReportId[] = ["daily", "monthly", "players", "providers"];

/* ---------------- builders ---------------- */

async function usersById(ids: number[]) {
  const rows = ids.length ? await q<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM users WHERE id IN (?)", ids) : [];
  return new Map(rows.map((r) => [r.id, r]));
}

/** Calendar days of the range with their summary document. */
const perDay = (r: DateRange, s: RangeStats, R: ReportsDict) => {
  const byId = new Map(s.days.map((x) => [x._id, x]));
  return bucketsOf({ ...r, bucket: "day" }, (ms) => formatDayMonth(ms, R.lang)).map((k) => ({ k, x: byId.get(k.key) }));
};

async function daily(r: DateRange, s: RangeStats, R: ReportsDict): Promise<ReportTable> {
  const c = R.daily.cols;
  const rows = perDay(r, s, R).map(({ k, x }) => {
    const d = x ? [x] : [];
    const game = sumGame(d);
    const rewards = sumTx(d, ["bonus", "level_bonus", "voucher", "game", ...CASHBACK_TYPES, ...AFFILIATE_TYPES]);
    return {
      day: k.startMs,
      players: x?.game.players ?? 0,
      turnover: game.bets,
      ggr: game.houseWin,
      bonus: sumTx(d, ["bonus", "level_bonus", "voucher"]),
      prizes: sumTx(d, ["game"]),
      cashback: sumTx(d, CASHBACK_TYPES),
      affiliate: sumTx(d, AFFILIATE_TYPES),
      ngr: game.houseWin - rewards,
      deposits: x?.deposits.sum ?? 0,
      withdrawals: x?.withdrawals.sum ?? 0,
      members: x?.members ?? 0,
    };
  });
  const columns: ReportColumn[] = [
    { key: "day", label: c.day, kind: "date" },
    { key: "players", label: c.players, kind: "int" },
    { key: "turnover", label: c.turnover, kind: "baht", total: true },
    { key: "ggr", label: c.ggr, kind: "baht", total: true, signed: true },
    { key: "bonus", label: c.bonus, kind: "baht", total: true },
    { key: "prizes", label: c.prizes, kind: "baht", total: true },
    { key: "cashback", label: c.cashback, kind: "baht", total: true },
    { key: "affiliate", label: c.affiliate, kind: "baht", total: true },
    { key: "ngr", label: c.ngr, kind: "baht", total: true, signed: true },
    { key: "deposits", label: c.deposits, kind: "baht", total: true },
    { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
    { key: "members", label: c.members, kind: "int", total: true },
  ];
  return { columns, rows, figures: dailyFigures(columnTotals(columns, rows), R), note: R.daily.note };
}

async function players(s: RangeStats, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.players.cols;
  const [top, played] = await Promise.all([s.users({ bettorsOnly: true, sortBy: "bets", limit: 200 }), s.players()]);
  const people = await usersById(top.map((x) => x.u));
  const prefix = ambPrefix();
  const full = can(viewer, "members.contact");
  const all = (of: (x: (typeof top)[number]) => number) => top.reduce((s, x) => s + of(x), 0);
  return {
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "gameUser", label: c.gameUser, kind: "text" },
      { key: "turnover", label: c.turnover, kind: "baht", total: true },
      { key: "net", label: c.net, kind: "baht", total: true },
      { key: "deposits", label: c.deposits, kind: "baht", total: true },
      { key: "withdrawals", label: c.withdrawals, kind: "baht", total: true },
    ],
    // The headline is the website's: what these members' play left it (their result turned round), signed.
    // Everyone who played is counted; when the table holds only the top, its money tiles say they are the top's.
    figures: topFigures(R, { key: "players", label: R.daily.cols.players }, Math.max(played, top.length), top.length, [
      figure("turnover", c.turnover, all((x) => x.bets), "baht"),
      figure("web", R.providers.cols.houseWin, all((x) => x.houseWin), "baht", { signed: true }),
      figure("deposits", c.deposits, all((x) => x.dep), "baht"),
      figure("withdrawals", c.withdrawals, all((x) => x.wd), "baht"),
    ]),
    rows: top.map((x) => {
      const p = people.get(x.u);
      return {
        name: p?.name ?? "-",
        phone: full ? (p?.phone ?? null) : maskPhone(p?.phone ?? null),
        gameUser: ambUsername(prefix, x.u),
        turnover: x.bets,
        net: -x.houseWin,
        deposits: x.dep,
        withdrawals: x.wd,
      };
    }),
    note: R.players.note,
  };
}

/** Refunded and voided stakes went back: they cost nothing. One expression for a row and for the period's totals. */
const BACK = "t.status IN ('REFUND', 'REJECT', 'VOID')";
const BET = `CASE WHEN ${BACK} THEN 0 ELSE t.debited END`;
const PAYOUT = `CASE WHEN ${BACK} THEN 0 ELSE t.credited END`;
/** What a bet's status filter keeps: settled, still waiting for its result, gone back (refunded, rejected, voided), or a tip or a move in or out of a game. */
const BET_STATUS: Record<string, string> = {
  settled: "t.status = 'SETTLED'",
  open: "t.status IN ('OPEN', 'WAITING')",
  back: BACK,
  moves: "t.status IN ('TIPS', 'DEBIT', 'CREDIT')",
};

/** Every game transaction (AMB) placed in the range: the stake taken, what was paid, and the member's result. */
async function bets(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.bets.cols;
  const { rows, truncated, tally } = await recordList<{
    uid: number;
    created_at: number;
    txn_id: string;
    product_id: string;
    game_code: string | null;
    kind: string;
    status: string;
    name: string;
    phone: string | null;
    product: string | null;
    game: string | null;
    bet: number;
    payout: number;
    net: number;
  }>(
    narrowed(
      {
        select: `t.user_id AS uid, t.created_at, t.txn_id, t.product_id, t.game_code, t.kind, t.status, u.name, u.phone,
                 p.name AS product, c.name AS game, ${BET} AS bet, ${PAYOUT} AS payout, (${PAYOUT}) - (${BET}) AS net`,
        from: `game_txns t JOIN users u ON u.id = t.user_id
               LEFT JOIN game_products p ON p.product_id = t.product_id
               LEFT JOIN game_catalog c ON c.product_id = t.product_id AND c.code = t.game_code`,
        where: "t.created_at >= ? AND t.created_at < ?",
        order: "t.id DESC",
        params: [r.startMs, r.endMs],
      },
      join([
        filter.product ? { sql: "t.product_id = ?", params: [filter.product] } : null,
        (filter.status && BET_STATUS[filter.status]) || null,
        // A pasted transaction id is matched whole.
        searchWhere(filter.q, MEMBER_SEARCH, ["t.txn_id"]),
      ]),
    ),
    limit,
    { sums: ["bet", "payout", "net"], distinct: ["uid"] },
    { optional: (e) => (e as { errno?: number }).errno === 1146 },
  );
  const full = can(viewer, "members.contact");
  const prefix = ambPrefix();
  const STATUS: Record<string, string> = R.bets.status;
  const KIND: Record<string, string> = R.bets.kinds;
  const s = tally.sums;
  return {
    // The headline is the website's: the members' result turned round. Stakes that went back read as 0, so alone they show
    // only how many; bets still waiting have no result yet (their stake would read as the website's win).
    figures: [
      figure("rows", R.sum.rows, tally.n, "int", { sub: people(R, tally.distinct.uid) }),
      ...(filter.status === "back" ? [] : [figure("bet", c.bet, s.bet, "baht")]),
      ...(filter.status === "back" || filter.status === "open"
        ? []
        : [figure("payout", c.payout, s.payout, "baht"), figure("web", R.providers.cols.houseWin, -s.net, "baht", { signed: true })]),
    ],
    totals: { bet: s.bet, payout: s.payout, net: s.net },
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "txnId", label: c.txnId, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "gameUser", label: c.gameUser, kind: "text" },
      { key: "product", label: c.product, kind: "text" },
      { key: "game", label: c.game, kind: "text" },
      { key: "kind", label: c.kind, kind: "text" },
      { key: "status", label: c.status, kind: "text" },
      { key: "bet", label: c.bet, kind: "baht", total: true },
      { key: "payout", label: c.payout, kind: "baht", total: true },
      { key: "net", label: c.net, kind: "baht", total: true },
    ],
    rows: rows.map((x) => ({
      at: Number(x.created_at),
      txnId: x.txn_id,
      name: x.name,
      phone: full ? x.phone : maskPhone(x.phone),
      gameUser: ambUsername(prefix, Number(x.uid)),
      product: x.product ?? productName(x.product_id),
      game: x.game ?? x.game_code ?? "",
      kind: KIND[x.kind] ?? x.kind,
      status: STATUS[x.status] ?? x.status,
      bet: Number(x.bet),
      payout: Number(x.payout),
      net: Number(x.net),
    })),
    truncated,
    note: R.bets.note,
  };
}

function registrations(r: DateRange, s: RangeStats, R: ReportsDict): ReportTable {
  const c = R.registrations.cols;
  const columns: ReportColumn[] = [
    { key: "day", label: c.day, kind: "date" },
    { key: "joined", label: c.joined, kind: "int", total: true },
    { key: "referred", label: c.referred, kind: "int", total: true },
    { key: "ftd", label: c.ftd, kind: "int", total: true },
    { key: "ftdAmount", label: c.ftdAmount, kind: "baht", total: true },
  ];
  const rows = perDay(r, s, R).map(({ k, x }) => ({
    day: k.startMs,
    joined: x?.members ?? 0,
    referred: x?.referred ?? 0,
    ftd: x?.ftd.n ?? 0,
    ftdAmount: x?.ftd.sum ?? 0,
  }));
  const t = columnTotals(columns, rows);
  // No rate: the first deposits of the period come from members who signed up earlier too.
  return {
    columns,
    rows,
    figures: [
      figure("joined", c.joined, t.joined, "int"),
      figure("referred", c.referred, t.referred, "int"),
      figure("ftd", c.ftd, t.ftd, "int"),
      figure("ftdAmount", c.ftdAmount, t.ftdAmount, "baht"),
    ],
  };
}

/**
 * What a finance search looks at, as the deposits and withdrawals lists look (money-lists.ts; their bank notices
 * aside), and every note the list shows: a deposit's own and what staff typed with it (a database before migration 43
 * has no staff note), a withdrawal's own and its transfer reference.
 */
const depositSearch = (staffNotes: boolean) => ({
  id: "d.id",
  refs: ["d.ref", "d.gateway_ref", "d.gateway_txn_id"],
  amount: ["d.amount"],
  text: ["u.name", "u.phone", "d.ref", "d.gateway_txn_id", "d.gateway_ref", "d.note", ...(staffNotes ? ["d.staff_note"] : [])],
});
const WITHDRAWAL_SEARCH = {
  id: "w.id",
  refs: ["w.ref", "w.payout_ref", "w.payout_txn_id"],
  amount: ["w.amount"],
  text: ["u.name", "u.phone", "w.ref", "w.bank_account", "w.bank_name", "w.transfer_ref", "w.payout_txn_id", "w.payout_ref", "w.note"],
};
/** A staff adjustment: its reference, its amount added or deducted, the member, and the note staff typed (the transfer time). */
const ADJUST_SEARCH = {
  refs: ["t.ref"],
  amount: ["t.amount", "-t.amount"],
  text: ["u.name", "u.phone", "t.ref", "t.note"],
};

type FinanceParts = { deposit: Where | null; withdraw: Where | null; adjust: Where | null };

/**
 * The period's deposits (`d`, never-paid ones left out), withdrawals (`w`) and staff credit adjustments (`t`, done
 * when made, so approved) as the filter keeps them: by kind (a part left out is null), by status, and by the search
 * (a DP or WD number, a request's number, an amount, or text).
 */
function financeWhere(r: DateRange, f: ReportFilter, staffNotes: boolean): FinanceParts {
  const searched = (prefix: "DP" | "WD", cols: Parameters<typeof anyOf>[1]): Where | null => {
    const s = f.q ? parseMoneySearch(f.q, prefix) : null;
    // A search always narrows: one with nothing to look at here finds nothing.
    return s ? (anyOf(s, cols) ?? { sql: "FALSE", params: [] }) : null;
  };
  const status = (col: string): Where | null => (f.status ? { sql: `${col} = ?`, params: [f.status] } : null);
  const kept = (kind: string) => !f.kind || f.kind === kind;
  return {
    deposit: kept("deposit") ? join([inRange("d.created_at", r), "d.status IN ('pending','approved','rejected')", status("d.status"), searched("DP", depositSearch(staffNotes))]) : null,
    withdraw: kept("withdraw") ? join([inRange("w.created_at", r), status("w.status"), searched("WD", WITHDRAWAL_SEARCH)]) : null,
    // An adjustment of nothing is neither added nor deducted (the action refuses one): left out, as the cash summary leaves it.
    adjust: kept("adjust") && (!f.status || f.status === "approved") ? join([inRange("t.created_at", r), "t.type = 'adjust' AND t.amount <> 0", searched("DP", ADJUST_SEARCH)]) : null,
  };
}

/**
 * The parts kept as one query, their parameters in order: one alone, more in brackets joined by UNION ALL; null when
 * the filter keeps none (adjustments, never waiting or refused, asked for at either status): nothing to read.
 */
function united(parts: [Where | null, (where: string) => string][]): { sql: string; params: unknown[] } | null {
  const kept = parts.filter((p): p is [Where, (where: string) => string] => p[0] !== null);
  if (kept.length === 0) return null;
  const each = kept.map(([w, sql]) => sql(w.sql));
  return { sql: each.length === 1 ? each[0] : each.map((x) => `(${x})`).join(" UNION ALL "), params: kept.flatMap(([w]) => w.params) };
}

// The note column: what staff typed with a deposit they credited (none before migration 43), and the transfer reference of a payout by hand, beside the note.
const depositRows = (staffNotes: boolean) => (where: string) =>
  `SELECT 'deposit' AS kind, d.id, d.ref, d.created_at, d.reviewed_at, d.status, d.amount, d.bonus, u.name, u.phone, s.name AS reviewer, CONCAT_WS(' · ', ${staffNotes ? "d.staff_note" : "NULL"}, d.note) AS note
   FROM deposits d JOIN users u ON u.id = d.user_id LEFT JOIN employees s ON s.id = d.reviewed_by WHERE ${where}`;
const WITHDRAWAL_ROWS = (where: string) =>
  `SELECT 'withdraw' AS kind, w.id, w.ref, w.created_at, w.reviewed_at, w.status, w.amount, 0 AS bonus, u.name, u.phone, s.name AS reviewer, CONCAT_WS(' · ', w.transfer_ref, w.note) AS note
   FROM withdrawals w JOIN users u ON u.id = w.user_id LEFT JOIN employees s ON s.id = w.reviewed_by WHERE ${where}`;
/** A staff adjustment as a row: added ("add") or deducted ("deduct", its amount below zero), by the staff member who made it, then. */
const ADJUST_KIND = "IF(t.amount < 0, 'deduct', 'add')";
const ADJUST_ROWS = (where: string) =>
  `SELECT ${ADJUST_KIND} AS kind, t.id, t.ref, t.created_at, t.created_at AS reviewed_at, 'approved' AS status, t.amount, 0 AS bonus, u.name, u.phone, s.name AS reviewer, t.note
   FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN employees s ON s.id = t.actor_id WHERE ${where}`;
const DEPOSIT_TALLY = (where: string) =>
  `SELECT 'deposit' AS kind, d.status, COUNT(*) AS n, SUM(d.amount) AS amount, SUM(d.bonus) AS bonus
   FROM deposits d JOIN users u ON u.id = d.user_id WHERE ${where} GROUP BY d.status`;
const WITHDRAWAL_TALLY = (where: string) =>
  `SELECT 'withdraw' AS kind, w.status, COUNT(*) AS n, SUM(w.amount) AS amount, 0 AS bonus
   FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE ${where} GROUP BY w.status`;
const ADJUST_TALLY = (where: string) =>
  `SELECT ${ADJUST_KIND} AS kind, 'approved' AS status, COUNT(*) AS n, SUM(t.amount) AS amount, 0 AS bonus
   FROM transactions t JOIN users u ON u.id = t.user_id WHERE ${where} GROUP BY ${ADJUST_KIND}`;

type FinanceKind = "deposit" | "withdraw" | "add" | "deduct";

/** A finance row's state as its badge shows it (an adjustment is always done when made). */
const FINANCE_STATE: Record<string, StateTone> = { approved: "done", pending: "wait", rejected: "refused" };

/** The rows the filter keeps, counted and summed by kind and status over the whole period (the rows cut or not). */
async function financeTally(parts: FinanceParts) {
  const read = united([
    [parts.deposit, DEPOSIT_TALLY],
    [parts.withdraw, WITHDRAWAL_TALLY],
    [parts.adjust, ADJUST_TALLY],
  ]);
  const groups = read ? await q<{ kind: FinanceKind; status: string; n: number; amount: number | null; bonus: number | null }>(read.sql, ...read.params) : [];
  const of = (kind: FinanceKind, status: string) => {
    const g = groups.find((x) => x.kind === kind && x.status === status);
    return { n: Number(g?.n ?? 0), amount: Number(g?.amount ?? 0), bonus: Number(g?.bonus ?? 0) };
  };
  return {
    of,
    n: groups.reduce((s, g) => s + Number(g.n), 0),
    bonus: groups.reduce((s, g) => s + (g.kind === "deposit" ? Number(g.bonus ?? 0) : 0), 0),
  };
}

/**
 * Deposits, withdrawals and staff credit adjustments made in the period, as finance lists them, by kind and status;
 * the filter narrows rows, tiles and totals alike. Deposits less withdrawals stays the deposits' own (as every report
 * counts it): what staff added and deducted by hand has figures of its own.
 */
async function finance(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.finance.cols;
  // Asked only when deposits are listed.
  const staffNotes = !filter.kind || filter.kind === "deposit" ? await staffNotesReady() : false;
  const parts = financeWhere(r, filter, staffNotes);
  const list = united([
    [parts.deposit, depositRows(staffNotes)],
    [parts.withdraw, WITHDRAWAL_ROWS],
    [parts.adjust, ADJUST_ROWS],
  ]);
  type Row = { kind: FinanceKind; id: number; ref: string | null; created_at: number; reviewed_at: number | null; status: string; amount: number; bonus: number; name: string; phone: string | null; reviewer: string | null; note: string | null };
  const [rows, tally] = await Promise.all([
    list ? q<Row>(`${list.sql} ORDER BY created_at DESC LIMIT ${limit + 1}`, ...list.params) : Promise.resolve<Row[]>([]),
    financeTally(parts),
  ]);
  const STATUS: Record<string, string> = R.finance.status;
  const full = can(viewer, "members.contact");
  const dep = tally.of("deposit", "approved");
  const wd = tally.of("withdraw", "approved");
  const added = tally.of("add", "approved");
  const deducted = tally.of("deduct", "approved");
  const waiting = [tally.of("deposit", "pending").n, tally.of("withdraw", "pending").n];
  const refused = [tally.of("deposit", "rejected").n, tally.of("withdraw", "rejected").n];
  const split = ([d, w]: number[]) => fmt(R.sum.split, { d: formatNumber(d), w: formatNumber(w) });
  const { kind, status } = filter;
  // A tile the filter leaves at zero by construction (another kind's, another status's) is left out.
  const shows = (of: string | null, at: string | null) => (!of || !kind || kind === of) && (!at || !status || status === at);
  // What waits or was refused is a deposit's or a withdrawal's: adjustments alone have none.
  const requests = kind !== "adjust";
  // One kind: a count's line is its amount (the other kind's share would be 0).
  const line = (at: string, both: number[]) => (kind ? money(tally.of(kind as FinanceKind, at).amount) : split(both));
  // One kind at one status adds up; adjustments (approved only) add up to what was added less what was deducted.
  const summed = kind === "adjust" ? added.amount + deducted.amount : kind && status ? tally.of(kind as FinanceKind, status).amount : null;
  const ROW_KIND: Record<FinanceKind, string> = { deposit: R.finance.deposit, withdraw: R.finance.withdraw, add: R.finance.added, deduct: R.finance.deducted };
  const shownRows = rows.slice(0, limit);
  return {
    figures: [
      shows("deposit", "approved") ? figure("deposits", R.sum.depositsDone, dep.amount, "baht", { sub: entries(R, dep.n) }) : null,
      shows("withdraw", "approved") ? figure("withdrawals", R.sum.withdrawalsDone, wd.amount, "baht", { sub: entries(R, wd.n) }) : null,
      !kind && shows(null, "approved") ? figure("net", R.monthly.cols.cash, dep.amount - wd.amount, "baht", { signed: true }) : null,
      shows("adjust", "approved") ? figure("added", R.finance.added, added.amount, "baht", { sub: entries(R, added.n) }) : null,
      // Deductions are rare (a correction): their tile only when there were some.
      shows("adjust", "approved") && deducted.n > 0 ? figure("deducted", R.finance.deducted, -deducted.amount, "baht", { sub: entries(R, deducted.n) }) : null,
      requests && shows(null, "pending") ? figure("pending", STATUS.pending, waiting[0] + waiting[1], "int", { sub: line("pending", waiting) }) : null,
      requests && shows(null, "rejected") ? figure("rejected", STATUS.rejected, refused[0] + refused[1], "int", { sub: line("rejected", refused) }) : null,
      shows("deposit", "approved") ? figure("bonus", R.sum.bonusGiven, dep.bonus, "baht") : null,
    ].filter((x): x is ReportFigure => x !== null),
    totals: { bonus: tally.bonus, ...(summed === null ? {} : { amount: summed }) },
    count: tally.n,
    columns: [
      { key: "at", label: c.at, kind: "datetime" },
      { key: "kind", label: c.kind, kind: "text" },
      { key: "ref", label: c.ref, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "amount", label: c.amount, kind: "baht", ...(summed === null ? {} : { total: true }) },
      { key: "bonus", label: c.bonus, kind: "baht", total: true },
      { key: "status", label: c.status, kind: "text", state: true },
      { key: "reviewer", label: c.reviewer, kind: "text" },
      { key: "reviewedAt", label: c.reviewedAt, kind: "datetime" },
      { key: "note", label: c.note, kind: "text" },
    ],
    rows: shownRows.map((x) => ({
      at: x.created_at,
      kind: ROW_KIND[x.kind] ?? x.kind,
      // A request keeps its old name from before references; an adjustment from before them has none.
      ref: x.kind === "deposit" || x.kind === "withdraw" ? requestRef(x.kind === "deposit" ? "DP" : "WD", Number(x.id), x.ref) : (x.ref ?? ""),
      name: x.name,
      phone: full ? x.phone : maskPhone(x.phone),
      amount: x.amount,
      bonus: x.bonus,
      status: STATUS[x.status] ?? x.status,
      reviewer: x.reviewer ?? (x.status === "approved" ? R.finance.auto : ""),
      reviewedAt: x.reviewed_at,
      note: x.note ?? "",
    })),
    // A refused request moved no money: muted, whatever its kind. Withdrawals and deductions stand apart from the money
    // in around them (a waiting withdrawal too: money asked out).
    rowTones: shownRows.map((x) => (x.status === "rejected" ? "void" : x.kind === "withdraw" || x.kind === "deduct" ? "out" : null)),
    stateTones: shownRows.map((x) => FINANCE_STATE[x.status] ?? null),
    truncated: rows.length > limit,
    note: R.finance.note,
  };
}

/** The coupons the promotions report lists, most used first. */
const VOUCHER_ROWS = 300;

async function promotions(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.promotions.cols;
  // The coupons listed stop at 300 (most used first); what all coupons used in the period add up to is read apart.
  const [promos, listed, [used]] = await Promise.all([
    q<{ title: string; active: number; claims: number; members: number; bonus: number | null }>(
      `SELECT p.title, p.active, COUNT(c.id) AS claims, COUNT(DISTINCT c.user_id) AS members, SUM(c.bonus) AS bonus
       FROM promotions p LEFT JOIN promotion_claims c ON c.promotion_id = p.id AND c.created_at >= ? AND c.created_at < ?
       WHERE p.bonus_percent > 0 GROUP BY p.id, p.title, p.active ORDER BY bonus DESC`,
      r.startMs,
      r.endMs,
    ),
    q<{ code: string; active: number; value: number; used: number; max_uses: number; uses: number }>(
      `SELECT v.code, v.active, v.value, v.used, v.max_uses, COUNT(x.user_id) AS uses
       FROM vouchers v LEFT JOIN voucher_redemptions x ON x.voucher_id = v.id AND x.created_at >= ? AND x.created_at < ?
       GROUP BY v.id, v.code, v.active, v.value, v.used, v.max_uses ORDER BY uses DESC, v.created_at DESC LIMIT ${VOUCHER_ROWS + 1}`,
      r.startMs,
      r.endMs,
    ),
    q<{ uses: number; value: number | null; vouchers: number }>(
      `SELECT COUNT(*) AS uses, SUM(v.value) AS value, (SELECT COUNT(*) FROM vouchers) AS vouchers
       FROM voucher_redemptions x JOIN vouchers v ON v.id = x.voucher_id WHERE x.created_at >= ? AND x.created_at < ?`,
      r.startMs,
      r.endMs,
    ),
  ]);
  const vouchers = listed.slice(0, VOUCHER_ROWS);
  const add = <T,>(rows: T[], of: (x: T) => number) => rows.reduce((s, x) => s + of(x), 0);
  const bonus = add(promos, (p) => Number(p.bonus ?? 0));
  const claims = add(promos, (p) => Number(p.claims));
  const coupons = Number(used?.value ?? 0);
  const uses = Number(used?.uses ?? 0);
  return {
    totals: { uses: claims + uses, amount: bonus + coupons },
    truncated: listed.length > VOUCHER_ROWS,
    count: promos.length + Math.max(Number(used?.vouchers ?? 0), vouchers.length),
    columns: [
      { key: "name", label: c.name, kind: "text" },
      { key: "kind", label: c.kind, kind: "text" },
      { key: "state", label: c.state, kind: "text" },
      { key: "uses", label: c.uses, kind: "int", total: true },
      { key: "members", label: c.members, kind: "int" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "lifetime", label: c.lifetime, kind: "text" },
    ],
    figures: [
      figure("bonus", R.promotions.bonus, bonus, "baht", { sub: times(R, claims) }),
      figure("voucher", R.promotions.voucher, coupons, "baht", { sub: times(R, uses) }),
      figure("amount", c.amount, bonus + coupons, "baht"),
    ],
    rows: [
      ...promos.map((p) => ({ name: p.title, kind: R.promotions.bonus, state: p.active ? R.promotions.on : R.promotions.off, uses: p.claims, members: p.members, amount: p.bonus ?? 0, lifetime: "" })),
      ...vouchers.map((v) => ({ name: v.code, kind: R.promotions.voucher, state: v.active ? R.promotions.on : R.promotions.off, uses: v.uses, members: v.uses, amount: v.uses * v.value, lifetime: `${formatNumber(v.used)} / ${formatNumber(v.max_uses)}` })),
    ],
  };
}

/** The weekly cashback table may not exist yet (grant or migration still to come): an empty report, not an error. */
const missingOrDenied = (e: unknown) => [1146, 1142].includes((e as { errno?: number }).errno ?? 0);

const REWARD_WALLETS = ["cashback", "affiliate"] as const;

async function rewards(r: DateRange, s: RangeStats, R: ReportsDict): Promise<ReportTable> {
  const c = R.rewards.cols;
  const top = (await s.users({ sortBy: "affEarn", limit: 10 })).filter((x) => x.affEarn > 0);
  const people = await usersById(top.map((x) => x.u));
  const topLine = top
    .map((x) => `${people.get(x.u)?.name ?? "-"} (${maskPhone(people.get(x.u)?.phone ?? null)}) $${formatBaht(x.affEarn, { decimals: "never" })}`)
    .join(", ");
  const columns: ReportColumn[] = [
    { key: "day", label: c.day, kind: "date" },
    { key: "cashbackEarn", label: c.cashbackEarn, kind: "baht", total: true },
    { key: "cashbackClaim", label: c.cashbackClaim, kind: "baht", total: true },
    { key: "affEarn", label: c.affEarn, kind: "baht", total: true },
    { key: "affClaim", label: c.affClaim, kind: "baht", total: true },
  ];
  const rows = perDay(r, s, R).map(({ k, x }) => {
    const d = x ? [x] : [];
    return {
      day: k.startMs,
      cashbackEarn: rewardsEarned(d).cashback,
      cashbackClaim: -sumTx(d, ["cashback_claim"], REWARD_WALLETS),
      affEarn: rewardsEarned(d).affiliate,
      affClaim: -sumTx(d, ["aff_transfer"], REWARD_WALLETS),
    };
  });
  const t = columnTotals(columns, rows);
  return {
    columns,
    rows,
    figures: (["cashbackEarn", "cashbackClaim", "affEarn", "affClaim"] as const).map((k) => figure(k, c[k], t[k], "baht")),
    note: top.length ? fmt(R.rewards.topReferrers, { list: topLine }) : undefined,
  };
}

async function weeklyCashback(r: DateRange, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const c = R.weeklycashback.cols;
  const { rows, truncated, tally } = await recordList<{ created_at: number; week_key: string; net_loss: number; bp: number; amount: number; name: string | null; phone: string | null }>(
    narrowed(
      {
        select: "w.created_at, w.week_key, w.net_loss, w.bp, w.amount, u.name, u.phone, w.user_id AS uid",
        from: "cashback_weekly w JOIN users u ON u.id = w.user_id",
        where: "w.created_at >= ? AND w.created_at < ?",
        order: "w.week_key DESC, w.amount DESC, w.user_id",
        params: [r.startMs, r.endMs],
      },
      searchWhere(filter.q, MEMBER_SEARCH),
    ),
    limit,
    { sums: ["net_loss", "amount"], distinct: ["uid"] },
    { optional: missingOrDenied },
  );
  const full = can(viewer, "members.contact");
  const s = tally.sums;
  return {
    figures: [
      figure("amount", c.amount, s.amount, "baht", { sub: entries(R, tally.n) }),
      figure("netLoss", c.netLoss, s.net_loss, "baht"),
      figure("members", R.adjust.tiles.members, tally.distinct.uid, "int"),
    ],
    totals: { netLoss: s.net_loss, amount: s.amount },
    count: tally.n,
    columns: [
      { key: "week", label: c.week, kind: "text" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "netLoss", label: c.netLoss, kind: "baht", total: true },
      { key: "pct", label: c.pct, kind: "text" },
      { key: "amount", label: c.amount, kind: "baht", total: true },
      { key: "at", label: c.at, kind: "datetime" },
    ],
    rows: rows.map((x) => ({
      week: x.week_key,
      name: x.name ?? "-",
      phone: full ? x.phone : maskPhone(x.phone),
      netLoss: Number(x.net_loss),
      pct: `${Number(x.bp) / 100}%`,
      amount: Number(x.amount),
      at: x.created_at,
    })),
    truncated,
  };
}

/** Audit actions grouped into report columns: [action prefix, column key]. */
const ACTION_GROUPS = [
  ["deposit.", "deposit"],
  ["withdraw.", "withdraw"],
  ["member.adjust", "adjust"],
  ["member.", "member"],
  ["game.", "game"],
  ["settings.", "settings"],
  ["staff.", "staffActions"],
] as const;

async function staff(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.staff.cols;
  const staffUsers = await q<{ id: number; name: string }>("SELECT id, name FROM employees");
  const names = new Map(staffUsers.map((s) => [s.id, s.name]));
  const [actions, logins] = await Promise.all([
    q<{ actor_id: number; name: string; action: string; n: number }>(
      `SELECT a.actor_id, u.name, a.action, COUNT(*) AS n FROM audit_log a JOIN employees u ON u.id = a.actor_id
       WHERE a.created_at >= ? AND a.created_at < ? GROUP BY a.actor_id, u.name, a.action`,
      r.startMs,
      r.endMs,
    ),
    staffSignInCounts([...names.keys()], r).then((rows) => rows.map((x) => ({ ...x, name: names.get(x.user_id) ?? "-" }))),
  ]);
  const people = new Map<number, Record<string, ReportCell>>();
  const row = (id: number, name: string) => {
    let x = people.get(id);
    if (!x) {
      x = { name, logins: 0, failed: 0, lastLogin: null, total: 0, ...Object.fromEntries(ACTION_GROUPS.map(([, key]) => [key, 0])), other: 0 };
      people.set(id, x);
    }
    return x;
  };
  for (const a of actions) {
    const x = row(a.actor_id, a.name);
    const group = ACTION_GROUPS.find(([prefix]) => a.action.startsWith(prefix))?.[1] ?? "other";
    x[group] = Number(x[group] ?? 0) + a.n;
    x.total = Number(x.total) + a.n;
  }
  for (const l of logins) {
    const x = row(l.user_id, l.name);
    if (l.event === "login") {
      x.logins = Number(x.logins) + l.n;
      x.lastLogin = Math.max(Number(x.lastLogin ?? 0), l.last);
    }
    if (l.event === "login_failed" || l.event === "2fa_failed") x.failed = Number(x.failed) + l.n;
  }
  const columns: ReportColumn[] = [
    { key: "name", label: c.name, kind: "text" },
    { key: "logins", label: c.logins, kind: "int", total: true },
    { key: "failed", label: c.failed, kind: "int", total: true },
    { key: "lastLogin", label: c.lastLogin, kind: "datetime" },
    ...ACTION_GROUPS.map(([, key]) => ({ key, label: R.staff.groups[key], kind: "int" as const, total: true })),
    { key: "other", label: c.other, kind: "int", total: true },
    { key: "total", label: c.total, kind: "int", total: true },
  ];
  const rows = [...people.values()].sort((a, b) => Number(b.total) - Number(a.total));
  const t = columnTotals(columns, rows);
  return {
    columns,
    rows,
    figures: [
      figure("staff", c.name, rows.length, "int"),
      figure("logins", c.logins, t.logins, "int"),
      figure("failed", c.failed, t.failed, "int"),
      figure("total", c.total, t.total, "int"),
      figure("adjust", R.staff.groups.adjust, t.adjust, "int"),
    ],
    note: R.staff.note,
  };
}

/** The activities' figures from their column totals: each activity with what it gave, and all the credit paid. */
export function activityFigures(t: Record<string, number>, R: ReportsDict): ReportFigure[] {
  const c = R.activities.cols;
  const v = (k: string) => t[k] ?? 0;
  const with_ = (label: string, text: string) => `${label} ${text}`;
  return [
    figure("spins", c.spins, v("spins"), "int", { sub: with_(c.wheelPaid, money(v("wheelPaid"))) }),
    figure("checkins", c.checkins, v("checkins"), "int", { sub: with_(c.checkinPoints, formatNumber(v("checkinPoints"))) }),
    figure("missions", c.missions, v("missions"), "int", { sub: with_(c.missionPoints, formatNumber(v("missionPoints"))) }),
    figure("trades", c.trades, v("trades"), "int", { sub: with_(c.shopPaid, money(v("shopPaid"))) }),
    figure("levelUps", c.levelUps, v("levelUps"), "int", { sub: with_(c.levelPaid, money(v("levelPaid"))) }),
    figure("paid", R.sum.paidTotal, v("wheelPaid") + v("shopPaid") + v("levelPaid"), "baht"),
  ];
}

/** The point activities per day: the wheel, check-ins, missions, the shop and VIP level-ups. */
async function activities(r: DateRange, R: ReportsDict): Promise<ReportTable> {
  const c = R.activities.cols;
  const day = { ...r, bucket: "day" as const };
  const b = await activityBuckets(day);
  const at = (m: Map<number, typeof NONE>, key: number) => m.get(key) ?? NONE;
  const columns: ReportColumn[] = [
    { key: "day", label: c.day, kind: "date" },
    { key: "spins", label: c.spins, kind: "int", total: true },
    { key: "wheelPoints", label: c.wheelPoints, kind: "int", total: true },
    { key: "wheelPaid", label: c.wheelPaid, kind: "baht", total: true },
    { key: "checkins", label: c.checkins, kind: "int", total: true },
    { key: "checkinPoints", label: c.checkinPoints, kind: "int", total: true },
    { key: "missions", label: c.missions, kind: "int", total: true },
    { key: "missionPoints", label: c.missionPoints, kind: "int", total: true },
    { key: "trades", label: c.trades, kind: "int", total: true },
    { key: "shopPoints", label: c.shopPoints, kind: "int", total: true },
    { key: "shopPaid", label: c.shopPaid, kind: "baht", total: true },
    { key: "levelUps", label: c.levelUps, kind: "int", total: true },
    { key: "levelPaid", label: c.levelPaid, kind: "baht", total: true },
  ];
  const rows = bucketsOf(day).map(({ key, startMs }) => ({
    day: startMs,
    spins: at(b.wheel, key).n,
    wheelPoints: at(b.wheel, key).a,
    wheelPaid: at(b.wheel, key).b,
    checkins: at(b.checkins, key).n,
    checkinPoints: at(b.checkins, key).a,
    missions: at(b.missions, key).n,
    missionPoints: at(b.missions, key).a,
    trades: at(b.shop, key).n,
    shopPoints: at(b.shop, key).a,
    shopPaid: at(b.shop, key).b,
    levelUps: at(b.levels, key).n,
    levelPaid: at(b.levels, key).b,
  }));
  return { columns, rows, figures: activityFigures(columnTotals(columns, rows), R) };
}

/** The tournament's settled places in the weeks that start in the period, newest week first. */
async function tournament(r: DateRange, viewer: Employee, R: ReportsDict): Promise<ReportTable> {
  const c = R.tournament.cols;
  const weeks: string[] = [];
  for (let k = tournamentWeek(r.startMs).key; dayStartMs(k) < r.endMs && weeks.length < 106; k = addDays(k, 7)) weeks.push(k);
  const rows = await tournamentResults(weeks);
  const full = can(viewer, "members.contact");
  const status = R.t.admin.content.tournament.statuses;
  const add = (of: (x: (typeof rows)[number]) => number) => rows.reduce((s, x) => s + of(x), 0);
  return {
    // A skipped place owes nothing; a pending one is still to pay.
    figures: [
      figure("rows", R.sum.rows, rows.length, "int"),
      figure("prize", c.prize, add((x) => x.prize), "baht"),
      figure("paid", c.paid, add((x) => (x.status === "paid" ? x.prize : 0)), "baht"),
      figure("pending", status.pending, add((x) => (x.status === "pending" ? x.prize : 0)), "baht"),
    ],
    columns: [
      { key: "week", label: c.week, kind: "date" },
      { key: "place", label: c.place, kind: "int" },
      { key: "name", label: c.name, kind: "text" },
      { key: "phone", label: c.phone, kind: "text" },
      { key: "bets", label: c.bets, kind: "baht" },
      { key: "prize", label: c.prize, kind: "baht", total: true },
      { key: "paid", label: c.paid, kind: "baht", total: true },
      { key: "status", label: c.status, kind: "text" },
      { key: "decided", label: c.decided, kind: "datetime" },
      { key: "staff", label: c.staff, kind: "text" },
      { key: "note", label: c.note, kind: "text" },
    ],
    rows: rows.map((x) => ({
      week: dayStartMs(x.week),
      place: x.rank,
      name: x.name,
      phone: full ? x.phone : maskPhone(x.phone),
      bets: x.bets,
      prize: x.prize,
      paid: x.status === "paid" ? x.prize : 0,
      status: status[x.status],
      decided: x.decidedAt,
      staff: x.staff ?? "",
      note: x.note ?? "",
    })),
    note: R.tournament.note,
  };
}

/* ---------------- entry ---------------- */

/**
 * One report's table over `range`, for `viewer` (phones by their contact right), at most `limit` rows
 * (SCREEN_ROWS on the page, FILE_ROWS in a CSV). Needs no session: getReport checks it.
 */
export async function buildReport(id: ReportId, range: DateRange, now: number, viewer: Employee, R: ReportsDict, limit: number, filter: ReportFilter = {}): Promise<ReportTable> {
  const stats = () => rangeStats(range, now);
  switch (id) {
    case "cashsummary":
      return cashSummary(range, now, viewer, R, limit);
    case "daily":
      return daily(range, await stats(), R);
    case "players":
      return players(await stats(), viewer, R);
    case "bets":
      return bets(range, viewer, R, limit, filter);
    case "registrations":
      return registrations(range, await stats(), R);
    case "finance":
      return finance(range, viewer, R, limit, filter);
    case "promotions":
      return promotions(range, R);
    case "activities":
      return activities(range, R);
    case "tournament":
      return tournament(range, viewer, R);
    case "rewards":
      return rewards(range, await stats(), R);
    case "weeklycashback":
      return weeklyCashback(range, viewer, R, limit, filter);
    case "staff":
      return staff(range, R);
    case "monthly":
      return monthly(range, await stats(), R);
    case "expenses":
      return expenses(range, await stats(), R);
    case "topmoney":
      return topMoney(range, viewer, R);
    case "sources":
      return sources(range, R);
    case "signupsources":
      return signupSources(range, R);
    case "referrers":
      return referrers(range, viewer, R, limit, filter);
    case "firstdeposits":
      return firstDeposits(range, viewer, R, limit, filter);
    case "nodeposit":
      return noDeposit(range, viewer, R, limit, filter);
    case "turnover":
      return turnover(viewer, R, limit, filter);
    case "memberedits":
      return memberEdits(range, viewer, R, limit, filter);
    case "signins":
      return signIns(range, viewer, R, limit, filter);
    case "points":
      return points(range, viewer, R, limit, filter);
    case "providers":
      return providers(range, R);
    case "wheel":
      return wheel(range, viewer, R, limit, filter);
    case "checkins":
      return checkins(range, viewer, R, limit, filter);
    case "missions":
      // Named from the missions as set now (a record keeps only the mission's id).
      return missions(range, viewer, R, (await getSettings()).activities.missions.missions, limit, filter);
    case "redemptions":
      return redemptions(range, viewer, R, limit, filter);
    case "levelups":
      return levelUps(range, viewer, R, limit, filter);
    case "welcome":
      return welcome(range, viewer, R, limit, filter);
    case "promoclaims":
      return promoClaims(range, viewer, R, limit, filter);
    case "vouchers":
      return vouchers(range, viewer, R, limit, filter);
    case "commissions":
      return commissions(range, viewer, R, limit, filter);
  }
}

/** What the address holds: the period (period, or from and to) and the report's filters. */
export type ReportInput = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function getReport(id: ReportId, input: ReportInput, { forExport = false } = {}) {
  const viewer = await requireEmployee(forExport ? "reports.export" : "reports.view");
  const extra = REPORT_EXTRA[id];
  if (extra) await requireEmployee(extra);
  await io();
  const now = Date.now();
  // A report opens on its own period when none is picked (the monthly summary on this year); a broken
  // custom range falls back to it too.
  const opening = OPENING_PERIOD[id];
  const range = resolveRange({ period: one(input.period), from: one(input.from), to: one(input.to) }, now, opening) ?? resolveRange({}, now, opening ?? "7d")!;
  const { lang, t } = await serverI18n();
  const R: ReportsDict = { ...t.admin.reports, lang, t };
  const meta = { id, ...t.admin.reports.list[id] };
  // The report's filters as checked: a provider, promotion or staff member only when the database has it.
  const choices = await filterChoices(id, R);
  const filter = withinChoices(parseReportFilter(id, input), choices);
  const table = await buildReport(id, range, now, viewer, R, forExport ? FILE_ROWS : SCREEN_ROWS, filter);
  // Pussy888's and 918Kiss's play is kept per whole day: a range that starts or ends within a day leaves it out there.
  const note = !range.whole && PART_DAY_GAMES.includes(id) ? [table.note, t.admin.shell.period.partDayGames].filter(Boolean).join(" ") : table.note;
  return {
    meta,
    range,
    /** about now, not a period: the page offers no period to pick */
    now: NOW_REPORTS.includes(id),
    table: { ...table, note },
    /** the totalled columns over the whole period (the builder's, when its rows may be cut) */
    totals: table.totals ?? columnTotals(table.columns, table.rows),
    figures: table.figures ?? [],
    /** the whole period's rows: more than the table holds when it was cut */
    count: table.count ?? table.rows.length,
    canExport: can(viewer, "reports.export"),
    viewerId: viewer.id,
    /** the filters applied, in words (the page and the CSV's summary), and each filter's choices for the page's filter row */
    filters: { value: filter, text: filterText(filter, choices, R.filter.searched), choices },
  };
}
