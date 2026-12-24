import { describe, expect, test } from "vitest";
import { cleanSource, readSourceI18n, sourceName } from "./signup-sources";

describe("a sign-up source staff keep", () => {
  test("a name of 1 to 60 characters, other languages optional, on by default", () => {
    expect(cleanSource({ name: "  Facebook  " })).toEqual({ ok: true, value: { name: "Facebook", i18n: {}, active: true } });
    expect(cleanSource({ name: "เพื่อนแนะนำ", i18n: { en: " A friend ", km: "មិត្តភក្តិណែនាំ", xx: "?" }, active: false })).toEqual({
      ok: true,
      value: { name: "เพื่อนแนะนำ", i18n: { en: "A friend", km: "មិត្តភក្តិណែនាំ" }, active: false },
    });
    expect(cleanSource({ name: " " })).toEqual({ ok: false, error: "name" });
    expect(cleanSource({ name: "x".repeat(61) })).toEqual({ ok: false, error: "name" });
    expect(cleanSource({ name: "Facebook", i18n: { en: "x".repeat(61) } })).toEqual({ ok: false, error: "i18n" });
  });

  test("shown in the visitor's language, in its own name when there is none", () => {
    const s = { name: "เพื่อนแนะนำ", i18n: { en: "A friend" } };
    expect(sourceName(s, "en")).toBe("A friend");
    expect(sourceName(s, "km")).toBe("เพื่อนแนะนำ");
    expect(sourceName(s, "th")).toBe("เพื่อนแนะนำ");
  });

  test("its stored translations, whatever was stored", () => {
    expect(readSourceI18n('{"en":"A friend","km":"","de":"x"}')).toEqual({ en: "A friend" });
    expect(readSourceI18n("not json")).toEqual({});
    expect(readSourceI18n(null)).toEqual({});
  });
});
