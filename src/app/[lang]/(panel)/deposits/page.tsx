import { AlertTriangle } from "lucide-react";
import { Suspense } from "react";
import { DepositsTable } from "@/components/admin/deposits-table";
import { MoneyToolbar } from "@/components/admin/money-toolbar";
import { Pager } from "@/components/admin/pager";
import { Card, PageHeader, Skeleton } from "@/components/ui/primitives";
import { DEPOSIT_VIEWS, listQuery } from "@/domain/money-lists";
import { getI18n, titled } from "@/i18n/rsc";
import { getDepositsPage } from "@/server/data/money";

export const generateMetadata = () => titled((t) => t.admin.ops.money.deposits.title);

/** Deposits: every deposit with the money that came in for it, and money in from LINE no deposit took; checked, credited and matched here. */
export default async function DepositsPage({ searchParams }: PageProps<"/[lang]/deposits">) {
  const dp = (await getI18n()).t.admin.ops.money.deposits;
  return (
    <>
      <PageHeader title={dp.title} description={dp.description} />
      <Suspense fallback={<Skeleton className="h-[560px] rounded-card" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/[lang]/deposits">, "searchParams">) {
  const [d, { t }] = await Promise.all([getDepositsPage(await searchParams), getI18n()]);
  const m = t.admin.ops.money;
  const dp = m.deposits;
  const f = d.filter;
  return (
    <>
      {d.stalled && (
        <p role="alert" className="mb-4 flex items-center gap-3 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          {t.admin.dashboard.stalled}
        </p>
      )}
      <MoneyToolbar
        basePath="/deposits"
        filter={f}
        views={DEPOSIT_VIEWS.map((id) => ({ id, label: dp.views[id], count: id === "review" ? d.toCheck : id === "awaiting" ? d.awaiting : undefined }))}
        search={dp.search}
        words={{ search: m.search, clear: m.clear, perPage: m.perPage, views: dp.title }}
        note={f.view === "review" ? dp.reviewHint : null}
      />
      {d.rows.length === 0 ? <Card className="px-4 py-10 text-center text-sm text-ink-3">{dp.empty[f.view]}</Card> : <DepositsTable d={d} t={t} />}
      <Pager page={f.page} older={d.older} href={(page) => `/deposits${listQuery(f, { page })}`} words={t.admin.ops.ledger} />
    </>
  );
}
