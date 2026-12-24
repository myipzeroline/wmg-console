import { describe, expect, test } from "vitest";
import { DEFAULT_TICKER, cleanTicker, fromBkkInput, interleave, liveNotes, mixNotes, noteText, quickness, tickerNotes, toBkkInput, type TickerNote } from "./ticker";

const note = (over: Partial<TickerNote> = {}): TickerNote => ({ id: "a1", text: "ธนาคาร ABA ปิดปรับปรุง", i18n: {}, from: null, until: null, on: true, ...over });

describe("ticker settings from the back-office form", () => {
  test("keeps a valid form as it is", () => {
    const input = { ...DEFAULT_TICKER, deposit: false, minWithdraw: 1_000_00, hours: 72, notes: [note({ i18n: { en: "ABA Bank maintenance" } })] };
    expect(cleanTicker(input)).toEqual({ ok: true, ticker: input });
  });

  test("falls back to the defaults for missing or broken fields and keeps amounts in range", () => {
    const r = cleanTicker({ withdraw: "yes", minDeposit: -5, minReward: 5_000_000_00, hours: 5, notes: "x" });
    expect(r).toEqual({ ok: true, ticker: { ...DEFAULT_TICKER, minDeposit: 0, minReward: 1_000_000_00, notes: [] } });
    expect(cleanTicker(null)).toEqual({ ok: true, ticker: { ...DEFAULT_TICKER, notes: [] } });
  });

  test("tidies a message: one line, at most 160 characters, empty translations dropped", () => {
    const long = "ก".repeat(200);
    const r = cleanTicker({ notes: [note({ text: "  ฝากถอน\n 24 ชม.  ", i18n: { en: "  ", lo: long, xx: "no" } as TickerNote["i18n"] })] });
    expect(r.ok && r.ticker.notes?.[0]).toEqual(note({ text: "ฝากถอน 24 ชม.", i18n: { lo: "ก".repeat(160) } }));
  });

  test("a message needs its Thai text, and its end after its start", () => {
    expect(cleanTicker({ notes: [note(), note({ id: "b", text: " " })] })).toEqual({ ok: false, error: "noteEmpty", note: 2 });
    expect(cleanTicker({ notes: [note({ from: 2_000, until: 1_000 })] })).toEqual({ ok: false, error: "noteRange", note: 1 });
  });

  test("keeps at most 10 messages, each with its own id", () => {
    const r = cleanTicker({ notes: Array.from({ length: 12 }, () => note({ id: "same" })) });
    const ids = r.ok ? (r.ticker.notes ?? []).map((n) => n.id) : [];
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
  });
});

describe("which messages show", () => {
  test("until staff save the ticker page, the old home-page announcement stands in", () => {
    const site = { announcement: "ฝากออโต้", announcementI18n: { en: "Auto deposit" } };
    expect(tickerNotes(DEFAULT_TICKER, site)).toEqual([{ id: "home", text: "ฝากออโต้", i18n: { en: "Auto deposit" }, from: null, until: null, on: true }]);
    expect(tickerNotes(DEFAULT_TICKER, { announcement: " " })).toEqual([]);
    expect(tickerNotes({ ...DEFAULT_TICKER, notes: [] }, site)).toEqual([]);
  });

  test("shows a message that is on, within its time", () => {
    const notes = [note({ id: "on" }), note({ id: "off", on: false }), note({ id: "later", from: 2_000 }), note({ id: "over", until: 1_000 }), note({ id: "now", from: 1_000, until: 2_000 })];
    expect(liveNotes(notes, 1_500).map((n) => n.id)).toEqual(["on", "now"]);
    expect(liveNotes(notes, 2_000).map((n) => n.id)).toEqual(["on", "later"]);
  });

  test("speaks the visitor's language, Thai when there is no translation", () => {
    const n = note({ i18n: { en: "Maintenance" } });
    expect(noteText(n, "en")).toBe("Maintenance");
    expect(noteText(n, "km")).toBe("ธนาคาร ABA ปิดปรับปรุง");
    expect(noteText(n, "th")).toBe("ธนาคาร ABA ปิดปรับปรุง");
  });
});

describe("the order of the ticker", () => {
  test("takes the kinds in turn, newest first, up to the cap", () => {
    expect(interleave([["w1", "w2", "w3"], ["d1"], [], ["s1", "s2"]], 5)).toEqual(["w1", "d1", "s1", "w2", "s2"]);
    expect(interleave([["w1", "w2", "w3"], ["d1"]], 10)).toEqual(["w1", "d1", "w2", "w3"]);
  });

  test("messages lead, and come round again halfway through a long run", () => {
    const events = Array.from({ length: 12 }, (_, i) => `e${i + 1}`);
    expect(mixNotes(["e1", "e2"], ["n"])).toEqual(["n", "e1", "e2"]);
    expect(mixNotes(events, ["n"])).toEqual(["n", ...events.slice(0, 6), "n", ...events.slice(6)]);
    expect(mixNotes(events, [])).toEqual(events);
  });
});

describe("how fast it went", () => {
  test("seconds under a minute, minutes under an hour, nothing beyond", () => {
    expect(quickness(9_400)).toEqual({ unit: "s", n: 9 });
    expect(quickness(200)).toEqual({ unit: "s", n: 1 });
    expect(quickness(4 * 60_000 + 20_000)).toEqual({ unit: "m", n: 4 });
    expect(quickness(59 * 60_000 + 50_000)).toEqual({ unit: "m", n: 59 });
    expect(quickness(60 * 60_000)).toBeNull();
    expect(quickness(-5)).toBeNull();
    expect(quickness(Number.NaN)).toBeNull();
  });
});

describe("date and time fields (Bangkok time)", () => {
  test("reads and writes the browser's datetime-local value in Bangkok time", () => {
    const ms = Date.UTC(2026, 11, 12, 16, 0);
    expect(fromBkkInput("2026-12-12T23:00")).toBe(ms);
    expect(toBkkInput(ms)).toBe("2026-12-12T23:00");
    expect(fromBkkInput("")).toBeNull();
    expect(fromBkkInput("2026-13-40T99:00")).toBeNull();
    expect(toBkkInput(null)).toBe("");
  });
});
