/**
 * Where members say they heard of the site: a list staff keep (Sign-up sources page), members pick one when they
 * sign up (and staff when they sign a customer up), and the sign-up sources report counts what each brought in.
 * The member site keeps a copy of this file (src/lib/signup-sources.ts there); change both together. Pure.
 */

export const SOURCE_NAME_MAX = 60;
/** The languages a source may have a name in besides its own (Thai, the site's default). */
export const SOURCE_LANGS = ["en", "km", "lo", "my"] as const;
export type SourceLang = (typeof SOURCE_LANGS)[number];
export type SourceI18n = Partial<Record<SourceLang, string>>;

export interface SourceInput {
  name: string;
  i18n: SourceI18n;
  active: boolean;
}

const isLang = (v: string): v is SourceLang => (SOURCE_LANGS as readonly string[]).includes(v);

/** The form as it will be saved, or what is wrong with it. */
export function cleanSource(input: unknown): { ok: true; value: SourceInput } | { ok: false; error: "name" | "i18n" } {
  const v = (input ?? {}) as { name?: unknown; i18n?: unknown; active?: unknown };
  const name = typeof v.name === "string" ? v.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > SOURCE_NAME_MAX) return { ok: false, error: "name" };
  const i18n: SourceI18n = {};
  if (v.i18n && typeof v.i18n === "object") {
    for (const [lang, text] of Object.entries(v.i18n as Record<string, unknown>)) {
      if (!isLang(lang) || typeof text !== "string") continue;
      const t = text.trim().replace(/\s+/g, " ");
      if (t.length > SOURCE_NAME_MAX) return { ok: false, error: "i18n" };
      if (t) i18n[lang] = t;
    }
  }
  return { ok: true, value: { name, i18n, active: v.active !== false } };
}

/** The stored translations (signup_sources.i18n), only languages it has and names that are there. */
export function readSourceI18n(raw: string | null | undefined): SourceI18n {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: SourceI18n = {};
    for (const [lang, text] of Object.entries(parsed ?? {})) if (isLang(lang) && typeof text === "string" && text.trim()) out[lang] = text.trim();
    return out;
  } catch {
    return {};
  }
}

/** A source's name in a language, its own name when it has none there. */
export const sourceName = (s: { name: string; i18n: SourceI18n }, lang: string): string => (isLang(lang) ? s.i18n[lang] : undefined) ?? s.name;
