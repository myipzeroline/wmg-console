"use client";

import { CircleAlert, Download } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { BankLogo } from "@/components/admin/bank-logo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { bankName } from "@/i18n/labels";
import { previewGatewayChannelsAction } from "@/server/actions/admin";
import { siteBankCode, type GatewayChannel } from "@/server/payments/channels";

/** A site bank account a channel can pay into (Site bank accounts page); active: switched on there. */
export type SiteAccount = { id: number; bankCode: string; accountNo: string; accountName: string; kind: string; active: boolean };

const account = (a: SiteAccount) => `${a.accountNo.replace(/(\d{3})(?=\d)/g, "$1 ")} · ${a.accountName}`;

/** It pays into a site bank account switched off or removed, so members don't see it (payments/channels memberChannels). */
export const siteOff = (x: GatewayChannel, siteAccounts: SiteAccount[]) => x.bankAccountId !== null && !siteAccounts.find((a) => a.id === x.bankAccountId)?.active;

/**
 * In the gateway form, for a provider with several accounts of its own (abateleg: the shop's ABA and Woori
 * accounts): read them with the keys typed above (or the stored ones), then choose which members see and, for
 * each, the site bank account the money lands in. With several site accounts of a bank, the right one must be
 * picked: its balance goes up by itself when a deposit through it is credited. Saved with the gateway.
 */
export function ChannelFields({
  provider,
  gatewayId,
  apiKey,
  apiSecret,
  channels,
  onChange,
  siteAccounts,
}: {
  provider: string;
  gatewayId: number | null;
  apiKey: string;
  apiSecret: string;
  channels: GatewayChannel[];
  onChange: (next: GatewayChannel[]) => void;
  siteAccounts: SiteAccount[];
}) {
  const { t } = useI18n();
  const c = t.admin.content.payments.channels;
  const toast = useToast();
  const [pending, start] = useTransition();
  const set = (i: number, change: Partial<GatewayChannel>) => onChange(channels.map((x, at) => (at === i ? { ...x, ...change } : x)));
  const read = () =>
    start(async () => {
      const r = await previewGatewayChannelsAction({ provider, apiKey, apiSecret, gatewayId });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      // An account with exactly one site account of its bank gets it at once; several: staff choose.
      onChange(
        r.data.map((x) => {
          if (x.bankAccountId !== null) return x;
          const same = siteAccounts.filter((a) => a.bankCode === siteBankCode(x.bank));
          return same.length === 1 ? { ...x, bankAccountId: same[0].id } : x;
        }),
      );
      toast.success(r.message ?? c.read);
    });
  const unlinked = channels.filter((x) => x.show && x.bankAccountId === null).length;

  return (
    <fieldset className="flex flex-col gap-2 rounded-control border border-line p-3 sm:col-span-2">
      <legend className="px-1 text-sm font-semibold">{c.title}</legend>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-prose text-xs text-ink-3">
          {c.hint}{" "}
          <Link href="/banks" className="font-semibold text-brand hover:underline">
            {c.banksLink}
          </Link>
        </p>
        <Button variant="secondary" size="sm" loading={pending} onClick={read}>
          <Download className="size-4" aria-hidden="true" />
          {c.fetch}
        </Button>
      </div>
      {channels.length === 0 ? (
        <p className="py-2 text-sm text-ink-3">{c.empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {channels.map((x, i) => {
            const code = siteBankCode(x.bank);
            const options = siteAccounts.filter((a) => a.bankCode === code);
            return (
              <li key={x.accountId} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <BankLogo code={code} size={28} className="rounded-[8px]" />
                <span className="min-w-40 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{bankName(code, t)}</span>
                    {x.ready ? <Badge tone="success">{c.ready}</Badge> : <Badge tone="warning">{c.notReady}</Badge>}
                  </span>
                  <span className="block truncate text-xs text-ink-3">{[x.label, x.name].filter(Boolean).join(" · ") || `#${x.accountId}`}</span>
                </span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={x.show} onChange={(e) => set(i, { show: e.target.checked })} className="size-4 accent-brand" />
                  {c.show}
                </label>
                <label className="flex min-w-56 flex-1 flex-col gap-1 sm:flex-none">
                  <span className="text-xs text-ink-3">{c.paysInto}</span>
                  <select
                    value={x.bankAccountId === null ? "" : String(x.bankAccountId)}
                    onChange={(e) => set(i, { bankAccountId: e.target.value ? Number(e.target.value) : null })}
                    aria-invalid={x.show && x.bankAccountId === null ? true : undefined}
                    className="h-9 rounded-control border border-line-strong bg-surface px-2 text-sm aria-[invalid=true]:border-warning"
                  >
                    <option value="">{options.length ? c.pick : c.noSiteAccount}</option>
                    {options.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.active ? account(a) : `${account(a)} (${t.admin.content.banks.inactive})`}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {unlinked > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-warning">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {c.unlinked}
        </p>
      )}
    </fieldset>
  );
}

/** On a gateway's card: its accounts, whether members see them, and the site bank account each pays into. */
export function ChannelList({ channels, siteAccounts }: { channels: GatewayChannel[]; siteAccounts: SiteAccount[] }) {
  const { t } = useI18n();
  const c = t.admin.content.payments.channels;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-semibold text-ink-2">{c.title}</p>
      {channels.length === 0 ? (
        <p className="text-xs text-warning">{c.emptyCard}</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {channels.map((x) => {
            const code = siteBankCode(x.bank);
            const site = siteAccounts.find((a) => a.id === x.bankAccountId);
            return (
              <li key={x.accountId} className="flex flex-wrap items-center gap-2">
                <BankLogo code={code} size={20} className="rounded-[6px]" />
                <span className="font-medium">{x.label || bankName(code, t)}</span>
                {!x.ready && <Badge tone="warning">{c.notReady}</Badge>}
                {!x.show ? <Badge tone="outline">{c.hidden}</Badge> : siteOff(x, siteAccounts) && <Badge tone="outline">{c.siteOff}</Badge>}
                <span className="text-ink-3">→</span>
                {site ? <span className="tnum text-ink-2">{account(site)}</span> : <span className="text-warning">{c.notLinked}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
