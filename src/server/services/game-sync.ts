import "server-only";
import { closesOnFailure, defaultCategory, defaultSort, productName, searchKey } from "@/domain/game-products";
import { AmbError, ambGames, ambProducts, ambReady, type AmbGame } from "@/server/amb";
import { invalidate } from "@/server/cache";
import { insertMany, json, q1, run, tolerateMissingTable, tx, withLock } from "@/server/db";

/**
 * The game catalog, pulled from the aggregator (AMB SuperAPI) into game_products and game_catalog, which
 * the member site's lobby reads. Staff's columns (enabled, category, sort, logo, icon) are never touched
 * here; a product the aggregator stops offering is marked unavailable, not deleted. So is one whose games
 * AMB refuses to list (asked twice): it leaves the lobby until a sync reads its games again, with the reason
 * kept for the games page (sync_error, migration 40).
 */

const nameOf = (g: AmbGame) => (g.name || g.locale?.en || g.locale?.EN || g.locale?.th || g.locale?.TH || g.code).slice(0, 160);
const namesOf = (g: AmbGame) => {
  const l = g.locale ?? {};
  const pick = (k: string) => (typeof l[k] === "string" ? l[k] : typeof l[k.toUpperCase()] === "string" ? l[k.toUpperCase()] : undefined);
  const out = { th: pick("th"), en: pick("en"), cn: pick("cn") };
  return out.th || out.en || out.cn ? json.str(out) : null;
};

/** The system_status row holding when the catalog was last asked for. */
const ATTEMPT = "games_sync";

/** Replace one product's games with what the aggregator lists now. */
async function storeGames(productId: string, games: AmbGame[], now: number) {
  const category = defaultCategory(productId, games[0]?.type ?? games[0]?.category);
  await tx(async () => {
    await run("DELETE FROM game_catalog WHERE product_id = ?", productId);
    const seen = new Set<string>();
    const rows = games
      .filter((g) => !seen.has(g.code) && seen.add(g.code))
      .map((g, i) => {
        const name = nameOf(g);
        return [
          productId,
          g.code,
          name,
          namesOf(g),
          (g.type ?? g.category ?? "").slice(0, 30) || null,
          typeof g.img === "string" && /^https:\/\//.test(g.img) ? g.img.slice(0, 500) : null,
          Number.isInteger(g.rank) ? g.rank! : i + 1,
          searchKey(`${name} ${g.code}`).slice(0, 255),
        ];
      });
    if (rows.length) await insertMany("game_catalog", ["product_id", "code", "name", "names", "type", "img", "rank_no", "search"], rows);
    // synced_at means "its games arrived": a failed product stays unsynced. Its games arrived: it is open again.
    await run(
      "UPDATE game_products SET games = ?, grp = ?, synced_at = ?, available = 1, sync_error = NULL, sync_failed_at = NULL WHERE product_id = ?",
      rows.length,
      category,
      now,
      productId,
    );
  });
}

export interface SyncResult {
  products: number;
  games: number;
  /** products whose games could not be read, even on a second try */
  failed: string[];
  /** of those, the ones closed to members (AMB answered with an error), open again once a sync reads their games */
  closed: string[];
  /** this server's address, when AMB refused it for every product that failed */
  refusedIp: string | null;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const failureOf = (error: unknown) =>
  (error instanceof AmbError ? error.message : error instanceof Error ? error.message : "error").replace(/\s+/g, " ").slice(0, 160);

/** Pull the products and games this agent may offer. Products staff switched off stay off. */
export async function syncCatalog(now = Date.now()): Promise<SyncResult> {
  // Written before calling out, so a sync that fails is also remembered (and by every instance).
  await run(
    "INSERT INTO system_status (name, `value`, updated_at) VALUES (?, '', ?) ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)",
    ATTEMPT,
    now,
  );
  const ids = await ambProducts();
  // An empty list would switch every product off: treat it as a failed answer.
  if (ids.length === 0) throw new AmbError("AMB returned no products");
  for (const id of ids) {
    // A product closed by an earlier failed sync stays closed until its games arrive (storeGames opens it).
    await run(
      `INSERT INTO game_products (product_id, name, grp, sort, available) VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name), available = IF(sync_failed_at IS NULL, 1, available)`,
      id,
      productName(id).slice(0, 80),
      defaultCategory(id),
      defaultSort(id),
    );
  }
  await run(`UPDATE game_products SET available = 0 WHERE product_id NOT IN (${ids.map(() => "?").join(", ")})`, ...ids);
  let games = 0;
  const errors = new Map<string, unknown>();
  const read = async (id: string) => {
    try {
      const list = await ambGames(id);
      await storeGames(id, list, now);
      games += list.length;
      errors.delete(id);
    } catch (error) {
      errors.set(id, error);
    }
  };
  for (let i = 0; i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map(read));
  // A second try, one at a time and spaced out, for what failed: a busy or rate-limited aggregator often answers then.
  for (const id of [...errors.keys()]) {
    await pause(300);
    await read(id);
  }
  const failed = [...errors.keys()];
  const closed: string[] = [];
  const refused = new Set<string | null>();
  for (const [id, error] of errors) {
    const kind = error instanceof AmbError ? error.kind : null;
    refused.add(error instanceof AmbError ? error.refusedIp : null);
    console.error("[games] catalog sync failed for", id, failureOf(error));
    const close = closesOnFailure(kind, failed.length, ids.length);
    if (close) closed.push(id);
    await run(
      `UPDATE game_products SET sync_error = ?, sync_failed_at = ?${close ? ", available = 0" : ""} WHERE product_id = ?`,
      failureOf(error),
      now,
      id,
    );
  }
  invalidate("games:");
  const only = refused.size === 1 ? [...refused][0] : null;
  return { products: ids.length, games, failed, closed, refusedIp: only ?? null };
}

/** One sync at a time across every instance. */
export const runSync = (now = Date.now()) => withLock("wmg-console:games-sync", () => syncCatalog(now));

const EVERY = 24 * 60 * 60_000;
/** While no sync succeeds, the scheduler leaves this long between attempts (the button is not held back). */
const RETRY_EVERY = 60 * 60_000;
const CHECK_EVERY = 10 * 60_000;
export const syncDue = (last: number | null, now: number, tried: number | null = null) =>
  (last === null || now - last >= EVERY) && (tried === null || now - tried >= RETRY_EVERY);

const state = ((globalThis as unknown as { __genzGameSync?: { checked: number } }).__genzGameSync ??= { checked: 0 });

/** The scheduler's daily refresh (and the first copy on a new install). Never throws. */
export async function syncIfDue(now = Date.now()) {
  if (!ambReady() || now - state.checked < CHECK_EVERY) return;
  state.checked = now;
  try {
    const row = await tolerateMissingTable(() => q1<{ t: number | null }>("SELECT MAX(synced_at) AS t FROM game_products"), null);
    if (row === null) return;
    const attempt = await q1<{ updated_at: number }>("SELECT updated_at FROM system_status WHERE name = ?", ATTEMPT);
    if (!syncDue(row?.t ? Number(row.t) : null, now, attempt ? Number(attempt.updated_at) : null)) return;
    await runSync(now);
  } catch (error) {
    console.error("[scheduler] game catalog sync failed:", error instanceof Error ? error.message : error);
  }
}
