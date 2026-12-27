/**
 * Plain rules about payment gateways, safe to import anywhere (no server-only code): which providers
 * exist, how to tell their sandbox keys, and the tester list staff type for a sandbox gateway.
 *
 * Shared verbatim between the back office and the member site (src/server/payments/): change both together.
 */

import { unitsOfCents } from "@/lib/credits";

/** abateleg: ABA KHQR payments matched from the banks' Telegram notifications (ZeroGatePay, Thai banks only, left). */
export const PROVIDER_IDS = ["abateleg"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const isProviderId = (v: unknown): v is ProviderId => (PROVIDER_IDS as readonly unknown[]).includes(v);

/** Providers that sign their callbacks with a webhook secret apart from the API keys: staff type it in too. */
export const NEEDS_WEBHOOK_SECRET: ReadonlySet<ProviderId> = new Set<ProviderId>(["abateleg"]);

/** Providers that mark sandbox API keys with a prefix (abateleg has none: a test install has its own address). */
const SANDBOX_KEY_PREFIX: Partial<Record<ProviderId, string>> = {};

/** The provider has sandbox keys at all (staff may add a gateway of it in sandbox mode). */
export const hasSandbox = (provider: ProviderId) => !!SANDBOX_KEY_PREFIX[provider];

export const isSandboxKey = (provider: ProviderId, apiKey: string) => {
  const prefix = SANDBOX_KEY_PREFIX[provider];
  return !!prefix && apiKey.startsWith(prefix);
};

const MAX_TESTERS = 20;

/**
 * Phone numbers allowed to use a sandbox gateway, from what staff typed (commas, spaces or lines
 * between them; dashes and spaces inside a number are fine). Null when an entry is not a phone number.
 */
export function parseTesters(text: string): string[] | null {
  const raw = text.split(/[,;\n]+/).flatMap((chunk) => {
    const compact = chunk.replace(/-/g, "").trim();
    if (!compact) return [];
    const pieces = compact.split(/\s+/);
    // "0812345678 0898765432" is two numbers; "091 111 2222" is one, written in groups.
    return pieces.every((p) => /^\d{9,10}$/.test(p)) ? pieces : [pieces.join("")];
  });
  const out: string[] = [];
  for (const phone of raw) {
    if (!/^\d{9,10}$/.test(phone)) return null;
    if (!out.includes(phone)) out.push(phone);
  }
  return out.length > MAX_TESTERS ? null : out;
}

/**
 * What a member pays (or paid) through a gateway, in satang: what arrived, once the bank says; else what the QR
 * asks (a gateway that makes each request's amount unique asks a few cents less than the member typed); else the
 * amount asked. -1 when the gateway said none.
 */
export const paidAmount = (p: { amount: number; payAmount?: number | null; received?: number | null }) => p.received ?? p.payAmount ?? p.amount;

/**
 * Whether the gateway's amount may stand for the deposit's: a gateway moves an amount by a few cents to make it
 * unique, never by more than 5 cents or 5% of it. Anything else is for staff to look at.
 */
export function closeEnough(asked: number, paid: number): boolean {
  if (!Number.isInteger(asked) || !Number.isInteger(paid) || asked <= 0 || paid <= 0) return false;
  return Math.abs(asked - paid) <= Math.max(unitsOfCents(5), Math.floor(asked * 0.05));
}

/** The most a bank transfer's matching tail adds to what the member asked (whole cents, so a bank can carry it). */
export const BANK_TAIL_MAX = unitsOfCents(99);

/**
 * The most a gateway's QR asks under what the member typed to keep open amounts unique: a few cents (1 or 2 seen).
 * Tighter than closeEnough, which is how far a payment may be from its QR and still be credited.
 */
export const QR_SHAVE_MAX = unitsOfCents(5);

/**
 * What the member asked to deposit, where the site moved the amount to keep it unique: a QR a few cents under what
 * they typed (up to QR_SHAVE_MAX), a bank transfer a tail of whole cents over it (up to BANK_TAIL_MAX); else the
 * deposit itself (what arrived: $95.01 for a $100 QR is $95.01). A promotion is judged and paid on it, so those cents never cost the member its minimum or part of its bonus.
 */
export function askedAmount(amount: number, typed: number | null | undefined): number {
  const asked = Number(typed ?? 0);
  if (!Number.isSafeInteger(asked) || asked <= 0 || asked === amount) return amount;
  if (asked > amount) return asked - amount <= QR_SHAVE_MAX ? asked : amount;
  return amount - asked <= BANK_TAIL_MAX ? asked : amount;
}
