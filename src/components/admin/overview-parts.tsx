import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { BankLogo } from "@/components/admin/bank-logo";
import { CardEmpty, DashCard, Headline } from "@/components/admin/outcome-cards";
import { Badge, CreditMoney, Money, type BadgeTone } from "@/components/ui/primitives";
import { formatBaht } from "@/core/rules/money";
import { shareLabel } from "@/domain/flow";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatDateTime, formatNumber, formatStamp } from "@/i18n/format";
import { cn } from "@/lib/cn";
import type { Overview } from "@/server/data/overview";

/*
 * The overview's parts: the jobs waiting now, the website's bank accounts, the payment gateways, point
 * activities and tournament in short, and the latest deposits, withdrawals and staff top-ups. Each part
 * links to the page that has it in full.
 */

const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;
const LINK = "inline-flex items-center gap-1 font-semibold text-brand underline-offset-4 hover:underline";

/** A link to the full page, at the end of a part. */
export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(LINK, "text-sm")}>
      {children}
      <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

/* ---------- Jobs waiting now ---------- */

type Job = { key: string; label: string; href: string | null; value: string; sub?: string; state: "idle" | "waiting" | "alarm" };

/**
 * What waits for staff right now, whatever the period: one cell per job the viewer may do, yellow while
 * something waits, each opening the page where it is done.
 */
export function TodoStrip({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const jobs: Job[] = [];
  const count = (n: number): Pick<Job, "value" | "state"> => ({ value: formatNumber(n), state: n > 0 ? "waiting" : "idle" });
  const td = d.todo;
  if (td?.deposits)
    jobs.push({
      key: "deposits",
      label: ov.depositsWaiting,
      href: "/deposits?view=review",
      ...count(td.deposits.n),
      sub: td.deposits.n ? baht(td.deposits.sum) : undefined,
    });
  if (td?.withdrawals)
    jobs.push({
      key: "withdrawals",
      label: ov.withdrawalsWaiting,
      href: "/withdrawals?view=pending",
      ...count(td.withdrawals.n),
      sub: td.withdrawals.n ? baht(td.withdrawals.sum) : undefined,
    });
  if (td && td.transfers !== null)
    jobs.push({ key: "transfers", label: ov.transfersWaiting, href: "/games", ...count(td.transfers), sub: td.transfers ? ov.transfersHint : undefined });
  if (td && td.transferStuck !== null && td.transferStuck !== undefined)
    jobs.push({
      key: "transferStuck",
      label: ov.transferStuck,
      href: "/transfer-games",
      value: formatNumber(td.transferStuck),
      state: td.transferStuck > 0 ? "alarm" : "idle",
      sub: td.transferStuck > 0 ? ov.transferStuckHint : undefined,
    });
  const tr = d.tournament;
  if (tr && (tr.enabled || tr.pending.n > 0)) {
    jobs.push({
      key: "prizes",
      label: ov.prizesWaiting,
      href: "/dashboard/tournament",
      value: formatNumber(tr.pending.n),
      state: tr.pending.n > 0 || tr.settleDue ? "waiting" : "idle",
      sub: tr.settleDue ? ov.settleDue : tr.pending.n ? baht(tr.pending.sum) : undefined,
    });
  }
  if (jobs.length === 0) return null;
  return (
    <section aria-labelledby="ov-todo">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id="ov-todo" className="text-lg font-semibold text-ink">
          {ov.todo}
        </h2>
        <p className="text-sm text-ink-3">{ov.todoHint}</p>
      </div>
      {/* Joined like the figure strips: hairline dividers that hold in any wrap. */}
      <ul className="flex flex-wrap gap-px overflow-hidden rounded-card border border-line bg-line shadow-card">
        {jobs.map((j) => (
          <li key={j.key} className="flex min-w-0 grow basis-[calc(50%-1px)] md:basis-[calc(33.333%-1px)] xl:basis-0">
            <JobCell job={j} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function JobCell({ job: j }: { job: Job }) {
  // A long name wraps (some languages run long); the figures sit at the foot, so they line up across the row.
  const body = (
    <>
      <span
        className={cn(
          "flex items-start gap-1.5 text-sm text-balance",
          j.state === "waiting" ? "text-gold-ink" : j.state === "alarm" ? "text-danger" : "text-ink-2",
        )}
      >
        {j.state !== "idle" && (
          <span className={cn("mt-[0.4em] size-2 shrink-0 rounded-full", j.state === "waiting" ? "bg-gold" : "bg-danger")} aria-hidden="true" />
        )}
        {j.label}
      </span>
      <span className="mt-auto flex flex-col gap-0.5 pt-1">
        <span
          className={cn(
            "text-2xl leading-tight font-semibold tracking-tight",
            j.state === "idle" && j.value === "0" ? "text-ink-3" : j.state === "alarm" ? "text-danger" : "text-ink",
          )}
        >
          {j.value}
        </span>
        <span className={cn("text-xs", j.state === "alarm" ? "text-danger" : "text-ink-3")}>{j.sub ?? "\u00a0"}</span>
      </span>
    </>
  );
  const cell = cn(
    "flex h-full w-full min-w-0 flex-col gap-1 p-4 transition-colors duration-150 xl:p-5",
    j.state === "waiting" ? "bg-gold-soft" : j.state === "alarm" ? "bg-danger-soft" : "bg-surface",
  );
  if (!j.href) return <div className={cell}>{body}</div>;
  return (
    <Link href={j.href} className={cn(cell, j.state === "idle" ? "hover:bg-panel" : "hover:brightness-[0.97]")}>
      {body}
    </Link>
  );
}

/* ---------- Section heading ---------- */

export function PartHead({ id, title, href, link }: { id: string; title: string; href: string; link: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id={id} className="text-lg font-semibold text-ink">
        {title}
      </h2>
      <MoreLink href={href}>{link}</MoreLink>
    </div>
  );
}

/* ---------- The website's bank accounts ---------- */

const SHOWN_ACCOUNTS = 6;

export function BalancesCard({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const list = d.accounts ?? [];
  const total = list.reduce((s, a) => s + a.balance, 0);
  const c = d.channels;
  const credited = c ? c.qr.sum + c.line.sum + c.staff.sum : 0;
  return (
    <DashCard
      title={ov.balances}
      footer={
        <>
          {d.owed !== null && <span className="tnum">{fmt(ov.owed, { amount: baht(d.owed) })}</span>}
          {c && credited > 0 && <span className="tnum">{fmt(ov.auto, { pct: shareLabel(c.qr.sum + c.line.sum, credited) })}</span>}
          <span className="ml-auto">
            <MoreLink href="/banks">{ov.manageBanks}</MoreLink>
          </span>
        </>
      }
    >
      {list.length === 0 ? (
        <CardEmpty title={ov.balancesNone} />
      ) : (
        <>
          <Headline value={baht(total)} caption={fmt(ov.balancesCaption, { n: formatNumber(list.length) })} />
          <ul className="-my-1 flex flex-col divide-y divide-line text-sm">
            {list.slice(0, SHOWN_ACCOUNTS).map((a) => (
              <li key={a.id} className="flex min-w-0 items-center gap-3 py-2">
                <BankLogo code={a.bankCode} size={22} className="rounded-full" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink">
                    {t.ledger.banks[a.bankCode]?.short ?? a.bankCode} <span className="tnum text-ink-3">··{a.last4}</span>
                  </span>
                  <span className="block truncate text-xs text-ink-3">
                    {a.kind === "deposit" ? ov.deposit : ov.withdraw}
                    {!a.active && ` · ${ov.off}`}
                  </span>
                </span>
                <span className={cn("tnum shrink-0 font-semibold", a.balance < 0 ? "text-danger" : "text-ink")}>{baht(a.balance)}</span>
              </li>
            ))}
          </ul>
          {list.length > SHOWN_ACCOUNTS && (
            <Link href="/banks" className={cn(LINK, "text-sm")}>
              {fmt(ov.moreAccounts, { n: formatNumber(list.length - SHOWN_ACCOUNTS) })}
            </Link>
          )}
        </>
      )}
    </DashCard>
  );
}

/* ---------- Payment gateways, point activities, tournament ---------- */

function Figures({ rows }: { rows: { label: string; value: string; sub?: string }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @min-[22rem]:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label} className="min-w-0">
          <dt className="truncate text-ink-2">{r.label}</dt>
          <dd className="tnum text-base font-semibold text-ink">{r.value}</dd>
          {r.sub && <dd className="tnum truncate text-xs text-ink-3">{r.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function GatewayCard({ d, t }: { d: Overview; t: Dict }) {
  const db = t.admin.dashboard;
  const ov = db.overview;
  const fl = db.flow;
  const g = d.gateway!;
  const r = g.requests;
  const asked = r.paid.n + r.waiting.n + r.expired.n + r.cancelled.n;
  const items = (n: number) => fmt(db.items, { n: formatNumber(n) });
  return (
    <DashCard title="Payment Gateway" footer={<MoreLink href="/dashboard/gateway">{ov.gatewayLink}</MoreLink>}>
      {!g.configured ? (
        <CardEmpty title={db.gatewayOff} hint={d.can.payments ? <MoreLink href="/payments">{db.gatewayOffLink}</MoreLink> : db.gatewayOffAsk} />
      ) : (
        <>
          {asked === 0 ? (
            <p className="text-sm text-ink-2">{fl.gatewayNone}</p>
          ) : (
            <Headline value={shareLabel(r.paid.n, asked)} caption={fmt(fl.gatewayHeadline, { n: formatNumber(asked) })} />
          )}
          <Figures
            rows={[
              { label: ov.qrIn, value: baht(r.paid.sum), sub: items(r.paid.n) },
              { label: ov.payoutsOut, value: baht(g.payouts.paid.sum), sub: items(g.payouts.paid.n) },
              ...(g.payouts.fee > 0 ? [{ label: ov.fee, value: baht(g.payouts.fee) }] : []),
            ]}
          />
          <ul className="mt-auto flex flex-wrap gap-1.5">
            {g.gateways.map((x) => (
              <li key={x.id}>
                <Badge tone={x.active ? "neutral" : "outline"}>
                  {x.name}
                  {x.sandbox && <span className="font-normal">· {ov.sandbox}</span>}
                  {!x.active && <span className="font-normal">· {ov.inactive}</span>}
                </Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </DashCard>
  );
}

export function ActivitiesCard({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const ad = t.admin.dashboard.activities;
  const a = d.activities!;
  const any = a.spins + a.trades + a.checkins + a.missions + a.levelUps > 0;
  const n = (v: number) => formatNumber(v);
  return (
    <DashCard title={t.admin.shell.items.dashboardActivities} footer={<MoreLink href="/dashboard/activities">{ov.activitiesLink}</MoreLink>}>
      {!any ? (
        <CardEmpty title={ad.none} />
      ) : (
        <>
          <Headline value={baht(a.paid)} caption={ad.paid} />
          <Figures
            rows={[
              { label: ad.given, value: n(a.given), sub: fmt(ad.givenHint, { checkins: n(a.checkins), missions: n(a.missions) }) },
              { label: ad.spent, value: n(a.spent), sub: fmt(ad.spentHint, { spins: n(a.spins), trades: n(a.trades) }) },
              { label: ad.levels, value: baht(a.levelPaid), sub: fmt(ad.levelsHint, { n: n(a.levelUps) }) },
            ]}
          />
        </>
      )}
    </DashCard>
  );
}

export function TournamentCard({ d, t, lang }: { d: Overview; t: Dict; lang: Locale }) {
  const ov = t.admin.dashboard.overview;
  const tn = t.admin.dashboard.tournament;
  const tr = d.tournament!;
  return (
    <DashCard
      title={t.admin.shell.items.dashboardTournament}
      aside={tr.enabled ? fmt(ov.weekEnds, { time: formatDateTime(tr.endsAt, lang) }) : undefined}
      footer={
        <>
          {tr.enabled && <span className="tnum">{`${tn.pool} ${baht(tr.pool)}`}</span>}
          <span className="ml-auto">
            <MoreLink href="/dashboard/tournament">{ov.tournamentLink}</MoreLink>
          </span>
        </>
      }
    >
      {!tr.enabled ? (
        <CardEmpty title={tn.off} hint={d.can.tournamentSettings ? <MoreLink href="/tournament">{tn.settingsLink}</MoreLink> : undefined} />
      ) : tr.top.length === 0 ? (
        <CardEmpty title={ov.noPlacers} />
      ) : (
        <ol className="-my-1 flex flex-col divide-y divide-line text-sm">
          {tr.top.map((p) => (
            <li key={p.userId} className="flex min-w-0 items-center gap-3 py-2">
              <span
                className={cn(
                  "tnum grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold",
                  p.rank === 1 ? "bg-gold text-ink" : "bg-panel text-ink-2",
                )}
              >
                {p.rank}
              </span>
              <span className="min-w-0 flex-1">
                <Person userId={p.userId} name={p.name} phone={p.phone} link={d.can.members} />
                <span className="tnum block text-xs text-ink-3">{baht(p.prize)}</span>
              </span>
              <span className="tnum shrink-0 font-semibold text-ink">{baht(p.bets)}</span>
            </li>
          ))}
        </ol>
      )}
    </DashCard>
  );
}

/* ---------- The latest deposits, withdrawals and staff top-ups ---------- */

function Person({ userId, name, phone, link }: { userId: number; name: string; phone: string | null; link: boolean }) {
  const label = name || phone || "-";
  return link ? (
    <Link href={`/members/${userId}`} className="block truncate font-medium text-ink hover:text-brand">
      {label}
    </Link>
  ) : (
    <span className="block truncate font-medium text-ink">{label}</span>
  );
}

/** When money moved, to the second, as the deposits and withdrawals lists show it. */
const whenOf = (ms: number) => formatStamp(ms);

type Row = { key: string; person: ReactNode; meta: string; note?: string; amount: ReactNode; badge?: { tone: BadgeTone; label: string } };

function Latest({
  id,
  title,
  hint,
  href,
  viewAll,
  empty,
  rows,
}: {
  id: string;
  title: string;
  hint?: string;
  href: string | null;
  viewAll: string;
  empty: string;
  rows: Row[];
}) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 id={id} className="font-semibold text-ink">
            {title}
          </h2>
          {hint && <p className="text-xs text-ink-3">{hint}</p>}
        </div>
        {href && (
          <Link href={href} className={cn(LINK, "shrink-0 text-sm")}>
            {viewAll}
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <CardEmpty title={empty} />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.key} className="flex items-start gap-3 px-5 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                {r.person}
                <p className="tnum truncate text-xs text-ink-3">{r.meta}</p>
                {r.note && <p className="truncate text-xs text-ink-2">{r.note}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-semibold">{r.amount}</span>
                {r.badge && <Badge tone={r.badge.tone}>{r.badge.label}</Badge>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const TONE: Record<string, BadgeTone> = { pending: "warning", approved: "success", rejected: "danger" };

export function LatestDeposits({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const status = t.admin.ops.lookup.depositStatus as Record<string, string>;
  return (
    <Latest
      id="ov-deposits"
      title={ov.latestDeposits}
      href="/deposits?view=all"
      viewAll={ov.viewAll}
      empty={ov.noDeposits}
      rows={(d.deposits ?? []).map((x) => ({
        key: `d${x.id}`,
        person: <Person {...x} link={d.can.members} />,
        meta: `${ov.channel[x.channel]} · ${whenOf(x.at)}`,
        amount: <Money satang={x.amount} decimals="auto" />,
        badge: { tone: TONE[x.status] ?? "neutral", label: status[x.status] ?? x.status },
      }))}
    />
  );
}

export function LatestWithdrawals({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const fl = t.admin.dashboard.flow;
  const status: Record<string, string> = { pending: fl.outWaiting, approved: fl.outPaid, rejected: fl.outRejected };
  return (
    <Latest
      id="ov-withdrawals"
      title={ov.latestWithdrawals}
      href="/withdrawals?view=all"
      viewAll={ov.viewAll}
      empty={ov.noWithdrawals}
      rows={(d.withdrawals ?? []).map((x) => ({
        key: `w${x.id}`,
        person: <Person {...x} link={d.can.members} />,
        meta: [x.status === "approved" ? (x.gateway ? ov.viaGateway : ov.byHand) : null, whenOf(x.at)].filter(Boolean).join(" · "),
        amount: <Money satang={x.amount} decimals="auto" />,
        badge: { tone: TONE[x.status] ?? "neutral", label: status[x.status] ?? x.status },
      }))}
    />
  );
}

export function LatestAdjustments({ d, t }: { d: Overview; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  return (
    <Latest
      id="ov-adjustments"
      title={ov.latestAdjustments}
      hint={ov.adjustmentsHint}
      href={d.can.adjustmentsReport ? "/reports/adjustments" : "/audit"}
      viewAll={ov.viewAll}
      empty={ov.noAdjustments}
      rows={(d.adjustments ?? []).map((x) => ({
        key: `a${x.id}`,
        person: <Person {...x} link={d.can.members} />,
        meta: [x.staff ? fmt(ov.by, { name: x.staff }) : null, whenOf(x.at)].filter(Boolean).join(" · "),
        note: x.note || undefined,
        // In credits, as staff typed them, with their dollars under them.
        amount: <CreditMoney units={x.amount} unit={t.admin.shell.credits} sign className={x.amount < 0 ? "text-danger" : "text-success"} />,
      }))}
    />
  );
}
