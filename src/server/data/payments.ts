import "server-only";
import { io } from "next/cache";
import { maskPhone } from "@/domain/banks";
import { imageSrc } from "@/domain/media-ref";
import { q, tolerateMissingColumn, tolerateMissingTable } from "@/server/db";
import { gameSecretReady } from "@/server/game-secret";
import { memberSiteUrl } from "@/server/member-site";
import { PROVIDER_IDS, providerOf, type CheckResult } from "@/server/payments/providers";
import { hasSandbox } from "@/server/payments/rules";
import { readChannels, type GatewayChannel } from "@/server/payments/channels";
import { openGatewaySecret } from "@/server/payments/secret";
import { can } from "@/server/services/employee-auth";
import { requireEmployee } from "@/server/session";
import type { DateRange } from "@/domain/periods";
import { gatewayFlow, gatewayPayouts, gatewayRequests } from "@/server/stats/flow";
import { dollarsOfUnits } from "@/lib/credits";

export interface GatewayView {
  id: number;
  provider: string;
  providerLabel: string;
  name: string;
  mode: "sandbox" | "live";
  active: boolean;
  sort: number;
  /** whole baht, 0 = the provider's own range (defaultMinBaht–defaultMaxBaht) */
  minBaht: number;
  maxBaht: number;
  defaultMinBaht: number;
  defaultMaxBaht: number;
  testers: string;
  /** "…1a2b" of the stored API key; null when none can be read */
  keyHint: string | null;
  hasSecret: boolean;
  hasWebhookSecret: boolean;
  /** the callback token and addresses (full when the member site's address is set, else the paths): only for staff who set gateways up */
  token: string | null;
  /** `payout` is null for a provider that pays nothing out (abateleg takes deposits only) */
  callback: { payin: string; payout: string | null } | null;
  checkedAt: number | null;
  check: CheckResult | null;
  /** what members see beside QR on the deposit tab */
  logoSrc: string | null;
  /** an uploaded logo rather than the provider's own */
  customLogo: boolean;
  /** the provider has several accounts of its own members can pick between (abateleg: ABA and Woori) */
  hasChannels: boolean;
  /** those accounts as last read, with staff's choices */
  channels: GatewayChannel[];
}

/** An uploaded logo, else the provider's own (public/static/gateways). */
export function gatewayLogoSrc(provider: string, logo: string | null): string | null {
  const uploaded = imageSrc(logo, 128);
  if (uploaded) return uploaded;
  const own = providerOf(provider)?.logo;
  return own ? `/static/gateways/${own}` : null;
}

export interface GatewayDepositView {
  id: number;
  userId: number;
  member: string;
  phone: string;
  amount: number;
  status: string;
  gatewayStatus: string | null;
  gatewayName: string | null;
  gatewayLogo: string | null;
  sandbox: boolean;
  createdAt: number;
}

type Row = {
  id: number;
  provider: string;
  name: string;
  mode: "sandbox" | "live";
  api_key: string | null;
  api_secret: string | null;
  webhook_secret: string | null;
  callback_token: string;
  testers: string | null;
  min_amount: number;
  max_amount: number;
  active: number;
  sort: number;
  checked_at: number | null;
  check_result: string | null;
  logo: string | null;
  channels: string | null;
};

function readCheck(raw: string | null): CheckResult | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as CheckResult;
    return typeof v === "object" && v !== null && typeof v.ok === "boolean" ? v : null;
  } catch {
    return null;
  }
}

export async function getPaymentsPage() {
  const viewer = await requireEmployee("banks.view");
  await io();
  // The callback token is a secret: staff who only look at the gateways never receive it.
  const manage = can(viewer, "banks.manage");
  const site = memberSiteUrl();
  const base = site ? site.replace(/\/+$/, "") : "";
  const rows = await tolerateMissingTable(
    () =>
      q<Row>(
        "SELECT id, provider, name, mode, api_key, api_secret, webhook_secret, callback_token, testers, min_amount, max_amount, active, sort, checked_at, check_result, logo, channels FROM payment_gateways WHERE archived_at IS NULL ORDER BY sort, id",
      ),
    [],
  );
  const gateways: GatewayView[] = rows.map((r) => {
    const key = openGatewaySecret(r.id, "api_key", r.api_key);
    const path = (kind: "payin" | "payout") => `/api/payments/${r.provider}/${kind}/${r.callback_token}`;
    return {
      id: r.id,
      provider: r.provider,
      providerLabel: providerOf(r.provider)?.label ?? r.provider,
      name: r.name,
      mode: r.mode,
      active: Number(r.active) === 1,
      sort: Number(r.sort),
      minBaht: dollarsOfUnits(Number(r.min_amount)),
      maxBaht: dollarsOfUnits(Number(r.max_amount)),
      defaultMinBaht: dollarsOfUnits(providerOf(r.provider)?.limits.min ?? 0),
      defaultMaxBaht: dollarsOfUnits(providerOf(r.provider)?.limits.max ?? 0),
      testers: (r.testers ?? "").split(",").filter(Boolean).join(", "),
      keyHint: key ? `…${key.slice(-4)}` : null,
      hasSecret: openGatewaySecret(r.id, "api_secret", r.api_secret) !== null,
      hasWebhookSecret: openGatewaySecret(r.id, "webhook_secret", r.webhook_secret) !== null,
      token: manage ? r.callback_token : null,
      callback: manage ? { payin: `${base}${path("payin")}`, payout: (providerOf(r.provider)?.payoutLimits.max ?? 0) > 0 ? `${base}${path("payout")}` : null } : null,
      checkedAt: r.checked_at === null ? null : Number(r.checked_at),
      check: readCheck(r.check_result),
      logoSrc: gatewayLogoSrc(r.provider, r.logo),
      customLogo: !!r.logo,
      hasChannels: !!providerOf(r.provider)?.channels,
      channels: readChannels(r.channels),
    };
  });
  // The site bank accounts a channel can pay into (their balance follows the deposits credited through it); this
  // page's viewers (banks.view) see them on the bank accounts page too. One switched off there hides the channels
  // paying into it from members (payments/channels memberChannels).
  const siteAccounts = (
    await q<{ id: number; bank_code: string; account_no: string; account_name: string; kind: string; active: number }>(
      "SELECT id, bank_code, account_no, account_name, kind, active FROM bank_accounts WHERE archived_at IS NULL ORDER BY sort, id",
    )
  ).map((a) => ({ id: Number(a.id), bankCode: a.bank_code, accountNo: a.account_no, accountName: a.account_name, kind: a.kind, active: Number(a.active) === 1 }));
  const fullPhone = can(viewer, "members.contact");
  // Before migration 17 there is neither the table nor the deposit columns.
  const recent = await tolerateMissingTable(
    () =>
      tolerateMissingColumn(() => q<{
        id: number;
        user_id: number;
        amount: number;
        status: string;
        gateway_status: string | null;
        created_at: number;
        g_name: string | null;
        g_mode: string | null;
        g_provider: string | null;
        g_logo: string | null;
        u_name: string;
        u_phone: string | null;
      }>(
        `SELECT d.id, d.user_id, d.amount, d.status, d.gateway_status, d.created_at, g.name AS g_name, g.mode AS g_mode, g.provider AS g_provider, g.logo AS g_logo, u.name AS u_name, u.phone AS u_phone
         FROM deposits d JOIN users u ON u.id = d.user_id LEFT JOIN payment_gateways g ON g.id = d.gateway_id
         WHERE d.method = 'gateway' ORDER BY d.id DESC LIMIT 30`,
      ), []),
    [],
  );
  return {
    can: { manage },
    secretReady: gameSecretReady(),
    /** the member site's address, or null when MEMBER_SITE_URL is unset */
    site,
    https: site?.startsWith("https://") ?? false,
    providers: PROVIDER_IDS.map((id) => {
      const provider = providerOf(id);
      return {
        id,
        label: provider?.label ?? id,
        min: dollarsOfUnits(provider?.limits.min ?? 0),
        max: dollarsOfUnits(provider?.limits.max ?? 0),
        webhookSecret: !!provider?.webhookSecret,
        /** it has sandbox keys (abateleg has none: live only) */
        sandbox: hasSandbox(id),
        /** it has several accounts members pick between (abateleg: ABA, Woori) */
        channels: !!provider?.channels,
      };
    }),
    gateways,
    /** the site bank accounts a deposit channel can pay into (staff who set gateways up) */
    siteAccounts,
    recent: recent.map(
      (d): GatewayDepositView => ({
        id: d.id,
        userId: d.user_id,
        member: d.u_name,
        phone: fullPhone ? (d.u_phone ?? "") : maskPhone(d.u_phone),
        amount: Number(d.amount),
        status: d.status,
        gatewayStatus: d.gateway_status,
        gatewayName: d.g_name,
        gatewayLogo: d.g_provider ? gatewayLogoSrc(d.g_provider, d.g_logo) : null,
        sandbox: d.g_mode === "sandbox",
        createdAt: Number(d.created_at),
      }),
    ),
  };
}

/**
 * The payment gateways' figures for a period, for the Payment Gateway dashboard: QR deposits and gateway
 * payouts (what became of them, the flow over time) and the same for each gateway. `configured` is false
 * while no gateway is set up. Callers check the viewer may see money figures.
 */
export async function gatewayOverview(range: DateRange, dayLabel: (ms: number) => string) {
  const gateways = await tolerateMissingColumn(
    () =>
      tolerateMissingTable(
        () => q<{ id: number; name: string; provider: string; mode: string; logo: string | null }>("SELECT id, name, provider, mode, logo FROM payment_gateways WHERE archived_at IS NULL ORDER BY sort, id"),
        [],
      ),
    [],
  );
  const [requests, payouts, flow, each] = await Promise.all([
    gatewayRequests(range),
    gatewayPayouts(range),
    gatewayFlow(range, dayLabel),
    // Each gateway's own figures, beside its name, mode and logo.
    gateways.length > 0
      ? Promise.all(
          gateways.map(async (g) => ({
            id: Number(g.id),
            name: g.name,
            sandbox: g.mode === "sandbox",
            logo: gatewayLogoSrc(g.provider, g.logo),
            ...(await Promise.all([gatewayRequests(range, Number(g.id)), gatewayPayouts(range, Number(g.id))]).then(([requests, payouts]) => ({ requests, payouts }))),
          })),
        )
      : Promise.resolve([]),
  ]);
  return { configured: gateways.length > 0, requests, payouts, flow, gateways: each };
}

export type GatewayOverview = Awaited<ReturnType<typeof gatewayOverview>>;
