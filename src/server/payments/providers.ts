import "server-only";
import { abateleg } from "./abateleg";
import { isProviderId, type ProviderId } from "./rules";

export { isProviderId, isSandboxKey, parseTesters, PROVIDER_IDS, type ProviderId } from "./rules";

/**
 * Payment gateways the site can take deposits through. Each provider turns its own API into the
 * shapes below, so the rest of the site never sees a provider's field names or status words.
 * To add a gateway: write its module beside this file, list its id in rules.ts and the module in PROVIDERS.
 *
 * Shared verbatim between the back office and the member site (src/server/payments/): change both together.
 */

/** `webhookSecret`: the separate secret some providers sign their callbacks with (abateleg). */
export type GatewayCreds = { apiKey: string; secret: string; webhookSecret?: string };

/** What a payin means for its deposit. "reversed": the money was paid back to the payer (or is on its way). */
export type PayinState = "open" | "paid" | "failed" | "expired" | "cancelled" | "reversed";

export type Payin = {
  txnId: string;
  /** our reference (deposits.gateway_ref) */
  ref: string;
  /** the gateway's own status word, kept for staff */
  status: string;
  state: PayinState;
  /** what the member asked to deposit, in satang; -1 when the gateway did not say */
  amount: number;
  /**
   * what the QR asks the member to pay, when the gateway asks a few cents less than `amount` so no two open requests
   * match (abateleg's pay_amount); null when it asks `amount` itself
   */
  payAmount?: number | null;
  /** what actually arrived, once paid (abateleg: its bank transaction's amount); null before, or when it did not say */
  received?: number | null;
  currency: string;
  /** https only, else null */
  payUrl: string | null;
  /** epoch ms */
  expiresAt: number | null;
  sandbox: boolean;
  /** the account of the gateway's that takes this payment, for gateways with several (abateleg: ABA, Woori) */
  account?: { id: string; bank: string } | null;
};

/** One of a gateway's own accounts members may pay into (abateleg: an ABA or Woori account with its KHQR). */
export type ChannelAccount = { id: string; bank: string; label: string; name: string; ready: boolean };

export type PayinRequest = {
  ref: string;
  /** satang */
  amount: number;
  /** the member's own bank account: the money must come from it */
  payer: { bankCode: string; account: string; name: string };
  customerKey: string;
  /** where the pay page sends the member afterwards (https only) */
  returnUrl: string | null;
  /** only these of the gateway's accounts may take it (the bank the member chose); empty or none: any ready one */
  accountIds?: string[];
};

/**
 * "active": the payer already has an open payin (it may be one of ours): carry on with that one.
 * "rejected": refused for good; nothing was created. "unknown": no clear answer (network, timeout,
 * 5xx, duplicate reference): the payin may exist, so look it up by reference before sending again.
 */
export type CreateOutcome =
  | { ok: true; payin: Payin }
  | { ok: false; reason: "active"; payin: Payin }
  | { ok: false; reason: "rejected" | "unknown"; code: string; message: string };

/** What a payout means for its withdrawal. "partial": part delivered (the rest is back with us); "late": expired, may still turn paid. */
export type PayoutState = "open" | "paid" | "partial" | "failed" | "reversed" | "late";

export type Payout = {
  txnId: string;
  /** our reference (withdrawals.payout_ref) */
  ref: string;
  status: string;
  state: PayoutState;
  /** asked for, satang; -1 when the gateway did not say */
  amount: number;
  /** delivered so far, satang (null until known) */
  paid: number | null;
  fee: number | null;
  currency: string;
  sandbox: boolean;
};

export type PayoutRequest = {
  ref: string;
  /** satang */
  amount: number;
  /** the member's own bank account, as recorded on the withdrawal */
  payee: { bankCode: string; account: string; name: string };
  customerKey: string;
};

/** "rejected": refused for good, nothing will be paid. "unknown": the payout may exist: look it up by reference first. */
export type PayoutOutcome = { ok: true; payout: Payout } | { ok: false; reason: "rejected" | "unknown"; code: string; message: string };

export type Callback = { txnId: string; status: string; ref: string | null; kind: string | null; sandbox: boolean };

export type CheckResult = { ok: true; org: string; min: number | null; max: number | null } | { ok: false; code: string; message: string };

export interface Provider {
  label: string;
  /** built-in logo file (member site public/gateways/, back office public/static/gateways/), used until staff upload one */
  logo: string;
  /** the name drawn as a picture, wide, for where there is room (same folders); dark ink, to sit on white */
  wordmark?: string;
  /** the same in light ink, to sit on a dark ground (the member site) */
  wordmarkOnDark?: string;
  /** it signs callbacks with a webhook secret of its own, which staff type in beside the API keys */
  webhookSecret?: boolean;
  isSandboxKey(apiKey: string): boolean;
  /** amounts (satang) the gateway accepts at all */
  amountOk(amount: number): boolean;
  /** the deposit range (satang) members get when staff set none on the gateway */
  limits: { min: number; max: number };
  /** the gateway's code for one of the site's bank codes, or null when it cannot take that bank */
  platformOf(bankCode: string): string | null;
  createPayin(c: GatewayCreds, r: PayinRequest): Promise<CreateOutcome>;
  getPayin(c: GatewayCreds, by: { txnId: string | null; ref: string }): Promise<{ ok: true; payin: Payin | null } | { ok: false; code: string; message: string }>;
  cancelPayin(c: GatewayCreds, txnId: string): Promise<{ ok: true } | { ok: false; final: boolean; code: string; message: string }>;
  /** `path` is the path of our callback address (no host, no query); `raw` the body exactly as it came */
  verifyCallback(c: GatewayCreds, path: string, headers: Headers, body: unknown, raw: string, now?: number): boolean;
  readCallback(body: unknown, headers: Headers): Callback | null;
  /** keys work; organization name and the deposit range in satang */
  check(c: GatewayCreds): Promise<CheckResult>;
  /** the gateway's accounts members can pay into, for gateways with several (staff choose which to show) */
  channels?(c: GatewayCreds): Promise<{ ok: true; accounts: ChannelAccount[] } | { ok: false; code: string; message: string }>;
  /** amounts (satang) the gateway pays out at all */
  payoutAmountOk(amount: number): boolean;
  /** the withdrawal range (satang) the gateway pays out */
  payoutLimits: { min: number; max: number };
  createPayout(c: GatewayCreds, r: PayoutRequest): Promise<PayoutOutcome>;
  getPayout(c: GatewayCreds, by: { txnId: string | null; ref: string }): Promise<{ ok: true; payout: Payout | null } | { ok: false; code: string; message: string }>;
}

const PROVIDERS: Record<ProviderId, Provider> = { abateleg };

export const providerOf = (id: string): Provider | null => (isProviderId(id) ? PROVIDERS[id] : null);
