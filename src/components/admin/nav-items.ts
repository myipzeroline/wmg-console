/** Back-office menu data. Plain module so the server can read it to filter by permission. */
import {
  BanknoteArrowDown,
  BanknoteArrowUp,
  BookOpen,
  ChartLine,
  Dices,
  Flag,
  Gamepad2,
  Gift,
  IdCard,
  Landmark,
  LayoutDashboard,
  ScanSearch,
  Settings,
  TicketPercent,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ADJUST_PATH } from "@/domain/adjust-lists";
import type { Permission } from "@/domain/permissions";
import { REPORT_EXTRA, REPORT_MENUS, type ReportId } from "@/domain/reports";
import { TRANSFER_REPORT_SLUG } from "@/domain/transfer-games";

type ItemKey =
  | "dashboardOverview"
  | "dashboardBank"
  | "dashboardGateway"
  | "dashboardActivities"
  | "dashboardTournament"
  | "reports"
  | "allTransactions"
  | "creditAdjustments"
  | "pointAdjustments"
  | "pussy888Report"
  | "kiss918Report"
  | "games"
  | "gameApi"
  | "transferGames"
  | "members"
  | "blocklist"
  | "deposits"
  | "withdrawals"
  | "transactions"
  | "lookup"
  | "referrals"
  | "banks"
  | "bankList"
  | "payments"
  | "telegram"
  | "promotions"
  | "activities"
  | "tournament"
  | "banners"
  | "ticker"
  | "popup"
  | "push"
  | "campaigns"
  | "sources"
  | "theme"
  | "branding"
  | "settings"
  | "staff"
  | "audit"
  | "manual";
export type SectionKey =
  | "dashboard"
  | "deposits"
  | "withdrawals"
  | "lookup"
  | "members"
  | "reportsMoney"
  | "reportsMembers"
  | "reportsPromo"
  | "reportsActivity"
  | "reportsGames"
  | "games"
  | "marketing"
  | "banking"
  | "system"
  | "team"
  | "manual";
/**
 * `also`: other permissions that each open the item on their own; `plus`: permissions it needs on top of
 * `need`. `report`: a report page, labelled with the report's title (admin.reports.list).
 */
export type Item = {
  href: string;
  key: ItemKey;
  need: Permission | null;
  also?: Permission[];
  plus?: Permission[];
  ownerOnly?: boolean;
  badge?: "deposits" | "withdrawals" | "game" | "transfer";
  /** the count shows at 0 too, muted: staff see at a glance that nothing waits (deposits and withdrawals) */
  showZero?: boolean;
  report?: ReportId;
};
/** A main menu: its icon, and the pages under it (just one: the main menu is that page's link). */
export type Section = { key: SectionKey; icon: LucideIcon; items: Item[] };
/**
 * What waits: deposits not finished (waiting for the member's money, to check, and money in from LINE no deposit
 * took), withdrawals not paid,
 * game money not fully taken back, and Pussy888 / 918Kiss moves the game has not confirmed for a while.
 * Finished, refused and expired ones are never counted (services/finance.ts, pendingCounts).
 */
export type Badges = { deposits: number; withdrawals: number; game: number; transfer: number };

/** Deposits and withdrawals waiting, as the finance staff's 15-second check last read them (staff-alerts.tsx). */
export type LiveCounts = { deposits: number; withdrawals: number; at: number };

/**
 * The menu's counts: the page's, with the deposits and withdrawals of the last check when it read them after
 * the page did (a colleague finished some since, or new ones came in). `at`: when each was read, epoch ms.
 */
export function liveBadges(page: { badges: Badges; at: number }, live: LiveCounts | null): Badges {
  return live && live.at > page.at ? { ...page.badges, deposits: live.deposits, withdrawals: live.withdrawals } : page.badges;
}

/** A report's page in a menu: labelled with the report's title (admin.reports.list), with what it needs besides reports.view. */
function reportItem(id: ReportId): Item {
  const extra = REPORT_EXTRA[id];
  return { href: `/reports/${id}`, key: "reports", report: id, need: "reports.view", ...(extra ? { plus: [extra] } : {}) };
}

/**
 * The back-office menu, the pages staff use most first. Labels come from the admin dictionary
 * (`shell.sections`, `shell.items`). `need: null` items are open to every staff member; `ownerOnly`
 * items only to owners.
 */
export const NAV: Section[] = [
  {
    key: "dashboard",
    icon: LayoutDashboard,
    items: [
      // The overview: everything important on one page, the home page (where signing in lands)
      { href: "/", key: "dashboardOverview", need: "dashboard.view" },
      // Bank accounts: money in and out on every channel, in full
      { href: "/dashboard/bank", key: "dashboardBank", need: "dashboard.view" },
      // Payment Gateway: QR payins and gateway payouts, for staff who saw that section on the dashboard
      { href: "/dashboard/gateway", key: "dashboardGateway", need: "finance.view", also: ["reports.view"], plus: ["dashboard.view"] },
      // Point activities and the tournament: what members did, with charts (their settings stay under promotions)
      { href: "/dashboard/activities", key: "dashboardActivities", need: "promotions.manage", also: ["reports.view"], plus: ["dashboard.view"] },
      { href: "/dashboard/tournament", key: "dashboardTournament", need: "promotions.manage", also: ["reports.view"], plus: ["dashboard.view"] },
    ],
  },
  // Deposits and withdrawals, a main menu each, with the count of what is not finished: what finance staff
  // open all day. Deposits come with the money that came in for them (QR, LINE notices) and money in no
  // deposit took.
  { key: "deposits", icon: BanknoteArrowDown, items: [{ href: "/deposits", key: "deposits", need: "finance.view", badge: "deposits", showZero: true }] },
  { key: "withdrawals", icon: BanknoteArrowUp, items: [{ href: "/withdrawals", key: "withdrawals", need: "finance.view", badge: "withdrawals", showZero: true }] },
  // Paste a reference a member sends (from the member site's history) to see whose it is and where it stands
  { key: "lookup", icon: ScanSearch, items: [{ href: "/lookup", key: "lookup", need: "finance.view" }] },
  {
    key: "members",
    icon: Users,
    items: [
      { href: "/members", key: "members", need: "members.view" },
      { href: "/blocklist", key: "blocklist", need: "members.block" },
      { href: "/referrals", key: "referrals", need: "members.view" },
    ],
  },
  // The reports, in five menus (domain/reports.ts, REPORT_MENUS). Money: every money movement and the members'
  // wallets first, searchable, for checking; then the money reports.
  {
    key: "reportsMoney",
    icon: ChartLine,
    items: [
      // The day's money first: what staff open to close the day.
      reportItem("cashsummary"),
      { href: "/reports/all", key: "allTransactions", need: "reports.view" },
      { href: "/transactions", key: "transactions", need: "finance.view" },
      ...REPORT_MENUS.money.filter((id) => id !== "cashsummary").map(reportItem),
    ],
  },
  // Members: every member's credit and points adjustments first, searchable (staff no longer open each member
  // for them), then the member reports.
  {
    key: "reportsMembers",
    icon: IdCard,
    items: [
      { href: ADJUST_PATH.credit, key: "creditAdjustments", need: "reports.view" },
      { href: ADJUST_PATH.points, key: "pointAdjustments", need: "reports.view" },
      ...REPORT_MENUS.members.map(reportItem),
    ],
  },
  { key: "reportsPromo", icon: TicketPercent, items: REPORT_MENUS.promotions.map(reportItem) },
  // The activities' daily summary, then each activity's own records (the wheel's spins first), to check.
  { key: "reportsActivity", icon: Flag, items: REPORT_MENUS.activities.map(reportItem) },
  {
    key: "reportsGames",
    icon: Dices,
    items: [
      ...REPORT_MENUS.games.map(reportItem),
      // Pussy888 and 918Kiss, a report each (never the two together): money moves, totals, play per day, the CSV
      { href: `/reports/${TRANSFER_REPORT_SLUG.pussy888}`, key: "pussy888Report", need: "reports.view" },
      { href: `/reports/${TRANSFER_REPORT_SLUG.kiss918}`, key: "kiss918Report", need: "reports.view" },
    ],
  },
  {
    key: "games",
    icon: Gamepad2,
    items: [
      // The game providers (AMB SuperAPI): switches, tabs, logos, the catalog, and what the games took and paid
      { href: "/games", key: "games", need: "games.manage", badge: "game" },
      // Pussy888 and 918Kiss (their own wallets, money moved in and out): connection, agent credit, the
      // download links, the moves that need a look
      { href: "/transfer-games", key: "transferGames", need: "games.manage", badge: "transfer" },
      // The public game API (names, pictures, order) the marketing team builds on
      { href: "/game-api", key: "gameApi", need: "games.manage" },
    ],
  },
  {
    key: "marketing",
    icon: Gift,
    items: [
      { href: "/promotions", key: "promotions", need: "promotions.manage" },
      { href: "/activities", key: "activities", need: "promotions.manage" },
      { href: "/tournament", key: "tournament", need: "promotions.manage" },
      { href: "/banners", key: "banners", need: "content.manage" },
      { href: "/ticker", key: "ticker", need: "content.manage" },
      { href: "/push", key: "push", need: "promotions.manage" },
      // A link per advert, and what each brought: sign-ups, bank accounts, first and repeat deposits per channel
      { href: "/campaigns", key: "campaigns", need: "promotions.manage", also: ["reports.view"] },
      // Where members heard of the site: the list they pick from when they sign up
      { href: "/sources", key: "sources", need: "promotions.manage" },
    ],
  },
  {
    key: "banking",
    icon: Landmark,
    items: [
      { href: "/banks", key: "banks", need: "banks.view" },
      { href: "/bank-list", key: "bankList", need: "banks.view" },
      { href: "/payments", key: "payments", need: "banks.view" },
    ],
  },
  {
    key: "system",
    icon: Settings,
    items: [
      { href: "/settings", key: "settings", need: "settings.manage" },
      // The popup members see when they sign in: the site's announcements to its members, pictures or words
      { href: "/popup", key: "popup", need: "content.manage" },
      { href: "/branding", key: "branding", need: "settings.manage" },
      { href: "/theme", key: "theme", need: "theme.manage" },
      { href: "/telegram", key: "telegram", need: "settings.manage" },
    ],
  },
  {
    key: "team",
    icon: UserCog,
    items: [
      { href: "/staff", key: "staff", need: "staff.manage" },
      { href: "/audit", key: "audit", need: "audit.view" },
      // What each staff member did and their sign-ins: the audit log's, as a report
      ...REPORT_MENUS.team.map(reportItem),
    ],
  },
  // How to use the back office: for every staff member, last
  { key: "manual", icon: BookOpen, items: [{ href: "/manual", key: "manual", need: null }] },
];

export const NAV_ITEMS: Item[] = NAV.flatMap((s) => s.items);

/** The menu pages a staff member may open, from what they may do (`has`) and whether they own the system. */
export function allowedHrefs(has: (p: Permission) => boolean, isOwner: boolean): string[] {
  return NAV_ITEMS.filter(
    (i) => (!i.ownerOnly || isOwner) && (i.need === null || has(i.need) || (i.also?.some(has) ?? false)) && (i.plus?.every(has) ?? true),
  ).map((i) => i.href);
}

/** Where signing in lands: the overview, or the first menu page a staff member may open when they can't see it (the guide is open to all). */
export function landingPage(allowed: readonly string[]): string {
  return allowed.includes("/") ? "/" : (allowed[0] ?? "/manual");
}

/** The main menus with the pages a staff member may open (`allowed` hrefs); empty ones left out. */
export function visibleSections(allowed: readonly string[]): Section[] {
  return NAV.map((s) => ({ ...s, items: s.items.filter((i) => allowed.includes(i.href)) })).filter((s) => s.items.length > 0);
}

/** Does this page (or one under it, e.g. /members/12) belong to the menu link `href`? */
export function isUnder(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** The main menu holding the page being viewed (null: a page outside the menu, e.g. the profile). */
export function sectionOf(pathname: string | null): SectionKey | null {
  if (pathname === null) return null;
  return NAV.find((s) => s.items.some((i) => isUnder(pathname, i.href)))?.key ?? null;
}

/** What waits inside a main menu, for its closed header. */
export function sectionBadge(section: Section, badges: Badges | null): number {
  if (!badges) return 0;
  return section.items.reduce((sum, i) => sum + (i.badge ? badges[i.badge] : 0), 0);
}
