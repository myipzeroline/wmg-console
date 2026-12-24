import "server-only";
import { dayKey } from "@/core/rules/time";
import { ambLowText } from "@/domain/telegram";
import { AmbError, ambAgentCredit, ambReady } from "@/server/amb";
import { memo } from "@/server/cache";
import { getSetting } from "./settings";
import { queueTelegram } from "./telegram";

/**
 * The AMB agent's credit (what its players can still play with at AMB), read from AMB at most once a minute: the
 * games page and the dashboard ask often. AMB answers only addresses on the agent's IP list; this server's address
 * is named when it refuses. Amounts in stored units (the agent's credits are the site's credits one to one).
 */
export type AmbCredit =
  | { state: "ok"; units: number; currency: string | null; at: number; line: number; low: boolean }
  | { state: "off" }
  | { state: "ip"; ip: string; at: number; line: number }
  | { state: "error"; message: string; at: number; line: number };

type Read = { ok: true; units: number; currency: string | null; at: number } | { ok: false; ip: string | null; message: string; at: number };

export async function ambCreditNow(): Promise<AmbCredit> {
  if (!ambReady()) return { state: "off" };
  const read = await memo<Read>("amb-credit", 60_000, async () => {
    try {
      const r = await ambAgentCredit();
      return { ok: true, units: Math.round(r.credit * 100), currency: r.currency, at: Date.now() };
    } catch (error) {
      return { ok: false, ip: error instanceof AmbError ? error.refusedIp : null, message: error instanceof Error ? error.message.slice(0, 160) : "error", at: Date.now() };
    }
  });
  const line = (await getSetting("amb")).lowCredit;
  if (read.ok) return { state: "ok", units: read.units, currency: read.currency, at: read.at, line, low: line > 0 && read.units < line };
  return read.ip ? { state: "ip", ip: read.ip, at: read.at, line } : { state: "error", message: read.message, at: read.at, line };
}

/** Tell the team's Telegram when the credit is below the line staff set: once an hour while it stays low. */
export async function ambCreditAlert(now = Date.now()): Promise<number> {
  const c = await ambCreditNow();
  if (c.state !== "ok" || !c.low) return 0;
  await queueTelegram("alerts", `amb-low:${dayKey(now)}:${new Date(now).getUTCHours()}`, ambLowText({ balance: c.units, line: c.line }), now);
  return 1;
}
