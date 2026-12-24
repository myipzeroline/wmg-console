import Link from "next/link";
import { Suspense } from "react";
import { ColumnChart } from "@/components/admin/charts";
import { DashboardPeriod } from "@/components/admin/dashboard-period";
import { KpiStrip } from "@/components/admin/kpi-strip";
import { Table, Td } from "@/components/admin/ui";
import { ServerTimeSync } from "@/components/ui/clock";
import { Badge, Money, PageHeader, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { formatBaht } from "@/core/rules/money";
import type { Locale } from "@/i18n/config";
import { fmt, formatDateTime, formatNumber } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getActivityDashboard } from "@/server/data/activity-dashboard";

export const generateMetadata = () => titled((t) => t.admin.dashboard.activities.title);

export default async function ActivityDashboardPage({ searchParams }: PageProps<"/[lang]/dashboard/activities">) {
  const ad = (await getI18n()).t.admin.dashboard.activities;
  return (
    <>
      <PageHeader title={ad.title} description={ad.description} />
      <Suspense fallback={<Skeleton className="h-[640px] rounded-card" />}>
        <ActivityBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;

async function ActivityBody({ searchParams }: { searchParams: PageProps<"/[lang]/dashboard/activities">["searchParams"] }) {
  const sp = await searchParams;
  const [d, { lang, t }] = await Promise.all([getActivityDashboard({ period: one(sp.period), from: one(sp.from), to: one(sp.to) }), getI18n()]);
  const ad = t.admin.dashboard.activities;
  const bucket = d.range.bucket === "hour" ? t.admin.dashboard.hourly : t.admin.dashboard.daily;
  const s = d.totals;
  return (
    <div className="flex flex-col gap-5">
      <ServerTimeSync serverNow={d.serverNow} />
      <DashboardPeriod basePath="/dashboard/activities" range={d.range} lang={lang} t={t} />
      <KpiStrip
        items={[
          { key: "paid", label: ad.paid, value: baht(s.wheelPaid + s.shopPaid), sub: fmt(ad.paidHint, { wheel: baht(s.wheelPaid), shop: baht(s.shopPaid) }) },
          {
            key: "spent",
            label: ad.spent,
            value: formatNumber(s.wheelPoints + s.shopPoints),
            sub: fmt(ad.spentHint, { spins: formatNumber(s.spins), trades: formatNumber(s.trades) }),
          },
          {
            key: "given",
            label: ad.given,
            value: formatNumber(s.checkinPoints + s.missionPoints),
            sub: fmt(ad.givenHint, { checkins: formatNumber(s.checkins), missions: formatNumber(s.missions) }),
          },
          { key: "people", label: ad.people, value: s.people === null ? "-" : formatNumber(s.people), sub: ad.peopleHint },
          { key: "levels", label: ad.levels, value: baht(s.levelPaid), sub: fmt(ad.levelsHint, { n: formatNumber(s.levelUps) }) },
        ]}
      />
      <ColumnChart
        title={fmt(ad.timesChart, { bucket })}
        rows={d.chart}
        kind="count"
        series={[
          { key: "spins", label: ad.spins, color: "viz-1" },
          { key: "checkins", label: ad.checkins, color: "viz-2" },
          { key: "trades", label: ad.trades, color: "viz-3" },
          { key: "missions", label: ad.missions, color: "viz-4" },
        ]}
        emptyText={ad.none}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ColumnChart
          title={fmt(ad.creditChart, { bucket })}
          rows={d.chart}
          kind="baht"
          series={[
            { key: "wheelPaid", label: ad.wheel, color: "viz-1" },
            { key: "shopPaid", label: ad.shop, color: "viz-2" },
            { key: "levelPaid", label: ad.levelBonus, color: "viz-3" },
          ]}
          emptyText={ad.none}
        />
        <ColumnChart
          title={fmt(ad.pointsChart, { bucket })}
          rows={d.chart}
          kind="count"
          series={[
            { key: "given", label: ad.givenSeries, color: "viz-1" },
            { key: "spent", label: ad.spentSeries, color: "viz-2" },
          ]}
          emptyText={ad.none}
        />
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Recent
          title={ad.recentWins}
          empty={ad.noWins}
          rows={d.wins.map((w) => ({
            key: `w${w.id}`,
            userId: w.userId,
            name: w.name,
            phone: w.phone,
            at: w.at,
            right: <Money satang={w.amount} decimals="auto" />,
          }))}
          members={d.members}
          lang={lang}
        />
        <Recent
          title={ad.recentTrades}
          empty={ad.noTrades}
          rows={d.trades.map((r) => ({
            key: `t${r.id}`,
            userId: r.userId,
            name: r.name,
            phone: r.phone,
            at: r.at,
            right: <Money satang={r.credit} decimals="auto" />,
            sub: fmt(ad.pointsN, { n: formatNumber(r.points) }),
          }))}
          members={d.members}
          lang={lang}
        />
        <Recent
          title={ad.recentLevelUps}
          empty={ad.noLevelUps}
          rows={d.levelUps.map((u) => ({
            key: `l${u.userId}-${u.level}`,
            userId: u.userId,
            name: u.member,
            phone: u.phone,
            at: u.at,
            right: <Money satang={u.bonus} decimals="auto" />,
            sub: <Badge tone="brand">{u.name}</Badge>,
          }))}
          members={d.members}
          lang={lang}
        />
      </div>
    </div>
  );
}

type Row = { key: string; userId: number; name: string; phone: string | null; at: number; right: React.ReactNode; sub?: React.ReactNode };

function Recent({ title, empty, rows, members, lang }: { title: string; empty: string; rows: Row[]; members: boolean; lang: Locale }) {
  return (
    <section className="min-w-0">
      <SectionTitle>{title}</SectionTitle>
      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-6 text-center text-sm text-ink-3">{empty}</p>
      ) : (
        <Table minWidth={0}>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.key}>
                <Td>
                  {members ? (
                    <Link href={`/members/${r.userId}`} className="block font-medium hover:text-brand">
                      {r.name || r.phone || "-"}
                    </Link>
                  ) : (
                    <span className="block font-medium">{r.name || r.phone || "-"}</span>
                  )}
                  <span className="block text-xs text-ink-3">{formatDateTime(r.at, lang)}</span>
                </Td>
                <Td align="right">
                  <span className="block font-semibold">{r.right}</span>
                  {r.sub ? <span className="mt-0.5 block text-xs text-ink-3">{r.sub}</span> : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </section>
  );
}
