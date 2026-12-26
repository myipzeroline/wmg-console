import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ReportFigure } from "@/domain/report-figures";
import { ReportFigures } from "./report-figures";

/* A report's headline figures as the page draws them: in sections when they have groups, as one strip when they don't. */
const html = (figures: ReportFigure[]) => renderToStaticMarkup(createElement(ReportFigures, { figures }));

test("figures in groups: each group's heading, then its own tiles, in the order given", () => {
  const h = html([
    { key: "in", label: "ฝากเข้า", value: 1_000, kind: "int", group: "เงินเข้า-ออก" },
    { key: "out", label: "ถอนออก", value: 500, kind: "int", group: "เงินเข้า-ออก" },
    { key: "auto", label: "เข้าอัตโนมัติ", value: 900, kind: "int", group: "ฝากแยกตามวิธี" },
  ]);
  expect(h.match(/<h2/g)).toHaveLength(2);
  expect(h.match(/<dl/g)).toHaveLength(2);
  const at = (text: string) => h.indexOf(text);
  expect(at("เงินเข้า-ออก")).toBeLessThan(at("ฝากเข้า"));
  expect(at("ถอนออก")).toBeLessThan(at("ฝากแยกตามวิธี"));
  expect(at("ฝากแยกตามวิธี")).toBeLessThan(at("เข้าอัตโนมัติ"));
});

test("figures without groups: one strip and no heading, as every report had", () => {
  const h = html([
    { key: "a", label: "A", value: 1, kind: "int" },
    { key: "b", label: "B", value: 2, kind: "int" },
  ]);
  expect(h).not.toContain("<h2");
  expect(h.match(/<dl/g)).toHaveLength(1);
});
