import { Link2 } from "lucide-react";
import { Suspense } from "react";
import { CampaignLinks } from "@/components/admin/campaign-links";
import { DashboardPeriod } from "@/components/admin/dashboard-period";
import { FunnelBars } from "@/components/admin/funnel-bars";
import { KpiStrip } from "@/components/admin/kpi-strip";
import { ServerTimeSync } from "@/components/ui/clock";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/primitives";
import { shareOf } from "@/domain/campaigns";
import { formatBaht } from "@/core/rules/money";
import { fmt, formatNumber } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getCampaignReport } from "@/server/data/campaigns";

export const generateMetadata = () => titled((t) => t.admin.content.campaigns.title);

export default async function CampaignsPage({ searchParams }: PageProps<"/[lang]/campaigns">) {
  const c = (await getI18n()).t.admin.content.campaigns;
  return (
    <>
      <PageHeader title={c.title} description={c.description} />
      <Suspense fallback={<Skeleton className="h-[640px] rounded-card" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;
const pct = (part: number, whole: number) => {
  const s = shareOf(part, whole);
  return s === null ? "-" : `${Math.round(s * 100)}%`;
};

async function Body({ searchParams }: { searchParams: PageProps<"/[lang]/campaigns">["searchParams"] }) {
  const sp = await searchParams;
  const [d, { lang, t }] = await Promise.all([getCampaignReport({ period: one(sp.period), from: one(sp.from), to: one(sp.to) }), getI18n()]);
  const c = t.admin.content.campaigns;
  if (!d.ready) {
    return (
      <div className="rounded-card border border-line bg-surface shadow-card">
        <EmptyState icon={<Link2 className="size-5" aria-hidden="true" />} title={c.notReadyTitle} description={c.notReadyText} />
      </div>
    );
  }
  const f = d.totals.funnel;
  return (
    <div className="flex flex-col gap-5">
      <ServerTimeSync serverNow={d.serverNow} />
      <DashboardPeriod basePath="/campaigns" range={d.range} lang={lang} t={t} note={d.range.whole ? null : t.admin.shell.period.partDayClicks} />
      <KpiStrip
        items={[
          { key: "clicks", label: c.clicks, value: formatNumber(d.totals.clicks), sub: c.clicksHint },
          { key: "signups", label: c.stages.signups, value: formatNumber(f.signups), sub: fmt(c.ofClicks, { pct: pct(f.signups, d.totals.clicks) }) },
          { key: "first", label: c.stages.firstDeposit, value: formatNumber(f.firstDeposit), sub: fmt(c.ofSignups, { pct: pct(f.firstDeposit, f.signups) }) },
          { key: "repeat", label: c.stages.repeat, value: formatNumber(f.repeat), sub: fmt(c.ofSignups, { pct: pct(f.repeat, f.signups) }) },
          { key: "deposited", label: c.deposited, value: baht(f.deposited), sub: fmt(c.organicHint, { pct: pct(d.organic.firstDeposit, d.organic.signups) }) },
        ]}
      />
      <FunnelBars
        title={c.funnelChart}
        emptyText={c.funnelEmpty}
        rows={[
          ...d.channels.map((ch) => ({ key: ch.channel, label: c.channels[ch.channel], funnel: ch.funnel })),
          ...(d.organic.signups > 0 ? [{ key: "organic", label: c.organic, reference: true, funnel: d.organic }] : []),
        ]}
      />
      <CampaignLinks campaigns={d.campaigns} canManage={d.canManage} site={d.site} />
    </div>
  );
}
