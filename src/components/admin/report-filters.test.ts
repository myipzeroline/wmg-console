import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import th from "@/i18n/locales/th";
import type { ReportFilter } from "@/domain/report-filters";

/*
 * The filter row as the page draws it, before any script: its links and its form are what keep the period with the
 * filters and the filters with the period. Next's Link is drawn as the plain link it becomes.
 */
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
const { ReportFilters } = await import("./report-filters");

const choices = {
  kinds: [
    { id: "deposit", label: "ฝาก" },
    { id: "withdraw", label: "ถอน" },
  ],
  statuses: [
    { id: "approved", label: "อนุมัติ" },
    { id: "rejected", label: "ปฏิเสธ" },
  ],
};
const html = (filter: ReportFilter) =>
  renderToStaticMarkup(createElement(ReportFilters, { id: "finance", basePath: "/reports/finance", keep: { period: "7d" }, filter, choices, words: th.admin.reports.filter }));

test("a view's chip keeps the period and the other filters; the chip for all drops the view alone", () => {
  const h = html({ kind: "deposit", status: "rejected", q: "Dara" });
  expect(h).toContain('href="/reports/finance?period=7d&amp;kind=withdraw&amp;status=rejected&amp;q=Dara"');
  expect(h).toContain('href="/reports/finance?period=7d&amp;status=rejected&amp;q=Dara"');
  expect(h).toContain('aria-current="true"');
});

test("the form sends the period and the view with what is picked, shows what is applied, and clearing keeps the period only", () => {
  const h = html({ kind: "deposit", status: "rejected", q: "Dara" });
  expect(h).toContain('<input type="hidden" name="period" value="7d"/>');
  expect(h).toContain('<input type="hidden" name="kind" value="deposit"/>');
  expect(h).toContain('<option value="rejected" selected="">ปฏิเสธ</option>');
  expect(h).toMatch(/name="q"[^>]*value="Dara"/);
  expect(h).toMatch(new RegExp(`<a href="/reports/finance\\?period=7d"[^>]*>${th.admin.reports.filter.clear}</a>`));
});

test("nothing applied: no clear link, and the period is still kept", () => {
  const h = html({});
  expect(h).not.toContain(th.admin.reports.filter.clear);
  expect(h).toContain('<input type="hidden" name="period" value="7d"/>');
});
