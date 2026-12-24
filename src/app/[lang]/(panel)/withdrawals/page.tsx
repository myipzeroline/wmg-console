import { AlertTriangle } from "lucide-react";
import { Suspense } from "react";
import { MoneyToolbar } from "@/components/admin/money-toolbar";
import { Pager } from "@/components/admin/pager";
import { WithdrawalsTable } from "@/components/admin/withdrawals-table";
import { Card, PageHeader, Skeleton } from "@/components/ui/primitives";
import { listQuery, WITHDRAWAL_VIEWS } from "@/domain/money-lists";
import { getI18n, titled } from "@/i18n/rsc";
import { getWithdrawalsPage } from "@/server/data/money";

export const generateMetadata = () => titled((t) => t.admin.ops.money.withdrawals.title);

/** Withdrawals: every withdrawal, paid (by a payment gateway or by hand) or refused here. */
export default async function WithdrawalsPage({ searchParams }: PageProps<"/[lang]/withdrawals">) {
  const wd = (await getI18n()).t.admin.ops.money.withdrawals;
  return (
    <>
      <PageHeader title={wd.title} description={wd.description} />
      <Suspense fallback={<Skeleton className="h-[560px] rounded-card" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/[lang]/withdrawals">, "searchParams">) {
  const [d, { t }] = await Promise.all([getWithdrawalsPage(await searchParams), getI18n()]);
  const m = t.admin.ops.money;
  const wd = m.withdrawals;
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
        basePath="/withdrawals"
        filter={f}
        views={WITHDRAWAL_VIEWS.map((id) => ({ id, label: wd.views[id], count: id === "pending" ? d.toPay : undefined }))}
        search={wd.search}
        words={{ search: m.search, clear: m.clear, perPage: m.perPage, views: wd.title }}
        note={f.view === "pending" ? wd.pendingHint : null}
      />
      {d.rows.length === 0 ? (
        <Card className="px-4 py-10 text-center text-sm text-ink-3">{wd.empty[f.view]}</Card>
      ) : (
        <WithdrawalsTable d={d} t={t} />
      )}
      <Pager page={f.page} older={d.older} href={(page) => `/withdrawals${listQuery(f, { page })}`} words={t.admin.ops.ledger} />
    </>
  );
}
