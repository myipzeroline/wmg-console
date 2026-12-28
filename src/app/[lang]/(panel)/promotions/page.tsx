import { Suspense } from "react";
import { clockText, timeWindow } from "@/domain/promo-rules";
import { PromoEditor, VoucherCreate, VoucherToggle } from "@/components/admin/forms";
import { Table, Td, Th } from "@/components/admin/ui";
import { Badge, Card, Money, PageHeader, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { formatBaht } from "@/core/rules/money";
import { fmt, formatDate } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getAdminContent } from "@/server/data/admin";
import { imageSrc } from "@/domain/media-ref";

export const generateMetadata = () => titled((t) => t.admin.content.promotions.title);

export default async function AdminPromotionsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.admin.content.promotions.title} />
      <Suspense fallback={<Skeleton className="h-[520px] rounded-card" />}>
        <PromoBody />
      </Suspense>
    </>
  );
}

/** A promotion's time of day as "20:00" and "22:00", or null for all day. */
function hours(p: { window_from: number | null; window_to: number | null }) {
  const w = timeWindow(p.window_from, p.window_to);
  return w ? { from: clockText(w.from), to: clockText(w.to) } : null;
}

async function PromoBody() {
  const [{ promotions, vouchers }, { lang, t }] = await Promise.all([getAdminContent(), getI18n()]);
  const pr = t.admin.content.promotions;
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="promos">
        <SectionTitle id="promos" action={<PromoEditor promo={null} />}>
          {pr.promotions}
        </SectionTitle>
        <Card className="divide-y divide-line">
          {promotions.map((p) => (
            <div key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              {p.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageSrc(p.image, 320) ?? ""} alt="" className="aspect-[2/1] w-full shrink-0 rounded-control object-cover sm:w-32" />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {p.title}
                  {p.active ? <Badge tone="success">{pr.on}</Badge> : <Badge tone="outline">{pr.off}</Badge>}
                  {p.away_days > 0 && <Badge tone="brand">{fmt(pr.awayTerm, { n: p.away_days })}</Badge>}
                  {hours(p) && <Badge tone="brand">{fmt(pr.hoursTerm, hours(p)!)}</Badge>}
                  {p.birthday && <Badge tone="brand">{pr.birthdayTerms[p.birthday]}</Badge>}
                  {p.streak_days > 0 && <Badge tone="brand">{fmt(pr.streakTerm, { n: p.streak_days })}</Badge>}
                </p>
                <p className="text-sm text-ink-2">{p.summary}</p>
                {p.bonus_percent > 0 && (
                  <p className="tnum text-xs text-ink-3">
                    {fmt(pr.terms, { pct: p.bonus_percent, max: `$${formatBaht(p.max_bonus, { decimals: "auto" })}`, min: `$${formatBaht(p.min_deposit, { decimals: "auto" })}`, x: p.turnover_x })}
                    {p.max_deposit > 0
                      ? ` · ${fmt(p.max_deposit === p.min_deposit ? pr.exactTerm : pr.maxDepositTerm, { amount: `$${formatBaht(p.max_deposit, { decimals: "auto" })}` })}`
                      : ""}
                    {p.once_per_user ? pr.once : ""}
                    {p.withdraw_cap_x > 0 ? ` · ${fmt(pr.capTerm, { x: p.withdraw_cap_x })}` : ""}
                    {p.withdraw_cap_max > 0 ? ` · ${fmt(pr.capMaxTerm, { amount: `$${formatBaht(p.withdraw_cap_max, { decimals: "auto" })}` })}` : ""}
                    {p.first_deposit_only === 1 ? pr.firstTerm : ""}
                  </p>
                )}
              </div>
              <PromoEditor promo={p} />
            </div>
          ))}
        </Card>
      </section>

      <section aria-labelledby="vouchers">
        <SectionTitle id="vouchers">{pr.vouchers}</SectionTitle>
        <VoucherCreate />
        <Table minWidth={720} className="mt-3">
          <thead>
            <tr>
              <Th>{pr.code}</Th>
              <Th align="right">{pr.value}</Th>
              <Th align="right">{pr.used}</Th>
              <Th>{pr.expires}</Th>
              <Th align="right">{pr.capCol}</Th>
              <Th>{pr.note}</Th>
              <Th align="right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {vouchers.map((v) => (
              <tr key={v.id}>
                <Td className="tnum font-semibold tracking-[0.06em]">
                  {v.code} {!v.active && <Badge tone="outline">{pr.off}</Badge>}
                </Td>
                <Td align="right">
                  <Money satang={v.value} decimals="auto" />
                </Td>
                <Td align="right" className="tnum">
                  {v.used}/{v.max_uses}
                </Td>
                <Td>{v.expires_at ? formatDate(v.expires_at, lang) : pr.never}</Td>
                <Td align="right" className="tnum">
                  {v.withdraw_cap_x > 0 ? fmt(pr.voucherCapTerm, { x: v.withdraw_cap_x }) : "-"}
                </Td>
                <Td className="text-ink-2">{v.note ?? "-"}</Td>
                <Td align="right">
                  <VoucherToggle id={v.id} code={v.code} active={v.active === 1} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>
    </div>
  );
}
