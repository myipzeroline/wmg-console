import "server-only";
import { createHash, randomBytes } from "node:crypto";

/**
 * The agent API of Pussy888 and 918Kiss: one system sold under two names, each with its own address,
 * agent and keys (document "pussy888接口API说明文档"). Every call is a form POST signed with
 * sign = UPPER(md5(lower(authcode + key + time + secretKey))), where key is the userName of the call
 * (the order id for getOrder) and time is epoch ms. Accounts and credit live on the API address,
 * reports and order lookups on the second one (api2).
 *
 * Unlike AMB's seamless games, these keep their own wallet: a member's credit sits in the game account
 * and is moved in and out of the website wallet (transfer-games.ts).
 *
 * Money: the games count credits (two decimals); one game credit is worth the product's
 * CREDITS_PER_GAME_CREDIT site credits (10 for both here: 100 site credits, $10, are 10 game credits).
 * Everything this module takes or returns is website money in stored units (hundredths of a site credit,
 * src/lib/credits.ts), converted at that rate; `credits` fields carry the game's own number (in hundredths)
 * for showing what the member sees in the app. The smallest amount that can move is one hundredth of a
 * game credit, gameStep() units (10 at 10 site credits a game credit).
 *
 * Ported from pussymobi-console (src/server/pussy888.ts). Shared verbatim by the back office and the
 * member site (src/server/transfer-api.ts in both): no imports from either app.
 */

export const TRANSFER_PRODUCTS = ["pussy888", "kiss918"] as const;
export type TransferProduct = (typeof TRANSFER_PRODUCTS)[number];
export const isTransferProduct = (v: unknown): v is TransferProduct => (TRANSFER_PRODUCTS as readonly unknown[]).includes(v);

/** How the products are named on screens. */
export const PRODUCT_NAME: Readonly<Record<TransferProduct, string>> = { pussy888: "Pussy888", kiss918: "918Kiss" };

export interface TransferConfig {
  apiUrl: string;
  /** reports and order lookups (the environment's PUSSY888_API2_URL / 918_API2_URL); null without one: the product has neither */
  api2Url: string | null;
  /** the agent new players are created under, and whose reports are read */
  agent: string;
  /** recorded by the game as who moved the credit */
  actionUser: string;
  authcode: string;
  secretKey: string;
  /** baht of website money per game credit; a whole number so amounts stay whole satang */
  bahtPerCredit: number;
}

const withSlash = (url: string) => (url.endsWith("/") ? url : `${url}/`);

/**
 * The connection of a product from the environment, or null while it is not configured. Pussy888 reads
 * PUSSY888_*; 918Kiss reads the names its agent's papers use (918_API_URL, 918KISS_AGENT, …), or
 * KISS918_* for tools that refuse a name starting with a digit. A wrong credit rate would move ten times
 * too much or too little, so anything but a whole number from 1 to 1000 leaves the product off.
 * The second address, for reports and order lookups, comes from the environment alone (PUSSY888_API2_URL,
 * 918_API2_URL): without it the product works but has neither. Pussy888's is http://api2.pussy888.com/;
 * 918Kiss has both on one host, which the owner gave on 2026-12-23: http://api.918kiss.com:9991/ for
 * accounts and credit, and http://api.918kiss.com:9919/ (port 9919, not 9991) for reports and order lookups.
 * The report paths answer "url error" on 9991; on 9919 GameLog, UserscoreLog, AccountReport,
 * AgentTotalReport and getOrder all answer.
 */
export function transferConfig(product: TransferProduct, env: Record<string, string | undefined> = process.env): TransferConfig | null {
  const pick = (...names: string[]) => names.map((n) => env[n]?.trim()).find((v) => !!v) ?? "";
  const p =
    product === "pussy888"
      ? {
          agent: pick("PUSSY888_AGENT"),
          authcode: pick("PUSSY888_AUTHCODE"),
          secretKey: pick("PUSSY888_SECRET_KEY"),
          actionUser: pick("PUSSY888_ACTION_USER"),
          apiUrl: pick("PUSSY888_API_URL") || "http://api.pussy888.com/",
          api2Url: pick("PUSSY888_API2_URL"),
          rate: pick("PUSSY888_CREDITS_PER_GAME_CREDIT", "PUSSY888_BAHT_PER_CREDIT") || "10",
        }
      : {
          agent: pick("918KISS_AGENT", "KISS918_AGENT"),
          authcode: pick("918KISS_AUTHCODE", "KISS918_AUTHCODE"),
          secretKey: pick("918KISS_SECRET_KEY", "KISS918_SECRET_KEY"),
          actionUser: pick("918KISS_ACTION_USER", "KISS918_ACTION_USER"),
          apiUrl: pick("918_API_URL", "918KISS_API_URL", "KISS918_API_URL") || "http://api.918kiss.com:9991/",
          api2Url: pick("918_API2_URL", "918KISS_API2_URL", "KISS918_API2_URL"),
          rate: pick("918KISS_CREDITS_PER_GAME_CREDIT", "KISS918_CREDITS_PER_GAME_CREDIT", "918KISS_BAHT_PER_CREDIT", "KISS918_BAHT_PER_CREDIT") || "10",
        };
  if (!p.agent || !p.authcode || !p.secretKey) return null;
  const rate = Number(p.rate);
  if (!Number.isInteger(rate) || rate < 1 || rate > 1000) return null;
  return {
    apiUrl: withSlash(p.apiUrl),
    api2Url: p.api2Url ? withSlash(p.api2Url) : null,
    agent: p.agent,
    actionUser: p.actionUser || p.agent,
    authcode: p.authcode,
    secretKey: p.secretKey,
    bahtPerCredit: rate,
  };
}

export const transferReady = (product: TransferProduct) => transferConfig(product) !== null;

/** Whether order lookups and reports can be asked (the product's api2 address is known). */
export const reportsReady = (product: TransferProduct) => !!transferConfig(product)?.api2Url;

/** What must never show on a staff screen: the agents' account names and the API credentials. */
export function transferHidden(): string[] {
  return TRANSFER_PRODUCTS.flatMap((product) => {
    const cfg = transferConfig(product);
    return cfg ? [cfg.agent, cfg.actionUser, cfg.authcode, cfg.secretKey] : [];
  }).filter((v) => v.length >= 4);
}

/** Baht of website money per game credit (10: ฿100 = 10 credits). */
export const bahtPerCredit = (product: TransferProduct) => transferConfig(product)?.bahtPerCredit ?? 10;

/** Satang in one hundredth of a credit: the smallest amount of website money that can go in or out. */
export const gameStep = (product: TransferProduct) => bahtPerCredit(product);

/** The largest part of `satang` that can move into the game (a whole number of credit hundredths). */
export const movable = (product: TransferProduct, satang: number) => satang - (satang % gameStep(product));

export function signOf(authcode: string, key: string, time: number, secretKey: string): string {
  return createHash("md5").update(`${authcode}${key}${time}${secretKey}`.toLowerCase()).digest("hex").toUpperCase();
}

export type FailureKind = "config" | "timeout" | "network" | "http" | "parse" | "api";

/**
 * A call that did not succeed. `kind` says how far it got: "timeout" and "network" (and "http" 5xx)
 * may have reached the game, so anything that moves credit must be checked with getOrder before it is
 * called failed; "api" is the game answering with an error code.
 */
export class TransferApiError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly code: number | null,
    message: string,
  ) {
    super(message);
    this.name = "TransferApiError";
  }
}

type Params = Record<string, string | number>;
type Answer = Record<string, unknown>;

/** Tests swap the transport; production always uses fetch. */
let transport: (url: string, body: URLSearchParams, timeoutMs: number) => Promise<{ status: number; text: string }> = async (url, body, timeoutMs) => {
  const res = await fetch(url, {
    method: "POST",
    body,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  return { status: res.status, text: await res.text() };
};

export function setTransferTransport(next: typeof transport) {
  const before = transport;
  transport = next;
  return () => {
    transport = before;
  };
}

function configOrThrow(product: TransferProduct): TransferConfig {
  const cfg = transferConfig(product);
  if (!cfg) throw new TransferApiError("config", null, `${PRODUCT_NAME[product]} is not configured`);
  return cfg;
}

async function call(product: TransferProduct, host: "api" | "api2", path: string, params: Params, key: string, timeoutMs = 15_000): Promise<Answer> {
  const cfg = configOrThrow(product);
  const time = Date.now();
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  body.set("authcode", cfg.authcode);
  body.set("time", String(time));
  body.set("sign", signOf(cfg.authcode, key, time, cfg.secretKey));
  const base = host === "api" ? cfg.apiUrl : cfg.api2Url;
  if (!base) throw new TransferApiError("config", null, `${PRODUCT_NAME[product]}'s report address is not set`);
  const url = base + path;
  let res: { status: number; text: string };
  try {
    res = await transport(url, body, timeoutMs);
  } catch (error) {
    const name = (error as { name?: string }).name;
    throw new TransferApiError(
      name === "TimeoutError" || name === "AbortError" ? "timeout" : "network",
      null,
      error instanceof Error ? error.message : String(error),
    );
  }
  if (res.status < 200 || res.status >= 300) throw new TransferApiError("http", res.status, `HTTP ${res.status}`);
  let data: unknown;
  try {
    data = JSON.parse(res.text.trim());
  } catch {
    throw new TransferApiError("parse", null, `not JSON: ${res.text.slice(0, 120)}`);
  }
  if (!data || typeof data !== "object") throw new TransferApiError("parse", null, "empty answer");
  return data as Answer;
}

const ok = (a: Answer) => a.success === true || a.success === "true";
const codeOf = (a: Answer): number | null => {
  const n = Number(a.code);
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v));

/** "4930.12" → 493012: a two-decimal amount as a whole number of hundredths. Unknown → null. */
export function hundredths(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(text(v).replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** A game amount (credits, as the game sends it) in satang of website money. */
export const creditsToSatang = (v: unknown, rate: number): number | null => {
  const h = hundredths(v);
  return h === null ? null : h * rate;
};

/** creditsToSatang, but a field the game left out or blank is unknown (null) rather than zero. */
const creditsOrNull = (v: unknown, rate: number): number | null => (text(v) === "" ? null : creditsToSatang(v, rate));

/** Satang of website money as the credits the game expects ("10.00" for ฿100 at 10 baht a credit). */
export function satangToCredits(satang: number, rate: number): string {
  if (!Number.isInteger(satang) || satang % rate !== 0)
    throw new RangeError(`${satang} satang is not a whole number of credit hundredths (${rate} satang each)`);
  return (satang / rate / 100).toFixed(2);
}

function failIfNot(a: Answer, what: string): Answer {
  if (ok(a)) return a;
  throw new TransferApiError("api", codeOf(a), text(a.msg) || `${what} failed`);
}

/* ---------- accounts ---------- */

export interface GameUser {
  username: string;
  /** what the member's credit is worth in website money, satang */
  balance: number;
  /** the credit as the app shows it, in hundredths (1000 = 10.00 credits) */
  credits: number;
  /** the agent the player sits under */
  agent: string;
  /** Status 1: active */
  active: boolean;
  /** in a game right now (GameID / TableID set): credit cannot be taken out */
  inGame: boolean;
}

/** A player's balance and state; null when the game has no such account. */
export async function getUser(product: TransferProduct, username: string): Promise<GameUser | null> {
  const rate = bahtPerCredit(product);
  const a = await call(product, "api", "ashx/account/account.ashx", { action: "getUserInfo", userName: username }, username);
  // {"code":-1,"msg":"no this account ..","success":false}
  if (!ok(a)) {
    if (codeOf(a) === -1 && /no this account/i.test(text(a.msg))) return null;
    throw new TransferApiError("api", codeOf(a), text(a.msg) || "getUserInfo failed");
  }
  if (!text(a.Account)) return null;
  return {
    username: text(a.Account),
    balance: creditsToSatang(a.MoneyNum ?? a.ScoreNum, rate) ?? 0,
    credits: hundredths(a.MoneyNum ?? a.ScoreNum) ?? 0,
    agent: text(a.Agent),
    active: Number(a.Status) === 1,
    inGame: Number(a.GameID ?? -1) > 0 || Number(a.TableID ?? -1) > 0,
  };
}

/** The agent's own credit: what players' credit is moved from. */
export async function getAgent(product: TransferProduct): Promise<GameUser> {
  const cfg = configOrThrow(product);
  const user = await getUser(product, cfg.agent);
  if (!user) throw new TransferApiError("api", null, `agent ${cfg.agent} not found`);
  return user;
}

/** A free player name the game makes up (e.g. th005037667); not reserved until addPlayer. */
export async function randomUserName(product: TransferProduct): Promise<string> {
  const cfg = configOrThrow(product);
  const a = failIfNot(await call(product, "api", "ashx/account/account.ashx", { action: "RandomUserName", userName: cfg.agent }, cfg.agent), "RandomUserName");
  const name = text(a.account ?? a.Account);
  if (!/^[A-Za-z0-9_]{3,40}$/.test(name)) throw new TransferApiError("parse", null, `unexpected username "${name}"`);
  return name;
}

/** Name and Tel are stored by the game in a charset without Thai: ASCII only. */
const ascii = (s: string, max: number) =>
  s
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, max);

export interface NewPlayer {
  username: string;
  password: string;
  name?: string;
  tel?: string;
  memo?: string;
}

/** Create a player under the agent. Throws TransferApiError (code -1: the name is taken). */
export async function addPlayer(product: TransferProduct, p: NewPlayer): Promise<void> {
  const cfg = configOrThrow(product);
  const a = await call(
    product,
    "api",
    "ashx/account/account.ashx",
    {
      action: "addUser",
      agent: cfg.agent,
      PassWd: p.password,
      pwdtype: 1,
      userName: p.username,
      Name: ascii(p.name ?? "", 40) || p.username,
      Tel: ascii(p.tel ?? "", 20) || "-",
      Memo: ascii(p.memo ?? "", 60) || "-",
      UserType: 1,
    },
    p.username,
  );
  failIfNot(a, "addUser");
}

/** Change a player's password (the game needs the current one). */
export async function changePassword(
  product: TransferProduct,
  username: string,
  oldPassword: string,
  password: string,
  info: { name?: string; tel?: string; memo?: string } = {},
): Promise<void> {
  const a = await call(
    product,
    "api",
    "ashx/account/account.ashx",
    {
      action: "editUser",
      userName: username,
      OldPassWd: oldPassword,
      PassWd: password,
      pwdtype: 1,
      Name: ascii(info.name ?? "", 40) || username,
      Tel: ascii(info.tel ?? "", 20) || "-",
      Memo: ascii(info.memo ?? "", 60) || "-",
    },
    username,
  );
  failIfNot(a, "editUser");
}

/**
 * The game's `disable` action switches an account between off and on, so the current state is read
 * first and the switch only pressed when it differs. Returns the state after.
 */
export async function setPlayerEnabled(product: TransferProduct, username: string, enabled: boolean): Promise<boolean> {
  const before = await getUser(product, username);
  if (!before) throw new TransferApiError("api", -9, "account not found");
  if (before.active === enabled) return enabled;
  const a = failIfNot(await call(product, "api", "ashx/account/account.ashx", { action: "disable", userName: username }, username), "disable");
  const type = Number(a.type);
  return type === 2 ? true : type === 1 ? false : enabled;
}

/* ---------- credit ---------- */

/**
 * Order ids are unique on the game and at most 50 characters: a UUID version 7 (time first, so they sort
 * by when they were made) in its 32 letters-and-digits form.
 */
export function newOrderId(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  return bytes.toString("hex");
}

export type MoveRefusal = "inGame" | "insufficient" | "noAccount" | "rejected";

export type ScoreOutcome =
  /** applied; `balance` is the player's credit after it (satang of website money) when the game said */
  | { status: "done"; balance: number | null; code: number | null; message: string }
  /** refused before anything moved */
  | { status: "failed"; code: number | null; message: string; reason: MoveRefusal }
  /** no clear answer: look the order up before deciding */
  | { status: "unknown"; code: number | null; message: string };

/** setScore codes that mean the game refused the order outright. */
const REFUSED: Record<number, MoveRefusal> = {
  [-2]: "rejected", // signature
  [-5]: "rejected", // amount
  [-7]: "inGame",
  [-8]: "insufficient",
  [-9]: "noAccount",
  [-99]: "rejected",
};

/**
 * Add (amount > 0) or take (amount < 0) credit on a player, `amount` in satang of website money (a
 * multiple of gameStep()). Never throws for an answer the game gave: the outcome says whether it moved,
 * did not, or is unknown (timeout, busy, -1 order already used, …). Only "failed" is safe to undo
 * without asking getOrder.
 */
export async function setScore(product: TransferProduct, username: string, amount: number, orderId: string, actionIp = "127.0.0.1"): Promise<ScoreOutcome> {
  if (!Number.isInteger(amount) || amount === 0) throw new RangeError("amount must be a non-zero whole number of satang");
  const cfg = transferConfig(product);
  if (!cfg) return { status: "failed", code: null, message: `${PRODUCT_NAME[product]} is not configured`, reason: "rejected" };
  const scoreNum = satangToCredits(amount, cfg.bahtPerCredit);
  let a: Answer;
  try {
    a = await call(
      product,
      "api",
      "ashx/account/setScore.ashx",
      { action: "setServerScore", orderid: orderId, scoreNum, userName: username, ActionUser: cfg.actionUser, ActionIp: actionIp || "127.0.0.1" },
      username,
      20_000,
    );
  } catch (error) {
    const e = error as TransferApiError;
    if (e.kind === "http" && e.code !== null && e.code < 500) return { status: "failed", code: e.code, message: e.message, reason: "rejected" };
    return { status: "unknown", code: e.code ?? null, message: e.message };
  }
  const code = codeOf(a);
  const message = text(a.msg);
  if (ok(a)) return { status: "done", balance: creditsToSatang(a.money, cfg.bahtPerCredit), code, message };
  if (code !== null && code in REFUSED) return { status: "failed", code, message, reason: REFUSED[code] };
  return { status: "unknown", code, message };
}

export interface OrderInfo {
  exists: boolean;
  username: string;
  /** satang of website money, signed as sent */
  amount: number;
  /** the player's credit after the order, in satang of website money */
  after: number | null;
  at: string;
}

/** Look up an order by id: whether the game applied it. */
export async function getOrder(product: TransferProduct, orderId: string): Promise<OrderInfo> {
  const rate = bahtPerCredit(product);
  const a = await call(product, "api2", "ashx/getOrder.ashx", { orderid: orderId }, orderId);
  const exists = Number(a.code) === 1;
  if (!exists && !ok(a) && text(a.OrderId) !== orderId) throw new TransferApiError("api", codeOf(a), text(a.msg) || "getOrder failed");
  return {
    exists,
    username: text(a.UserName),
    amount: creditsToSatang(a.ScoreNum, rate) ?? 0,
    after: creditsToSatang(a.AfterNum, rate),
    at: text(a.C_DateTime),
  };
}

/* ---------- reports (api2) ---------- */

/**
 * The games keep time at UTC+8, an hour ahead of Bangkok: a move the website sent at 14:53:00 is logged
 * "2026-12-21 15:53:01.077" (Pussy888's UserscoreLog and getOrder, checked 2026-12-23). Their logs are
 * asked and read on that clock.
 */
const GAME_CLOCK = 8 * 3_600_000;

/** The games' wall-clock "YYYY-MM-DD HH:mm:ss" of an epoch ms. */
export function gameStamp(ms: number): string {
  return new Date(ms + GAME_CLOCK).toISOString().replace("T", " ").slice(0, 19);
}

/** "2026-12-21 15:53:01.077" on the games' clock as epoch ms; null when it is not a time. */
export function gameTime(v: unknown): number | null {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?/.exec(text(v));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), Number((m[7] ?? "0").padEnd(3, "0")));
  return Number.isFinite(ms) ? ms - GAME_CLOCK : null;
}

export interface PlayerDay {
  day: string;
  /** bets ("press"), satang of website money */
  bets: number;
  /** what the house won ("win"), satang of website money; negative when the player won */
  houseWin: number;
}

/** A player's bets and the house result per day, between two "YYYY-MM-DD" days (inclusive). */
export async function playerDays(product: TransferProduct, username: string, fromDay: string, toDay: string): Promise<PlayerDay[]> {
  const rate = bahtPerCredit(product);
  const a = failIfNot(
    await call(product, "api2", "ashx/AccountReport.ashx", { userName: username, sDate: `${fromDay} 00:00:00`, eDate: `${toDay} 23:59:59` }, username),
    "AccountReport",
  );
  const rows = Array.isArray(a.results) ? (a.results as Answer[]) : [];
  return rows.map((r) => ({ day: text(r.mydate).slice(0, 10), bets: creditsToSatang(r.press, rate) ?? 0, houseWin: creditsToSatang(r.win, rate) ?? 0 }));
}

/** Every player under the agent who played between two days, with the house result (satang). */
export async function playerTotals(product: TransferProduct, fromDay: string, toDay: string): Promise<{ username: string; houseWin: number }[]> {
  const cfg = configOrThrow(product);
  const a = failIfNot(
    await call(
      product,
      "api2",
      "ashx/AgentTotalReport.ashx",
      { userName: cfg.agent, sDate: fromDay, eDate: toDay, Type: "ServerTotalReport" },
      cfg.agent,
      30_000,
    ),
    "AgentTotalReport",
  );
  const rows = Array.isArray(a.results) ? (a.results as Answer[]) : [];
  return rows.map((r) => ({ username: text(r.Account), houseWin: creditsToSatang(r.win, cfg.bahtPerCredit) ?? 0 })).filter((r) => r.username);
}

export interface GameLogRow {
  /** when it happened, epoch ms; null when the game sent no time */
  at: number | null;
  /** a round of a game, or a move of credit the game lists among the rounds (918Kiss does) */
  kind: "round" | "credit";
  /** the game's name, or "#" and its number when the game sent no name; "" for a move of credit */
  game: string;
  /** satang */
  bet: number;
  /** satang paid back to the player */
  win: number;
  before: number | null;
  after: number | null;
  /** a move of credit: satang moved (positive into the game) and the order id it was sent under; 0 and "" for a round */
  amount: number;
  orderId: string;
}

/** A move of credit in the game log: LogDataStr "-1.0@<order id>" (credits, then the order id), GameID -1. */
const MOVE_IN_LOG = /^\s*(-?\d+(?:\.\d+)?)@(.*)$/;

/**
 * A player's rounds between two times, a page at a time, with the period's bets and wins (satang). The
 * game may answer "try later" while it builds them: `busy`, not an error. 918Kiss's log (2026-12-23) lists
 * each move of credit too: {"BeginBlance":"0","CreateTime":"2026-12-21 15:53:58","EndBlance":"0","GameID":-1,
 * "GameName":"","LogDataStr":"-1.0@01a29797…","LogDataType":1,"Win":"0","bet":"0",…}, its Begin and End both
 * the credit after it. A round carries the same fields with its game, bet and win.
 */
export async function gameLog(
  product: TransferProduct,
  username: string,
  from: number,
  to: number,
  page = 1,
  pageSize = 50,
): Promise<{ rows: GameLogRow[]; total: number; bet: number; win: number; busy: boolean }> {
  const rate = bahtPerCredit(product);
  const a = await call(
    product,
    "api2",
    "ashx/GameLog.ashx",
    { userName: username, sDate: gameStamp(from), eDate: gameStamp(to), pageIndex: page, pageSize: Math.min(Math.max(pageSize, 1), 1000) },
    username,
  );
  const rows = Array.isArray(a.results) ? (a.results as Answer[]) : [];
  if (/try later/i.test(text(a.msg)) && rows.length === 0) return { busy: true, total: 0, bet: 0, win: 0, rows: [] };
  failIfNot(a, "GameLog");
  return {
    busy: false,
    total: Number(a.total ?? rows.length) || 0,
    bet: creditsToSatang(a.bet, rate) ?? 0,
    win: creditsToSatang(a.win, rate) ?? 0,
    rows: rows.map((r): GameLogRow => {
      const at = gameTime(r.CreateTime ?? r.createtime ?? r.time ?? r.EndTime);
      const after = creditsOrNull(r.EndBlance ?? r.EndBalance ?? r.afterScore, rate);
      const move = Number(r.LogDataType) === 1 || Number(r.GameID) === -1 ? MOVE_IN_LOG.exec(text(r.LogDataStr)) : null;
      if (move) {
        const amount = creditsToSatang(move[1], rate) ?? 0;
        return { at, kind: "credit", game: "", bet: 0, win: 0, before: after === null ? null : after - amount, after, amount, orderId: move[2].trim() };
      }
      const id = Number(r.GameID ?? r.gameid);
      return {
        at,
        kind: "round",
        game: text(r.GameName) || text(r.gamename) || (id > 0 ? `#${id}` : ""),
        bet: creditsToSatang(r.bet ?? r.Bet ?? r.press, rate) ?? 0,
        win: creditsToSatang(r.Win ?? r.win, rate) ?? 0,
        before: creditsOrNull(r.BeginBlance ?? r.BeginBalance ?? r.beforeScore, rate),
        after,
        amount: 0,
        orderId: "",
      };
    }),
  };
}

export interface ScoreLogRow {
  /** the game's number for the line (Index_NO) */
  id: string;
  /** when the game applied it, epoch ms; null when it sent no time */
  at: number | null;
  /** satang of website money, signed: positive into the game */
  amount: number;
  /** the player's credit before and after it, satang (before is after less the amount: the game sends only after) */
  before: number | null;
  after: number | null;
  /** the order id it was sent under: the website's own for the moves it made */
  orderId: string;
  /** the account that moved it: this site's agent or action user for the website's moves */
  by: string;
  ip: string;
}

/**
 * Every move of credit on a player between two times, newest first, a page at a time (the game picks
 * the page's size; `total` counts them all). Pussy888's lines, as it sent them on 2026-12-23:
 * {"Account","ActionIP","Action_Type":0,"AfterNum":"0","C_DateTime":"2026-12-21 15:53:01.077",
 * "Index_NO":2857807,"OrderId","Rownum":1,"ScoreNum":"-1","UserName"}.
 */
export async function scoreLog(
  product: TransferProduct,
  username: string,
  from: number,
  to: number,
  page = 1,
): Promise<{ rows: ScoreLogRow[]; total: number }> {
  const rate = bahtPerCredit(product);
  const a = failIfNot(
    await call(product, "api2", "ashx/UserscoreLog.ashx", { userName: username, sDate: gameStamp(from), eDate: gameStamp(to), pageIndex: page }, username),
    "UserscoreLog",
  );
  const rows = Array.isArray(a.results) ? (a.results as Answer[]) : [];
  return {
    total: Number(a.total ?? rows.length) || 0,
    rows: rows.map((r) => {
      const amount = creditsToSatang(r.ScoreNum, rate) ?? 0;
      const after = creditsOrNull(r.AfterNum, rate);
      return {
        id: text(r.Index_NO),
        at: gameTime(r.C_DateTime),
        amount,
        before: after === null ? null : after - amount,
        after,
        orderId: text(r.OrderId),
        by: text(r.Account),
        ip: text(r.ActionIP ?? r.ActionIp),
      };
    }),
  };
}
