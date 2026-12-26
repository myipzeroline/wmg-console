import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatNumber } from "@/i18n/format";
import { money } from "./confirm";
import type { MoveKind } from "./money-lists";
import type { FigureKind, ReportFigure } from "./report-figures";

/** One part of the money over a filter: how many moves, what came in (above zero), what went out (below zero). */
export type MoveTally = { n: number; inflow: number; outflow: number };
type Part = Exclude<MoveKind, "all">;
const PARTS: readonly Part[] = ["wallet", "game", "bank", "points"];

/**
 * ธุรกรรมทั้งหมด's headline figures. Its parts never add together (members' wallets, game credit, the website's
 * own bank accounts, points), so all of them show a tile each, its net with what came in and went out; one part
 * picked shows that part's in, out, net and count. The website's own results are signed: its bank accounts, and
 * the game credit, which moves as the members' game result and so reads turned round (stakes taken less what was
 * paid, as the bets report's headline reads it), so that red always means the website lost.
 */
export function moveFigures(tallies: Partial<Record<Part, MoveTally>>, view: MoveKind, t: Dict): ReportFigure[] {
  const rp = t.admin.reports;
  const kind = (k: Part): FigureKind => (k === "points" ? "int" : "baht");
  const text = (k: Part, v: number) => (k === "points" ? formatNumber(v) : money(v));
  const entries = (n: number) => fmt(rp.adjust.tiles.entries, { n: formatNumber(n) });
  const web = rp.providers.cols.houseWin;
  const bet = rp.bets.cols;
  if (view === "all") {
    return PARTS.flatMap((k): ReportFigure[] => {
      const x = tallies[k];
      if (!x) return [];
      const label = t.admin.ops.money.all.kinds[k];
      if (k === "game")
        return [
          { key: k, label, value: -(x.inflow + x.outflow), kind: "baht", signed: true, sub: `${web} · ${bet.bet} ${money(-x.outflow)} · ${bet.payout} ${money(x.inflow)} · ${entries(x.n)}` },
        ];
      const sub = `${fmt(rp.sum.inOut, { in: text(k, x.inflow), out: text(k, -x.outflow) })} · ${entries(x.n)}`;
      return [{ key: k, label, value: x.inflow + x.outflow, kind: kind(k), ...(k === "bank" ? { signed: true } : {}), sub }];
    });
  }
  const x = tallies[view] ?? { n: 0, inflow: 0, outflow: 0 };
  if (view === "game")
    return [
      { key: "bet", label: bet.bet, value: -x.outflow, kind: "baht" },
      { key: "payout", label: bet.payout, value: x.inflow, kind: "baht" },
      { key: "web", label: web, value: -(x.inflow + x.outflow), kind: "baht", signed: true },
      { key: "rows", label: rp.sum.rows, value: x.n, kind: "int" },
    ];
  return [
    { key: "in", label: rp.sum.moneyIn, value: x.inflow, kind: kind(view) },
    { key: "out", label: rp.sum.moneyOut, value: x.outflow, kind: kind(view) },
    { key: "net", label: rp.adjust.tiles.net, value: x.inflow + x.outflow, kind: kind(view), ...(view === "bank" ? { signed: true } : {}) },
    { key: "rows", label: rp.sum.rows, value: x.n, kind: "int" },
  ];
}
