import Link from "next/link";
import { Suspense } from "react";
import { ChannelList } from "@/components/admin/gateway-channels";
import { AddGateway, CopyLink, GatewayLogoTools, GatewayTools } from "@/components/admin/payment-gateways";
import { Table, Td, Th } from "@/components/admin/ui";
import { Badge, Card, Money, PageHeader, SectionTitle, Skeleton, type BadgeTone } from "@/components/ui/primitives";
import { fmt, formatDateTime, formatStamp } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getPaymentsPage, type GatewayView } from "@/server/data/payments";
import { dollarsOfUnits } from "@/lib/credits";

export const generateMetadata = () => titled((t) => t.admin.content.payments.title);

export default async function PaymentsPage() {
  const p = (await getI18n()).t.admin.content.payments;
  return (
    <>
      <PageHeader title={p.title} description={p.description} />
      <p className="-mt-2 mb-5 text-sm text-ink-2">
        {p.statsMoved}{" "}
        <Link href="/dashboard/gateway" className="font-semibold text-brand hover:underline">
          {p.statsLink}
        </Link>
      </p>
      <Suspense fallback={<Skeleton className="h-[520px] rounded-card" />}>
        <Body />
      </Suspense>
    </>
  );
}


const STATUS_TONE: Record<string, BadgeTone> = { awaiting: "brand", pending: "warning", approved: "success", rejected: "danger", expired: "neutral" };

async function Body() {
  const [data, { lang, t }] = await Promise.all([getPaymentsPage(), getI18n()]);
  const p = t.admin.content.payments;
  const baht = (satang: number) => dollarsOfUnits(satang).toLocaleString("en-US");
  const statuses = p.statuses as Record<string, string>;

  const lastCheck = (g: GatewayView) => {
    if (!g.check || g.checkedAt === null) return <span className="text-ink-3">{p.neverTested}</span>;
    const when = fmt(p.testedAt, { time: formatDateTime(g.checkedAt, lang) });
    if (!g.check.ok) {
      return (
        <span className="text-danger">
          {fmt(p.testFail, { error: g.check.code })}
          <span className="block text-xs text-ink-3">{when}</span>
        </span>
      );
    }
    return (
      <span className="text-success">
        {fmt(p.testOk, { org: g.check.org || "-" })}
        {g.check.min !== null && g.check.max !== null && (
          <span className="block text-xs text-ink-2">{fmt(p.testLimits, { min: baht(g.check.min), max: baht(g.check.max) })}</span>
        )}
        <span className="block text-xs text-ink-3">{when}</span>
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {!data.secretReady && <Card className="p-4 text-sm font-medium text-danger">{p.noSecretKey}</Card>}
      <Card className="p-4 text-sm leading-relaxed text-ink-2">
        <p className="mb-1.5 font-semibold text-ink">{p.setupTitle}</p>
        <ol className="list-decimal space-y-0.5 pl-5">
          <li>{p.setup1}</li>
          <li>{p.setup2}</li>
          <li>{p.setup3}</li>
          <li>{p.setup4}</li>
        </ol>
      </Card>
      {data.can.manage && data.secretReady && <AddGateway providers={data.providers} siteAccounts={data.siteAccounts} />}

      <section aria-labelledby="gateways">
        <SectionTitle id="gateways">{p.list}</SectionTitle>
        {data.gateways.length === 0 ? (
          <Card className="px-4 py-6 text-center text-sm text-ink-3">{p.none}</Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {data.gateways.map((g) => (
              <Card key={g.id} className="flex flex-col gap-4 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                  {g.logoSrc && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.logoSrc} alt="" width={44} height={44} className="size-11 shrink-0 rounded-control object-contain" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {g.name}
                      <Badge tone={g.mode === "live" ? "success" : "warning"} className="ml-2">
                        {p.modes[g.mode]}
                      </Badge>
                      <Badge tone={g.active ? "brand" : "neutral"} className="ml-1.5">
                        {g.active ? p.on : p.off}
                      </Badge>
                    </p>
                    <p className="text-sm text-ink-3">{g.providerLabel}</p>
                  </div>
                  </div>
                  <div className="text-right text-xs text-ink-3">
                    <p>{p.limits}</p>
                    <p className="tnum text-sm text-ink-2">
                      {(g.minBaht || g.defaultMinBaht).toLocaleString("en-US")} – {(g.maxBaht || g.defaultMaxBaht).toLocaleString("en-US")}
                    </p>
                    {g.minBaht === 0 && g.maxBaht === 0 && <p>{p.noLimit}</p>}
                  </div>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-ink-3">{p.apiKey}</dt>
                  <dd className="font-mono text-xs leading-5">{g.keyHint ?? <span className="font-sans text-danger">{p.noKey}</span>}</dd>
                  <dt className="text-ink-3">{p.apiSecret}</dt>
                  <dd>{g.hasSecret ? p.secretStored : <span className="text-danger">{p.noKey}</span>}</dd>
                  {g.mode === "sandbox" && (
                    <>
                      <dt className="text-ink-3">{p.testers}</dt>
                      <dd className="tnum">{g.testers || "-"}</dd>
                    </>
                  )}
                  <dt className="text-ink-3">{p.lastCheck}</dt>
                  <dd>{lastCheck(g)}</dd>
                </dl>
                {g.callback && (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-semibold text-ink-2">{p.callbacks}</p>
                    {!data.site && <p className="text-xs text-warning">{p.noSiteUrl}</p>}
                    {data.site && !data.https && <p className="text-xs text-warning">{p.notHttps}</p>}
                    <CopyLink label={p.payinUrl} value={g.callback.payin} />
                    {g.callback.payout && <CopyLink label={p.payoutUrl} value={g.callback.payout} />}
                  </div>
                )}
                {g.hasChannels && <ChannelList channels={g.channels} siteAccounts={data.siteAccounts} />}
                {data.can.manage && <GatewayLogoTools gateway={g} />}
                {data.can.manage && <GatewayTools gateway={g} providers={data.providers} siteAccounts={data.siteAccounts} />}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="recent">
        <SectionTitle id="recent">{p.recent}</SectionTitle>
        <Table minWidth={720}>
          <thead>
            <tr>
              <Th>{p.colTime}</Th>
              <Th>{p.colMember}</Th>
              <Th>{p.colGateway}</Th>
              <Th align="right">{p.colAmount}</Th>
              <Th align="right">{p.colStatus}</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.recent.map((d) => {
              // Money the gateway took back after the member was credited, or a payment that did not credit: staff look.
              const flag =
                d.status === "approved" && (d.gatewayStatus === "refunded" || d.gatewayStatus === "rejected")
                  ? p.flagRefunded
                  : d.gatewayStatus === "success" && d.status !== "approved"
                    ? p.flagHeld
                    : null;
              return (
                <tr key={d.id}>
                  <Td className="whitespace-nowrap">{formatStamp(d.createdAt)}</Td>
                  <Td>
                    <Link href={`/members/${d.userId}`} className="font-medium hover:text-brand">
                      {d.member || d.phone || "-"}
                    </Link>
                    <span className="tnum block text-xs text-ink-3">{d.phone}</span>
                  </Td>
                  <Td>
                    {d.gatewayLogo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={d.gatewayLogo} alt="" width={20} height={20} className="mr-1.5 inline-block size-5 object-contain align-[-4px]" />
                    )}
                    {d.gatewayName ?? "-"}
                    {d.sandbox && (
                      <Badge tone="warning" className="ml-1.5">
                        {p.sandbox}
                      </Badge>
                    )}
                    <span className="block text-xs text-ink-3">{d.gatewayStatus ?? "-"}</span>
                  </Td>
                  <Td align="right">
                    <Money satang={d.amount} className="font-semibold" />
                  </Td>
                  <Td align="right">
                    <Badge tone={STATUS_TONE[d.status] ?? "neutral"}>{statuses[d.status] ?? d.status}</Badge>
                    {flag && <span className="mt-1 block max-w-60 text-xs text-danger">{flag}</span>}
                  </Td>
                </tr>
              );
            })}
            {data.recent.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-3">
                  {p.noRecent}
                </td>
              </tr>
            )}
          </tbody>
        </Table>
      </section>
    </div>
  );
}
