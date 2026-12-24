import { expect, test } from "vitest";
import { parseBetLimit } from "@/domain/bet-limits";
import en from "./locales/en";
import th from "./locales/th";
import { betLimitProblemText } from "./labels";

const problem = (r: ReturnType<typeof parseBetLimit>) => {
  if (r.ok) throw new Error("expected a problem");
  return r;
};

test("a bet-limit problem names the field and, out of range, the range AMB allows for the product", () => {
  const ga = en.admin.content.games;
  const muay = { min_bet: "10", max_bet: "5000", max_bet_per_match: "1000", min_bet_step: "10", max_bet_step: "1000", max_bet_per_match_step: "1000" };
  expect(betLimitProblemText(ga, "MUAYPAKYOK", problem(parseBetLimit("MUAYPAKYOK", "custom", { fields: muay })))).toBe(
    "Maximum bet must be between 10 and 1,000 credits",
  );
  expect(betLimitProblemText(ga, "UFABET", problem(parseBetLimit("UFABET", "custom", { fields: { min_bet: "30" } })))).toBe("Enter Maximum bet");
  expect(betLimitProblemText(ga, "SAGAME", problem(parseBetLimit("SAGAME", "group", { group: "0" })))).toBe(ga.betLimitErrors.group);
  expect(betLimitProblemText(th.admin.content.games, "UFABET", problem(parseBetLimit("UFABET", "custom", { fields: { min_bet: "90", max_bet: "50" } })))).toBe(
    "เดิมพันต่ำสุด ต้องไม่มากกว่ายอดสูงสุด",
  );
});
