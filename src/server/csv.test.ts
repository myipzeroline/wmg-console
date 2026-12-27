import { expect, test } from "vitest";
import type { ReportColumn } from "@/server/data/reports";
import { toCsv } from "./csv";

/*
 * The CSV every report downloads: the rows, then (when asked) a "รวม" line under the totalled columns and a
 * "สรุป" block with the screen's headline figures, so a file can be checked against the screen.
 * Stored units are hundredths of a credit, ten credits to the dollar: $1 = 1,000 units.
 */
const columns: ReportColumn[] = [
  { key: "at", label: "เวลา", kind: "datetime" },
  { key: "name", label: "สมาชิก", kind: "text" },
  { key: "amount", label: "จำนวน", kind: "baht", total: true },
];
const at = Date.UTC(2026, 11, 26, 3, 0); // 10:00 Bangkok
const rows = [
  { at, name: "Dara", amount: 150_000 },
  { at, name: "Sok", amount: 100_000 },
];
const lines = (csv: string) => {
  expect(csv.startsWith("﻿")).toBe(true);
  expect(csv.endsWith("\r\n")).toBe(true);
  return csv.slice(1, -2).split("\r\n");
};

test("without an ending, the file is the header and the rows, as before", () => {
  expect(lines(toCsv(columns, rows, "USD"))).toEqual(["เวลา,สมาชิก,จำนวน (USD)", "2026-12-26 10:00:00,Dara,150.00", "2026-12-26 10:00:00,Sok,100.00"]);
});

test("after the rows: a blank line, the totals under their columns, a blank line, then the summary with the period, each figure and why the file was cut", () => {
  const csv = toCsv(columns, rows, "USD", {
    totals: { amount: 250_000 },
    totalLabel: "รวม",
    summary: {
      word: "สรุป",
      title: "รายการฝากและถอน",
      period: "วันนี้",
      figures: [
        { key: "deposits", label: "ฝากสำเร็จ", value: 125_000, kind: "baht", sub: "58 รายการ" },
        { key: "margin", label: "อัตรากำไร", value: 0.125, kind: "pct", signed: true },
        { key: "pending", label: "รอตรวจ", value: 3, kind: "int", sub: "ฝาก 2 · ถอน 1" },
        { key: "average", label: "เฉลี่ยต่อคน", value: null, kind: "baht" },
      ],
      cut: "ไฟล์นี้มี 2 แถวแรกจากทั้งหมด 9 แถว",
    },
  });
  expect(lines(csv).slice(3)).toEqual([
    "",
    "รวม,,250.00",
    "",
    "สรุป,รายการฝากและถอน,วันนี้",
    "ฝากสำเร็จ (USD),125.00,58 รายการ",
    "อัตรากำไร (%),12.50,",
    "รอตรวจ,3,ฝาก 2 · ถอน 1",
    "เฉลี่ยต่อคน (USD),,",
    "ไฟล์นี้มี 2 แถวแรกจากทั้งหมด 9 แถว",
  ]);
});

test("the totals' word goes in the first column without a total", () => {
  const cols: ReportColumn[] = [
    { key: "n", label: "ครั้ง", kind: "int", total: true },
    { key: "who", label: "สมาชิก", kind: "text" },
  ];
  const csv = toCsv(cols, [{ n: 2, who: "Dara" }], "USD", { totals: { n: 2 }, totalLabel: "รวม" });
  expect(lines(csv)).toEqual(["ครั้ง,สมาชิก", "2,Dara", "", "2,รวม"]);
});

test("no rows: no totals line; the summary stays", () => {
  const csv = toCsv(columns, [], "USD", {
    totals: { amount: 0 },
    totalLabel: "รวม",
    summary: { word: "สรุป", title: "รายการฝากและถอน", period: "วันนี้", figures: [{ key: "n", label: "จำนวนรายการ", value: 0, kind: "int" }] },
  });
  expect(lines(csv)).toEqual(["เวลา,สมาชิก,จำนวน (USD)", "", "สรุป,รายการฝากและถอน,วันนี้", "จำนวนรายการ,0,"]);
});

test("labels, periods and sub-lines that start like a formula never run in a spreadsheet", () => {
  const csv = toCsv(columns, [], "USD", {
    summary: { word: "สรุป", title: "=HYPERLINK(1)", period: "+1", figures: [{ key: "x", label: "@x", value: 1, kind: "int", sub: "-2" }], cut: "=cmd" },
  });
  expect(lines(csv).slice(1)).toEqual(["", "สรุป,'=HYPERLINK(1),'+1", "'@x,1,'-2", "'=cmd"]);
});

test("money keeps the screen's third decimal when an amount has one (a tenth of a cent), two decimals otherwise", () => {
  const csv = toCsv(columns, [{ at, name: "Dara", amount: 1_255 }, { at, name: "Sok", amount: 1_250 }, { at, name: "Vi", amount: -1_001 }], "USD");
  expect(lines(csv).slice(1).map((l) => l.split(",").at(-1))).toEqual(["1.255", "1.25", "-1.001"]);
});

test("numbers carry commas between their thousands, as the screens show them (and are quoted for it), in the rows, the totals and the summary", () => {
  const cols: ReportColumn[] = [
    { key: "amount", label: "จำนวน", kind: "baht", total: true },
    { key: "n", label: "ครั้ง", kind: "int", total: true },
    { key: "c", label: "เครดิต", kind: "credits" },
  ];
  const csv = toCsv(cols, [{ amount: 1_234_567_500, n: 12_345, c: 123_456_789 }, { amount: -1_500_000, n: 999, c: 50_000 }], "USD", {
    totals: { amount: 1_233_067_500, n: 13_344 },
    totalLabel: "รวม",
    summary: { word: "สรุป", title: "t", period: "p", figures: [{ key: "x", label: "ฝาก", value: 2_500_000, kind: "baht" }] },
  });
  expect(lines(csv)).toEqual([
    "จำนวน (USD),ครั้ง,เครดิต",
    '"1,234,567.50","12,345","1,234,567.89"',
    '"-1,500.00",999,500.00',
    "",
    '"1,233,067.50","13,344",รวม',
    "",
    "สรุป,t,p",
    'ฝาก (USD),"2,500.00",',
  ]);
});

test("a further table follows the main one and its totals, before the summary: its title, heading and rows, and a line when cut", () => {
  const csv = toCsv(columns, rows, "USD", {
    totals: { amount: 250_000 },
    totalLabel: "รวม",
    parts: [
      {
        title: "รายการทั้งหมด",
        columns: [
          { key: "name", label: "สมาชิก", kind: "text" },
          { key: "amount", label: "ยอด", kind: "baht" },
        ],
        rows: [{ name: "Dara", amount: -25_000 }],
        cut: "ไฟล์นี้มี 1 แถวแรกจากทั้งหมด 3 แถว",
      },
    ],
    summary: { word: "สรุป", title: "สรุปยอดฝากถอน", period: "วันนี้", figures: [{ key: "n", label: "จำนวนรายการ", value: 3, kind: "int" }] },
  });
  expect(lines(csv).slice(3)).toEqual([
    "",
    "รวม,,250.00",
    "",
    "รายการทั้งหมด",
    "สมาชิก,ยอด (USD)",
    "Dara,-25.00",
    "ไฟล์นี้มี 1 แถวแรกจากทั้งหมด 3 แถว",
    "",
    "สรุป,สรุปยอดฝากถอน,วันนี้",
    "จำนวนรายการ,3,",
  ]);
});
