import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { Locale } from "./config";
import { fmt, formatDate, formatDateTime, formatDayMonth, formatMonth, formatPeriod, formatRange, formatStamp } from "./format";

/**
 * Browsers ship partial locale data: desktop Chrome formats Lao, Burmese, and Khmer dates in
 * English. A date rendered on the server and again in the browser must still come out identical,
 * or React throws a hydration error and the page shows English month names. So the formatter must
 * not depend on the runtime's locale data. Stub Intl.DateTimeFormat to always answer in English.
 */
const RealDTF = Intl.DateTimeFormat;
beforeAll(() => {
  // A plain function (not an arrow) so the code under test can still call it with `new`.
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (_locale?: unknown, options?: Intl.DateTimeFormatOptions) {
    return new RealDTF("en-US", options);
  } as unknown as typeof Intl.DateTimeFormat);
});
afterAll(() => vi.restoreAllMocks());

// 16 November 2026, 15:30 in Bangkok.
const nov16 = Date.UTC(2026, 10, 16, 8, 30);

const expected: Record<Locale, { short: string; long: string; dayMonth: string; month: string }> = {
  th: { short: "16 พ.ย. 69", long: "16 พฤศจิกายน 2569", dayMonth: "16 พ.ย.", month: "พฤศจิกายน 2569" },
  en: { short: "16 Nov 26", long: "16 November 2026", dayMonth: "16 Nov", month: "November 2026" },
  lo: { short: "16 ພ.ຈ. 26", long: "16 ພະຈິກ 2026", dayMonth: "16 ພ.ຈ.", month: "ພະຈິກ 2026" },
  my: { short: "16 နို 26", long: "16 နိုဝင်ဘာ 2026", dayMonth: "16 နို", month: "နိုဝင်ဘာ 2026" },
  km: { short: "16 វិច្ឆិកា 26", long: "16 វិច្ឆិកា 2026", dayMonth: "16 វិច្ឆិកា", month: "វិច្ឆិកា 2026" },
};

describe.each(Object.entries(expected))("%s dates", (lang, want) => {
  test("read the same without the runtime's locale data", () => {
    expect(formatDate(nov16, lang as Locale)).toBe(want.short);
    expect(formatDate(nov16, lang as Locale, "long")).toBe(want.long);
    expect(formatDayMonth(nov16, lang as Locale)).toBe(want.dayMonth);
    expect(formatMonth(nov16, lang as Locale)).toBe(want.month);
  });
});

test("dates and times are Bangkok time, whatever the machine's time zone", () => {
  // 00:30 on 1 January 2027 in Bangkok is still 31 December in UTC.
  const newYear = Date.UTC(2026, 11, 31, 17, 30);
  expect(formatDateTime(newYear, "en")).toBe("1 Jan 27 00:30:00");
  expect(formatDate(newYear, "th", "long")).toBe("1 มกราคม 2570");
  expect(formatMonth(newYear, "en")).toBe("January 2027");
});

test("a money record's moment: the date as a payment gateway writes it, to the second, in Bangkok time", () => {
  // 19:20:39 on 15 December 2026 in Bangkok
  expect(formatStamp(Date.UTC(2026, 11, 15, 12, 20, 39, 999))).toBe("2026-12-15 19:20:39");
  // the Christian year in every language, and a new day at midnight in Bangkok, not UTC
  expect(formatStamp(Date.UTC(2026, 11, 31, 17, 0, 5))).toBe("2027-01-01 00:00:05");
});

test("a range in words: one day, days, or to the minute when it starts or ends within a day", () => {
  const per = { presets: { today: "วันนี้", "7d": "7 วัน" }, range: "{from} ถึง {to}" };
  const day = Date.UTC(2026, 10, 15, 17, 0); // 16 November, 00:00 in Bangkok
  const H = 3_600_000;
  expect(formatPeriod({ startMs: day, endMs: day + 24 * H, whole: true, period: "today" }, "th", per)).toBe("วันนี้ · 16 พฤศจิกายน 2569");
  expect(formatPeriod({ startMs: day - 6 * 24 * H, endMs: day + 24 * H, whole: true, period: "7d" }, "th", per)).toBe("7 วัน · 10 พ.ย. 69 ถึง 16 พ.ย. 69");
  // The last minute shown is the one the range counts in full: up to 20:00 reads "19:59".
  expect(formatPeriod({ startMs: day + 8 * H, endMs: day + 20 * H, whole: false, period: "custom" }, "th", per)).toBe("16 พ.ย. 69 08:00 ถึง 16 พ.ย. 69 19:59");
  expect(formatRange({ startMs: day - 4 * H, endMs: day + 8 * H, whole: false }, "en", "{from} to {to}")).toBe("15 Nov 26 20:00 to 16 Nov 26 07:59");
});

test("a number filled into words carries commas between its thousands, as every figure on screen does; text stays as given", () => {
  expect(fmt("{n} แถว", { n: 12_345 })).toBe("12,345 แถว");
  expect(fmt("{n} คน", { n: 5 })).toBe("5 คน");
  expect(fmt("{from}–{to} จาก {n}", { from: 1_001, to: 1_050, n: 12_345 })).toBe("1,001–1,050 จาก 12,345");
  expect(fmt("{n}", { n: -1_234_567 })).toBe("-1,234,567");
  // An identifier or a year is given as text, and keeps no commas.
  expect(fmt("ปีใหม่ {year}", { year: "2027" })).toBe("ปีใหม่ 2027");
  expect(fmt("ลำดับ #{seq}", { seq: "10001" })).toBe("ลำดับ #10001");
});
