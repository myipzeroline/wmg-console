import Link from "next/link";
import { Download } from "lucide-react";
import { Suspense } from "react";
import { CopyRef } from "@/components/admin/copy-ref";
import { NoCell } from "@/components/admin/money-cells";
import { RangeFields } from "@/components/admin/range-fields";
import { ReportFigures } from "@/components/admin/report-figures";
import { Pager } from "@/components/admin/pager";
import { Table, Td, Th } from "@/components/admin/ui";
import { Money, PageHeader, Skeleton } from "@/components/ui/primitives";
import { LIST_PAGE, ledgerQuery, TX_TYPES, WALLETS } from "@/domain/list-filters";
import { shortId } from "@/domain/reference";
import { fmt, formatStamp } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getLedger } from "@/server/data/ledger";

export const generateMetadata = () => titled((t) => t.admin.ops.ledger.title);

export default function LedgerPage({ searchParams }: PageProps<"/[lang]/transactions">) {
  return (
    <Suspense fallback={<Skeleton className="h-[600px] rounded-card" />}>
      <LedgerBody searchParams={searchParams} />
    </Suspense>
  );
}

const field = "h-10 rounded-control border border-line-strong bg-surface px-3";

async function LedgerBody({ searchParams }: Pick<PageProps<"/[lang]/transactions">, "searchParams">) {
  const [{ filter, rows, older, members, canExport, figures }, { t }] = await Promise.all([getLedger(await searchParams), getI18n()]);
  const l = t.admin.ops.ledger;
  return (
    <>
      <PageHeader
        title={l.title}
        description={l.description}
        actions={
          canExport ? (
            <a
              href={`/transactions/export${ledgerQuery({ ...filter, page: 1 })}`}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-panel"
              download
            >
              <Download className="size-4" aria-hidden="true" />
              {t.admin.reports.download}
            </a>
          ) : null
        }
      />
      {/* The key resets the fields when a link changes the filter. A new search starts at page 1. */}
      <form key={ledgerQuery(filter)} method="get" className="mb-5 flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4">
        <RangeFields variant="stacked" from={filter.from} to={filter.to} labels={{ from: l.from, toLabel: l.to }} className={`${field} tnum`} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{l.type}</span>
          <select name="type" defaultValue={filter.type} className={`${field} min-w-40`}>
            <option value="">{t.common.all}</option>
            {TX_TYPES.map((x) => (
              <option key={x} value={x}>
                {t.ledger.tx[x]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{l.wallet}</span>
          <select name="wallet" defaultValue={filter.wallet} className={field}>
            <option value="">{t.common.all}</option>
            {WALLETS.map((w) => (
              <option key={w} value={w}>
                {l.wallets[w]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-52 flex-1 flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{l.search}</span>
          <input name="q" defaultValue={filter.search} maxLength={40} className={field} />
        </label>
        <button type="submit" className="h-10 rounded-control bg-ink px-4 text-sm font-semibold text-white">
          {l.show}
        </button>
        <Link href="/transactions" className="rounded-control px-2.5 py-2 text-sm text-brand hover:bg-brand-soft">
          {l.clear}
        </Link>
      </form>

      {/* What the whole filter adds up to, before its rows. */}
      <ReportFigures figures={figures} className="mb-5" />
      <Table minWidth={900}>
        <thead>
          <tr>
            <Th align="right">{t.admin.ops.money.cols.no}</Th>
            <Th>{l.time}</Th>
            <Th>{l.member}</Th>
            <Th>{l.type}</Th>
            <Th align="right">{l.amount}</Th>
            <Th align="right">{l.after}</Th>
            <Th>{l.note}</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => {
            const who = (
              <>
                <span className="block">{r.name || "-"}</span>
                <span className="tnum block text-xs text-ink-3">{r.phone ?? "-"}</span>
              </>
            );
            return (
              <tr key={r.id}>
                <NoCell no={(filter.page - 1) * LIST_PAGE + i + 1} />
                <Td className="tnum whitespace-nowrap text-ink-2">{formatStamp(r.created_at)}</Td>
                <Td>
                  {members ? (
                    <Link href={`/members/${r.user_id}`} className="hover:text-brand">
                      {who}
                    </Link>
                  ) : (
                    who
                  )}
                </Td>
                <Td>
                  <span className="block">{t.ledger.tx[r.type] ?? r.type}</span>
                  <span className="block text-xs text-ink-3">{l.wallets[r.wallet]}</span>
                </Td>
                <Td align="right">
                  <Money satang={r.amount} sign className={r.amount < 0 ? "text-danger" : "text-success"} />
                </Td>
                <Td align="right">
                  <Money satang={r.balance_after} />
                </Td>
                <Td className="text-xs text-ink-2">
                  {r.ref && (
                    <span className="flex items-center">
                      {members ? (
                        <Link
                          href={`/lookup?q=${encodeURIComponent(r.ref)}`}
                          title={r.ref}
                          className="font-mono text-[0.8125rem] whitespace-nowrap text-brand hover:underline"
                        >
                          {shortId(r.ref)}
                        </Link>
                      ) : (
                        <span className="font-mono text-[0.8125rem] whitespace-nowrap" title={r.ref}>
                          {shortId(r.ref)}
                        </span>
                      )}
                      <CopyRef text={r.ref} label={fmt(t.admin.ops.money.copy, { ref: r.ref })} className="-my-1.5" />
                    </span>
                  )}
                  {r.note && <span className="block">{r.note}</span>}
                  {r.staff && <span className="block text-ink-3">{r.staff}</span>}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {rows.length === 0 && <p className="py-8 text-center text-sm text-ink-3">{l.none}</p>}
      <Pager page={filter.page} older={older} href={(page) => `/transactions${ledgerQuery({ ...filter, page })}`} words={l} />
    </>
  );
}
