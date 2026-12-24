/*
 * Messages to the staff's Telegram chats (Bot API, HTML) about money staff should look at. Thai, like the staff. Pure: the sending lives in server/services/telegram.ts.
 */
import { formatBaht } from "@/core/rules/money";
import { formatClock, formatThaiDate } from "@/core/rules/time";
import { maskPhone } from "./banks";

export const isBotToken = (v: unknown): v is string => typeof v === "string" && /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/.test(v);
export const isChatId = (v: unknown): v is string => typeof v === "string" && (/^-?\d{5,20}$/.test(v) || /^@[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v));

/** Telegram usernames: a letter, then letters, digits or underscores, 5 to 32 in all. */
const TELEGRAM_NAME = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

/**
 * The admin's Telegram as staff type it on the settings page, kept the way the member site links it: "@name"
 * for a username (typed "name", "@name", "t.me/name" or "https://t.me/name"), a https://t.me/+… invite link
 * as it is, "" for none; null when it is neither.
 */
export function cleanTelegramContact(v: unknown): string | null {
  const text = String(v ?? "").trim();
  if (!text) return "";
  const link = text.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([^?#]+)\/?$/i);
  const rest = link ? link[1].replace(/\/+$/, "") : text.replace(/^@/, "");
  if (TELEGRAM_NAME.test(rest)) return `@${rest}`;
  if (link && /^\+[A-Za-z0-9_-]{6,64}$/.test(rest)) return `https://t.me/${rest}`;
  return null;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const e = escapeHtml;
const money = (satang: number) => `$${formatBaht(satang)}`;
/** A deposit's number, tap to copy in Telegram. */
const ref = (number: string) => `<code>${e(number)}</code>`;
const when = (ms: number) => `${formatThaiDate(ms)} ${formatClock(ms)}`;

/** An agent of Pussy888 or 918Kiss below the line staff set: members' moves in come out of its credit. */
export function agentLowText(d: { game: string; balance: number; credits: string; line: number }): string {
  return [
    `🪫 <b>เครดิตเอเย่นต์ ${e(d.game)} เหลือน้อย</b>`,
    `เหลือ <b>${money(d.balance)}</b> (${e(d.credits)} เครดิตในเกมส์) ต่ำกว่าที่ตั้งไว้ ${money(d.line)}`,
    `เติมเครดิตที่หลังบ้านของ ${e(d.game)} ก่อนสมาชิกโยกเงินเข้าเกมส์ไม่ได้`,
  ].join("\n");
}

/** A move of money to or from Pussy888 or 918Kiss that the game has not confirmed. */
/** The AMB agent's credit below the line staff set: when it runs out, members can't play AMB's games. */
export function ambLowText(d: { balance: number; line: number }): string {
  const credits = (d.balance / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    "🪫 <b>เครดิต AMB เหลือน้อย</b>",
    `เหลือ <b>${money(d.balance)}</b> (${e(credits)} เครดิต) ต่ำกว่าที่ตั้งไว้ ${money(d.line)}`,
    "เติมเครดิตที่หลังบ้านของ AMB ก่อนหมด เมื่อเครดิตหมด สมาชิกจะเล่นเกมส์ของ AMB ไม่ได้",
  ].join("\n");
}

export function transferStuckText(d: { game: string; orderId: string; amount: number; phone: string | null; at: number }): string {
  return [
    `⏳ <b>โยกเงิน ${e(d.game)} รอผลจากเกมส์</b> ${ref(d.orderId)}`,
    `${d.amount > 0 ? "เข้าเกมส์" : "ออกจากเกมส์"} <b>${money(Math.abs(d.amount))}</b> สมาชิก ${e(maskPhone(d.phone))} · เมื่อ ${when(d.at)}`,
    "ค้นเลขรายการในหลังบ้านของเกมส์ แล้วกดผลที่หลังบ้าน › ค่ายเกมส์ › Pussy888 / 918Kiss",
  ].join("\n");
}

/** Waits between tries of one message: 5 s, doubling, at most ten minutes. */
export function retryDelay(attempts: number): number {
  return Math.min(10 * 60_000, 5_000 * 2 ** Math.max(0, attempts - 1));
}

/** A message that failed this many times stays failed (shown on the Telegram page). */
export const GIVE_UP_AFTER = 20;
