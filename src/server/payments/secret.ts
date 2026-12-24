import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { masterKey } from "@/server/game-secret";

/**
 * Payment-gateway API keys and secrets are stored sealed: AES-256-GCM under a key derived (HKDF) from
 * GAME_SECRET_KEY, the gateway id and the field name authenticated with each value, so a sealed
 * secret cannot be copied to another gateway or field. Staff type secrets in; nothing shows them again.
 *
 * Shared verbatim between the back office and the member site (src/server/payments/): change both together.
 */

export type SecretField = "api_key" | "api_secret" | "webhook_secret";

const IV = 12;
const TAG = 16;

function key(): Buffer | null {
  const master = masterKey();
  return master ? Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), "pussymobi/payment-gateway/v1", 32)) : null;
}

const aad = (gatewayId: number, field: SecretField) => Buffer.from(`gateway:${gatewayId}:${field}`);

export function sealGatewaySecret(gatewayId: number, field: SecretField, plain: string): string {
  const k = key();
  if (!k) throw new Error("GAME_SECRET_KEY is not set (64 hex characters: openssl rand -hex 32)");
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", k, iv).setAAD(aad(gatewayId, field));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

/** The secret, or null when it cannot be read (none stored, no key, another key, or tampered). */
export function openGatewaySecret(gatewayId: number, field: SecretField, sealed: string | null): string | null {
  const k = key();
  if (!k || !sealed?.startsWith("v1.")) return null;
  try {
    const bytes = Buffer.from(sealed.slice(3), "base64");
    if (bytes.length <= IV + TAG) return null;
    const decipher = createDecipheriv("aes-256-gcm", k, bytes.subarray(0, IV), { authTagLength: TAG })
      .setAAD(aad(gatewayId, field))
      .setAuthTag(bytes.subarray(IV, IV + TAG));
    return Buffer.concat([decipher.update(bytes.subarray(IV + TAG)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
