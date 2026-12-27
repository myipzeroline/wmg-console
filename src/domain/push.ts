/**
 * Phone notifications to members (Web Push): what each one says, in the member site's languages, and the
 * broadcasts staff send. Pure, so the words and rules are tested without a database or a push service.
 */

/** The member site's languages: Khmer (its default) and English. */
export const PUSH_LANGS = ["km", "en"] as const;
export type PushLang = (typeof PUSH_LANGS)[number];
/**
 * deposit_held: credited to held credit while the member is under a condition (credit-guard), topped up once free;
 * deposit_nobonus: credited without its promotion's bonus, the member's credit being at or above the line then;
 * deposit_nocheck: credited without it because the games' credit could not be read then;
 * deposit_nopromo: credited without it because the deposit didn't meet the promotion's terms then;
 * deposit_bonus: a promotion's bonus staff gave a deposit already credited (ให้โปรย้อนหลัง)
 */
export type PushKind = "deposit_ok" | "deposit_held" | "deposit_nobonus" | "deposit_nocheck" | "deposit_nopromo" | "deposit_bonus" | "deposit_no" | "withdraw_ok" | "withdraw_no";
/** `line`: deposit_held, the credit the member must fall under before topping it up; deposit_nobonus, the line */
export type PushVars = { amount: number; bonus?: number; line?: number };
export interface PushMessage {
  title: string;
  body: string;
  /** the member site's page the notification opens */
  url: string;
  /** a newer notification with the same tag replaces the older one on the phone */
  tag: string;
}

/** The language a device saved itself in: English, else Khmer (devices saved in the Thai or Lao the site once spoke too). */
export const pushLang = (v: string | null | undefined): PushLang => (v === "en" ? "en" : "km");

/** A member site page in that language: "/wallet" → "/en/wallet", "/" → "/en"; Khmer pages have no prefix. */
const localized = (lang: PushLang, path: string) => (lang === "km" ? path : `/${lang}${path === "/" ? "" : path}`);

/** The member site's word for credits, in each language it speaks (its messages' "{amount} เครดิต"). */
const CREDITS: Record<PushLang, string> = { km: "ក្រេឌីត", en: "credits" };
/** Stored units (hundredths of a credit) as the member site writes credits: 150000 → "1,500 credits", 50050 → "500.50 credits". */
const credits = (satang: number, lang: PushLang) =>
  `${(satang / 100).toLocaleString("en-US", { minimumFractionDigits: satang % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })} ${CREDITS[lang]}`;

type Words = { title: string; body: string; bodyBonus?: string };

const WORDS: Record<PushKind, Record<PushLang, Words>> = {
  deposit_ok: {
    en: {
      title: "Deposit credited: {amount}",
      body: "It's in your credit. Time to play!",
      bodyBonus: "It's in your credit, with a {bonus} bonus. Time to play!",
    },
    km: {
      title: "ប្រាក់ចូលហើយ {amount}",
      body: "ក្រេឌីតចូលរួចរាល់ ត្រៀមលេងគ្រប់ក្រុមហ៊ុន",
      bodyBonus: "ក្រេឌីតចូលរួចរាល់ ជាមួយប្រាក់រង្វាន់ {bonus} លេងបានគ្រប់ក្រុមហ៊ុន",
    },
  },
  deposit_held: {
    en: { title: "Deposit received: {amount} (credit on hold)", body: "You're under a condition. Top it up on the home page once your credit is under {line}." },
    km: { title: "ប្រាក់ចូលហើយ {amount} (ក្រេឌីតរង់ចាំបញ្ចូល)", body: "អ្នកកំពុងជាប់លក្ខខណ្ឌ បញ្ចូលក្រេឌីតបាននៅទំព័រដើម ពេលក្រេឌីតនៅសល់តិចជាង {line}" },
  },
  deposit_nobonus: {
    en: { title: "Deposit credited: {amount} (no bonus)", body: "Your credit was {line} or more when it arrived, so the promotion's bonus wasn't added." },
    km: {
      title: "ប្រាក់ចូលហើយ {amount} (គ្មានប្រាក់រង្វាន់)",
      body: "ក្រេឌីតរបស់អ្នកមាន {line} ឬច្រើនជាងនេះ ពេលប្រាក់ចូល ដូច្នេះមិនបានបន្ថែមប្រាក់រង្វាន់ប្រូម៉ូសិនទេ",
    },
  },
  deposit_nocheck: {
    en: {
      title: "Deposit credited: {amount} (no bonus)",
      body: "We couldn't check your Pussy888 / 918Kiss credit when it arrived, so the promotion's bonus wasn't added. Contact us if this is wrong.",
    },
    km: {
      title: "ប្រាក់ចូលហើយ {amount} (គ្មានប្រាក់រង្វាន់)",
      body: "មិនអាចពិនិត្យក្រេឌីត Pussy888 / 918Kiss របស់អ្នកបានពេលប្រាក់ចូល ដូច្នេះមិនបានបន្ថែមប្រាក់រង្វាន់ប្រូម៉ូសិនទេ សូមទាក់ទងយើង បើមិនត្រឹមត្រូវ",
    },
  },
  deposit_nopromo: {
    en: {
      title: "Deposit credited: {amount} (no bonus)",
      body: "It didn't meet the promotion's terms when it arrived, so the bonus wasn't added. Contact us if this is wrong.",
    },
    km: {
      title: "ប្រាក់ចូលហើយ {amount} (គ្មានប្រាក់រង្វាន់)",
      body: "ការដាក់ប្រាក់នេះមិនត្រូវលក្ខខណ្ឌប្រូម៉ូសិនពេលប្រាក់ចូល ដូច្នេះមិនបានបន្ថែមប្រាក់រង្វាន់ទេ សូមទាក់ទងយើង បើមិនត្រឹមត្រូវ",
    },
  },
  deposit_bonus: {
    en: { title: "Bonus added: {bonus}", body: "The promotion's bonus for your deposit of {amount} is in your credit." },
    km: { title: "បានបន្ថែមប្រាក់រង្វាន់ {bonus}", body: "ប្រាក់រង្វាន់ប្រូម៉ូសិនសម្រាប់ការដាក់ប្រាក់ {amount} របស់អ្នក ចូលក្រេឌីតហើយ" },
  },
  deposit_no: {
    en: { title: "Deposit of {amount} not accepted", body: "Tap to see why and what to do, in your wallet." },
    km: { title: "ការដាក់ប្រាក់ {amount} មិនបានសម្រេច", body: "ប៉ះដើម្បីមើលមូលហេតុ និងអ្វីដែលត្រូវធ្វើក្នុងទំព័រកាបូបប្រាក់" },
  },
  withdraw_ok: {
    en: { title: "Withdrawal paid: {amount}", body: "It's on its way to your bank account." },
    km: { title: "ដកប្រាក់បានសម្រេច {amount}", body: "បានផ្ទេរចូលគណនីរបស់អ្នកហើយ" },
  },
  withdraw_no: {
    en: { title: "Withdrawal of {amount} not paid", body: "The money is back in your wallet. Tap to see why." },
    km: { title: "សំណើដកប្រាក់ {amount} មិនបានសម្រេច", body: "ប្រាក់ត្រឡប់ចូលកាបូបវិញហើយ ប៉ះដើម្បីមើលមូលហេតុ" },
  },
};

const PAGE: Record<PushKind, string> = {
  deposit_ok: "/",
  deposit_held: "/",
  deposit_nobonus: "/",
  deposit_nocheck: "/",
  deposit_nopromo: "/",
  deposit_bonus: "/",
  deposit_no: "/wallet",
  withdraw_ok: "/wallet",
  withdraw_no: "/wallet",
};
const TAG: Record<PushKind, string> = {
  deposit_ok: "deposit",
  deposit_held: "deposit",
  deposit_nobonus: "deposit",
  deposit_nocheck: "deposit",
  deposit_nopromo: "deposit",
  deposit_bonus: "deposit",
  deposit_no: "deposit",
  withdraw_ok: "withdraw",
  withdraw_no: "withdraw",
};

export function pushMessage(kind: PushKind, vars: PushVars, lang: PushLang): PushMessage {
  const w = WORDS[kind][lang];
  const fill = (s: string) =>
    s
      .replace("{amount}", credits(vars.amount, lang))
      .replace("{bonus}", credits(vars.bonus ?? 0, lang))
      .replace("{line}", credits(vars.line ?? 0, lang));
  return { title: fill(w.title), body: fill(vars.bonus && w.bodyBonus ? w.bodyBonus : w.body), url: localized(lang, PAGE[kind]), tag: TAG[kind] };
}

/* ---------- broadcasts ---------- */

/**
 * Who a broadcast goes to (members with notifications on): everyone; members who deposited before but not in the
 * last `days` days; members who signed up `days` days ago or more and never deposited; members whose wagers are at
 * least `pct`% of the way to their next VIP level; members with at least `min` points; members whose birthday falls
 * in this month; and new members still on their welcome missions.
 */
export type Audience =
  | { kind: "all" }
  | { kind: "away"; days: number }
  | { kind: "nodeposit"; days: number }
  | { kind: "vipnear"; pct: number }
  | { kind: "points"; min: number }
  | { kind: "birthday" }
  | { kind: "welcome" };
export type AudienceKind = Audience["kind"];
export const AUDIENCE_KINDS = ["all", "away", "nodeposit", "vipnear", "points", "birthday", "welcome"] as const satisfies readonly AudienceKind[];

/** "all", "away:14", "nodeposit:3", "vipnear:80", "points:100", "birthday" or "welcome". */
export function parseAudience(v: unknown): Audience | null {
  if (v === "all" || v === "birthday" || v === "welcome") return { kind: v };
  const m = typeof v === "string" ? /^(away|nodeposit|vipnear|points):(\d{1,7})$/.exec(v) : null;
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "away") return n >= 1 && n <= 365 ? { kind: "away", days: n } : null;
  if (m[1] === "nodeposit") return n >= 0 && n <= 365 ? { kind: "nodeposit", days: n } : null;
  if (m[1] === "vipnear") return n >= 50 && n <= 99 ? { kind: "vipnear", pct: n } : null;
  return n >= 1 && n <= 1_000_000 ? { kind: "points", min: n } : null;
}

export function audienceKey(a: Audience): string {
  switch (a.kind) {
    case "all":
    case "birthday":
    case "welcome":
      return a.kind;
    case "away":
    case "nodeposit":
      return `${a.kind}:${a.days}`;
    case "vipnear":
      return `vipnear:${a.pct}`;
    case "points":
      return `points:${a.min}`;
  }
}

/** The member site pages a broadcast may open: its own, never an address typed in. */
export const BROADCAST_LINKS = ["/", "/promotions", "/wallet#deposit", "/#activities"] as const;
export type BroadcastLink = (typeof BROADCAST_LINKS)[number];

export const BROADCAST_LIMITS = { title: 60, body: 180 } as const;

export type BroadcastTexts = Partial<Record<PushLang, { title: string; body: string }>>;
export type CleanBroadcast = { ok: true; texts: BroadcastTexts; link: BroadcastLink; audience: Audience } | { ok: false; error: "text" | "link" | "audience" };

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** Khmer is required (it stands in for English left empty); English counts when both lines are written. */
export function cleanBroadcast(input: { texts?: unknown; link?: unknown; audience?: unknown }): CleanBroadcast {
  const raw = typeof input.texts === "object" && input.texts !== null ? (input.texts as Record<string, { title?: unknown; body?: unknown } | undefined>) : {};
  const texts: BroadcastTexts = {};
  for (const lang of PUSH_LANGS) {
    const title = line(raw[lang]?.title, BROADCAST_LIMITS.title);
    const body = line(raw[lang]?.body, BROADCAST_LIMITS.body);
    if (title && body) texts[lang] = { title, body };
  }
  if (!texts.km) return { ok: false, error: "text" };
  if (!(BROADCAST_LINKS as readonly unknown[]).includes(input.link)) return { ok: false, error: "link" };
  const audience = parseAudience(input.audience);
  if (!audience) return { ok: false, error: "audience" };
  return { ok: true, texts, link: input.link as BroadcastLink, audience };
}

/** What a broadcast says in one language: that language, else Khmer, else (one written before) its Thai. */
export function broadcastWords(texts: BroadcastTexts, lang: PushLang = "km"): { title: string; body: string } {
  return texts[lang] ?? texts.km ?? (texts as Record<string, { title: string; body: string } | undefined>).th ?? { title: "", body: "" };
}

/** A broadcast in one device's language, Khmer where English was left empty. */
export function broadcastMessage(id: number, texts: BroadcastTexts, link: string, lang: PushLang): PushMessage {
  const words = broadcastWords(texts, lang);
  const [path, hash] = link.split("#");
  return { ...words, url: `${localized(lang, path || "/")}${hash ? `#${hash}` : ""}`, tag: `b${id}` };
}

/* ---------- retries ---------- */

export const PUSH_GIVE_UP_AFTER = 8;

/** 1, 2, 4, 8 … minutes, at most an hour. */
export const pushRetryDelay = (attempts: number) => Math.min(60 * 60_000, 60_000 * 2 ** Math.max(0, attempts - 1));
