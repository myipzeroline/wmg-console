/**
 * Signing a member up from the back office, for customers who can't do it themselves: what staff type,
 * checked the way the member site checks its own sign-up (src/lib/phone.ts, passwords of 4 to 64 characters),
 * and how the referrer the customer names is found. Pure.
 */
import { cambodianMobile } from "@/lib/phone";
import { BANKS } from "./banks";
import { ambUsername } from "./game-products";

/** The member site's own limits for a password (server/actions.ts there). */
export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 64;
export const NOTE_MAX = 255;

export interface NewMemberInput {
  phone?: unknown;
  password?: unknown;
  name?: unknown;
  bankCode?: unknown;
  bankAccount?: unknown;
  bankName?: unknown;
  referrerId?: unknown;
  sourceId?: unknown;
  note?: unknown;
  /** the member sets a password of their own on the site after the first sign-in */
  ownPassword?: unknown;
}

export interface NewMember {
  phone: string;
  password: string;
  name: string;
  bank: { code: string; account: string; name: string } | null;
  referrerId: number | null;
  sourceId: number | null;
  note: string | null;
  ownPassword: boolean;
}

export type NewMemberError = "phone" | "password" | "name" | "bank" | "account" | "accountName" | "bankPartial" | "referrer" | "source" | "note";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const optionalId = (v: unknown): number | null | undefined => {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** The form as it will be saved, or the first field that is wrong. */
export function cleanNewMember(input: NewMemberInput): { ok: true; value: NewMember } | { ok: false; error: NewMemberError } {
  const phone = cambodianMobile(input.phone);
  if (!phone) return { ok: false, error: "phone" };
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return { ok: false, error: "password" };
  const name = text(input.name).replace(/\s+/g, " ");
  if (name && (name.length < 2 || name.length > 80)) return { ok: false, error: "name" };

  const bankCode = text(input.bankCode);
  const account = text(input.bankAccount).replace(/\D/g, "");
  const accountName = text(input.bankName).replace(/\s+/g, " ");
  const given = [bankCode, account, accountName].filter(Boolean).length;
  let bank: NewMember["bank"] = null;
  if (given > 0) {
    if (given < 3) return { ok: false, error: "bankPartial" };
    if (!BANKS.some((b) => b.code === bankCode)) return { ok: false, error: "bank" };
    if (!/^\d{8,16}$/.test(account)) return { ok: false, error: "account" };
    if (accountName.length < 2 || accountName.length > 100) return { ok: false, error: "accountName" };
    bank = { code: bankCode, account, name: accountName };
  }

  const referrerId = optionalId(input.referrerId);
  if (referrerId === undefined) return { ok: false, error: "referrer" };
  const sourceId = optionalId(input.sourceId);
  if (sourceId === undefined) return { ok: false, error: "source" };
  const note = text(input.note);
  if (note.length > NOTE_MAX) return { ok: false, error: "note" };
  return { ok: true, value: { phone, password, name, bank, referrerId, sourceId, note: note || null, ownPassword: input.ownPassword === true } };
}

/** Letters and digits nobody misreads over the phone: no 0/O, 1/l/I. */
export const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** An 8-character password from random bytes (the form takes them from crypto.getRandomValues). */
export function passwordFrom(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += PASSWORD_ALPHABET[(bytes[i] ?? 0) % PASSWORD_ALPHABET.length];
  return out;
}

/**
 * What staff typed to find the referrer a customer names, as the ways to look: the whole phone number (any
 * writing, +855 included), part of one, the member number ("#42", or the digits without a leading 0), the game
 * username, the invite code, or part of the name. Null when nothing is typed.
 */
export function referrerSearch(
  typed: string,
  prefix: string,
): { phone?: string; phoneDigits?: string; id?: number; code?: string; name?: string } | null {
  const q = typed.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!q) return null;
  const out: { phone?: string; phoneDigits?: string; id?: number; code?: string; name?: string } = {};
  const phone = cambodianMobile(q);
  if (phone) out.phone = phone;
  const digits = q.replace(/[\s\-+().]/g, "");
  if (/^\d{4,}$/.test(digits) && !phone) out.phoneDigits = digits;
  const hash = /^#(\d{1,9})$/.exec(q);
  if (hash) out.id = Number(hash[1]);
  else if (/^[1-9]\d{0,8}$/.test(digits)) out.id = Number(digits);
  const game = new RegExp(`^${prefix}(\\d{6,9})$`, "i").exec(q.replace(/\s/g, ""));
  if (game && ambUsername(prefix, Number(game[1])).toLowerCase() === q.replace(/\s/g, "").toLowerCase()) out.id = Number(game[1]);
  if (/^[A-Za-z0-9]{4,12}$/.test(q) && /[A-Za-z]/.test(q)) out.code = q.toUpperCase();
  if (!/^[\d\s\-+().#]+$/.test(q) && q.length >= 2) out.name = q;
  return Object.keys(out).length ? out : null;
}

/** The customer's referrer may not be the member themself, nor one of the member's own referees. */
export const wouldLoop = (memberId: number, referrer: { id: number; upline1Id: number | null; upline2Id: number | null }) =>
  referrer.id === memberId || referrer.upline1Id === memberId || referrer.upline2Id === memberId;

/** The languages of the message staff send a customer they signed up (the member site's languages). */
export const WELCOME_LANGS = ["km", "en"] as const;
export type WelcomeLang = (typeof WELCOME_LANGS)[number];

const WELCOME: Record<WelcomeLang, { hello: string; site: string; phone: string; password: string; own: string; change: string }> = {
  km: {
    hello: "សូមស្វាគមន៍មកកាន់ {brand}!",
    site: "គេហទំព័រ",
    phone: "លេខទូរស័ព្ទ",
    password: "ពាក្យសម្ងាត់",
    own: "ចូលលើកដំបូង សូមកំណត់ពាក្យសម្ងាត់ថ្មីជារបស់អ្នកផ្ទាល់។",
    change: "ចូលហើយ អាចប្តូរពាក្យសម្ងាត់ជារបស់អ្នកផ្ទាល់បាន។",
  },
  en: {
    hello: "Welcome to {brand}!",
    site: "Site",
    phone: "Phone",
    password: "Password",
    own: "When you first sign in, set a password of your own.",
    change: "Once signed in, you can change the password to one of your own.",
  },
};

/** What staff send a customer they signed up (by Telegram, say): the site, the phone to sign in with, the password. */
export function welcomeMessage(
  lang: WelcomeLang,
  v: { brand: string; site: string | null; phone: string; password: string; ownPassword: boolean },
): string {
  const w = WELCOME[lang];
  return [w.hello.replace("{brand}", v.brand), v.site ? `${w.site}: ${v.site}` : null, `${w.phone}: ${v.phone}`, `${w.password}: ${v.password}`, v.ownPassword ? w.own : w.change]
    .filter((line): line is string => line !== null)
    .join("\n");
}
