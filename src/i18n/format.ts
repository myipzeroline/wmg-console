import type { Locale } from "./config";

/**
 * Fill `{name}` placeholders. Unknown placeholders are left as they are. A number is a figure: it carries commas
 * between its thousands ("12,345"), as every figure on screen does; an identifier or a year is given as text.
 */
export function fmt(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => {
    if (!(key in vars)) return m;
    const v = vars[key];
    return typeof v === "number" ? formatNumber(v) : v;
  });
}

/** One digit style everywhere (1,234.5): lottery numbers and money must read the same in every language. */
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const formatNumber = (n: number) => numberFormat.format(n);

/**
 * Month names per language (CLDR). Dates are built from this table instead of Intl.DateTimeFormat
 * because browsers ship partial locale data (desktop Chrome formats Lao, Burmese, and Khmer dates in
 * English), and a date rendered on the server must come out identical in the browser.
 */
const MONTHS: Record<Locale, { short: readonly string[]; long: readonly string[] }> = {
  th: {
    short: ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."],
    long: ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"],
  },
  en: {
    short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"],
    long: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  },
  lo: {
    short: ["ມ.ກ.", "ກ.ພ.", "ມ.ນ.", "ມ.ສ.", "ພ.ພ.", "ມິ.ຖ.", "ກ.ລ.", "ສ.ຫ.", "ກ.ຍ.", "ຕ.ລ.", "ພ.ຈ.", "ທ.ວ."],
    long: ["ມັງກອນ", "ກຸມພາ", "ມີນາ", "ເມສາ", "ພຶດສະພາ", "ມິຖຸນາ", "ກໍລະກົດ", "ສິງຫາ", "ກັນຍາ", "ຕຸລາ", "ພະຈິກ", "ທັນວາ"],
  },
  my: {
    short: ["ဇန်", "ဖေ", "မတ်", "ဧ", "မေ", "ဇွန်", "ဇူ", "ဩ", "စက်", "အောက်", "နို", "ဒီ"],
    long: ["ဇန်နဝါရီ", "ဖေဖော်ဝါရီ", "မတ်", "ဧပြီ", "မေ", "ဇွန်", "ဇူလိုင်", "ဩဂုတ်", "စက်တင်ဘာ", "အောက်တိုဘာ", "နိုဝင်ဘာ", "ဒီဇင်ဘာ"],
  },
  km: {
    short: ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"],
    long: ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"],
  },
};

/** Thailand is UTC+7 all year (no daylight saving). */
const BANGKOK = 7 * 3_600_000;

/** The calendar date in Bangkok. Thai counts years in the Buddhist era. */
function bangkokDate(ms: number, lang: Locale) {
  const d = new Date(ms + BANGKOK);
  return { day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() + (lang === "th" ? 543 : 0) };
}

/** "16 พ.ย. 69", "16 Nov 26", ...; long: "16 พฤศจิกายน 2569", "16 November 2026". */
export function formatDate(ms: number, lang: Locale, style: "short" | "long" = "short"): string {
  const { day, month, year } = bangkokDate(ms, lang);
  return style === "short" ? `${day} ${MONTHS[lang].short[month]} ${String(year % 100).padStart(2, "0")}` : `${day} ${MONTHS[lang].long[month]} ${year}`;
}

/** "พฤศจิกายน 2569", "November 2026": a month of a report, in Bangkok time. */
export function formatMonth(ms: number, lang: Locale): string {
  const { month, year } = bangkokDate(ms, lang);
  return `${MONTHS[lang].long[month]} ${year}`;
}

export function formatDayMonth(ms: number, lang: Locale): string {
  const { day, month } = bangkokDate(ms, lang);
  return `${day} ${MONTHS[lang].short[month]}`;
}

/** "15:30:07": every time staff read carries its seconds (money is matched to the second). */
export function formatClock(ms: number): string {
  const t = new Date(ms + BANGKOK);
  return `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}:${String(t.getUTCSeconds()).padStart(2, "0")}`;
}

export function formatDateTime(ms: number, lang: Locale): string {
  return `${formatDate(ms, lang)} ${formatClock(ms)}`;
}

type Span = { startMs: number; endMs: number; whole: boolean };

/**
 * The dates a range covers, in words: one day "4 พฤศจิกายน 2569", days "1 พ.ย. 69 ถึง 5 พ.ย. 69", or to the
 * minute when it starts or ends within a day, "4 พ.ย. 69 08:00 ถึง 4 พ.ย. 69 19:59" (its last minute, counted
 * in full). `template` is admin.shell.period.range.
 */
export function formatRange(r: Span, lang: Locale, template: string): string {
  const last = r.endMs - 60_000;
  if (!r.whole) {
    const at = (ms: number) => `${formatDate(ms, lang)} ${formatClock(ms).slice(0, 5)}`;
    return fmt(template, { from: at(r.startMs), to: at(last) });
  }
  const from = formatDate(r.startMs, lang);
  const to = formatDate(last, lang);
  return from === to ? formatDate(r.startMs, lang, "long") : fmt(template, { from, to });
}

/** A range's preset and its dates, "7 วัน · 29 ต.ค. 69 ถึง 4 พ.ย. 69"; a custom range by its dates alone. `labels` is admin.shell.period. */
export function formatPeriod(r: Span & { period: string }, lang: Locale, labels: { presets: Record<string, string>; range: string }): string {
  const dates = formatRange(r, lang, labels.range);
  return r.period === "custom" ? dates : `${labels.presets[r.period] ?? r.period} · ${dates}`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * "2026-12-15 19:20:39": when money moved, to the second, in Bangkok time, written the way payment
 * gateways and bank statements write it (the Christian year, in every language), so staff can set the
 * two side by side. Deposits, withdrawals, money movements and reports use it.
 */
export function formatStamp(ms: number): string {
  const t = new Date(ms + BANGKOK);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())} ${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}:${pad2(t.getUTCSeconds())}`;
}
