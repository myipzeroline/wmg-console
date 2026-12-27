import "server-only";
import type { ReportFigure } from "@/domain/report-figures";
import { formatStamp } from "@/i18n/format";
import type { ReportColumn, ReportCell } from "@/server/data/reports";
import { CREDITS_PER_DOLLAR } from "@/lib/credits";

/** Bangkok time to the second, as the screens show it; a date alone is its first ten characters. */
const bkk = (ms: number, withTime: boolean) => (withTime ? formatStamp(ms) : formatStamp(ms).slice(0, 10));

/**
 * A plain number with commas between its thousands ("1,234,567.50"), as the screens show it. The cell is then
 * quoted, and a spreadsheet set to Thai, Khmer or English still reads it as a number.
 */
const grouped = (n: string) => n.replace(/^(-?)(\d+)/, (_, sign: string, whole: string) => sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ","));

/**
 * Dollars as a plain number, to the screen's own rule (formatBaht): two decimals, three when the amount has a
 * tenth of a cent, so a file reads to the same digit as the page. Whole numbers of units, without grouping commas.
 */
function dollars(units: number): string {
  const mills = Math.round((Math.abs(Math.trunc(units)) * 10) / CREDITS_PER_DOLLAR);
  const rest = mills % 1000;
  const cents = rest % 10 === 0 ? String(rest / 10).padStart(2, "0") : String(rest).padStart(3, "0");
  return grouped(`${units < 0 && mills > 0 ? "-" : ""}${Math.floor(mills / 1000)}.${cents}`);
}

/** One CSV cell. Text that a spreadsheet would run as a formula is neutralised with a leading quote. */
function cell(value: ReportCell, kind: ReportColumn["kind"]): string {
  if (value === null || value === undefined || value === "") return "";
  let out: string;
  switch (kind) {
    case "baht":
      out = dollars(Number(value));
      break;
    case "credits":
      out = grouped((Number(value) / 100).toFixed(2));
      break;
    case "int":
      out = grouped(String(Math.trunc(Number(value))));
      break;
    case "pct":
      out = (Number(value) * 100).toFixed(2);
      break;
    case "date":
      out = bkk(Number(value), false);
      break;
    case "datetime":
      out = bkk(Number(value), true);
      break;
    default:
      out = String(value);
      if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`;
  }
  return /[",\r\n]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
}

/** A heading as the file names it: money with its currency, a share with "%". */
const heading = (label: string, kind: ReportColumn["kind"], bahtUnit: string) =>
  cell(kind === "pct" ? `${label} (%)` : kind === "baht" ? `${label} (${bahtUnit})` : label, "text");

/**
 * What a file ends with, so it can be checked against the screen: a line of the column totals under their
 * columns, then a summary (its word, the report and the period on one line, one line per headline figure,
 * and why the file was cut when it was). Each part follows a blank line, which also keeps a spreadsheet's
 * table of rows apart from them.
 */
export interface CsvEnding {
  /** column totals by column key */
  totals?: Record<string, number>;
  /** the word in the totals line ("รวม"), in the first column without a total */
  totalLabel?: string;
  /** further tables, after the main one and its totals: each its title, heading and rows, and why it was cut */
  parts?: CsvPart[];
  summary?: { word: string; title: string; period: string; figures: ReportFigure[]; cut?: string | null };
}

/** A further table of the file (a report's part): its title line, its own heading, its rows, and a line when it was cut. */
export interface CsvPart {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  cut?: string | null;
}

const heads = (columns: ReportColumn[], bahtUnit: string) => columns.map((c) => heading(c.label, c.kind, bahtUnit)).join(",");
const lineOf = (columns: ReportColumn[], r: Record<string, ReportCell>) => columns.map((c) => cell(r[c.key] ?? null, c.kind)).join(",");

/** UTF-8 with BOM so Excel opens every script (Thai, Lao, Burmese, Khmer) correctly. */
export function toCsv(columns: ReportColumn[], rows: Record<string, ReportCell>[], bahtUnit: string, end: CsvEnding = {}): string {
  const head = heads(columns, bahtUnit);
  const body = rows.map((r) => lineOf(columns, r));
  const tail: string[] = [];
  const totals = end.totals ?? {};
  if (rows.length > 0 && columns.some((c) => c.key in totals)) {
    const labelAt = columns.findIndex((c) => !(c.key in totals));
    tail.push("", columns.map((c, i) => (c.key in totals ? cell(totals[c.key], c.kind) : i === labelAt ? cell(end.totalLabel ?? "", "text") : "")).join(","));
  }
  for (const p of end.parts ?? []) {
    tail.push("", cell(p.title, "text"), heads(p.columns, bahtUnit), ...p.rows.map((r) => lineOf(p.columns, r)));
    if (p.cut) tail.push(cell(p.cut, "text"));
  }
  const s = end.summary;
  if (s) {
    tail.push("", [s.word, s.title, s.period].map((x) => cell(x, "text")).join(","));
    for (const f of s.figures) tail.push([heading(f.label, f.kind, bahtUnit), cell(f.value, f.kind), cell(f.sub ?? "", "text")].join(","));
    if (s.cut) tail.push(cell(s.cut, "text"));
  }
  return `﻿${[head, ...body, ...tail].join("\r\n")}\r\n`;
}
