import { expect, test } from "vitest";
import { NOW_REPORTS, OPENING_PERIOD, REPORT_EXTRA, REPORT_MENUS, REPORTS, isReportId } from "./reports";

test("every report sits in exactly one menu, and every menu's report exists", () => {
  const placed = Object.values(REPORT_MENUS).flat();
  expect([...placed].sort()).toEqual([...REPORTS].sort());
  expect(new Set(placed).size).toBe(placed.length);
});

test("the menus: money (the day's money first), members, promotions, activities (each one's records, to check), games; the staff report with the audit log", () => {
  expect(REPORT_MENUS).toEqual({
    money: ["cashsummary", "daily", "monthly", "expenses", "finance", "topmoney"],
    members: ["registrations", "sources", "signupsources", "referrers", "firstdeposits", "nodeposit", "turnover", "players", "memberedits", "signins"],
    promotions: ["promotions", "promoclaims", "vouchers", "rewards", "commissions", "weeklycashback"],
    activities: ["activities", "wheel", "checkins", "missions", "redemptions", "levelups", "welcome", "points", "tournament"],
    games: ["bets", "providers"],
    team: ["staff"],
  });
});

test("the turnover still owed is about now: no period to pick", () => {
  expect(NOW_REPORTS).toEqual(["turnover"]);
});

test("reports over months or a member list open on a longer period than today", () => {
  expect(OPENING_PERIOD).toEqual({
    monthly: "year",
    expenses: "month",
    topmoney: "30d",
    sources: "30d",
    firstdeposits: "30d",
    nodeposit: "30d",
    memberedits: "7d",
    signins: "7d",
    points: "7d",
    wheel: "7d",
    checkins: "7d",
    missions: "7d",
    redemptions: "7d",
    levelups: "7d",
    welcome: "7d",
    promoclaims: "7d",
    vouchers: "7d",
    commissions: "7d",
  });
});

test("who did what needs the audit log; what members changed and their sign-ins need the members' pages", () => {
  expect(REPORT_EXTRA).toEqual({ staff: "audit.view", memberedits: "members.view", signins: "members.view" });
});

test("report ids are checked against the list", () => {
  expect(isReportId("monthly")).toBe(true);
  expect(isReportId("all")).toBe(false);
  expect(isReportId(undefined)).toBe(false);
});
