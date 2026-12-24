import "server-only";
import {
  betLimitKind,
  parseBetLimit,
  readBetLimit,
  storedBetLimit,
  type BetField,
  type BetLimitInput,
  type BetLimitProblem,
  type BetLimitSetting,
} from "@/domain/bet-limits";
import { categoryOf, defaultCategory, isCategory, type Category } from "@/domain/game-products";
import type { AdminProduct } from "@/domain/game-admin";
import { q, q1, run, tolerateMissingColumn, tolerateMissingTable, tx } from "@/server/db";

/**
 * Game providers as the back office manages them: the catalog sync (game-sync.ts) fills the rows; staff
 * switch providers on and off, choose their lobby tab, set their logo and icon, and the bet limit their
 * games open with.
 */

export interface GameProductRow {
  product_id: string;
  name: string;
  grp: string;
  category: string | null;
  sort: number;
  enabled: number;
  available: number;
  games: number;
  synced_at: number | null;
  logo: string | null;
  icon: string | null;
  bet_limit: number | null;
  bet_limit_custom: string | null;
  /** migration 40: what went wrong when the last sync could not read its games, and when */
  sync_error?: string | null;
  sync_failed_at?: number | null;
}

export type GamePicture = "logo" | "icon";

/** Every provider in the order members see them; null before the game tables exist (migrations 28 and 29). */
export function listGameProducts(): Promise<GameProductRow[] | null> {
  return tolerateMissingTable(
    () =>
      tolerateMissingColumn(
        () =>
          q<GameProductRow>(
            `SELECT product_id, name, grp, category, sort, enabled, available, games, synced_at, logo, icon, bet_limit, bet_limit_custom,
                    sync_error, sync_failed_at
             FROM game_products ORDER BY sort, name`,
          ),
        null,
      ),
    null,
  );
}

/** A row as the provider table shows it. */
export function adminProduct(r: GameProductRow): AdminProduct {
  const chosen = isCategory(r.category) ? r.category : null;
  return {
    id: r.product_id,
    name: r.name,
    category: categoryOf({ productId: r.product_id, grp: r.grp, category: r.category }),
    chosen,
    byDefault: isCategory(r.grp) ? r.grp : defaultCategory(r.product_id),
    enabled: Number(r.enabled) === 1,
    available: Number(r.available) === 1,
    games: Number(r.games),
    logo: r.logo,
    icon: r.icon,
    betLimitKind: betLimitKind(r.product_id, r.grp),
    betLimit: readBetLimit(r.bet_limit, r.bet_limit_custom),
    syncError: r.sync_error ?? null,
    syncFailedAt: r.sync_failed_at === null || r.sync_failed_at === undefined ? null : Number(r.sync_failed_at),
  };
}

export type BetLimitSave =
  | { ok: true; name: string; before: BetLimitSetting; after: BetLimitSetting }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "unsupported" }
  | { ok: false; error: "notReady" }
  | { ok: false; error: BetLimitProblem; field?: BetField };

/**
 * Staff's bet limit for a provider, checked against what its games take (a live casino's group, a sports
 * product's amounts) and saved; empty input goes back to the provider's own limits. Returns the setting
 * before and after.
 */
export function saveProductBetLimit(productId: string, input: BetLimitInput): Promise<BetLimitSave> {
  const save = () =>
    tx<BetLimitSave>(async () => {
      const row = await q1<{ name: string; grp: string; bet_limit: unknown; bet_limit_custom: unknown }>(
        "SELECT name, grp, bet_limit, bet_limit_custom FROM game_products WHERE product_id = ? FOR UPDATE",
        productId,
      );
      if (!row) return { ok: false, error: "notFound" };
      const kind = betLimitKind(productId, row.grp);
      if (!kind) return { ok: false, error: "unsupported" };
      const parsed = parseBetLimit(productId, kind, input);
      if (!parsed.ok) return parsed;
      const stored = storedBetLimit(parsed.value);
      await run("UPDATE game_products SET bet_limit = ?, bet_limit_custom = ? WHERE product_id = ?", stored.group, stored.custom, productId);
      return { ok: true, name: row.name, before: readBetLimit(row.bet_limit, row.bet_limit_custom), after: parsed.value };
    });
  // Before migration 29 (or 28) has run there is nowhere to keep a limit.
  const notReady: BetLimitSave = { ok: false, error: "notReady" };
  return tolerateMissingTable(() => tolerateMissingColumn(save, notReady), notReady);
}

type Found = { status: "ok"; file: string | null } | { status: "notFound" } | { status: "notReady" };

/** `picture` is one of two column names, never anything a request sent. */
export function findGamePicture(productId: string, picture: GamePicture): Promise<Found> {
  const column = picture === "icon" ? "icon" : "logo";
  return tolerateMissingTable<Found>(async () => {
    const row = await q1<{ file: string | null }>(`SELECT ${column} AS file FROM game_products WHERE product_id = ?`, productId);
    return row ? { status: "ok", file: row.file } : { status: "notFound" };
  }, { status: "notReady" });
}

export async function writeGamePicture(productId: string, picture: GamePicture, file: string | null) {
  await run(`UPDATE game_products SET ${picture === "icon" ? "icon" : "logo"} = ? WHERE product_id = ?`, file, productId);
}

/** Switch many providers at once. Only offered ones that are not already so; returns their ids. */
export function setProductsEnabled(ids: string[], enabled: boolean): Promise<string[]> {
  const to = enabled ? 1 : 0;
  const marks = (n: number) => Array(n).fill("?").join(", ");
  return tx(async () => {
    const rows = await q<{ product_id: string }>(
      `SELECT product_id FROM game_products WHERE available = 1 AND enabled <> ? AND product_id IN (${marks(ids.length)}) FOR UPDATE`,
      to,
      ...ids,
    );
    const changed = rows.map((r) => r.product_id);
    if (changed.length) await run(`UPDATE game_products SET enabled = ? WHERE product_id IN (${marks(changed.length)})`, to, ...changed);
    return changed;
  });
}

/** Staff's choice of tab (null: back to the default). Returns the choice before, or undefined for no such provider. */
export async function setProductCategory(productId: string, category: Category | null): Promise<string | null | undefined> {
  return tx(async () => {
    const row = await q1<{ category: string | null }>("SELECT category FROM game_products WHERE product_id = ? FOR UPDATE", productId);
    if (!row) return undefined;
    await run("UPDATE game_products SET category = ? WHERE product_id = ?", category, productId);
    return row.category;
  });
}
