"use client";

import { Copy, ImageUp, PlugZap } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import type { AnyActionResult } from "@/lib/action";
import type { GatewayView } from "@/server/data/payments";
import type { GatewayChannel } from "@/server/payments/channels";
import { ChannelFields, siteOff, type SiteAccount } from "@/components/admin/gateway-channels";
import { archiveGatewayAction, checkGatewayAction, renewGatewayTokenAction, saveGatewayAction, setGatewayLogoAction } from "@/server/actions/admin";

const box = "h-10 rounded-control border border-line-strong bg-surface px-3";

/**
 * min/max: the provider's own deposit range in dollars, used when the gateway's are 0; sandbox: it has sandbox keys
 * (abateleg has none); channels: it has several accounts members pick between (abateleg: ABA, Woori)
 */
type Providers = { id: string; label: string; min: number; max: number; webhookSecret?: boolean; sandbox?: boolean; channels?: boolean }[];

/** Same behaviour as the other back-office forms: a toast with the server's message, then `after`. */
function useRun() {
  const done = useI18n().t.admin.content.done;
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<AnyActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? done);
        after?.();
      } else toast.error(r.error);
    });
  return { pending, run };
}

const digits = (text: string) => Math.round(Number(text.replace(/\D/g, "")) || 0);
/** Dollars typed in a limit field, to the cent ("0.10" stays 0.1); anything else counts as no limit. */
const dollars = (text: string) => Math.round((Number(text.replace(/[^\d.]/g, "")) || 0) * 100) / 100;

/** Add (gateway null) or edit a payment gateway. Keys are write-only: blank keeps what is stored. */
export function GatewayForm({
  gateway,
  providers,
  siteAccounts,
  onDone,
}: {
  gateway: GatewayView | null;
  providers: Providers;
  siteAccounts: SiteAccount[];
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const p = t.admin.content.payments;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const first = providers.find((x) => x.id === gateway?.provider) ?? providers[0];
  const [channels, setChannels] = useState<GatewayChannel[]>(gateway?.channels ?? []);
  const [v, setV] = useState({
    provider: gateway?.provider ?? providers[0]?.id ?? "",
    name: gateway?.name ?? "",
    // A provider without sandbox keys (abateleg) is live only.
    mode: gateway?.mode ?? (first?.sandbox ? "sandbox" : "live") as "sandbox" | "live",
    apiKey: "",
    apiSecret: "",
    webhookSecret: "",
    token: "",
    testers: gateway?.testers ?? "",
    minBaht: gateway?.minBaht ?? 0,
    maxBaht: gateway?.maxBaht ?? 0,
    active: gateway?.active ?? false,
    sort: gateway?.sort ?? 0,
  });
  // What staff type in the limit fields, as typed ("0." on the way to "0.10"); v keeps the dollars it makes.
  const [limitText, setLimitText] = useState({ min: String(v.minBaht), max: String(v.maxBaht) });
  const label = (id: string) => providers.find((x) => x.id === id)?.label ?? id;
  const chosen = providers.find((x) => x.id === v.provider);
  const limit = (n: number) => (n > 0 ? n.toLocaleString("en-US") : p.noLimit);
  return (
    <form
      className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const live = v.mode === "live";
        const answer = await ask({
          title: p.confirmSave,
          // Live and switched on: members start paying real money through it.
          tone: live && v.active ? "danger" : "default",
          details: [
            [p.provider, label(v.provider)],
            [p.name, v.name.trim() || "-"],
            [p.mode, p.modes[v.mode]],
            [p.apiKey, v.apiKey.trim() ? `…${v.apiKey.trim().slice(-4)}` : gateway?.keyHint ? fmt(p.kept, { value: gateway.keyHint }) : "-"],
            [p.apiSecret, v.apiSecret.trim() ? p.secretNew : gateway?.hasSecret ? p.secretKept : "-"],
            ...(chosen?.webhookSecret ? ([[p.webhookSecret, v.webhookSecret.trim() ? p.secretNew : gateway?.hasWebhookSecret ? p.secretKept : "-"]] as [string, string][]) : []),
            [p.limits, `${limit(v.minBaht)} – ${limit(v.maxBaht)}`],
            ...(chosen?.channels
              ? ([
                  [
                    p.channels.title,
                    channels.length
                      ? channels
                          .map((c) => {
                            const site = siteAccounts.find((a) => a.id === c.bankAccountId);
                            const hidden = !c.show ? p.channels.hidden : siteOff(c, siteAccounts) ? p.channels.siteOff : null;
                            return `${c.label || c.bank}${hidden ? ` (${hidden})` : ""} → ${site ? site.accountNo : p.channels.notLinked}`;
                          })
                          .join(" · ")
                      : p.channels.empty,
                  ],
                ] as [string, string][])
              : []),
            ...(live ? [] : ([[p.testers, v.testers.trim() || "-"]] as [string, string][])),
            [p.status, v.active ? p.on : p.off],
          ],
          note: live ? p.confirmLiveNote : p.confirmSandboxNote,
        });
        if (!answer.ok) return;
        run(
          () => saveGatewayAction(gateway?.id ?? null, chosen?.channels ? { ...v, channels } : v),
          () => {
            setV((x) => ({ ...x, apiKey: "", apiSecret: "", webhookSecret: "", token: "" }));
            onDone?.();
          },
        );
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.provider}</span>
        <select
          value={v.provider}
          onChange={(e) => {
            const next = providers.find((x) => x.id === e.target.value);
            setV({ ...v, provider: e.target.value, mode: next?.sandbox ? v.mode : "live" });
            setChannels([]);
          }}
          className={box}
        >
          {providers.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.name}</span>
        <input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={60} className={box} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="text-xs text-ink-3">{p.mode}</span>
        <select value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value as "sandbox" | "live" })} disabled={!chosen?.sandbox} className={box}>
          {chosen?.sandbox && <option value="sandbox">{p.modes.sandbox}</option>}
          <option value="live">{p.modes.live}</option>
        </select>
        <span className={`text-xs ${v.mode === "sandbox" ? "text-warning" : "text-ink-3"}`}>
          {v.mode === "sandbox" ? p.sandboxNote : chosen?.sandbox ? p.liveNote : p.liveOnlyNote}
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.apiKey}</span>
        <input
          value={v.apiKey}
          onChange={(e) => setV({ ...v, apiKey: e.target.value.trim() })}
          placeholder={gateway ? p.keepHint : ""}
          autoComplete="off"
          spellCheck={false}
          className={`${box} font-mono text-xs`}
        />
        {gateway?.keyHint && <span className="text-xs text-ink-3">{fmt(p.keyStored, { hint: gateway.keyHint })}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.apiSecret}</span>
        <input
          type="password"
          value={v.apiSecret}
          onChange={(e) => setV({ ...v, apiSecret: e.target.value.trim() })}
          placeholder={gateway ? p.keepHint : ""}
          autoComplete="new-password"
          spellCheck={false}
          className={`${box} font-mono text-xs`}
        />
        {gateway?.hasSecret && <span className="text-xs text-ink-3">{p.secretStored}</span>}
      </label>
      {chosen?.webhookSecret && (
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
          <span className="text-xs text-ink-3">{p.webhookSecret}</span>
          <input
            type="password"
            value={v.webhookSecret}
            onChange={(e) => setV({ ...v, webhookSecret: e.target.value.trim() })}
            placeholder={gateway ? p.keepHint : "whsec_…"}
            autoComplete="new-password"
            spellCheck={false}
            className={`${box} font-mono text-xs`}
          />
          <span className="text-xs text-ink-3">{gateway?.hasWebhookSecret ? p.secretStored : p.webhookSecretHint}</span>
        </label>
      )}
      {chosen?.channels && (
        <ChannelFields
          provider={v.provider}
          gatewayId={gateway?.id ?? null}
          apiKey={v.apiKey}
          apiSecret={v.apiSecret}
          channels={channels}
          onChange={setChannels}
          siteAccounts={siteAccounts}
        />
      )}
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="text-xs text-ink-3">{p.token}</span>
        <input
          value={v.token}
          onChange={(e) => setV({ ...v, token: e.target.value.trim() })}
          placeholder={gateway ? p.keepHint : p.tokenAuto}
          autoComplete="off"
          spellCheck={false}
          className={`${box} font-mono text-xs`}
        />
        <span className="text-xs text-ink-3">{p.tokenHint}</span>
      </label>
      {v.mode === "sandbox" && (
        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
          <span className="text-xs text-ink-3">{p.testers}</span>
          <textarea
            value={v.testers}
            onChange={(e) => setV({ ...v, testers: e.target.value })}
            rows={2}
            inputMode="tel"
            className="rounded-control border border-line-strong bg-surface px-3 py-2 tnum"
          />
          <span className="text-xs text-ink-3">{p.testersHint}</span>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.minBaht}</span>
        <input
          value={limitText.min}
          onChange={(e) => {
            setLimitText({ ...limitText, min: e.target.value });
            setV({ ...v, minBaht: dollars(e.target.value) });
          }}
          inputMode="decimal"
          className={`${box} tnum`}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.maxBaht}</span>
        <input
          value={limitText.max}
          onChange={(e) => {
            setLimitText({ ...limitText, max: e.target.value });
            setV({ ...v, maxBaht: dollars(e.target.value) });
          }}
          inputMode="decimal"
          className={`${box} tnum`}
        />
      </label>
      {chosen && (
        <p className="-mt-1 text-xs text-ink-3 sm:col-span-2">
          {fmt(p.limitsHint, { min: chosen.min.toLocaleString("en-US"), max: chosen.max.toLocaleString("en-US") })}
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{p.sort}</span>
        <input value={String(v.sort)} onChange={(e) => setV({ ...v, sort: digits(e.target.value) })} inputMode="numeric" className={`${box} tnum`} />
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
        {p.active}
      </label>
      <Button type="submit" size="sm" loading={pending} className="self-start">
        {p.save}
      </Button>
    </form>
  );
}

export function AddGateway({ providers, siteAccounts }: { providers: Providers; siteAccounts: SiteAccount[] }) {
  const p = useI18n().t.admin.content.payments;
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="rounded-card border border-line bg-surface p-5">
      <p className="mb-3 text-sm font-semibold">{p.add}</p>
      <GatewayForm gateway={null} providers={providers} siteAccounts={siteAccounts} onDone={() => setOpen(false)} />
    </div>
  ) : (
    <Button size="sm" onClick={() => setOpen(true)} className="self-start">
      {p.add}
    </Button>
  );
}

/** One callback address with a copy button: staff paste these into the gateway's own back office. */
export function CopyLink({ label, value }: { label: string; value: string }) {
  const p = useI18n().t.admin.content.payments;
  const toast = useToast();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-ink-3">{label}</span>
      <div className="flex gap-1.5">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} className={`${box} min-w-0 flex-1 font-mono text-xs`} />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.success(p.copied);
            } catch {
              toast.error(p.copyFailed);
            }
          }}
        >
          <Copy className="size-4" aria-hidden="true" />
          {p.copy}
        </Button>
      </div>
    </div>
  );
}

/** Test, edit, new callback token and delete, under one gateway. */
export function GatewayTools({ gateway, providers, siteAccounts }: { gateway: GatewayView; providers: Providers; siteAccounts: SiteAccount[] }) {
  const p = useI18n().t.admin.content.payments;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => checkGatewayAction(gateway.id))}>
          <PlugZap className="size-4" aria-hidden="true" />
          {p.test}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setEditing(!editing)}>
          {p.edit}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={async () => {
            const answer = await ask({ title: p.confirmToken, tone: "danger", details: [[p.name, gateway.name]], note: p.confirmTokenNote, confirmLabel: p.newToken });
            if (answer.ok) run(() => renewGatewayTokenAction(gateway.id));
          }}
        >
          {p.newToken}
        </Button>
        <Button
          size="sm"
          variant="dangerGhost"
          disabled={pending}
          onClick={async () => {
            const answer = await ask({ title: p.confirmArchive, tone: "danger", details: [[p.name, gateway.name]], note: p.confirmArchiveNote, confirmLabel: p.archive });
            if (answer.ok) run(() => archiveGatewayAction(gateway.id));
          }}
        >
          {p.archive}
        </Button>
      </div>
      {editing && <GatewayForm gateway={gateway} providers={providers} siteAccounts={siteAccounts} onDone={() => setEditing(false)} />}
    </div>
  );
}

/** The logo members see beside QR on the deposit tab: upload another, or go back to the provider's own. */
export function GatewayLogoTools({ gateway }: { gateway: GatewayView }) {
  const p = useI18n().t.admin.content.payments;
  const { pending, run } = useRun();
  const inputId = useId();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={inputId} className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 font-medium hover:bg-panel ${pending ? "pointer-events-none opacity-60" : ""}`}>
        <ImageUp className="size-4" aria-hidden="true" />
        {p.changeLogo}
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const form = new FormData();
          form.set("logo", file);
          run(() => setGatewayLogoAction(gateway.id, form));
        }}
      />
      {gateway.customLogo && (
        <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => setGatewayLogoAction(gateway.id, null))}>
          {p.defaultLogo}
        </Button>
      )}
      <span className="text-xs text-ink-3">{p.logoHint}</span>
    </div>
  );
}
