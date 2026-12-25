import { describe, expect, test } from "vitest";
import { NAV_ITEMS } from "@/components/admin/nav-items";
import enDict from "@/i18n/locales/en";
import kmDict from "@/i18n/locales/km";
import thDict from "@/i18n/locales/th";
import { closedPages, manualFor } from ".";
import { manual as en } from "./en";
import { manual as km } from "./km";
import { manual as th } from "./th";
import type { Manual } from "./types";

const pagesOf = (m: Manual) => m.groups.flatMap((g) => g.pages);
const strings = (o: unknown): string[] => (typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(strings) : []);
/** The button and label names the guide quotes, “like this”. */
const quoted = (m: Manual) => [...new Set(strings(m).flatMap((s) => [...s.matchAll(/“([^”]+)”/g)].map((x) => x[1])))];

describe("the back-office user guide", () => {
  test("each language tells the same guide: the same sections, pages and links, in the same order, with as many steps", () => {
    const shape = (m: Manual) => ({
      start: [m.start.id, m.start.items.length],
      daily: [m.daily.id, m.daily.steps.length],
      groups: m.groups.map((g) => [g.id, g.pages.map((p) => [p.id, p.href, p.steps?.length ?? 0, p.careful?.length ?? 0])]),
      faq: [m.faq.id, m.faq.items.length],
    });
    expect(shape(en)).toEqual(shape(th));
    expect(shape(km)).toEqual(shape(th));
  });

  test("every menu page is explained (the reports in one entry), and every page it links to exists", () => {
    const linked = new Set(pagesOf(th).map((p) => p.href));
    const menu = NAV_ITEMS.map((i) => i.href).filter((h) => h !== "/manual" && (!h.startsWith("/reports/") || h === "/reports/daily"));
    expect(menu.filter((h) => !linked.has(h))).toEqual([]);
    const real = new Set([...NAV_ITEMS.map((i) => i.href), "/profile", "/security"]);
    expect([...linked].filter((h) => h !== null && !real.has(h))).toEqual([]);
  });

  test("every section and page has its own anchor", () => {
    const ids = [th.start.id, th.daily.id, th.faq.id, ...th.groups.map((g) => g.id), ...pagesOf(th).map((p) => p.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("the buttons and labels it quotes are the ones on screen, in each language", () => {
    for (const [m, dict] of [
      [th, thDict],
      [en, enDict],
      [km, kmDict],
    ] as const) {
      const screen = strings(dict).join("\n");
      expect(quoted(m).length).toBeGreaterThan(20);
      expect(quoted(m).filter((label) => !screen.includes(label.replace(/…/g, "").trim()))).toEqual([]);
    }
  });

  test("readers get it in their language; Lao readers in Thai, Burmese readers in English, told so", () => {
    expect(manualFor("th")).toEqual({ manual: th, notice: null });
    expect(manualFor("en")).toEqual({ manual: en, notice: null });
    expect(manualFor("km")).toEqual({ manual: km, notice: null });
    expect(manualFor("lo").manual).toBe(th);
    expect(manualFor("my").manual).toBe(en);
    for (const lang of ["lo", "my"] as const) expect(manualFor(lang).notice).toMatch(/\S/);
  });

  test("the pages a staff member can't open are marked; their own account pages never are", () => {
    // A cashier who sees deposits and withdrawals only.
    const closed = closedPages(th, ["/deposits", "/withdrawals", "/transactions"]);
    expect(closed).toEqual(expect.arrayContaining(["members-list", "reports-all", "all-transactions", "staff"]));
    expect(closed).not.toContain("deposits");
    expect(closed).not.toContain("withdrawals");
    expect(closed).not.toContain("transactions");
    expect(closed).not.toContain("profile");
    expect(closed).not.toContain("security");
    expect(
      closedPages(
        th,
        NAV_ITEMS.map((i) => i.href),
      ),
    ).toEqual([]);
  });
});
