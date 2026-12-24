import { AlertTriangle } from "lucide-react";
import { Delta } from "@/components/admin/charts";
import { DashboardPeriod } from "@/components/admin/dashboard-period";
import { FlowChart } from "@/components/admin/flow-chart";
import { KpiStrip, type Kpi } from "@/components/admin/kpi-strip";
import {
  ActivitiesCard,
  BalancesCard,
  GatewayCard,
  LatestAdjustments,
  LatestDeposits,
  LatestWithdrawals,
  MoreLink,
  PartHead,
  TodoStrip,
  TournamentCard,
} from "@/components/admin/overview-parts";
import { TransferLogo } from "@/components/admin/transfer-games";
import { cn } from "@/lib/cn";
import { TRANSFER_REPORT_SLUG } from "@/domain/transfer-games";
import { ServerTimeSync } from "@/components/ui/clock";
import { formatBaht } from "@/core/rules/money";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatNumber } from "@/i18n/format";
import type { Overview } from "@/server/data/overview";

/**
 * The summary cards (the website's bank accounts, payment gateways, point activities, tournament) by how
 * many the viewer may see: four go two by two, then four across; three go three across, the third taking
 * the whole row on two columns. Written out whole so the styles are generated.
 */
const CARD_GRID: Record<number, string> = {
  1: "grid grid-cols-1 gap-5",
  2: "grid grid-cols-1 gap-5 lg:grid-cols-2",
  3: "grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3 lg:[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1",
  4: "grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-4",
};

/** The latest lists the same way: two side by side, three across from laptop widths (the third alone takes the row on two columns). */
const LIST_GRID: Record<number, string> = {
  1: "grid grid-cols-1 gap-5",
  2: "grid grid-cols-1 gap-5 lg:grid-cols-2",
  3: "grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3 lg:[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1",
};

const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;
const signed = (satang: number) => `${satang < 0 ? "-" : ""}$${formatBaht(Math.abs(satang), { decimals: "auto" })}`;

/**
 * The overview page's body: the period, the jobs waiting now, money in and out with the website's bank
 * accounts, the payment gateways, point activities and tournament in short, and the latest deposits,
 * withdrawals and staff top-ups. Parts the viewer may not see are left out (their data is null).
 */
export function OverviewView({ d, t, lang }: { d: Overview; t: Dict; lang: Locale }) {
  const db = t.admin.dashboard;
  const ov = db.overview;
  const fl = db.flow;
  const cards = [d.accounts, d.gateway, d.activities, d.tournament].filter(Boolean).length;
  const lists = [d.deposits, d.withdrawals, d.adjustments].filter(Boolean).length;
  return (
    <div className="flex flex-col gap-8">
      <ServerTimeSync serverNow={d.serverNow} />
      <div className="flex flex-col gap-4">
        <DashboardPeriod basePath="/" range={d.range} lang={lang} t={t} note={!d.range.whole && d.game ? t.admin.shell.period.partDayGames : null} />
        {d.stalled && (
          <p role="alert" className="flex items-center gap-3 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
            <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
            {db.stalled}
          </p>
        )}
      </div>

      <TodoStrip d={d} t={t} />

      {(d.money || d.flow) && (
        <section aria-labelledby="ov-bank" className="flex flex-col gap-4">
          <PartHead id="ov-bank" title={ov.bank} href="/dashboard/bank" link={ov.bankLink} />
          {d.money && <KpiStrip items={moneyKpis(d, t)} />}
          {d.flow && (
            <FlowChart
              title={fmt(fl.unit, { when: d.flow.kind === "rolling" ? fl.rolling : d.flow.kind === "hours" ? db.hourly : db.daily })}
              points={d.flow.points}
              series={[
                { key: "deposits", label: db.depositSeries, color: "viz-1", area: true, total: d.flow.points.reduce((a, p) => a + p.deposits, 0) },
                { key: "withdrawals", label: db.withdrawSeries, color: "viz-2", total: d.flow.points.reduce((a, p) => a + p.withdrawals, 0) },
              ]}
              avgLabel={fl.avg7}
            />
          )}
        </section>
      )}

      {d.ambCredit && d.ambCredit.state !== "off" && <AmbCreditCard c={d.ambCredit} t={t} canManage={d.can.games} />}

      {d.transfer && d.transfer.products.length > 0 && (
        <section aria-labelledby="ov-transfer" className="flex flex-col gap-4">
          <PartHead
            id="ov-transfer"
            title={ov.transferTitle}
            href={d.can.games ? "/transfer-games" : `/reports/${TRANSFER_REPORT_SLUG[d.transfer.products[0].id]}`}
            link={ov.transferLink}
          />
          <div className={d.transfer.products.length > 1 ? "grid grid-cols-1 gap-5 lg:grid-cols-2" : "grid grid-cols-1 gap-5"}>
            {d.transfer.products.map((p) => (
              <TransferGameCard key={p.id} p={p} t={t} />
            ))}
          </div>
        </section>
      )}

      {cards > 0 && (
        <div className={CARD_GRID[cards]}>
          {d.accounts && <BalancesCard d={d} t={t} />}
          {d.gateway && <GatewayCard d={d} t={t} />}
          {d.activities && <ActivitiesCard d={d} t={t} />}
          {d.tournament && <TournamentCard d={d} t={t} lang={lang} />}
        </div>
      )}

      {lists > 0 && (
        <div className={LIST_GRID[lists]}>
          {d.deposits && <LatestDeposits d={d} t={t} />}
          {d.withdrawals && <LatestWithdrawals d={d} t={t} />}
          {d.adjustments && <LatestAdjustments d={d} t={t} />}
        </div>
      )}
    </div>
  );
}

/** Money in, money out, what is left, the game's profit and new members over the period, against the period before. */
function moneyKpis(d: Overview, t: Dict): Kpi[] {
  const db = t.admin.dashboard;
  const ov = db.overview;
  const m = d.money!;
  const items = (n: number) => fmt(db.items, { n: formatNumber(n) });
  return [
    {
      key: "deposits",
      label: db.deposits,
      swatch: d.flow ? "viz-1" : undefined,
      value: baht(m.deposits.sum),
      delta: <Delta value={m.change.deposits} upIsGood />,
      sub: items(m.deposits.n),
    },
    {
      key: "withdrawals",
      label: db.withdrawals,
      swatch: d.flow ? "viz-2" : undefined,
      value: baht(m.withdrawals.sum),
      delta: <Delta value={m.change.withdrawals} upIsGood={null} />,
      sub: items(m.withdrawals.n),
    },
    { key: "net", label: db.flow.net, value: signed(m.net), tone: m.net < 0 ? "danger" : undefined, sub: db.flow.netHint },
    ...(d.game
      ? [
          {
            key: "ggr",
            label: ov.ggr,
            value: signed(d.game.ggr),
            tone: d.game.ggr < 0 ? ("danger" as const) : undefined,
            delta: <Delta value={d.game.change} upIsGood />,
            sub: fmt(ov.ggrHint, { amount: baht(d.game.turnover) }),
          },
        ]
      : []),
    {
      key: "members",
      label: db.newMembers,
      value: fmt(db.people, { n: formatNumber(m.newMembers) }),
      delta: <Delta value={m.change.newMembers} upIsGood />,
      sub: fmt(db.firstDeposits, { n: formatNumber(m.firstDeposits) }),
    },
  ];
}

type TransferGame = NonNullable<Overview["transfer"]>["products"][number];

/** The AMB agent's credit: what members can still play AMB's games with; red below the line staff set. */
function AmbCreditCard({ c, t, canManage }: { c: NonNullable<Overview["ambCredit"]>; t: Dict; canManage: boolean }) {
  const ga = t.admin.content.games;
  if (c.state === "off") return null;
  const credits = c.state === "ok" ? (c.units / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null;
  const danger = c.state !== "ok" || c.low;
  return (
    <section aria-labelledby="ov-amb" className="flex flex-col gap-4">
      <PartHead id="ov-amb" title={ga.ambCredit} href={canManage ? "/games" : "/"} link={ga.ambOpen} />
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-card border border-line bg-surface px-4 py-3 shadow-card">
        {c.state === "ok" ? (
          <>
            <p className={cn("tnum text-xl leading-tight font-semibold tracking-tight", danger ? "text-danger" : "text-ink")}>{fmt(ga.ambCreditValue, { credits: credits! })}</p>
            <p className="tnum text-sm text-ink-3">{baht(c.units)}</p>
            {c.low && <p className="text-sm text-danger">{fmt(ga.ambLowUnder, { amount: baht(c.line) })}</p>}
          </>
        ) : (
          <p className="text-sm text-warning">{c.state === "ip" ? fmt(ga.ambCreditIp, { ip: c.ip }) : fmt(ga.ambCreditError, { message: c.message })}</p>
        )}
      </div>
    </section>
  );
}

/**
 * One of Pussy888 and 918Kiss, on its own: its agent's credit (what members' moves in come out of), red
 * below the line staff set, and the money members moved in and out of it over the period, with a link to
 * its report.
 */
function TransferGameCard({ p, t }: { p: TransferGame; t: Dict }) {
  const ov = t.admin.dashboard.overview;
  const credits = p.agent?.ok ? fmt(ov.transferCredits, { n: (p.agent.credits / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) }) : null;
  const tiles: { key: string; label: string; value: string; sub?: string | null; danger?: boolean }[] = [
    {
      key: "agent",
      label: ov.transferAgent,
      value: p.agent?.ok ? baht(p.agent.balance) : ov.transferUnknown,
      sub: p.agent?.ok ? [credits, p.low ? fmt(ov.transferLow, { amount: baht(p.line) }) : null].filter(Boolean).join(" · ") : ov.transferUnknownHint,
      danger: p.low || !p.agent?.ok,
    },
    { key: "in", label: ov.transferIn, value: baht(p.into), sub: fmt(ov.transferMoves, { n: formatNumber(p.moves), m: formatNumber(p.members) }) },
    { key: "out", label: ov.transferOut, value: baht(p.out) },
    { key: "net", label: ov.transferNet, value: signed(p.net), sub: ov.transferNetHint },
  ];
  return (
    <article aria-labelledby={`ov-transfer-${p.id}`} className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h3 id={`ov-transfer-${p.id}`} className="flex items-center gap-2.5 font-semibold text-ink">
          <TransferLogo product={p.id} className="h-7" />
          {p.name}
        </h3>
        <MoreLink href={`/reports/${TRANSFER_REPORT_SLUG[p.id]}`}>{ov.transferReport}</MoreLink>
      </div>
      {/* Joined like the figure strips: hairline dividers that hold in any wrap. */}
      <dl className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.key} className="flex min-w-0 flex-col gap-1 bg-surface p-4">
            <dt className="text-sm text-ink-2">{x.label}</dt>
            <dd className={cn("text-xl leading-tight font-semibold tracking-tight", x.danger ? "text-danger" : "text-ink")}>{x.value}</dd>
            {x.sub && <dd className={cn("text-xs", x.danger ? "text-danger" : "text-ink-3")}>{x.sub}</dd>}
          </div>
        ))}
      </dl>
    </article>
  );
}

