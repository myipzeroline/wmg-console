import "server-only";
import { q, q1 } from "@/server/db";
import type { GatewayCreds } from "./providers";
import { isProviderId, parseTesters, type ProviderId } from "./rules";
import { openGatewaySecret } from "./secret";

/**
 * Payment gateways as staff set them up in the back office (table payment_gateways, created by the
 * back office's migration 17). Sandbox gateways move no real money, so members only see one when
 * their phone number is on its tester list.
 *
 * Shared verbatim between the back office and the member site (src/server/payments/): change both together.
 */

export type GatewayMode = "sandbox" | "live";

export type Gateway = {
  id: number;
  provider: ProviderId;
  name: string;
  mode: GatewayMode;
  /** the random part of our callback addresses */
  token: string;
  testers: string[];
  /** satang; 0 = no limit of its own */
  min: number;
  max: number;
  active: boolean;
  /** an uploaded logo (image reference); null: the provider's own */
  logo: string | null;
  /** null when the keys are missing or cannot be opened (another GAME_SECRET_KEY) */
  creds: GatewayCreds | null;
};

type Row = {
  id: number;
  provider: string;
  name: string;
  mode: GatewayMode;
  api_key: string | null;
  api_secret: string | null;
  webhook_secret: string | null;
  callback_token: string;
  testers: string | null;
  min_amount: number;
  max_amount: number;
  active: number;
  logo: string | null;
};

const COLUMNS = "id, provider, name, mode, api_key, api_secret, webhook_secret, callback_token, testers, min_amount, max_amount, active, logo";

/** Read with every column, or without the newer ones on a database before the back office's migrations 18 (logo) and 37 (webhook secret). */
async function withColumns<T>(read: (columns: string) => Promise<T>): Promise<T> {
  try {
    return await read(COLUMNS);
  } catch (error) {
    if ((error as { errno?: number }).errno !== 1054) throw error;
    try {
      return await read(COLUMNS.replace(", webhook_secret", ", NULL AS webhook_secret"));
    } catch (again) {
      if ((again as { errno?: number }).errno !== 1054) throw again;
      return read(COLUMNS.replace(", webhook_secret", ", NULL AS webhook_secret").replace(", logo", ", NULL AS logo"));
    }
  }
}

function toGateway(r: Row): Gateway | null {
  if (!isProviderId(r.provider)) return null;
  const apiKey = openGatewaySecret(r.id, "api_key", r.api_key);
  const secret = openGatewaySecret(r.id, "api_secret", r.api_secret);
  const webhookSecret = openGatewaySecret(r.id, "webhook_secret", r.webhook_secret) ?? undefined;
  return {
    id: r.id,
    provider: r.provider,
    name: r.name,
    mode: r.mode,
    token: r.callback_token,
    testers: parseTesters(r.testers ?? "") ?? [],
    min: Number(r.min_amount),
    max: Number(r.max_amount),
    active: Number(r.active) === 1,
    logo: r.logo || null,
    creds: apiKey && secret ? { apiKey, secret, ...(webhookSecret ? { webhookSecret } : {}) } : null,
  };
}

/** Any gateway, archived ones too (their deposits still need checking). */
export async function gatewayById(id: number): Promise<Gateway | null> {
  const r = await withColumns((cols) => q1<Row>(`SELECT ${cols} FROM payment_gateways WHERE id = ?`, id));
  return r ? toGateway(r) : null;
}

/** The gateway a callback address belongs to. Switched-off gateways still answer: their open payins can still be paid. */
export async function gatewayByToken(provider: string, token: string): Promise<Gateway | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const r = await withColumns((cols) => q1<Row>(`SELECT ${cols} FROM payment_gateways WHERE provider = ? AND callback_token = ? AND archived_at IS NULL`, provider, token));
  return r ? toGateway(r) : null;
}

/** Switched-on gateways whose keys can be opened, first choice first. */
export async function activeGateways(): Promise<Gateway[]> {
  const rows = await withColumns((cols) => q<Row>(`SELECT ${cols} FROM payment_gateways WHERE active = 1 AND archived_at IS NULL ORDER BY sort, id`));
  return rows.map(toGateway).filter((g): g is Gateway => !!g?.creds);
}

/** Whether this member may use the gateway: live ones serve everyone, sandbox ones only listed testers. */
export function servesMember(g: Gateway, phone: string | null): boolean {
  const digits = (phone ?? "").replace(/\D/g, "");
  return g.mode === "live" || (digits !== "" && g.testers.includes(digits));
}

/** Gateways this member may pay through, first choice first. */
export async function gatewaysForMember(phone: string | null): Promise<Gateway[]> {
  return (await activeGateways()).filter((g) => servesMember(g, phone));
}
