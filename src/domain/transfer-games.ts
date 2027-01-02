/**
 * Pussy888 and 918Kiss as staff set them up and members see them: the products, their app download links
 * (settings key `transferGames`), and the amounts that may move. Pure, for screens and servers alike;
 * the API and the moves themselves are in server/transfer-api.ts and transfer-games.ts.
 *
 * The member site keeps a copy (genz-app src/lib/transfer-games.ts). Change both together.
 */

import { unitsOfDollars } from "@/lib/credits";

/** The same products, in the same order, as server/transfer-api.ts. */
export const TRANSFER_GAME_IDS = ["pussy888", "kiss918"] as const;
export type TransferGameId = (typeof TRANSFER_GAME_IDS)[number];
export const isTransferGameId = (v: unknown): v is TransferGameId => (TRANSFER_GAME_IDS as readonly unknown[]).includes(v);

export const TRANSFER_GAME_NAME: Readonly<Record<TransferGameId, string>> = { pussy888: "Pussy888", kiss918: "918Kiss" };

/** Each game's report in the back office: /reports/pussy888 and /reports/918kiss, one game each. */
export const TRANSFER_REPORT_SLUG: Readonly<Record<TransferGameId, string>> = { pussy888: "pussy888", kiss918: "918kiss" };

/**
 * Where members get each game: an Android download, the iPhone way in (a download page, or the web version), and
 * the web version itself, played in the phone's browser and offered to every phone ("เล่นผ่านเว็บ").
 */
export interface TransferLinks {
  android: string;
  ios: string;
  web: string;
}

/**
 * One game as staff set it up. `shown` off takes it off the member site: no home card, no new accounts
 * and no money moving in. Members who still have credit in it can always move that out.
 */
export interface TransferGameSetting extends TransferLinks {
  shown: boolean;
  /** satang: below this the agent's credit shows as running low and staff are alerted (0: never) */
  lowCredit: number;
}

/** The highest low-credit line staff may set: ฿10,000,000. */
export const LOW_CREDIT_MAX = unitsOfDollars(1_000_000);
export type TransferGamesSetting = Record<TransferGameId, TransferGameSetting>;

export const DEFAULT_TRANSFER_GAMES: TransferGamesSetting = {
  // pussymobi's: the game's download page, and its web version (played in the browser, for iPhones too).
  pussy888: { shown: true, android: "https://download.pussy888.com/", ios: "https://pussy888.mobi/", web: "https://pussy888.mobi/", lowCredit: 10_000_00 },
  // The owner's: one page for both, that offers each phone its own download; the web version at 918h5game.com.
  kiss918: { shown: true, android: "https://m.thai918kiss.com/", ios: "https://m.thai918kiss.com/", web: "https://918h5game.com/", lowCredit: 10_000_00 },
};

/** The games' logos, as both sites keep them in public/brand. */
export const TRANSFER_LOGO: Readonly<Record<TransferGameId, { src: string; width: number; height: number }>> = {
  pussy888: { src: "/brand/pussy888.webp", width: 480, height: 293 },
  kiss918: { src: "/brand/918kiss-logo.webp", width: 480, height: 198 },
};

const LINK_MAX = 300;

/** An http(s) address as typed, or "" when it is not one. */
export function cleanLink(v: unknown): string {
  const text = typeof v === "string" ? v.trim() : "";
  if (!text || text.length > LINK_MAX) return "";
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const u = new URL(withScheme);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.toString() : "";
  } catch {
    return "";
  }
}

/** The stored setting, each link checked; a product, switch or link missing reads as the default. */
export function readTransferGames(v: unknown): TransferGamesSetting {
  const stored = (v && typeof v === "object" ? v : {}) as Partial<Record<TransferGameId, Partial<TransferGameSetting>>>;
  const out = {} as TransferGamesSetting;
  for (const id of TRANSFER_GAME_IDS) {
    const s = stored[id] && typeof stored[id] === "object" ? stored[id] : {};
    const pick = (key: keyof TransferLinks) => (typeof s[key] === "string" ? cleanLink(s[key]) : DEFAULT_TRANSFER_GAMES[id][key]);
    const low = s.lowCredit;
    out[id] = {
      shown: typeof s.shown === "boolean" ? s.shown : DEFAULT_TRANSFER_GAMES[id].shown,
      android: pick("android"),
      ios: pick("ios"),
      web: pick("web"),
      lowCredit: typeof low === "number" && Number.isSafeInteger(low) && low >= 0 && low <= LOW_CREDIT_MAX ? low : DEFAULT_TRANSFER_GAMES[id].lowCredit,
    };
  }
  return out;
}

/** The smallest move in or out, in site credits: one game credit at the games' 10 site credits a game credit. */
export const MIN_MOVE_BAHT = 10;
/** The largest single move, in site credits. */
export const MAX_MOVE_BAHT = 1_000_000;

/**
 * An amount typed in whole baht ("500", "1,000"), as satang; null when it is not a whole number of baht
 * from MIN_MOVE_BAHT to MAX_MOVE_BAHT.
 */
export function parseMoveBaht(text: unknown): number | null {
  const t = typeof text === "number" ? String(text) : typeof text === "string" ? text.trim().replace(/,/g, "") : "";
  if (!/^\d+$/.test(t)) return null;
  const baht = Number(t);
  return Number.isSafeInteger(baht) && baht >= MIN_MOVE_BAHT && baht <= MAX_MOVE_BAHT ? baht * 100 : null;
}

/** Whole baht of `satang` that can move (the satang left over stay where they are). */
export const wholeBaht = (satang: number) => Math.max(0, Math.floor(satang / 100));

/** A member's game account as a withdrawal of everything sees it: credit in it, none, gone from the game, or no answer. */
export type GameHold = { product: TransferGameId; state: "credit"; credit: number } | { product: TransferGameId; state: "empty" | "gone" | "silent" };

/**
 * What holds a withdrawal of everything back, credit in Pussy888 and 918Kiss being the member's too (null: nothing): a
 * move in or out not finished, then the credit held (each game named, with the sum), then a game that did not answer.
 * An account the game no longer has holds nothing.
 */
export function withdrawHold(
  games: readonly GameHold[],
  openMoves: number,
): { why: "moving" } | { why: "credit"; products: TransferGameId[]; credit: number } | { why: "silent"; product: TransferGameId } | null {
  if (openMoves > 0) return { why: "moving" };
  const held = games.flatMap((g) => (g.state === "credit" && g.credit > 0 ? [g] : []));
  if (held.length > 0) return { why: "credit", products: held.map((g) => g.product), credit: held.reduce((sum, g) => sum + g.credit, 0) };
  const silent = games.find((g) => g.state === "silent");
  return silent ? { why: "silent", product: silent.product } : null;
}
