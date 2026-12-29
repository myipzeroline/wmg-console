/**
 * Deposit channels of a gateway with several accounts of its own (abateleg: the shop's ABA and Woori accounts,
 * each with its KHQR), as staff set them on the payments page (payment_gateways.channels): which members see,
 * and the site bank account each pays into, so that account's balance follows the money when a deposit is
 * credited. Members pick a bank; the payment goes to one of its accounts staff show. Pure.
 * Shared verbatim between the back office and the member site (src/server/payments/): change both together.
 */

export interface GatewayChannel {
  /** the gateway's own id for the account */
  accountId: string;
  /** "ABA", "WOORI" */
  bank: string;
  label: string;
  name: string;
  /** the gateway says it can take money now (as last read) */
  ready: boolean;
  /** members see it */
  show: boolean;
  /** the site bank account (bank_accounts.id) the money lands in, if staff linked one */
  bankAccountId: number | null;
}

/** One account as the gateway lists it (payments/providers.ts ChannelAccount). */
export type ListedAccount = { id: string; bank: string; label: string; name: string; ready: boolean };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** What is stored, kept only where it is whole. */
export function readChannels(raw: string | null | undefined): GatewayChannel[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: GatewayChannel[] = [];
  for (const x of parsed) {
    const c = (x ?? {}) as Record<string, unknown>;
    if (typeof c.accountId !== "string" || !c.accountId || typeof c.bank !== "string" || !c.bank) continue;
    const linked = Number.isInteger(c.bankAccountId) && Number(c.bankAccountId) > 0 ? Number(c.bankAccountId) : null;
    out.push({ accountId: c.accountId, bank: c.bank, label: str(c.label, 100), name: str(c.name, 100), ready: c.ready === true, show: c.show !== false, bankAccountId: linked });
  }
  return out;
}

/** The gateway's list read again: staff's choices stay for the accounts still there; new ones show, unlinked. */
export function mergeChannels(stored: GatewayChannel[], listed: ListedAccount[]): GatewayChannel[] {
  const had = new Map(stored.map((c) => [c.accountId, c]));
  return listed.map((a) => {
    const before = had.get(a.id);
    return { accountId: a.id, bank: a.bank, label: a.label, name: a.name, ready: a.ready, show: before?.show ?? true, bankAccountId: before?.bankAccountId ?? null };
  });
}

/** Staff's choices for the accounts listed; a site bank account must be one of `siteAccounts`. */
export function applyChannelChoices(
  stored: GatewayChannel[],
  choices: unknown,
  siteAccounts: readonly number[],
): { ok: true; value: GatewayChannel[] } | { ok: false } {
  if (!Array.isArray(choices)) return { ok: false };
  const next = stored.map((c) => ({ ...c }));
  for (const x of choices) {
    const c = (x ?? {}) as Record<string, unknown>;
    const at = next.findIndex((s) => s.accountId === c.accountId);
    if (at < 0 || typeof c.show !== "boolean") return { ok: false };
    const linked = c.bankAccountId === null || c.bankAccountId === undefined ? null : Number(c.bankAccountId);
    if (linked !== null && !siteAccounts.includes(linked)) return { ok: false };
    next[at] = { ...next[at], show: c.show, bankAccountId: linked };
  }
  return { ok: true, value: next };
}

/** A bank members can pick, with its accounts that may take the payment. */
export type MemberChannel = { bank: string; accountIds: string[] };

/**
 * The banks members can pick, in the order staff see them, each with its accounts shown and ready. An account linked
 * to a site bank account is offered only while that account is in use (`siteAccountsOn`): staff switching it off, or
 * removing it, on the bank accounts page hides it from members, as that page says; one not linked goes by its flags.
 */
export function memberChannels(channels: GatewayChannel[], siteAccountsOn: readonly number[]): MemberChannel[] {
  const out: MemberChannel[] = [];
  for (const c of channels) {
    if (!c.show || !c.ready || (c.bankAccountId !== null && !siteAccountsOn.includes(c.bankAccountId))) continue;
    const at = out.find((x) => x.bank === c.bank);
    if (at) at.accountIds.push(c.accountId);
    else out.push({ bank: c.bank, accountIds: [c.accountId] });
  }
  return out;
}

/** The site bank account the payment's account pays into, or null. */
export const siteAccountOf = (channels: GatewayChannel[], accountId: string | null | undefined): number | null =>
  (accountId ? channels.find((c) => c.accountId === accountId)?.bankAccountId : null) ?? null;

/** The site's bank code for a gateway's bank ("ABA" → "aba", "WOORI" → "woori"). */
export const siteBankCode = (bank: string) => bank.toLowerCase();
