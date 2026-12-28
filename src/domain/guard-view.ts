/**
 * A member's credit guard condition as the member page shows it, judged by the main balance alone (credit-guard
 * guardState): Pussy888's and 918Kiss's credit is read only when an action is decided, and the condition itself is
 * recorded as ended then (services/credit-guard guarded). Pure.
 */
import { guardState, type GuardSettings } from "./credit-guard";

/**
 * "bound": it still holds; "games": the main balance is under the line and the games' credit decides at the next
 * action; "over": it no longer holds (the line, its turnover done, or the guard or its source switched off).
 * `turnoverGoes`: freed by the line (busted), so the turnover on record is cleared with it at the next action; a
 * condition over any other way keeps its turnover. `games`: the member has a Pussy888 or 918Kiss account.
 */
export function conditionView(
  g: GuardSettings,
  m: { source: string; main: number; turnover: number; capped: boolean; games: boolean },
): { status: "bound" | "games" | "over"; turnoverGoes: boolean } {
  const state = guardState(g, { source: m.source, credit: m.main, turnover: m.turnover, capped: m.capped });
  if (state.bound) return { status: "bound", turnoverGoes: false };
  if (state.release === "bust" && m.games) return { status: "games", turnoverGoes: false };
  return { status: "over", turnoverGoes: state.release === "bust" && m.turnover > 0 };
}
