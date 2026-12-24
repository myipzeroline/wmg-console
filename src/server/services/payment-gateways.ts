import "server-only";
import { randomBytes } from "node:crypto";
import { gatewayInputProblem, type GatewayError, type GatewayInput } from "@/domain/payment-gateways";
import { q, q1, run, tx } from "@/server/db";
import { refreshMemberSite } from "@/server/member-site";
import { mergeChannels, readChannels, type GatewayChannel } from "@/server/payments/channels";
import { gameSecretReady } from "@/server/game-secret";
import { gatewayById } from "@/server/payments/gateways";
import { isSandboxKey, parseTesters, providerOf, type CheckResult, type ProviderId } from "@/server/payments/providers";
import { openGatewaySecret, sealGatewaySecret } from "@/server/payments/secret";
import { removeImage } from "@/server/uploads";
import { audit, changes } from "./audit";
import { unitsOfDollars } from "@/lib/credits";

/** Staff manage payment gateways here. Keys go in sealed and never come back out (only the last 4 characters of the API key). */

export type GatewaySaveError = GatewayError | "notFound" | "tokenTaken" | "noSecretKey" | "channels";

type Actor = { id: number; ip: string | null };

type Row = {
  id: number;
  provider: string;
  name: string;
  mode: "sandbox" | "live";
  api_key: string | null;
  api_secret: string | null;
  webhook_secret?: string | null;
  callback_token: string;
  testers: string | null;
  min_amount: number;
  max_amount: number;
  active: number;
  sort: number;
  channels?: string | null;
};

/** 24 characters of A-Z a-z 0-9 _ - (144 random bits). */
export const newCallbackToken = () => randomBytes(18).toString("base64url");

const shown = (r: Pick<Row, "provider" | "name" | "mode" | "callback_token" | "testers" | "min_amount" | "max_amount" | "active" | "sort">) => ({
  provider: r.provider,
  name: r.name,
  mode: r.mode,
  token: r.callback_token,
  testers: r.testers ?? "",
  min: Number(r.min_amount),
  max: Number(r.max_amount),
  active: Number(r.active) === 1,
  sort: Number(r.sort),
});

/** A site bank account staff linked a channel to is gone: nothing of the save stays. */
class ChannelsInvalid extends Error {}

export async function saveGateway(id: number | null, input: GatewayInput, actor: Actor, now = Date.now()): Promise<{ ok: true; id: number } | { ok: false; error: GatewaySaveError }> {
  if (!gameSecretReady()) return { ok: false, error: "noSecretKey" };
  try {
    return await saveGatewayTx(id, input, actor, now);
  } catch (error) {
    if (error instanceof ChannelsInvalid) return { ok: false, error: "channels" };
    throw error;
  }
}

async function saveGatewayTx(id: number | null, input: GatewayInput, actor: Actor, now: number): Promise<{ ok: true; id: number } | { ok: false; error: GatewaySaveError }> {
  return tx(async () => {
    const row = id === null ? null : ((await q1<Row>("SELECT * FROM payment_gateways WHERE id = ? AND archived_at IS NULL FOR UPDATE", id)) ?? null);
    if (id !== null && !row) return { ok: false as const, error: "notFound" as const };
    const storedKey = row ? openGatewaySecret(row.id, "api_key", row.api_key) : null;
    const storedSecret = row ? openGatewaySecret(row.id, "api_secret", row.api_secret) : null;
    const storedHook = row ? openGatewaySecret(row.id, "webhook_secret", row.webhook_secret ?? null) : null;
    const problem = gatewayInputProblem(input, row ? { hasKey: storedKey !== null, hasSecret: storedSecret !== null, hasWebhookSecret: storedHook !== null } : null);
    if (problem) return { ok: false as const, error: problem };

    const provider = input.provider as ProviderId;
    const mode = input.mode as "sandbox" | "live";
    const key = input.apiKey.trim();
    const secret = input.apiSecret.trim();
    const hook = (input.webhookSecret ?? "").trim();
    // A blank key keeps the stored one, which must still suit the mode.
    if (!key && storedKey !== null && isSandboxKey(provider, storedKey) !== (mode === "sandbox")) return { ok: false as const, error: "keyMode" as const };

    const token = input.token.trim() || row?.callback_token || newCallbackToken();
    if (await q1("SELECT id FROM payment_gateways WHERE callback_token = ? AND id <> ?", token, id ?? 0)) return { ok: false as const, error: "tokenTaken" as const };

    const next = {
      provider,
      name: input.name.trim(),
      mode,
      callback_token: token,
      testers: mode === "sandbox" ? (parseTesters(input.testers) ?? []).join(",") : null,
      min_amount: unitsOfDollars(input.minBaht),
      max_amount: unitsOfDollars(input.maxBaht),
      active: input.active ? 1 : 0,
      sort: Math.max(0, Math.min(9999, Math.round(Number(input.sort) || 0))),
    };
    let gid: number;
    if (row) {
      gid = row.id;
      await run(
        "UPDATE payment_gateways SET provider = ?, name = ?, mode = ?, callback_token = ?, testers = ?, min_amount = ?, max_amount = ?, active = ?, sort = ?, updated_at = ? WHERE id = ?",
        next.provider,
        next.name,
        next.mode,
        next.callback_token,
        next.testers,
        next.min_amount,
        next.max_amount,
        next.active,
        next.sort,
        now,
        gid,
      );
    } else {
      gid = Number(
        (
          await run(
            "INSERT INTO payment_gateways (provider, name, mode, callback_token, testers, min_amount, max_amount, active, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            next.provider,
            next.name,
            next.mode,
            next.callback_token,
            next.testers,
            next.min_amount,
            next.max_amount,
            next.active,
            next.sort,
            now,
            now,
          )
        ).lastId,
      );
    }
    // Sealed with the gateway's id, so they are written once the id exists.
    if (key) await run("UPDATE payment_gateways SET api_key = ? WHERE id = ?", sealGatewaySecret(gid, "api_key", key), gid);
    if (secret) await run("UPDATE payment_gateways SET api_secret = ? WHERE id = ?", sealGatewaySecret(gid, "api_secret", secret), gid);
    if (hook) await run("UPDATE payment_gateways SET webhook_secret = ? WHERE id = ?", sealGatewaySecret(gid, "webhook_secret", hook), gid);
    if (key || secret) await run("UPDATE payment_gateways SET checked_at = NULL, check_result = NULL WHERE id = ?", gid);
    // The accounts members pay into (abateleg: ABA, Woori) and the site bank account each one pays into.
    const storedChannels = readChannels(row?.channels ?? null);
    let channels = storedChannels;
    if (input.channels !== undefined && providerOf(provider)?.channels) {
      channels = readChannels(JSON.stringify(input.channels));
      const linked = channels.map((c) => c.bankAccountId).filter((x): x is number => x !== null);
      if (linked.length > 0) {
        const real = new Set((await q<{ id: number }>("SELECT id FROM bank_accounts WHERE archived_at IS NULL AND id IN (?)", linked)).map((a) => Number(a.id)));
        if (linked.some((x) => !real.has(x))) throw new ChannelsInvalid();
      }
      await run("UPDATE payment_gateways SET channels = ? WHERE id = ?", JSON.stringify(channels), gid);
    }
    const channelView = (list: GatewayChannel[]) =>
      list.map((c) => `${c.bank} ${c.label || c.accountId}${c.show ? "" : " (hidden)"}${c.bankAccountId ? ` → bank account ${c.bankAccountId}` : ""}`).join(", ");

    // The log says that keys changed, never what they are.
    const after = {
      ...shown(next),
      key: key ? `…${key.slice(-4)}` : storedKey ? `…${storedKey.slice(-4)}` : "",
      secret: secret ? "changed" : "kept",
      webhookSecret: hook ? "changed" : storedHook ? "kept" : "none",
      channels: channelView(channels),
    };
    if (row) {
      const before = { ...shown(row), key: storedKey ? `…${storedKey.slice(-4)}` : "", secret: "kept", channels: channelView(storedChannels) };
      await audit(actor.id, "gateway.update", `gateway:${gid}`, changes(before, after), now, actor.ip);
    } else {
      await audit(actor.id, "gateway.create", `gateway:${gid}`, { after: { ...after, secret: "set" } }, now, actor.ip);
    }
    return { ok: true as const, id: gid };
  });
}

/** A new random part for the callback addresses; the old addresses stop working at once. */
export async function renewGatewayToken(id: number, actor: Actor, now = Date.now()): Promise<{ ok: true } | { ok: false; error: "notFound" }> {
  const changed = (await run("UPDATE payment_gateways SET callback_token = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL", newCallbackToken(), now, id)).changes;
  if (!changed) return { ok: false, error: "notFound" };
  await audit(actor.id, "gateway.token", `gateway:${id}`, undefined, now, actor.ip);
  return { ok: true };
}

/** Members stop seeing it; deposits already open through it are still checked to the end. */
export async function archiveGateway(id: number, actor: Actor, now = Date.now()): Promise<{ ok: true } | { ok: false; error: "notFound" }> {
  const changed = (await run("UPDATE payment_gateways SET archived_at = ?, active = 0, updated_at = ? WHERE id = ? AND archived_at IS NULL", now, now, id)).changes;
  if (!changed) return { ok: false, error: "notFound" };
  await audit(actor.id, "gateway.archive", `gateway:${id}`, undefined, now, actor.ip);
  return { ok: true };
}

/** Set (or with null, clear back to the provider's own) a gateway's logo; the old upload is deleted. */
export async function setGatewayLogo(id: number, logo: string | null, actor: Actor, now = Date.now()): Promise<{ ok: true } | { ok: false; error: "notFound" }> {
  const old = await q1<{ logo: string | null }>("SELECT logo FROM payment_gateways WHERE id = ? AND archived_at IS NULL", id);
  if (!old) return { ok: false, error: "notFound" };
  await run("UPDATE payment_gateways SET logo = ?, updated_at = ? WHERE id = ?", logo, now, id);
  if (old.logo && old.logo !== logo) await removeImage(old.logo);
  await audit(actor.id, "gateway.logo", `gateway:${id}`, { after: { logo: logo ? "uploaded" : "built-in" } }, now, actor.ip);
  return { ok: true };
}

/** Ask the gateway who we are with these keys and what it accepts; remembered for the page. */
export async function checkGateway(id: number, now = Date.now()): Promise<CheckResult | { ok: false; code: "notFound" | "noKeys"; message: string }> {
  const gw = await gatewayById(id);
  if (!gw) return { ok: false, code: "notFound", message: "" };
  const provider = providerOf(gw.provider);
  if (!gw.creds || !provider) return { ok: false, code: "noKeys", message: "" };
  const result = await provider.check(gw.creds);
  // Kept short enough for the column as valid JSON (the page reads it back).
  const kept = result.ok ? { ...result, org: result.org.slice(0, 80) } : { ...result, code: result.code.slice(0, 60), message: result.message.slice(0, 120) };
  await run("UPDATE payment_gateways SET checked_at = ?, check_result = ? WHERE id = ?", now, JSON.stringify(kept), id);
  return result;
}

/**
 * Keep each gateway's channels up to date with the gateway (abateleg: which of its ABA and Woori accounts can take
 * money now): read every few minutes by the scheduler. Staff's choices stay; only the gateway's own state changes,
 * so nothing is audited. Members' sites hear of a change at once.
 */
export async function syncGatewayChannels(): Promise<number> {
  const rows = await q<{ id: number }>("SELECT id FROM payment_gateways WHERE archived_at IS NULL AND active = 1");
  let changed = 0;
  for (const { id } of rows) {
    const gw = await gatewayById(Number(id));
    const provider = gw ? providerOf(gw.provider) : null;
    if (!gw?.creds || !provider?.channels) continue;
    const listed = await provider.channels(gw.creds);
    if (!listed.ok) continue;
    const next = mergeChannels(gw.channels, listed.accounts);
    if (JSON.stringify(next) === JSON.stringify(gw.channels)) continue;
    await run("UPDATE payment_gateways SET channels = ? WHERE id = ?", JSON.stringify(next), gw.id);
    changed++;
  }
  if (changed > 0) refreshMemberSite(["settings"]);
  return changed;
}
