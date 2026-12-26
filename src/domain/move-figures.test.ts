import { expect, test } from "vitest";
import th from "@/i18n/locales/th";
import { moveFigures } from "./move-figures";

/*
 * ธุรกรรมทั้งหมด's headline figures: each part of the money adds up on its own (members' wallets, game credit,
 * the website's bank accounts, points never mix). Stored units are hundredths of a credit: $1 = 1,000 units.
 */
const tallies = {
  wallet: { n: 5, inflow: 150_000, outflow: -50_000 },
  game: { n: 10, inflow: 20_000, outflow: -30_000 },
  bank: { n: 2, inflow: 100_000, outflow: -40_000 },
  points: { n: 3, inflow: 30, outflow: -20 },
};

test("every part: one tile each with its net and what came in and went out; the website's own bank accounts and its game result are signed", () => {
  expect(moveFigures(tallies, "all", th)).toEqual([
    { key: "wallet", label: "กระเป๋าสมาชิก", value: 100_000, kind: "baht", sub: "เข้า $150.00 · ออก $50.00 · 5 รายการ" },
    // The game credit moved is the members' game result; its tile reads as the website's (as the bets report's headline does), so red means the website lost.
    { key: "game", label: "เครดิตเกมส์", value: 10_000, kind: "baht", signed: true, sub: "ได้เสีย (เว็บ) · แทง $30.00 · จ่าย $20.00 · 10 รายการ" },
    { key: "bank", label: "บัญชีธนาคารเว็บ", value: 60_000, kind: "baht", signed: true, sub: "เข้า $100.00 · ออก $40.00 · 2 รายการ" },
    { key: "points", label: "แต้ม", value: 10, kind: "int", sub: "เข้า 30 · ออก 20 · 3 รายการ" },
  ]);
});

test("a part not there (its table missing, or not in view) has no tile", () => {
  expect(moveFigures({ wallet: tallies.wallet }, "all", th).map((f) => f.key)).toEqual(["wallet"]);
});

test("one part: what came in, what went out, the net and how many", () => {
  expect(moveFigures({ points: tallies.points }, "points", th)).toEqual([
    { key: "in", label: "เงินเข้า", value: 30, kind: "int" },
    { key: "out", label: "เงินออก", value: -20, kind: "int" },
    { key: "net", label: "สุทธิ", value: 10, kind: "int" },
    { key: "rows", label: "จำนวนรายการ", value: 3, kind: "int" },
  ]);
  expect(moveFigures({ bank: tallies.bank }, "bank", th).find((f) => f.key === "net")).toEqual({ key: "net", label: "สุทธิ", value: 60_000, kind: "baht", signed: true });
});

test("the game part alone: the stakes taken, what was paid, the website's result and how many, as the bets report reads them", () => {
  expect(moveFigures({ game: tallies.game }, "game", th)).toEqual([
    { key: "bet", label: "แทง", value: 30_000, kind: "baht" },
    { key: "payout", label: "จ่าย", value: 20_000, kind: "baht" },
    { key: "web", label: "ได้เสีย (เว็บ)", value: 10_000, kind: "baht", signed: true },
    { key: "rows", label: "จำนวนรายการ", value: 10, kind: "int" },
  ]);
});
