import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SITE_CURRENCY, centsOfUnits, isWholeCents, unitsOfCents } from "@/lib/credits";
import type { Callback, CheckResult, CreateOutcome, GatewayCreds, Payin, PayinState, Provider, ChannelAccount } from "./providers";

/**
 * abateleg, the ABA KHQR payments service (~/Documents/abateleg, https://abax.chokprathan.com): it reads ABA and
 * Woori Bank notifications from each receiving account's Telegram group and matches them to its own payment
 * requests, so a member pays a KHQR locked to an amount and is credited without a slip. Its Merchant API is signed
 * `v1=` + HMAC-SHA256(secret, "v1:{ts}:{nonce}:{METHOD}:{path with query}:{sha256 hex of the body}"); its webhooks
 * `sha256=` + HMAC-SHA256(webhook secret, "{ts}.{raw body}"). It pays nothing out: withdrawals stay with staff.
 *
 * ABATELEG_API_URL overrides the address (a test install). Shared verbatim between the back office and the
 * member site (src/server/payments/): change both together.
 */

const API = (process.env.ABATELEG_API_URL?.trim() || "https://abax.chokprathan.com").replace(/\/+$/, "");
const TIMEOUT_MS = 15_000;
/** webhooks signed further than this from now are refused (abateleg signs every retry afresh) */
const WEBHOOK_SKEW_S = 300;
/** how long a payment request's QR can be paid */
const TTL_SEC = 900;
/** the receiving accounts are asked for again after this */
const ACCOUNTS_TTL_MS = 60_000;

const sha256hex = (text: string) => createHash("sha256").update(text).digest("hex");

/** The request signature (README "Merchant API"): the body exactly as sent, "" for none. */
export function abaSign(secret: string, ts: number, nonce: string, method: string, pathWithQuery: string, body: string): string {
  return `v1=${createHmac("sha256", secret).update(`v1:${ts}:${nonce}:${method.toUpperCase()}:${pathWithQuery}:${sha256hex(body)}`).digest("hex")}`;
}

/** A webhook is genuine when it was signed with our webhook secret over its raw body in the last 5 minutes. */
export function abaVerifyWebhook(secret: string, h: { timestamp: string | null; signature: string | null }, raw: string, nowMs = Date.now()): boolean {
  const ts = h.timestamp?.trim() ?? "";
  if (!/^\d{1,12}$/.test(ts) || Math.abs(nowMs / 1000 - Number(ts)) > WEBHOOK_SKEW_S) return false;
  const got = /^sha256=([0-9a-f]{64})$/.exec(h.signature?.trim().toLowerCase() ?? "")?.[1];
  if (!got) return false;
  const want = createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
  return timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(want, "hex"));
}

/** abateleg's payment statuses: pending → paid · expired · cancelled (also an unlinked one: back to unpaid). */
export function payinStateOf(status: string): PayinState {
  switch (status) {
    case "paid":
      return "paid";
    case "expired":
      return "expired";
    case "cancelled":
      return "cancelled";
    default:
      return "open";
  }
}

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** "12.50" → 1250 cents; null for anything else. */
function centsOf(v: unknown): number | null {
  const text = typeof v === "number" ? v.toFixed(2) : typeof v === "string" ? v.trim() : "";
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, part = ""] = text.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

export function toPayin(raw: unknown): Payin | null {
  const r = record(raw);
  if (!r || typeof r.id !== "string" || !r.id || typeof r.status !== "string") return null;
  // What the member asked to deposit; the QR asks for pay_amount, a few cents less so no two open requests match,
  // and what the bank says arrived is the paid payment's transaction amount.
  const cents = centsOf(r.amount);
  const pay = centsOf(r.pay_amount);
  const got = centsOf(record(r.transaction)?.amount);
  const expires = typeof r.expires_at === "string" ? Date.parse(r.expires_at) : NaN;
  return {
    txnId: r.id,
    ref: typeof r.order_ref === "string" ? r.order_ref : "",
    status: r.status,
    state: payinStateOf(r.status),
    amount: cents === null ? -1 : unitsOfCents(cents),
    payAmount: pay === null ? null : unitsOfCents(pay),
    received: got === null ? null : unitsOfCents(got),
    currency: typeof r.currency === "string" ? r.currency : "",
    payUrl: typeof r.pay_url === "string" && r.pay_url.startsWith("https://") ? r.pay_url : null,
    expiresAt: Number.isFinite(expires) ? expires : null,
    sandbox: false,
    account: (typeof r.account_id === "number" || typeof r.account_id === "string") && String(r.account_id) ? { id: String(r.account_id), bank: String(r.bank ?? "ABA").toUpperCase() } : null,
  };
}

type Reply = { ok: true; data: unknown; http: number } | { ok: false; http: number; code: string; message: string; transient: boolean };

async function call(
  c: GatewayCreds,
  method: "GET" | "POST",
  path: string,
  opts: { body?: Record<string, unknown>; query?: Record<string, string>; idempotencyKey?: string } = {},
): Promise<Reply> {
  const pathWithQuery = `${path}${opts.query ? `?${new URLSearchParams(opts.query)}` : ""}`;
  const body = opts.body ? JSON.stringify(opts.body) : "";
  const ts = Math.floor(Date.now() / 1000);
  const nonce = randomBytes(16).toString("hex");
  const headers: Record<string, string> = {
    "X-Api-Key": c.apiKey,
    "X-Timestamp": String(ts),
    "X-Nonce": nonce,
    "X-Signature": abaSign(c.secret, ts, nonce, method, pathWithQuery, body),
    Accept: "application/json",
  };
  if (opts.body) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`${API}${pathWithQuery}`, { method, headers, body: opts.body ? body : undefined, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, http: 0, code: timedOut ? "timeout" : "network", message: error instanceof Error ? error.message.slice(0, 200) : "network error", transient: true };
  }
  const env = record(await res.json().catch(() => null));
  if (res.ok && env?.ok === true) return { ok: true, data: env.data ?? env, http: res.status };
  return {
    ok: false,
    http: res.status,
    code: typeof env?.error === "string" && env.error ? env.error : `http_${res.status}`,
    message: typeof env?.message === "string" ? env.message.slice(0, 200) : res.statusText,
    transient: res.status === 429 || res.status >= 500,
  };
}

/** The shop's accounts (ABA or Woori) as GET /v1/accounts lists them. */
async function listAccounts(c: GatewayCreds): Promise<{ ok: true; accounts: ChannelAccount[] } | { ok: false; code: string; message: string }> {
  const res = await call(c, "GET", "/v1/accounts");
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  const accounts = (Array.isArray(res.data) ? res.data : [])
    .map(record)
    .filter((a): a is Record<string, unknown> => !!a && Number.isInteger(a.id))
    .map((a) => ({
      id: String(a.id),
      bank: String(a.bank ?? "ABA").toUpperCase().slice(0, 20),
      label: typeof a.label === "string" ? a.label.slice(0, 100) : "",
      name: typeof a.name === "string" ? a.name.slice(0, 100) : "",
      ready: a.ready === true,
    }))
    .sort((a, b) => Number(a.id) - Number(b.id));
  return { ok: true, accounts };
}

/** The shop's accounts that can take money now (ABA or Woori), kept a minute per key. */
const accountCache = new Map<string, { at: number; ids: number[] }>();
async function readyAccounts(c: GatewayCreds): Promise<{ ok: true; ids: number[] } | { ok: false; code: string; message: string }> {
  const kept = accountCache.get(c.apiKey);
  if (kept && Date.now() - kept.at < ACCOUNTS_TTL_MS) return { ok: true, ids: kept.ids };
  const list = await listAccounts(c);
  if (!list.ok) return list;
  const ids = list.accounts.filter((a) => a.ready).map((a) => Number(a.id));
  accountCache.set(c.apiKey, { at: Date.now(), ids });
  return { ok: true, ids };
}

/** With several accounts ready, payments are spread over them by their reference (the same one always picks the same). */
const pick = (ids: number[], ref: string) => ids[createHash("sha256").update(ref).digest().readUInt32BE(0) % ids.length];

/** Refusals that create nothing: the member may try again later or with another amount. */
const FINAL = new Set([
  "invalid_request",
  "account_required",
  "account_not_found",
  "account_not_ready",
  "no_active_account",
  "merchant_suspended",
  "ip_not_allowed",
  "invalid_key",
  "bad_signature",
  "missing_signature",
  "stale_timestamp",
  "rate_limited",
  "too_many_pending",
  "no_free_amount",
]);

/** Shown to staff and members as zerogatepayKH, the name and logo it carries for this site. */
export const abateleg: Provider = {
  label: "zerogatepayKH",
  logo: "zerogatepay.webp",
  wordmark: "zerogatepay-wordmark.webp",
  wordmarkOnDark: "zerogatepay-wordmark-on-dark.webp",
  webhookSecret: true,

  // No sandbox keys: a test install has its own address (ABATELEG_API_URL).
  isSandboxKey: () => false,

  amountOk: (amount) => isWholeCents(amount) && amount > 0,

  // What KHQR itself takes (any whole cent); the site's own deposit range, from the settings page, narrows it.
  limits: { min: unitsOfCents(1), max: unitsOfCents(1_000_000) },

  // A KHQR pays from any bank on Bakong: every member's bank can use it.
  platformOf: (bankCode) => (bankCode ? "KHQR" : null),

  async createPayin(c, r): Promise<CreateOutcome> {
    if (!isWholeCents(r.amount) || r.amount <= 0) return { ok: false, reason: "rejected", code: "invalid_request", message: "the amount is not whole cents" };
    const accounts = await readyAccounts(c);
    if (!accounts.ok) return { ok: false, reason: "rejected", code: accounts.code, message: accounts.message };
    // The bank the member chose: only its accounts staff show on the site.
    const allowed = r.accountIds?.length ? new Set(r.accountIds) : null;
    const ids = allowed ? accounts.ids.filter((id) => allowed.has(String(id))) : accounts.ids;
    if (ids.length === 0) return { ok: false, reason: "rejected", code: "no_active_account", message: "no account of that bank is ready to take money" };
    const body: Record<string, unknown> = {
      order_ref: r.ref,
      amount: (centsOfUnits(r.amount) / 100).toFixed(2),
      currency: SITE_CURRENCY,
      account_id: pick(ids, r.ref),
      ttl_sec: TTL_SEC,
      customer_ref: r.customerKey,
    };
    if (r.returnUrl) body.return_url = r.returnUrl;
    const res = await call(c, "POST", "/v1/payments", { body, idempotencyKey: r.ref });
    if (res.ok) {
      const payin = toPayin(res.data);
      return payin ? { ok: true, payin } : { ok: false, reason: "unknown", code: "bad_reply", message: "unreadable answer" };
    }
    // Anything else (no answer, already paid, in progress, a reference in use) may have created it: look it up first.
    return { ok: false, reason: FINAL.has(res.code) ? "rejected" : "unknown", code: res.code, message: res.message };
  },

  channels: listAccounts,

  async getPayin(c, by) {
    const res = by.txnId
      ? await call(c, "GET", `/v1/payments/${encodeURIComponent(by.txnId)}`)
      : await call(c, "GET", "/v1/payments", { query: { order_ref: by.ref } });
    if (res.ok) {
      const payin = toPayin(res.data);
      return payin ? { ok: true, payin } : { ok: false, code: "bad_reply", message: "unreadable answer" };
    }
    if (res.http === 404) return { ok: true, payin: null };
    return { ok: false, code: res.code, message: res.message };
  },

  async cancelPayin(c, txnId) {
    const res = await call(c, "POST", `/v1/payments/${encodeURIComponent(txnId)}/cancel`);
    if (res.ok) return { ok: true };
    return { ok: false, final: res.http === 404 || res.code === "already_paid", code: res.code, message: res.message };
  },

  verifyCallback: (c, _path, headers, _body, raw, now) =>
    !!c.webhookSecret && abaVerifyWebhook(c.webhookSecret, { timestamp: headers.get("x-webhook-timestamp"), signature: headers.get("x-webhook-signature") }, raw, now),

  readCallback(body): Callback | null {
    const event = record(body);
    const data = record(event?.data);
    if (!event || !data || typeof data.id !== "string" || typeof data.status !== "string") return null;
    if (event.type !== "payment.paid" && event.type !== "payment.unlinked") return null;
    return { txnId: data.id, status: data.status, ref: typeof data.order_ref === "string" ? data.order_ref.slice(0, 80) : null, kind: "payin", sandbox: false };
  },

  async check(c): Promise<CheckResult> {
    const me = await call(c, "GET", "/v1/ping");
    if (!me.ok) return { ok: false, code: me.code, message: me.message };
    const merchant = record(record(me.data)?.merchant);
    const name = typeof merchant?.name === "string" ? merchant.name : "";
    const code = typeof merchant?.code === "string" ? merchant.code : "";
    const list = await call(c, "GET", "/v1/accounts");
    const ready = list.ok && Array.isArray(list.data) ? list.data.map(record).filter((a) => a?.ready === true) : [];
    accountCache.delete(c.apiKey);
    const banks = [...new Set(ready.map((a) => String(a?.bank ?? "").toUpperCase()).filter(Boolean))].join(", ");
    const shop = name && code && name !== code ? `${name} (${code})` : name || code;
    return { ok: true, org: `${shop}${ready.length ? ` · ${ready.length} account(s) ready${banks ? `: ${banks}` : ""}` : " · no account ready"}`, min: null, max: null };
  },

  payoutAmountOk: () => false,
  payoutLimits: { min: 0, max: 0 },

  async createPayout() {
    return { ok: false, reason: "rejected", code: "not_supported", message: "abateleg pays nothing out: staff pay withdrawals" };
  },

  async getPayout() {
    return { ok: true, payout: null };
  },
};
