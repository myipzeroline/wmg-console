import "server-only";
import { createHash } from "node:crypto";
import { cdnPublicId } from "@/domain/media-ref";

/**
 * Public images (logo, banners, game covers, promotions) on Cloudinary's free plan: a CDN in front,
 * resized and converted per browser on the fly. Set CLOUDINARY_URL (dashboard: "API environment
 * variable", cloudinary://<key>:<secret>@<cloud>), or the three parts CLOUDINARY_CLOUD_NAME,
 * CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET. Without them, images stay in the shared database.
 * Transfer slips never come here: they are private.
 */

export interface CdnConfig {
  cloud: string;
  key: string;
  secret: string;
  folder: string;
}

export function cdnConfig(env: Record<string, string | undefined> = process.env): CdnConfig | null {
  let cloud = env.CLOUDINARY_CLOUD_NAME?.trim() ?? "";
  let key = env.CLOUDINARY_API_KEY?.trim() ?? "";
  let secret = env.CLOUDINARY_API_SECRET?.trim() ?? "";
  const raw = env.CLOUDINARY_URL?.trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol !== "cloudinary:") return null;
      cloud = u.hostname;
      key = decodeURIComponent(u.username);
      secret = decodeURIComponent(u.password);
    } catch {
      return null;
    }
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cloud) || !key || !secret) return null;
  const folder = (env.CLOUDINARY_FOLDER?.trim() || "wmg").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "wmg";
  return { cloud, key, secret, folder };
}

export const cdnReady = () => cdnConfig() !== null;

/** Cloudinary's request signature: the parameters sorted by name as a=1&b=2, then the secret, SHA-1. */
export function cdnSignature(params: Record<string, string | number>, secret: string): string {
  const base = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(base + secret).digest("hex");
}

async function call(cfg: CdnConfig, action: "upload" | "destroy", params: Record<string, string | number>, file?: { bytes: Buffer; mime: string; name: string }) {
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.set(k, String(v));
  form.set("api_key", cfg.key);
  form.set("signature", cdnSignature(params, cfg.secret));
  if (file) form.set("file", new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloud}/image/${action}`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  const body = (await res.json().catch(() => ({}))) as { secure_url?: string; result?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(`CDN ${action} failed (${res.status}): ${body.error?.message ?? "no answer"}`);
  return body;
}

/** Upload an already compressed image; returns its CDN address (what the database keeps). */
export async function cdnUpload(bytes: Buffer, name: string, mime: string): Promise<string> {
  const cfg = cdnConfig();
  if (!cfg) throw new Error("CDN not configured");
  const publicId = `${cfg.folder}/${name.replace(/\.[a-z0-9]+$/i, "")}`;
  const body = await call(cfg, "upload", { public_id: publicId, overwrite: "false", timestamp: Math.floor(Date.now() / 1000) }, { bytes, mime, name });
  if (!body.secure_url) throw new Error("CDN upload gave no address");
  return body.secure_url;
}

/**
 * Delete a picture from the CDN (and its cached copies). Quietly does nothing for other addresses, including
 * files outside this site's folder: a Cloudinary account shared with another site keeps that site's files.
 */
export async function cdnDestroy(ref: string): Promise<void> {
  const cfg = cdnConfig();
  const publicId = cdnPublicId(ref);
  if (!cfg || !publicId || !ref.includes(`res.cloudinary.com/${cfg.cloud}/`) || !publicId.startsWith(`${cfg.folder}/`)) return;
  await call(cfg, "destroy", { invalidate: "true", public_id: publicId, timestamp: Math.floor(Date.now() / 1000) });
}
