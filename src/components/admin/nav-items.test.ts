import { describe, expect, test } from "vitest";
import { REPORT_MENUS } from "@/domain/reports";
import type { Permission } from "@/domain/permissions";
import { allowedHrefs, landingPage, liveBadges, NAV, NAV_ITEMS, sectionBadge, sectionOf, visibleSections } from "./nav-items";

describe("the back-office menu: main menus with their pages", () => {
  test("ordered by how often staff need them: dashboard, deposits, withdrawals, looking up a reference, members first, then the reports", () => {
    expect(NAV.slice(0, 10).map((s) => s.key)).toEqual([
      "dashboard",
      "deposits",
      "withdrawals",
      "lookup",
      "members",
      "reportsMoney",
      "reportsMembers",
      "reportsPromo",
      "reportsActivity",
      "reportsGames",
    ]);
    expect(NAV.slice(-2).map((s) => s.key)).toEqual(["team", "manual"]);
  });

  test("the user guide: the last main menu, a single page every staff member may open", () => {
    expect(NAV.at(-1)).toMatchObject({ key: "manual", items: [{ href: "/manual", key: "manual", need: null }] });
    expect(allowedHrefs(() => false, false)).toEqual(["/manual"]);
    expect(sectionOf("/manual")).toBe("manual");
  });

  test("every page sits in exactly one main menu, once", () => {
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs).not.toContain("/whats-new");
    expect(hrefs).not.toContain("/news");
  });

  test("deposits and withdrawals are main menus of their own: one page each, with the count of what is not finished", () => {
    const deposits = NAV.find((s) => s.key === "deposits")!;
    const withdrawals = NAV.find((s) => s.key === "withdrawals")!;
    // Their count shows at 0 too (nothing waiting), unlike the other menus' counts.
    expect(deposits.items).toEqual([{ href: "/deposits", key: "deposits", need: "finance.view", badge: "deposits", showZero: true }]);
    expect(withdrawals.items).toEqual([{ href: "/withdrawals", key: "withdrawals", need: "finance.view", badge: "withdrawals", showZero: true }]);
    expect(NAV_ITEMS.filter((i) => i.showZero).map((i) => i.href)).toEqual(["/deposits", "/withdrawals"]);
    expect(sectionOf("/deposits")).toBe("deposits");
    expect(sectionOf("/withdrawals")).toBe("withdrawals");
    const counts = { deposits: 21, withdrawals: 34, game: 2, transfer: 5 };
    expect(sectionBadge(deposits, counts)).toBe(21);
    expect(sectionBadge(withdrawals, counts)).toBe(34);
  });

  test("looking up a reference a member sends: a main menu of its own, beside deposits and withdrawals", () => {
    expect(NAV.find((s) => s.key === "lookup")!.items).toEqual([{ href: "/lookup", key: "lookup", need: "finance.view" }]);
    expect(sectionOf("/lookup")).toBe("lookup");
  });

  test("the menu's counts: the poll's deposits and withdrawals when it read them after the page did, the page's otherwise", () => {
    const page = { badges: { deposits: 21, withdrawals: 34, game: 2, transfer: 5 }, at: 1_000 };
    // A colleague finished three deposits and a withdrawal since the page was drawn.
    expect(liveBadges(page, { deposits: 18, withdrawals: 33, at: 16_000 })).toEqual({ deposits: 18, withdrawals: 33, game: 2, transfer: 5 });
    // A poll from before the page was drawn again (an approval refreshed it) is old news.
    expect(liveBadges({ ...page, at: 20_000 }, { deposits: 18, withdrawals: 33, at: 16_000 })).toEqual(page.badges);
    expect(liveBadges(page, null)).toEqual(page.badges);
  });

  test("members: all members, then blocking them", () => {
    const members = NAV.find((s) => s.key === "members")!;
    expect(members.items.slice(0, 2).map((i) => i.href)).toEqual(["/members", "/blocklist"]);
  });

  test("dashboard: the overview (home), bank accounts, Payment Gateway, point activities, tournament", () => {
    const dashboard = NAV.find((s) => s.key === "dashboard")!;
    expect(dashboard.items.map((i) => [i.href, i.key])).toEqual([
      ["/", "dashboardOverview"],
      ["/dashboard/bank", "dashboardBank"],
      ["/dashboard/gateway", "dashboardGateway"],
      ["/dashboard/activities", "dashboardActivities"],
      ["/dashboard/tournament", "dashboardTournament"],
    ]);
    expect(sectionOf("/dashboard/tournament")).toBe("dashboard");
    expect(sectionOf("/dashboard/bank")).toBe("dashboard");
  });

  test("the overview and the bank accounts dashboard open with the dashboard permission alone", () => {
    const only = (...perms: string[]) => (p: Permission) => perms.includes(p);
    expect(allowedHrefs(only("dashboard.view"), false)).toEqual(expect.arrayContaining(["/", "/dashboard/bank"]));
    expect(allowedHrefs(only("finance.view"), false)).not.toContain("/");
  });

  test("after signing in: the overview, or the first page a staff member may open when they can't see it", () => {
    expect(landingPage(["/", "/dashboard/bank", "/deposits", "/manual"])).toBe("/");
    expect(landingPage(["/deposits", "/withdrawals", "/manual"])).toBe("/deposits");
    expect(landingPage(["/manual"])).toBe("/manual");
    expect(landingPage([])).toBe("/manual");
  });

  test("the activities and tournament dashboards: the dashboard plus promotions or reports", () => {
    const only = (...perms: Permission[]) => (p: Permission) => perms.includes(p);
    expect(allowedHrefs(only("dashboard.view", "promotions.manage"), false)).toEqual(expect.arrayContaining(["/dashboard/activities", "/dashboard/tournament"]));
    expect(allowedHrefs(only("dashboard.view", "reports.view"), false)).toContain("/dashboard/activities");
    expect(allowedHrefs(only("promotions.manage"), false)).not.toContain("/dashboard/activities");
    expect(allowedHrefs(only("dashboard.view", "finance.view"), false)).not.toContain("/dashboard/tournament");
  });

  test("the Payment Gateway dashboard: the dashboard plus finance or reports, as its section was", () => {
    const only = (...perms: Permission[]) => (p: Permission) => perms.includes(p);
    expect(allowedHrefs(only("dashboard.view"), false)).toContain("/");
    expect(allowedHrefs(only("dashboard.view"), false)).not.toContain("/dashboard/gateway");
    expect(allowedHrefs(only("dashboard.view", "finance.view"), false)).toContain("/dashboard/gateway");
    expect(allowedHrefs(only("dashboard.view", "reports.view"), false)).toContain("/dashboard/gateway");
    expect(allowedHrefs(only("finance.view"), false)).not.toContain("/dashboard/gateway");
    // with the dashboard permission alone: the overview and the bank accounts dashboard
    expect(visibleSections(allowedHrefs(only("dashboard.view"), false))[0].items.map((i) => i.href)).toEqual(["/", "/dashboard/bank"]);
  });

  test("the reports in five menus: money, members, promotions, activities, games; who did what with the audit log", () => {
    const hrefs = (key: string) => NAV.find((s) => s.key === key)!.items.map((i) => i.href);
    const pages = (ids: readonly string[]) => ids.map((id) => `/reports/${id}`);
    // Money: every movement and the members' wallets first, then the money reports.
    // The day's money first, what staff open to close the day.
    expect(hrefs("reportsMoney")).toEqual(["/reports/cashsummary", "/reports/all", "/transactions", ...pages(REPORT_MENUS.money.filter((id) => id !== "cashsummary"))]);
    // Members: every member's credit and points adjustments first, searchable, then the member reports.
    expect(hrefs("reportsMembers")).toEqual(["/reports/adjustments", "/reports/point-adjustments", ...pages(REPORT_MENUS.members)]);
    expect(sectionOf("/reports/adjustments")).toBe("reportsMembers");
    expect(sectionOf("/reports/point-adjustments")).toBe("reportsMembers");
    expect(NAV_ITEMS.filter((i) => i.href.endsWith("adjustments")).map((i) => [i.key, i.need])).toEqual([
      ["creditAdjustments", "reports.view"],
      ["pointAdjustments", "reports.view"],
    ]);
    expect(hrefs("reportsPromo")).toEqual(pages(REPORT_MENUS.promotions));
    // Activities: the daily summary, then each activity's own records (the wheel's spins first), to check.
    expect(hrefs("reportsActivity")).toEqual(pages(REPORT_MENUS.activities));
    expect(sectionOf("/reports/wheel")).toBe("reportsActivity");
    // Games: the AMB reports, then a report for each of Pussy888 and 918Kiss.
    expect(hrefs("reportsGames")).toEqual([...pages(REPORT_MENUS.games), "/reports/pussy888", "/reports/918kiss"]);
    expect(hrefs("team")).toEqual(["/staff", "/audit", "/reports/staff"]);
    // A report page is named by its report's title, and opens with reports.view.
    expect(NAV_ITEMS.find((i) => i.href === "/reports/monthly")).toMatchObject({ key: "reports", report: "monthly", need: "reports.view" });
    expect(sectionOf("/reports/daily")).toBe("reportsMoney");
    expect(sectionOf("/reports/signins")).toBe("reportsMembers");
    expect(sectionOf("/reports/918kiss")).toBe("reportsGames");
    expect(sectionOf("/reports/staff")).toBe("team");
  });

  test("the pages a staff member may open follow their permissions", () => {
    const only = (...perms: Permission[]) => (p: Permission) => perms.includes(p);
    const reportsOnly = allowedHrefs(only("reports.view"), false);
    expect(reportsOnly).toContain("/reports/daily");
    // who did what is the audit's: the staff activity report needs that permission too
    expect(reportsOnly).not.toContain("/reports/staff");
    expect(allowedHrefs(only("reports.view", "audit.view"), false)).toContain("/reports/staff");
    expect(allowedHrefs(only("audit.view"), false).filter((h) => h.startsWith("/reports"))).toEqual([]);
    // what members changed and how they signed in: the members' pages too
    expect(reportsOnly).not.toContain("/reports/memberedits");
    expect(allowedHrefs(only("reports.view", "members.view"), false)).toEqual(expect.arrayContaining(["/reports/memberedits", "/reports/signins"]));
    // no owner-only page is left since the LINE page went: every permission opens the same pages, owner or not
    expect(allowedHrefs(() => true, false)).toEqual(allowedHrefs(() => true, true));
  });

  test("a staff member sees only the pages they may open; a main menu with none left is gone", () => {
    const seen = visibleSections(["/", "/members", "/deposits", "/withdrawals"]);
    expect(seen.map((s) => s.key)).toEqual(["dashboard", "deposits", "withdrawals", "members"]);
    expect(visibleSections(["/transactions"]).map((s) => [s.key, s.items.map((i) => i.href)])).toEqual([["reportsMoney", ["/transactions"]]]);
    expect(visibleSections([])).toEqual([]);
  });

  test("the page being viewed opens its main menu, sub-pages included", () => {
    expect(sectionOf("/")).toBe("dashboard");
    expect(sectionOf("/members/12")).toBe("members");
    expect(sectionOf("/blocklist")).toBe("members");
    expect(sectionOf("/reports/daily")).toBe("reportsMoney");
    expect(sectionOf("/profile")).toBeNull();
    expect(sectionOf(null)).toBeNull();
  });

  test("a closed main menu still shows how many items wait inside it", () => {
    const games = visibleSections(["/games"]).find((s) => s.key === "games")!;
    expect(sectionBadge(games, { deposits: 3, withdrawals: 1, game: 2, transfer: 5 })).toBe(2);
    expect(sectionBadge(games, null)).toBe(0);
    // Pussy888 / 918Kiss: its own page under the games, with its own count of moves to look at.
    const both = visibleSections(["/games", "/transfer-games"]).find((s) => s.key === "games")!;
    expect(both.items.map((i) => [i.href, i.badge])).toEqual([
      ["/games", "game"],
      ["/transfer-games", "transfer"],
    ]);
    expect(sectionBadge(both, { deposits: 3, withdrawals: 1, game: 2, transfer: 5 })).toBe(7);
    expect(sectionOf("/transfer-games")).toBe("games");
  });
});
