import { Download } from "lucide-react";
import { Suspense } from "react";
import { MoneyToolbar } from "@/components/admin/money-toolbar";
import { MovesTable } from "@/components/admin/moves-table";
import { Pager } from "@/components/admin/pager";
import { ReportFigures } from "@/components/admin/report-figures";
import { Card, PageHeader, Skeleton } from "@/components/ui/primitives";
import { listQuery, MOVE_KINDS } from "@/domain/money-lists";
import { getI18n, titled } from "@/i18n/rsc";
import { getAllMoves } from "@/server/data/money";

export const generateMetadata = () => titled((t) => t.admin.ops.money.all.title);

/** Every money movement in the system over a period, for checking: wallets, game transactions (AMB), the website's bank accounts, points. */
export default function AllMovesPage({ searchParams }: PageProps<"/[lang]/reports/all">) {
  return (
    <Suspense fallback={<Skeleton className="h-[560px] rounded-card" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/[lang]/reports/all">, "searchParams">) {
  const [d, { t }] = await Promise.all([getAllMoves(await searchParams), getI18n()]);
  const m = t.admin.ops.money;
  const al = m.all;
  const f = d.filter;
  return (
    <>
      <PageHeader
        title={al.title}
        description={al.description}
        actions={
          d.canExport ? (
            <a
              href={`/reports/all/export${listQuery(f, { page: 1 })}`}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-panel"
            >
              <Download className="size-4" aria-hidden="true" />
              {t.admin.reports.download}
            </a>
          ) : null
        }
      />
      <MoneyToolbar
        basePath="/reports/all"
        filter={f}
        views={MOVE_KINDS.map((id) => ({ id, label: al.kinds[id] }))}
        search={al.search}
        words={{ search: m.search, clear: m.clear, perPage: m.perPage, views: al.title }}
      />
      {/* What each part of the money adds up to over the whole filter, before its rows. */}
      <ReportFigures figures={d.figures} className="mb-5" />
      {d.rows.length === 0 ? <Card className="px-4 py-10 text-center text-sm text-ink-3">{al.empty}</Card> : <MovesTable d={d} t={t} />}
      <Pager page={f.page} older={d.older} href={(page) => `/reports/all${listQuery(f, { page })}`} words={t.admin.ops.ledger} />
    </>
  );
}
