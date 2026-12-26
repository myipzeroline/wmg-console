import "server-only";
// Authorization lives here, next to the data (see data/admin.ts).
import { io } from "next/cache";
import { addDays, dayKey, dayStartMs } from "@/core/rules/time";
import { redact } from "@/domain/redact";
import { readTransferGames, type TransferGameSetting } from "@/domain/transfer-games";
import { q, q1, tolerateMissingTable } from "@/server/db";
import { contactView } from "@/server/data/admin";
import { gameSecretReady } from "@/server/game-secret";
import { can } from "@/server/services/employee-auth";
import { getSettings } from "@/server/services/settings";
import { PENDING_GRACE, type MoveReason, type TransferAccountRow, type TransferMoveRow } from "@/server/services/transfer-games";
import { lastTransferSync, STUCK_AFTER, type ProductSync } from "@/server/services/transfer-stats";
import { requireEmployee } from "@/server/session";
import { agentCredit, type AgentState } from "@/server/services/transfer-agents";
import { parseMoneyList } from "@/domain/money-lists";
import { wholeDaysOf } from "@/domain/periods";
import {
  bahtPerCredit,
  getUser,
  PRODUCT_NAME,
  reportsReady,
  TRANSFER_PRODUCTS,
  transferHidden,
  transferReady,
  type TransferProduct,
} from "@/server/transfer-api";

/*
 * What the back office shows about Pussy888 and 918Kiss: the page under the games menu (each product's
 * connection, the agent's credit, the switch and download links members see, the moves that need a look,
 * play per day) and the panel on a member's page (their accounts, the credit in them, their moves).
 *
 * The games' own messages can name the agent account or the API's address: they are redacted before any
 * screen sees them, and a failing game only blanks its own box (the error stays in the server log).
 */

/** A move as the screens list it. Money in satang: positive into the game, negative out of it. */
export interface AdminMove {
  id: number;
  orderId: string;
  product: TransferProduct;
  userId: number;
  /** the member's name and phone (masked for staff who may not contact members); null on the member's own page */
  name: string | null;
  phone: string | null;
  username: string;
  amount: number;
  reason: MoveReason;
  status: TransferMoveRow["status"];
  code: number | null;
  message: string | null;
  /** the credit the game said the account had after the move, satang */
  gameBalance: number | null;
  checks: number;
  createdAt: number;
  finishedAt: number | null;
  /** the staff member who moved it or settled it */
  staff: string | null;
  /** open (not confirmed by the game) and past the wait the automatic checks get first: staff may settle it */
  settleable: boolean;
}

type MoveJoin = TransferMoveRow & { name?: string; phone?: string | null; staff: string | null };

function shapeMove(m: MoveJoin, now: number, phone: (p: string | null) => string | null): AdminMove {
  const open = m.status === "pending" || m.status === "unknown";
  return {
    id: Number(m.id),
    orderId: m.order_id,
    product: m.product,
    userId: Number(m.user_id),
    name: m.name ?? null,
    phone: m.phone === undefined ? null : phone(m.phone),
    username: m.username,
    amount: Number(m.amount),
    reason: m.reason,
    status: m.status,
    code: m.code === null ? null : Number(m.code),
    message: redact(m.message, transferHidden()),
    gameBalance: m.game_balance === null ? null : Number(m.game_balance),
    checks: Number(m.checks),
    createdAt: Number(m.created_at),
    finishedAt: m.finished_at === null ? null : Number(m.finished_at),
    staff: m.staff,
    settleable: open && now - Number(m.updated_at) >= PENDING_GRACE,
  };
}

/** Before the back office's migration 33 the tables are not there: the screens say so instead of failing. */
const tablesReady = () => tolerateMissingTable(async () => (await q1("SELECT 1 AS x FROM transfer_moves LIMIT 1"), true), false);

export interface AdminTransferProduct {
  id: TransferProduct;
  name: string;
  /** this server has the product's keys */
  configured: boolean;
  /** the game's reports can be read: unconfirmed moves settle themselves and play counts toward turnover */
  reports: boolean;
  /** baht per credit */
  rate: number;
  /** the agent's own credit (what members' moves in come out of), read live; null when not configured */
  agent: AgentState | null;
  /** below the line staff set (the page, the dashboard and Telegram warn) */
  low: boolean;
  accounts: { total: number; disabled: number };
  /** money moved today, satang */
  today: { into: number; out: number };
  /** what staff set: shown on the member site, the app's download links, the low-credit line */
  setting: TransferGameSetting;
  /** the last reading of the game's reports */
  sync: ProductSync | null;
}

const isLow = (agent: AgentState | null, line: number) => agent?.ok === true && line > 0 && agent.balance < line;

/** The Pussy888 / 918Kiss page: each game's state and settings, and the moves that need staff. */
export async function getAdminTransferGames() {
  const viewer = await requireEmployee("games.manage");
  await io();
  const now = Date.now();
  const [settings, ready, agents] = await Promise.all([getSettings(), tablesReady(), Promise.all(TRANSFER_PRODUCTS.map((p) => agentCredit(p, 5_000)))]);
  const setting = readTransferGames(settings.transferGames);
  const data = ready
    ? await (async () => {
        const [accounts, today, open, sync] = await Promise.all([
          q<{ product: TransferProduct; n: number; disabled: number | null }>(
            "SELECT product, COUNT(*) AS n, SUM(status = 'disabled') AS disabled FROM transfer_accounts GROUP BY product",
          ),
          q<{ product: TransferProduct; into: number | null; out: number | null }>(
            `SELECT product, SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS \`into\`, SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS \`out\`
             FROM transfer_moves WHERE status = 'done' AND created_at >= ? GROUP BY product`,
            dayStartMs(dayKey(now)),
          ),
          q<MoveJoin>(
            `SELECT m.*, u.name, u.phone, COALESCE(s.username, s.name) AS staff FROM transfer_moves m JOIN users u ON u.id = m.user_id
             LEFT JOIN employees s ON s.id = m.actor_id WHERE m.status IN ('pending','unknown') ORDER BY m.id LIMIT 100`,
          ),
          lastTransferSync(),
        ]);
        return { accounts, today, open, sync };
      })()
    : { accounts: [], today: [], open: [], sync: null };
  const view = contactView(viewer);
  const products: AdminTransferProduct[] = TRANSFER_PRODUCTS.map((id, i) => {
    const acc = data.accounts.find((a) => a.product === id);
    const moved = data.today.find((t) => t.product === id);
    return {
      id,
      name: PRODUCT_NAME[id],
      configured: transferReady(id),
      reports: reportsReady(id),
      rate: bahtPerCredit(id),
      agent: agents[i],
      low: isLow(agents[i], setting[id].lowCredit),
      accounts: { total: Number(acc?.n ?? 0), disabled: Number(acc?.disabled ?? 0) },
      today: { into: Number(moved?.into ?? 0), out: Number(moved?.out ?? 0) },
      setting: setting[id],
      sync: data.sync?.products[id] ?? null,
    };
  });
  return {
    /** the tables exist (the back office's migration 33 ran) */
    ready,
    /** game passwords can be sealed and read (GAME_SECRET_KEY) */
    secretReady: gameSecretReady(),
    products,
    /** when the reports were last read */
    syncedAt: data.sync?.at ?? null,
    open: data.open.map((m) => shapeMove(m, now, view.phone)),
  };
}

/**
 * Pussy888 and 918Kiss on the dashboard, each game on its own: its agent's credit against its line, and the
 * money members moved in and out over the dashboard's period. Plus the moves stuck for a while (both games:
 * staff settle them on one page). Null when neither game is set up or before migration 33. The caller has
 * checked who may see it.
 */
export async function transferDashboard(range: { startMs: number; endMs: number }, now = Date.now()) {
  if (!TRANSFER_PRODUCTS.some((p) => transferReady(p)) || !(await tablesReady())) return null;
  const [settings, agents, moved, stuck] = await Promise.all([
    getSettings(),
    Promise.all(TRANSFER_PRODUCTS.map((p) => agentCredit(p))),
    q<{ product: TransferProduct; into: number | null; out: number | null; n: number; members: number }>(
      `SELECT product, SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS \`into\`, SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS \`out\`,
              COUNT(*) AS n, COUNT(DISTINCT user_id) AS members
       FROM transfer_moves WHERE status = 'done' AND created_at >= ? AND created_at < ? GROUP BY product`,
      range.startMs,
      range.endMs,
    ),
    q1<{ n: number }>("SELECT COUNT(*) AS n FROM transfer_moves WHERE status IN ('pending','unknown') AND created_at < ?", now - STUCK_AFTER),
  ]);
  const setting = readTransferGames(settings.transferGames);
  return {
    products: TRANSFER_PRODUCTS.flatMap((id, i) => {
      if (!transferReady(id)) return [];
      const m = moved.find((x) => x.product === id);
      const into = Number(m?.into ?? 0);
      const out = Number(m?.out ?? 0);
      return [
        {
          id,
          name: PRODUCT_NAME[id],
          agent: agents[i],
          line: setting[id].lowCredit,
          low: isLow(agents[i], setting[id].lowCredit),
          into,
          out,
          /** moved in less moved out: what the period left in the game */
          net: into - out,
          moves: Number(m?.n ?? 0),
          members: Number(m?.members ?? 0),
        },
      ];
    }),
    stuck: Number(stuck?.n ?? 0),
  };
}

/** A game's report views: every move, one way, or the moves that did not simply go through. */
export const TRANSFER_REPORT_VIEWS = ["all", "in", "out", "problems"] as const;
export type TransferReportView = (typeof TRANSFER_REPORT_VIEWS)[number];

const VIEW_SQL: Record<TransferReportView, string> = {
  all: "",
  in: " AND m.amount > 0",
  out: " AND m.amount < 0",
  problems: " AND m.status <> 'done'",
};

/**
 * One game's report (Reports › Pussy888 or 918Kiss), never the two together: its money moves over a period
 * (a view, a search by phone, name, game username or order number, a page) with the period's totals, and
 * its play per day from the game's reports. `limit` (the CSV) takes that many moves instead of a page.
 */
export async function getTransferGameReport(product: TransferProduct, params: Record<string, string | string[] | undefined>, limit?: number) {
  const viewer = await requireEmployee(limit ? "reports.export" : "reports.view");
  await io();
  const now = Date.now();
  const filter = parseMoneyList(params, TRANSFER_REPORT_VIEWS, "all", now);
  const view = contactView(viewer);
  const base = {
    product,
    name: PRODUCT_NAME[product],
    /** the game's reports can be read (its play per day is there) */
    reports: reportsReady(product),
    filter,
    canExport: can(viewer, "reports.export"),
  };
  if (!(await tablesReady()))
    return {
      ...base,
      rows: [] as AdminMove[],
      older: false,
      totals: { into: 0, out: 0, net: 0, moves: 0, members: 0 },
      play: { days: [] as PlayDay[], bets: 0, houseWin: 0 },
    };
  const where: (string | number)[] = [product, filter.range.startMs, filter.range.endMs];
  let sql = "m.product = ? AND m.created_at >= ? AND m.created_at < ?" + VIEW_SQL[filter.view];
  const term = filter.search;
  if (term) {
    const digits = term.replace(/\D/g, "");
    sql += " AND (m.username = ? OR m.order_id = ? OR u.name LIKE ?" + (digits.length >= 4 ? " OR u.phone LIKE ?" : "") + ")";
    where.push(term, term.toLowerCase(), `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`, ...(digits.length >= 4 ? [`%${digits}%`] : []));
  }
  const take = limit ?? filter.per;
  const skip = limit ? 0 : (filter.page - 1) * filter.per;
  const playDays = wholeDaysOf(filter.range);
  const [rows, totals, days] = await Promise.all([
    q<MoveJoin>(
      `SELECT m.*, u.name, u.phone, COALESCE(s.username, s.name) AS staff FROM transfer_moves m JOIN users u ON u.id = m.user_id
       LEFT JOIN employees s ON s.id = m.actor_id WHERE ${sql} ORDER BY m.id DESC LIMIT ${take + 1} OFFSET ${skip}`,
      ...where,
    ),
    q1<{ into: number | null; out: number | null; n: number; members: number }>(
      `SELECT SUM(CASE WHEN m.status = 'done' AND m.amount > 0 THEN m.amount ELSE 0 END) AS \`into\`,
              SUM(CASE WHEN m.status = 'done' AND m.amount < 0 THEN -m.amount ELSE 0 END) AS \`out\`,
              COUNT(*) AS n, COUNT(DISTINCT m.user_id) AS members
       FROM transfer_moves m JOIN users u ON u.id = m.user_id WHERE ${sql}`,
      ...where,
    ),
    // The play per day follows the period only (a view or search is about moves), over its whole days: the
    // game reports play per day, so a day the period covers in part has none to show. The CSV ends with it too.
    !playDays
      ? Promise.resolve([])
      : q<{ day_key: string; players: number; bets: number | null; house: number | null }>(
          `SELECT day_key, COUNT(*) AS players, SUM(bets) AS bets, SUM(house_win) AS house FROM transfer_game_days
           WHERE product = ? AND day_key >= ? AND day_key <= ? AND bets > 0 GROUP BY day_key ORDER BY day_key DESC`,
          product,
          playDays.from,
          playDays.to,
        ),
  ]);
  const into = Number(totals?.into ?? 0);
  const out = Number(totals?.out ?? 0);
  const play = days.map((d) => ({ day: d.day_key, players: Number(d.players), bets: Number(d.bets ?? 0), houseWin: Number(d.house ?? 0) }));
  return {
    ...base,
    rows: rows.slice(0, take).map((m) => shapeMove(m, now, view.phone)),
    older: rows.length > take,
    totals: { into, out, net: into - out, moves: Number(totals?.n ?? 0), members: Number(totals?.members ?? 0) },
    play: { days: play, bets: play.reduce((a, d) => a + d.bets, 0), houseWin: play.reduce((a, d) => a + d.houseWin, 0) },
  };
}

export type PlayDay = { day: string; players: number; bets: number; houseWin: number };

export type LiveAccount = { ok: true; balance: number; credits: number; inGame: boolean; active: boolean } | { ok: false; missing: boolean };

/** A member's Pussy888 and 918Kiss: their accounts with the credit in them (read live), their moves, their play. */
export async function getMemberTransferGames(userId: number) {
  const viewer = await requireEmployee("members.view");
  await io();
  const now = Date.now();
  if (!(await tablesReady())) return null;
  const [accounts, moves, days] = await Promise.all([
    q<TransferAccountRow>(
      "SELECT user_id, product, username, NULL AS password_enc, status, created_at, updated_at FROM transfer_accounts WHERE user_id = ?",
      userId,
    ),
    q<MoveJoin>(
      `SELECT m.*, COALESCE(s.username, s.name) AS staff FROM transfer_moves m LEFT JOIN employees s ON s.id = m.actor_id
       WHERE m.user_id = ? ORDER BY m.id DESC LIMIT 20`,
      userId,
    ),
    q<{ product: TransferProduct; bets: number | null; house: number | null; n: number }>(
      "SELECT product, SUM(bets) AS bets, SUM(house_win) AS house, COUNT(*) AS n FROM transfer_game_days WHERE user_id = ? AND day_key >= ? AND bets > 0 GROUP BY product",
      userId,
      addDays(dayKey(now), -29),
    ),
  ]);
  // Asked in parallel; a slow or failing game only blanks its own box.
  const live = await Promise.all(
    accounts.map((a) =>
      transferReady(a.product)
        ? getUser(a.product, a.username).then(
            (u): LiveAccount => (u ? { ok: true, balance: u.balance, credits: u.credits, inGame: u.inGame, active: u.active } : { ok: false, missing: true }),
            (error: unknown): LiveAccount => (
              console.error(`[transfer] ${PRODUCT_NAME[a.product]} ${a.username}:`, error instanceof Error ? error.message : error),
              { ok: false, missing: false }
            ),
          )
        : Promise.resolve<LiveAccount>({ ok: false, missing: false }),
    ),
  );
  return {
    products: TRANSFER_PRODUCTS.map((id) => {
      const i = accounts.findIndex((a) => a.product === id);
      const a = i >= 0 ? accounts[i] : null;
      const played = days.find((d) => d.product === id);
      return {
        id,
        name: PRODUCT_NAME[id],
        configured: transferReady(id),
        reports: reportsReady(id),
        rate: bahtPerCredit(id),
        account: a ? { username: a.username, status: a.status, createdAt: Number(a.created_at), live: live[i] } : null,
        /** the last 30 days of play, from the game's reports */
        days30: { bets: Number(played?.bets ?? 0), houseWin: Number(played?.house ?? 0), days: Number(played?.n ?? 0) },
      };
    }),
    moves: moves.map((m) => shapeMove(m, now, (p) => p)),
    secretReady: gameSecretReady(),
    can: {
      /** open the account, see and reset its password, lock it */
      game: can(viewer, "games.manage"),
      /** move the member's money in and out of the games */
      adjust: can(viewer, "members.adjust"),
    },
  };
}
