import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ReportColumn, RowTone, StateTone } from "@/server/data/reports";
import { ReportGrid } from "./report-grid";

/* รายการฝากและถอน's rows as the page draws them: money out in red words, a refused request muted with its money struck through, each state a badge. */
const columns: ReportColumn[] = [
  { key: "kind", label: "ประเภท", kind: "text" },
  { key: "amount", label: "ยอด", kind: "baht" },
  { key: "status", label: "สถานะ", kind: "text", state: true },
];
const rows = [
  { kind: "ฝาก", amount: 2_000, status: "อนุมัติ" },
  { kind: "ถอน", amount: 20_000, status: "อนุมัติ" },
  { kind: "ถอน", amount: 7_100, status: "ปฏิเสธ" },
];
const html = (o: { rowTones?: (RowTone | null)[]; stateTones?: (StateTone | null)[] }) =>
  renderToStaticMarkup(createElement(ReportGrid, { columns, rows, totals: {}, cut: false, lang: "th", totalLabel: "รวม", emptyText: "-", ...o }));
const bodyRows = (h: string) => h.slice(h.indexOf("<tbody")).split("<tr").slice(1);

test("a refused row's words are muted, its money struck through, its state a red badge; money out keeps its red words", () => {
  const h = html({ rowTones: [null, "out", "void"], stateTones: ["done", "done", "refused"] });
  const [deposit, out, refused] = bodyRows(h);
  expect(deposit).not.toMatch(/row-(out|void)/);
  expect(out).toContain('class="row-out"');
  expect(refused).toContain('class="row-void"');
  // Only the refused row's money is struck through.
  expect(refused).toContain("line-through");
  expect(deposit + out).not.toContain("line-through");
  // The states as the deposits list colours them: two approved in green, the refusal in red.
  expect(h.match(/bg-success-soft/g)).toHaveLength(2);
  expect(h.match(/bg-danger-soft/g)).toHaveLength(1);
  expect(refused).toMatch(/bg-danger-soft[^>]*>ปฏิเสธ</);
});

test("without state tones a state column is plain words, as every other report's columns are", () => {
  const h = html({});
  expect(h).not.toMatch(/bg-(success|danger|warning)-soft/);
  expect(h).toContain(">ปฏิเสธ<");
});
