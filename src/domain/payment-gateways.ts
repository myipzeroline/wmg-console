import { isProviderId, isSandboxKey, NEEDS_WEBHOOK_SECRET, parseTesters } from "@/server/payments/rules";

/** What staff type into the payment-gateway form. Amounts in whole baht (0 = the provider's own range). */
export type GatewayInput = {
  provider: string;
  name: string;
  mode: string;
  /** blank on an existing gateway keeps the stored key */
  apiKey: string;
  /** blank on an existing gateway keeps the stored secret */
  apiSecret: string;
  /** providers that sign callbacks with their own secret (NEEDS_WEBHOOK_SECRET); blank keeps the stored one */
  webhookSecret?: string;
  /** blank: a new gateway gets a random one, an existing one keeps its own */
  token: string;
  /** sandbox only: phone numbers allowed to use it */
  testers: string;
  /** providers with several accounts (abateleg: ABA, Woori): each account, shown or not, and the site bank account it pays into */
  channels?: unknown;
  minBaht: number;
  maxBaht: number;
  active: boolean;
  sort: number;
};

export type GatewayError = "provider" | "name" | "mode" | "key" | "keyMode" | "secret" | "webhookSecret" | "token" | "testers" | "limits";

/** Random part of the callback addresses, when staff paste the one already registered with the gateway. */
export const CALLBACK_TOKEN_RULE = /^[A-Za-z0-9_-]{20,64}$/;

const credential = (v: string) => v.length >= 16 && v.length <= 300 && !/\s/.test(v);
/** A limit in dollars: 0 (none) or a positive amount in whole cents ("0.10"), at most ten million. */
const baht = (n: number) => Number.isFinite(n) && n >= 0 && n <= 10_000_000 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** The first thing wrong with the form, or null. `existing` says which secrets are already stored. */
export function gatewayInputProblem(input: GatewayInput, existing: { hasKey: boolean; hasSecret: boolean; hasWebhookSecret?: boolean } | null): GatewayError | null {
  if (!isProviderId(input.provider)) return "provider";
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) return "name";
  if (input.mode !== "sandbox" && input.mode !== "live") return "mode";

  const key = input.apiKey.trim();
  if (key) {
    if (!credential(key)) return "key";
    // A sandbox key on a live gateway (or the reverse) would take fake payments as real, or real ones nowhere.
    if (isSandboxKey(input.provider, key) !== (input.mode === "sandbox")) return "keyMode";
  } else if (!existing?.hasKey) return "key";

  const secret = input.apiSecret.trim();
  if (secret) {
    if (!credential(secret)) return "secret";
  } else if (!existing?.hasSecret) return "secret";

  if (NEEDS_WEBHOOK_SECRET.has(input.provider)) {
    const hook = (input.webhookSecret ?? "").trim();
    if (hook) {
      if (!credential(hook)) return "webhookSecret";
    } else if (!existing?.hasWebhookSecret) return "webhookSecret";
  }

  const token = input.token.trim();
  if (token && !CALLBACK_TOKEN_RULE.test(token)) return "token";

  // Sandbox payments are not real money: only listed testers may use a sandbox gateway, and live ones have no list.
  const testers = parseTesters(input.testers);
  if (testers === null || (input.mode === "live" ? testers.length > 0 : testers.length === 0)) return "testers";

  if (!baht(input.minBaht) || !baht(input.maxBaht)) return "limits";
  if (input.maxBaht > 0 && input.minBaht > input.maxBaht) return "limits";
  return null;
}
