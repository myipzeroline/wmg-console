import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { io } from "next/cache";
import { cache, Suspense } from "react";
import { BrandMark } from "@/components/brand/logo";
import { ActiveMobileNav, MobileNav } from "@/components/admin/mobile-nav";
import { ActiveAdminNav, AdminNav, type NavState } from "@/components/admin/nav";
import { ConfirmProvider } from "@/components/admin/confirm";
import { LiveCountsProvider } from "@/components/admin/live-counts";
import { allowedHrefs } from "@/components/admin/nav-items";
import { ProfileMenu } from "@/components/admin/profile-menu";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { SessionWatch } from "@/components/shell/session-watch";
import { Skeleton } from "@/components/ui/primitives";
import { fmt } from "@/i18n/format";
import { Provide } from "@/i18n/provide";
import { getI18n } from "@/i18n/rsc";
import { q1, tolerateMissingTable } from "@/server/db";
import { requireEmployeeAllowingPasswordChange } from "@/server/data/admin";
import { can } from "@/server/services/employee-auth";
import { getEmployee, needsTotpSetup } from "@/server/session";
import { memberSiteUrl } from "@/server/member-site";
import { StaffAlerts } from "@/components/admin/staff-alerts";
import { STUCK_AFTER } from "@/server/services/transfer-stats";
import { pendingCounts } from "@/server/services/finance";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { default: t.admin.shell.title, template: fmt(t.admin.shell.titleTemplate, { brand: t.common.brand }) },
    robots: { index: false, follow: false },
  };
}

/**
 * What the frame needs about the signed-in employee: the pages they may open and what waits for them. Read
 * once per request: the side menu, the drawer and the header all ask for it.
 */
const panelState = cache(async (): Promise<{ nav: NavState } | null> => {
  const viewer = await getEmployee();
  if (!viewer) return null;
  await io();
  // Until the password is changed (or 2-step sign-in set up, when required) only the security page opens.
  if (viewer.mustChangePassword || (await needsTotpSetup(viewer)))
    return { nav: { allowed: ["/security"], badges: { deposits: 0, withdrawals: 0, game: 0, transfer: 0 }, at: 0 } };
  const allowed = allowedHrefs((p) => can(viewer, p), viewer.isOwner);
  const wantFinance = can(viewer, "finance.view");
  const wantGame = can(viewer, "games.manage");
  const at = Date.now();
  const [finance, games, transfers] = await Promise.all([
    // Deposits and withdrawals not finished, counted as their lists and the 15-second check count them.
    wantFinance ? pendingCounts() : null,
    // The games badge: money a game took back in the last 24 hours without the balance covering it all.
    wantGame ? q1<{ n: number }>("SELECT COUNT(*) AS n FROM game_moves WHERE shortfall > 0 AND created_at >= ?", at - 24 * 60 * 60_000) : null,
    // Pussy888 / 918Kiss moves the game has not confirmed for 10 minutes: the checks could not settle them.
    wantGame
      ? tolerateMissingTable(
          () => q1<{ n: number }>("SELECT COUNT(*) AS n FROM transfer_moves WHERE status IN ('pending','unknown') AND created_at < ?", at - STUCK_AFTER),
          null,
        )
      : null,
  ]);
  return {
    nav: {
      allowed,
      badges: {
        deposits: finance?.deposits ?? 0,
        withdrawals: finance?.withdrawals ?? 0,
        game: Number(games?.n ?? 0),
        transfer: Number(transfers?.n ?? 0),
      },
      at,
    },
  };
});

async function LiveNav() {
  const state = (await panelState())?.nav;
  if (!state) return <AdminNav pathname={null} state={null} />;
  return <ActiveAdminNav state={state} />;
}

// BrandMark reads on the server, so it is passed into the client drawer.
async function LiveMobileNav() {
  const state = (await panelState())?.nav;
  if (!state) return <MobileNav pathname={null} state={null} brand={<BrandMark />} />;
  return <ActiveMobileNav state={state} brand={<BrandMark />} />;
}

/** New deposits and withdrawals, for staff who can see the finance pages. */
async function LiveAlerts() {
  const state = await panelState();
  if (!state?.nav.allowed.includes("/deposits")) return null;
  return <StaffAlerts />;
}

/**
 * Every panel page sits behind a signed-in employee. Pages still authorize themselves (their data
 * readers call requireEmployee(permission)); this gate only lets an employee who must change their
 * password or set up 2-step sign-in reach /security, which requireEmployee would redirect to.
 */
async function AdminGate({ children }: { children: React.ReactNode }) {
  await requireEmployeeAllowingPasswordChange();
  return children;
}

export default async function AdminLayout({ children }: LayoutProps<"/[lang]">) {
  const { t } = await getI18n();
  const sh = t.admin.shell;
  const siteUrl = memberSiteUrl();
  return (
    <Provide ns={["admin"]}>
      <ConfirmProvider>
        <LiveCountsProvider>
        <SessionWatch />
        {/* 260px: the menu's 15px labels (Khmer ones the longest) fit as they did at 14px in 244px. */}
        <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="sticky top-0 hidden h-dvh flex-col bg-side text-white lg:flex">
            <Link href="/" className="flex h-16 shrink-0 items-center gap-2.5 px-5">
              <BrandMark />
              <span className="font-semibold whitespace-nowrap">{sh.title}</span>
            </Link>
            <Suspense fallback={<AdminNav pathname={null} state={null} />}>
              <LiveNav />
            </Suspense>
            <p className="px-5 py-4 text-xs text-on-deep-2">{t.common.brand}</p>
          </aside>
          <div className="flex min-w-0 flex-col">
            <header className="sticky top-0 z-30 border-b border-line bg-surface">
              <div className="flex h-14 items-center gap-2 px-4 sm:gap-3 lg:px-6 2xl:px-8">
                <Suspense fallback={<MobileNav pathname={null} state={null} brand={null} />}>
                  <LiveMobileNav />
                </Suspense>
                <Link href="/" className="flex items-center gap-2 lg:hidden">
                  <BrandMark />
                  <span className="font-semibold max-sm:sr-only">{sh.title}</span>
                </Link>
                <div className="flex-1" />
                {siteUrl && (
                  <a
                    href={siteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-medium text-ink-2 hover:bg-panel hover:text-ink"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{sh.viewSite}</span>
                  </a>
                )}
                {/* Beside the language switcher so it is seen on every page (red when it runs low). */}
                <Suspense fallback={null}>
                  <LiveAlerts />
                </Suspense>
                <LanguageSwitcher />
                <ProfileMenu />
              </div>
            </header>
            {/* The whole width beside the menu: wide tables and charts use the screen. */}
            <main className="w-full min-w-0 flex-1 px-4 py-6 lg:px-6 lg:py-7 2xl:px-8">
              <Suspense fallback={<Skeleton className="h-[480px] rounded-card" />}>
                <AdminGate>{children}</AdminGate>
              </Suspense>
            </main>
          </div>
        </div>
        </LiveCountsProvider>
      </ConfirmProvider>
    </Provide>
  );
}
