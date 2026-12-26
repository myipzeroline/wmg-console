import type { PeriodId } from "./periods";
import type { Permission } from "./permissions";

/**
 * The reports on the generic report page (/reports/<id>). Titles, descriptions, and column names live in
 * the admin dictionary (admin.reports); the builders in server/data/reports.ts and reports-more.ts.
 */
export const REPORTS = [
  "cashsummary",
  "daily",
  "monthly",
  "expenses",
  "finance",
  "topmoney",
  "registrations",
  "sources",
  "signupsources",
  "referrers",
  "firstdeposits",
  "nodeposit",
  "turnover",
  "players",
  "memberedits",
  "signins",
  "promotions",
  "promoclaims",
  "vouchers",
  "rewards",
  "commissions",
  "weeklycashback",
  "activities",
  "wheel",
  "checkins",
  "missions",
  "redemptions",
  "levelups",
  "welcome",
  "points",
  "tournament",
  "bets",
  "providers",
  "staff",
] as const;

export type ReportId = (typeof REPORTS)[number];

/** The rows a report's table shows, and the rows its CSV holds (every report's download, newest or first first). */
export const SCREEN_ROWS = 2_000;
export const FILE_ROWS = 50_000;
export const isReportId = (v: unknown): v is ReportId => (REPORTS as readonly string[]).includes(v as string);

/**
 * Which menu each report sits under, in menu order (components/admin/nav-items.ts): money, members,
 * promotions, activities (a summary, then each activity's own records, to check), games. Who did what sits
 * with the audit log, under the staff menu.
 */
export const REPORT_MENUS = {
  money: ["cashsummary", "daily", "monthly", "expenses", "finance", "topmoney"],
  members: ["registrations", "sources", "signupsources", "referrers", "firstdeposits", "nodeposit", "turnover", "players", "memberedits", "signins"],
  promotions: ["promotions", "promoclaims", "vouchers", "rewards", "commissions", "weeklycashback"],
  activities: ["activities", "wheel", "checkins", "missions", "redemptions", "levelups", "welcome", "points", "tournament"],
  games: ["bets", "providers"],
  team: ["staff"],
} as const satisfies Record<string, readonly ReportId[]>;

/** Reports about now rather than a period: their page has no period to pick. */
export const NOW_REPORTS: readonly ReportId[] = ["turnover"];

/** The period a report opens on when none is picked; today otherwise. */
export const OPENING_PERIOD: Partial<Record<ReportId, PeriodId>> = {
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
};

/**
 * What a report needs besides reports.view: who did what (the staff report) is the audit log's to show;
 * what members changed and how they signed in is the members' pages'.
 */
export const REPORT_EXTRA: Partial<Record<ReportId, Permission>> = { staff: "audit.view", memberedits: "members.view", signins: "members.view" };
