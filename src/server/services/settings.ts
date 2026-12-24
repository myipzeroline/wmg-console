import "server-only";
import { DEFAULT_ACTIVITIES } from "@/domain/activities";
import { DEFAULT_BANK_LIST } from "@/domain/banks";
import { DEFAULT_GUARD } from "@/domain/credit-guard";
import { DEFAULT_DEPOSIT_RULES } from "@/domain/deposit-accounts";
import { DEFAULT_TRANSFER_GAMES } from "@/domain/transfer-games";
import { DEFAULT_LOGIN_POPUP } from "@/domain/login-popup";
import { DEFAULT_POINT_RULE } from "@/domain/points";
import { DEFAULT_SEASONS, type Seasons } from "@/domain/seasons";
import { DEFAULT_THEME, type ThemeId } from "@/domain/themes";
import { DEFAULT_TICKER } from "@/domain/ticker";
import { invalidate, memo } from "@/server/cache";
import { afterCommit, json, q, run } from "@/server/db";
import { DEFAULT_REWARDS, DEFAULT_SITE, DEFAULT_WALLET } from "@/server/catalog";

const DEFAULTS = {
  wallet: DEFAULT_WALLET,
  rewards: DEFAULT_REWARDS,
  site: DEFAULT_SITE,
  points: DEFAULT_POINT_RULE,
  activities: DEFAULT_ACTIVITIES,
  /** the main theme staff chose, and for each holiday its days and the look it shows then (domain/seasons) */
  theme: { id: DEFAULT_THEME as ThemeId, seasons: DEFAULT_SEASONS as Seasons },
  install: { mode: null as "production" | "staging" | null, at: 0 },
  /** banks members may pick when linking their account, and their order (bank list page) */
  banks: DEFAULT_BANK_LIST,
  /** how members are sorted into groups for the deposit accounts, and the daily-cap switch (bank accounts page) */
  depositRules: DEFAULT_DEPOSIT_RULES,
  /** where members download the Pussy888 and 918Kiss apps (Pussy888 / 918Kiss page) */
  transferGames: DEFAULT_TRANSFER_GAMES,
  /** the home page's scrolling ticker (ticker page) */
  ticker: DEFAULT_TICKER,
  /** the announcements members see in a popup when they sign in (popup page) */
  loginPopup: DEFAULT_LOGIN_POPUP,
  /** the AMB agent's credit below which the team's Telegram is told, in stored units (0: no alert; games page) */
  amb: { lowCredit: 0 },
  /** the credit guard: no new credit while a member is under a condition (domain/credit-guard; settings page) */
  guard: DEFAULT_GUARD,
  /** staff chats for deposits matched from bank notifications (Telegram page); the bot token is sealed */
  telegram: { enabled: false, token: null as string | null, matchedChat: "", alertsChat: "" },
};

export type SettingKey = keyof typeof DEFAULTS;
export type SettingValue<K extends SettingKey> = (typeof DEFAULTS)[K];
export type AllSettings = { [K in SettingKey]: SettingValue<K> };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function merge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) return (override ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    out[k] = k in base ? merge((base as Record<string, unknown>)[k], v) : v;
  }
  return out as T;
}

const TTL = 5_000;

/** Every setting, stored values merged over the defaults so new fields always have a value. */
export function getSettings(): Promise<AllSettings> {
  return memo("settings", TTL, async () => {
    const rows = await q<{ key: string; value: string }>("SELECT `key`, `value` FROM settings");
    const stored = new Map(rows.map((r) => [r.key, json.parse<unknown>(r.value, undefined)]));
    const out = {} as Record<string, unknown>;
    for (const key of Object.keys(DEFAULTS) as SettingKey[]) out[key] = merge(DEFAULTS[key], stored.get(key));
    return out as AllSettings;
  });
}

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  return (await getSettings())[key];
}

export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>, now = Date.now()) {
  await run(
    "INSERT INTO settings (`key`, `value`, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_at = VALUES(updated_at)",
    key,
    json.str(value),
    now,
  );
  invalidate("settings");
  afterCommit(() => invalidate("settings"));
}
