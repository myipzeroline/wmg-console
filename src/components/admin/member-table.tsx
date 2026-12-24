import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BankLogo } from "@/components/admin/bank-logo";
import { Badge, Card, Money } from "@/components/ui/primitives";
import { memberListHref, type MemberListView, type MemberSort } from "@/domain/member-list";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatClock, formatDate } from "@/i18n/format";
import { bankShort } from "@/i18n/labels";
import { cn } from "@/lib/cn";
import type { getMembers } from "@/server/data/admin";

type Row = Awaited<ReturnType<typeof getMembers>>["members"][number];

/** One set of columns for the header and every row, from `xl` up. */
const COLUMNS = "xl:grid xl:grid-cols-[40px_minmax(0,1fr)_9.5rem_100px_100px_86px_86px_86px_16px] xl:items-center xl:gap-3";

/**
 * The member list's rows: who (name, phone, AMB game username), their bank account, money, and when they
 * signed up, last changed their details and last signed in. Headers that sort link to that order.
 */
export function MemberTable({ members, view, lang, t }: { members: Row[]; view: MemberListView; lang: Locale; t: Dict }) {
  const mm = t.admin.people.members;
  const sortHead = (sort: MemberSort, label: string, className?: string) => (
    <Link
      href={memberListHref(view, { sort })}
      aria-current={view.sort === sort ? "true" : undefined}
      className={cn("whitespace-nowrap hover:text-ink", view.sort === sort && "font-semibold text-ink", className)}
    >
      {label}
      {view.sort === sort && <span aria-hidden="true"> ↓</span>}
    </Link>
  );
  return (
    <Card className="overflow-hidden">
      <nav aria-label={mm.sortBy} className={cn("flex flex-wrap gap-x-4 gap-y-1 border-b border-line bg-panel px-4 py-2.5 text-xs text-ink-3", COLUMNS)}>
        <span className="hidden text-center xl:block">{mm.no}</span>
        <span className="hidden xl:block">{mm.nameAndPhone}</span>
        <span className="hidden xl:block">{mm.bank}</span>
        {sortHead("balance", mm.balance, "xl:text-center")}
        {sortHead("bets", mm.turnover, "xl:text-center")}
        {sortHead("joined", mm.joined, "xl:text-center")}
        {sortHead("updated", mm.updated, "xl:text-center")}
        {sortHead("login", mm.lastLogin, "xl:text-center")}
        <span aria-hidden="true" className="hidden xl:block" />
      </nav>
      <ul className="divide-y divide-line">
        {members.map((m) => (
          <li key={m.id}>
            <Link href={`/members/${m.id}`} className={cn("flex flex-col gap-2 px-4 py-3 text-sm hover:bg-panel", COLUMNS)}>
              <span className="tnum hidden text-center text-ink-3 xl:block">{m.no}</span>
              <span className="flex min-w-0 items-start gap-3">
                <span className="tnum shrink-0 text-xs text-ink-3 xl:hidden">{m.no}.</span>
                <span className="min-w-0">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span className="truncate font-semibold">{m.name || "-"}</span>
                    {m.status !== "active" && <Badge tone="danger">{m.status === "closed" ? mm.closed : mm.suspended}</Badge>}
                    {m.blocked && <Badge tone="danger">{mm.blocked}</Badge>}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
                    <span className="tnum whitespace-nowrap text-ink-2">{m.phone ?? "-"}</span>
                    {m.gameUser ? <span className="font-mono">{m.gameUser}</span> : <Badge tone="outline">{mm.noGame}</Badge>}
                  </span>
                  {(m.referrer || m.source || m.createdBy) && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
                      {m.referrer && <span className="truncate">{fmt(mm.row.referredBy, { name: m.referrer.name || m.referrer.phone || `#${m.referrer.id}` })}</span>}
                      {m.source && <Badge tone="outline">{m.source}</Badge>}
                      {m.createdBy && <span className="truncate">{fmt(mm.row.byStaff, { name: m.createdBy })}</span>}
                    </span>
                  )}
                </span>
              </span>
              <span className="flex items-center justify-between gap-3 xl:block">
                <span className="text-xs text-ink-3 xl:sr-only">{mm.bank}</span>
                {m.bank_code || m.bank_account ? (
                  <span className="flex min-w-0 items-center gap-2">
                    <BankLogo code={m.bank_code} size={22} className="rounded-[6px]" />
                    <span className="min-w-0 text-right xl:text-left">
                      <span className="block truncate text-xs text-ink-2">{bankShort(m.bank_code, t)}</span>
                      <span className="tnum block font-medium whitespace-nowrap">{m.bank_account ? formatAccount(m.bank_account) : "-"}</span>
                    </span>
                  </span>
                ) : (
                  <span className="text-ink-3">{mm.noBank}</span>
                )}
              </span>
              <Cell label={mm.balance}>
                <Money satang={m.balance} className="font-semibold" />
              </Cell>
              <Cell label={mm.turnover}>
                <Money satang={m.bets ?? 0} decimals="auto" />
              </Cell>
              <Cell label={mm.joined}>
                <When ms={m.created_at} lang={lang} />
              </Cell>
              <Cell label={mm.updated}>
                <span className="xl:block">
                  <When ms={m.updated_at} lang={lang} />
                  {m.updated_at ? (
                    <span className="ml-1.5 block truncate text-right text-xs text-ink-3 xl:ml-0 xl:text-center">
                      {m.updated_by ? fmt(mm.byStaff, { name: m.updated_by }) : mm.bySelf}
                    </span>
                  ) : null}
                </span>
              </Cell>
              <Cell label={mm.lastLogin}>
                <When ms={m.last_login_at} lang={lang} />
              </Cell>
              <ChevronRight className="hidden size-4 text-ink-3 xl:block" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {members.length === 0 && <p className="px-4 py-10 text-center text-sm text-ink-3">{mm.empty}</p>}
    </Card>
  );
}

/** A moment as the date with the time under it (beside it on phones); "-" when there is none. */
function When({ ms, lang }: { ms: number | null; lang: Locale }) {
  if (!ms) return <span className="text-ink-3">-</span>;
  return (
    <span className="tnum whitespace-nowrap text-ink-2">
      {formatDate(ms, lang)}
      <span className="ml-1.5 text-ink-3 xl:ml-0 xl:block xl:text-xs">{formatClock(ms)}</span>
    </span>
  );
}

/** A bank account number in groups of three (ABA prints 000 123 456), masked ones as they are. */
const formatAccount = (account: string) => {
  const d = account.replace(/\D/g, "");
  return d.length >= 8 && d === account ? d.replace(/(\d{3})(?=\d)/g, "$1 ") : account;
};

/** A value in a row: on phones it sits on its own line behind its name, from `xl` up the column header names it. */
function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-baseline justify-between gap-3 xl:block xl:text-center">
      <span className="text-xs text-ink-3 xl:sr-only">{label}</span>
      {children}
    </span>
  );
}
