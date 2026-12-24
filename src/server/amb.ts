import "server-only";

/**
 * The game aggregator, AMB SuperAPI, on its seamless wallet: games use the member's main balance
 * (users.balance) through callbacks the member site answers (/api/amb/<callback>), so no credit is
 * ever moved in or out of a game. Configured only through the environment:
 *   AMB_API_URL        https://api.hentory.io (production) or https://test.ambsuperapi.com (staging)
 *   AMB_AGENT          agent username
 *   AMB_API_KEY        API key from the AMB agent profile
 *   AMB_SIGNATURE_KEY  signatureKey from the AMB back office: every callback is checked with it (member site)
 *   AMB_USER_PREFIX    prefix of members' game usernames (default "gz"); the same in both apps, never
 *                      changed once members have played
 *   AMB_CURRENCY       default THB, the same in both apps
 *   AMB_CALLBACK_IPS   optional comma list: only these addresses may call the callbacks
 *   AMB_ALLOW_UNSIGNED "1" accepts unsigned callbacks, and only from AMB_CALLBACK_IPS
 * Nothing here is ever logged with the key: an AMB 401 echoes it back.
 *
 * Self-contained (no app imports) so the member site and the back office share it verbatim:
 * a copy of the member site's src/server/amb.ts (../genz-app). Change both together.
 */

const env = () => ({
  url: (process.env.AMB_API_URL ?? "").trim().replace(/\/+$/, ""),
  agent: (process.env.AMB_AGENT ?? "").trim(),
  key: (process.env.AMB_API_KEY ?? "").trim(),
  signatureKey: (process.env.AMB_SIGNATURE_KEY ?? "").trim(),
  prefix: ((process.env.AMB_USER_PREFIX || "gz").toLowerCase().replace(/[^a-z0-9]/g, "") || "gz").slice(0, 8),
  currency: (process.env.AMB_CURRENCY || "THB").trim().toUpperCase(),
  callbackIps: (process.env.AMB_CALLBACK_IPS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  allowUnsigned: process.env.AMB_ALLOW_UNSIGNED === "1",
});

/** Outbound calls (catalog, opening games) are possible. */
export const ambReady = () => {
  const c = env();
  return !!(c.url && c.agent && c.key);
};
export const ambPrefix = () => env().prefix;
export const ambCurrency = () => env().currency;
export const ambSignatureKey = () => env().signatureKey;
export const ambCallbackIps = () => env().callbackIps;
export const ambAllowUnsigned = () => env().allowUnsigned && env().callbackIps.length > 0;

/** What must never show on a staff screen or reach a member: the agent's name and the keys. */
export function ambHidden(): string[] {
  const c = env();
  return [c.agent, c.key, c.signatureKey].filter((v) => v.length >= 4);
}

/** What staff may see of the connection: never the agent or the keys. */
export function ambStatus() {
  const c = env();
  let host: string | null = null;
  try {
    host = new URL(c.url).host;
  } catch {
    host = null;
  }
  return { ready: ambReady(), host, prefix: c.prefix, currency: c.currency, signed: !!c.signatureKey };
}

/** What to register as the callback URL in the aggregator's back office: the member site's /api/amb. */
export function ambCallbackUrl(site: string | undefined): string | null {
  try {
    const u = new URL((site ?? "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? `${u.origin}${u.pathname.replace(/\/+$/, "")}/api/amb` : null;
  } catch {
    return null;
  }
}

/**
 * How a call went wrong: "unreachable", no answer came (a timeout, the network); "refused", AMB would not answer
 * this server (its address is not on the agent's list); "answer", AMB answered with an error code of its own.
 */
export type AmbFailure = "unreachable" | "refused" | "answer";

export class AmbError extends Error {
  constructor(
    message: string,
    /** this server's address, when AMB refused it ("Invalid IP"): it must be on the agent's IP list */
    readonly refusedIp: string | null = null,
    readonly kind: AmbFailure = refusedIp ? "refused" : "answer",
    /** AMB's own error code, when it answered with one */
    readonly code: number | null = null,
  ) {
    super(message);
    this.name = "AmbError";
  }
}

/** The address in AMB's "Unauthorized. Invalid IP: 203.0.113.9" refusal, if that is what the answer is. */
export function refusedIpOf(answer: unknown, key: string): string | null {
  const a = (answer ?? {}) as { message?: unknown; exception?: { message?: unknown } };
  const texts = [a.message, (a.message as { message?: unknown } | undefined)?.message, a.exception?.message].filter((t): t is string => typeof t === "string");
  for (const t of texts) {
    const ip = /Invalid IP:\s*([0-9a-fA-F:.]{3,45})/.exec(t)?.[1];
    if (ip && /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]+:[0-9a-fA-F:]*$/.test(ip) && !(key && key.includes(ip))) return ip;
  }
  return null;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const c = env();
  if (!ambReady()) throw new AmbError("AMB is not configured");
  let res: Response;
  try {
    res = await fetch(`${c.url}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${c.agent}:${c.key}`).toString("base64")}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new AmbError(`AMB ${path.split("?")[0]} unreachable: ${error instanceof Error ? error.name : "error"}`, null, "unreachable");
  }
  const json = (await res.json().catch(() => null)) as { code?: number; data?: unknown; reqId?: unknown } | null;
  // Only the status codes, the request id (AMB support asks for it) and a refused address go into the
  // error: the body of a 401 for a bad key contains the API key.
  if (!res.ok || !json || json.code !== 0) {
    const id = typeof json?.reqId === "string" && /^[A-Za-z0-9-]{1,64}$/.test(json.reqId) && !json.reqId.includes(c.key) ? `, reqId ${json.reqId}` : "";
    const ip = refusedIpOf(json, c.key);
    throw new AmbError(
      `AMB ${path.split("?")[0]} failed: HTTP ${res.status}, code ${json?.code ?? "-"}${id}${ip ? `, IP ${ip} not on the agent's list` : ""}`,
      ip,
      // An answer without AMB's own code (a proxy's error page, a 5xx) is no answer from AMB at all.
      ip ? "refused" : typeof json?.code === "number" ? "answer" : "unreachable",
      typeof json?.code === "number" ? json.code : null,
    );
  }
  return json.data as T;
}

/** Product ids this agent may offer. */
export async function ambProducts(): Promise<string[]> {
  const data = await call<unknown>("GET", "/seamless/products");
  return Array.isArray(data) ? data.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_]{1,40}$/.test(x)) : [];
}

export interface AmbGame {
  code: string;
  name?: string;
  category?: string;
  type?: string;
  img?: string;
  rank?: number;
  locale?: Record<string, string>;
}

/** The games of one product. The docs show the list under data.games; a bare array is accepted too. */
export async function ambGames(productId: string): Promise<AmbGame[]> {
  const data = await call<{ games?: unknown } | unknown[]>("GET", `/seamless/games?productId=${encodeURIComponent(productId)}`);
  const list = Array.isArray(data) ? data : Array.isArray((data as { games?: unknown })?.games) ? ((data as { games: unknown[] }).games ?? []) : [];
  return list.filter((g): g is AmbGame => !!g && typeof (g as AmbGame).code === "string" && (g as AmbGame).code.length > 0 && (g as AmbGame).code.length <= 120);
}

/**
 * A game URL for a member (the aggregator makes the player on their first login). `limit` is a live
 * casino's limit group (ambBetLimits) and `betLimit` a sports product's custom limit rows; without them
 * the provider's own limits apply.
 */
export async function ambLogin(input: {
  username: string;
  productId: string;
  gameCode: string;
  isMobileLogin: boolean;
  sessionToken: string;
  language: string;
  callbackUrl?: string;
  limit?: number;
  betLimit?: Record<string, number | null>[];
}): Promise<string> {
  const data = await call<{ url?: unknown }>("POST", "/seamless/logIn", { ...input, currency: env().currency, betLimit: input.betLimit ?? [] });
  const url = typeof data?.url === "string" ? data.url : "";
  if (!/^https:\/\//.test(url)) throw new AmbError("AMB login returned no game URL");
  return url;
}

/** One of a live casino's limit groups: what to send as logIn's `limit`, and its smallest and largest bet. */
export interface AmbBetLimit {
  limit: number;
  min: number | null;
  max: number | null;
}

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * A live casino's limit groups, lowest first (live casinos only). The guide shows
 * data[].BetLimit[] = { limit, Min, Max } per product; the OpenAPI file data.limits[] = { id, minBet,
 * maxBet }: both are read.
 */
export async function ambBetLimits(productId: string): Promise<AmbBetLimit[]> {
  const data = await call<unknown>("GET", `/seamless/betLimitsV2?productId=${encodeURIComponent(productId)}`);
  const rows: unknown[] = Array.isArray(data)
    ? data.flatMap((entry) => {
        const e = record(entry);
        if (!e || (e.productId !== undefined && e.productId !== productId)) return [];
        return Array.isArray(e.BetLimit) ? e.BetLimit : "limit" in e ? [e] : [];
      })
    : Array.isArray(record(data)?.limits)
      ? (record(data)!.limits as unknown[])
      : [];
  const groups = new Map<number, AmbBetLimit>();
  for (const row of rows) {
    const r = record(row);
    const limit = r?.limit ?? r?.id;
    if (!r || typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 9999 || groups.has(limit)) continue;
    groups.set(limit, { limit, min: amount(r.Min ?? r.min ?? r.minBet), max: amount(r.Max ?? r.max ?? r.maxBet) });
  }
  return [...groups.values()].sort((a, b) => a.limit - b.limit);
}

/**
 * A link to the provider's own replay of one bet (what the member saw), for staff checking a member's play.
 * Not every product has one (SIMPLEPLAY, AGGAME, EVOPLAY, ALLBET and GOLDY have none); PG Soft also needs the
 * round as `parentBetId` and the game. Only a web link is taken: staff open it.
 */
export async function ambReplay(input: { productId: string; username: string; betId: string; parentBetId?: string; gameCode?: string }): Promise<string> {
  const query = new URLSearchParams({ productId: input.productId, username: input.username, betId: input.betId });
  if (input.parentBetId) query.set("parentBetId", input.parentBetId);
  if (input.gameCode) query.set("gameCode", input.gameCode);
  const data = await call<{ url?: unknown }>("GET", `/seamless/betTransactionReplay?${query}`);
  const url = typeof data?.url === "string" ? data.url.trim() : "";
  let web = false;
  try {
    web = /^https?:$/.test(new URL(url).protocol);
  } catch {
    web = false;
  }
  if (!web) throw new AmbError("AMB replay returned no replay link");
  return url;
}

/** Keys AMB may give the agent's credit under, most likely first. */
const CREDIT_KEYS = ["credit", "agentcredit", "balance", "availablecredit", "creditbalance", "remaincredit", "remaining", "amount"];
const CURRENCY_KEYS = ["currency", "currencycode"];

/**
 * The agent's credit in an answer of /seamless/getAgentCredit, whatever its shape: a number, a number in text, or
 * an object holding one under a credit-like name (one level down too). Null when there is none.
 */
export function creditOf(data: unknown): number | null {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
  const direct = num(data);
  if (direct !== null) return direct;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const entries = Object.entries(data as Record<string, unknown>);
  for (const key of CREDIT_KEYS) {
    const hit = entries.find(([k]) => k.toLowerCase() === key);
    const n = hit ? num(hit[1]) : null;
    if (n !== null) return n;
  }
  for (const [, v] of entries) if (v && typeof v === "object" && !Array.isArray(v)) {
    const inner = creditOf(v);
    if (inner !== null) return inner;
  }
  return null;
}

const currencyOf = (data: unknown): string | null => {
  if (!data || typeof data !== "object") return null;
  const hit = Object.entries(data as Record<string, unknown>).find(([k, v]) => CURRENCY_KEYS.includes(k.toLowerCase()) && typeof v === "string");
  return hit ? String(hit[1]).slice(0, 8).toUpperCase() : null;
};

/**
 * What the agent has left at AMB to play with (its credit, in the agent's currency: the site's credits one to one).
 * AMB answers this only to addresses on the agent's IP list.
 */
export async function ambAgentCredit(): Promise<{ credit: number; currency: string | null }> {
  const data = await call<unknown>("GET", "/seamless/getAgentCredit");
  const credit = creditOf(data);
  if (credit === null) {
    const keys = data && typeof data === "object" ? Object.keys(data as object).slice(0, 8).join(",") : typeof data;
    throw new AmbError(`AMB /seamless/getAgentCredit: no credit in the answer (${keys})`);
  }
  return { credit, currency: currencyOf(data) };
}
