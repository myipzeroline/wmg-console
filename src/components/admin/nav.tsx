"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useLiveCounts } from "./live-counts";
import { isUnder, liveBadges, sectionBadge, sectionOf, visibleSections, type Badges, type Section, type SectionKey } from "./nav-items";
import { useI18n } from "@/i18n/client";
import { stripLocale } from "@/i18n/config";
import { fmt, formatNumber } from "@/i18n/format";
import { cn } from "@/lib/cn";

export interface NavState {
  /** hrefs this staff member may open */
  allowed: string[];
  badges: Badges;
  /** when the counts were read, epoch ms: the 15-second check's newer ones replace them */
  at: number;
}

const ROW = "flex w-full items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors";
const IDLE = "text-on-deep-2 hover:bg-white/6 hover:text-white";
const HERE = "bg-white/12 text-white";

/** What waits, in gold; a muted 0 for the menus that always show theirs (`showZero`), none for the others. */
function Count({ n, label, zero = false }: { n: number | null; label: string; zero?: boolean }) {
  if (n === null) return null;
  if (n === 0)
    return zero ? (
      <span className="tnum rounded-full bg-white/10 px-1.5 text-xs font-semibold text-on-deep-2" aria-label={label}>
        0
      </span>
    ) : null;
  return (
    <span className="tnum rounded-full bg-gold px-1.5 text-xs font-semibold text-ink" aria-label={label}>
      {formatNumber(n)}
    </span>
  );
}

/**
 * The side menu: main menus with an icon, each opening the pages under it (a main menu with a single
 * page is that page's link). One main menu is open at a time; going to a page opens its own.
 */
export function AdminNav({ pathname: raw, state }: { pathname: string | null; state: NavState | null }) {
  const { t } = useI18n();
  const sh = t.admin.shell;
  const pathname = raw === null ? null : stripLocale(raw);
  const sections = visibleSections(state?.allowed ?? []);
  const current = sectionOf(pathname);
  const [open, setOpen] = useState<SectionKey | null>(current);
  // A new page opens its main menu (the one opened by hand stays open until then).
  const [openedFor, setOpenedFor] = useState(current);
  if (openedFor !== current) {
    setOpenedFor(current);
    setOpen(current);
  }
  const waiting = (n: number) => fmt(sh.pendingBadge, { n });
  const live = useLiveCounts();
  const badges = state ? liveBadges(state, live) : null;

  return (
    <nav aria-label={sh.menuLabel} className="flex-1 overflow-y-auto px-3 pt-1 pb-4">
      <ul className="flex flex-col gap-0.5">
        {sections.map((s) => (
          <li key={s.key}>
            {s.items.length === 1 ? (
              <SingleLink section={s} pathname={pathname} label={sh.sections[s.key]} badge={badges ? sectionBadge(s, badges) : null} badgeLabel={waiting} />
            ) : (
              <Group
                section={s}
                pathname={pathname}
                isOpen={open === s.key}
                holdsPage={current === s.key}
                onToggle={() => setOpen((o) => (o === s.key ? null : s.key))}
                label={sh.sections[s.key]}
                itemLabel={(item) => (item.report ? t.admin.reports.list[item.report].title : sh.items[item.key])}
                badges={badges}
                badgeLabel={waiting}
              />
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SingleLink({
  section,
  pathname,
  label,
  badge,
  badgeLabel,
}: {
  section: Section;
  pathname: string | null;
  label: string;
  /** null until the counts are known (the menu drawn while the page loads) */
  badge: number | null;
  badgeLabel: (n: number) => string;
}) {
  const item = section.items[0];
  const on = pathname !== null && isUnder(pathname, item.href);
  const Icon = section.icon;
  return (
    <Link href={item.href} aria-current={on ? "page" : undefined} className={cn(ROW, "h-10", on ? HERE : IDLE)}>
      <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="flex-1 truncate">{label}</span>
      <Count n={badge} label={badgeLabel(badge ?? 0)} zero={item.showZero} />
    </Link>
  );
}

function Group({
  section,
  pathname,
  isOpen,
  holdsPage,
  onToggle,
  label,
  itemLabel,
  badges,
  badgeLabel,
}: {
  section: Section;
  pathname: string | null;
  isOpen: boolean;
  holdsPage: boolean;
  onToggle: () => void;
  label: string;
  itemLabel: (item: Section["items"][number]) => string;
  badges: Badges | null;
  badgeLabel: (n: number) => string;
}) {
  const Icon = section.icon;
  const listId = `nav-${section.key}`;
  // Closed, the main menu carries what waits inside it; open, each page shows its own.
  const total = isOpen ? 0 : sectionBadge(section, badges);
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={onToggle}
        className={cn(ROW, "h-10 text-left", holdsPage ? "text-white hover:bg-white/6" : IDLE)}
      >
        <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="flex-1 truncate">{label}</span>
        <Count n={total} label={badgeLabel(total)} />
        <ChevronDown className={cn("size-4 shrink-0 opacity-70 transition-transform duration-200 motion-reduce:transition-none", isOpen && "rotate-180")} aria-hidden="true" />
      </button>
      {/* Rows animate open; a closed list is inert, so its links leave the tab order. */}
      <div className={cn("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <ul id={listId} inert={!isOpen} className="ml-[1.3125rem] flex min-h-0 flex-col gap-0.5 overflow-hidden border-l border-white/10 pl-2.5">
          {section.items.map((item, i) => {
            const on = pathname !== null && isUnder(pathname, item.href);
            const badge = item.badge && badges ? badges[item.badge] : 0;
            return (
              <li key={item.href} className={cn(i === 0 && "mt-0.5", i === section.items.length - 1 && "mb-1")}>
                <Link href={item.href} aria-current={on ? "page" : undefined} className={cn(ROW, "h-9 font-normal", on ? cn(HERE, "font-medium") : IDLE)}>
                  <span className="flex-1 truncate">{itemLabel(item)}</span>
                  <Count n={badge} label={badgeLabel(badge)} />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

export function ActiveAdminNav({ state }: { state: NavState }) {
  return <AdminNav pathname={usePathname()} state={state} />;
}
