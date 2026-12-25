import { Suspense } from "react";
import { AdjustReport } from "@/components/admin/adjust-report";
import { Skeleton } from "@/components/ui/primitives";
import { getI18n, titled } from "@/i18n/rsc";
import { getAdjustments } from "@/server/data/adjustments";

export const generateMetadata = () => titled((t) => t.admin.reports.adjust.points.title);

/** Every member's points staff added or took by hand, on one page. */
export default function PointAdjustmentsPage({ searchParams }: PageProps<"/[lang]/reports/point-adjustments">) {
  return (
    <Suspense fallback={<Skeleton className="h-[560px] rounded-card" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: Pick<PageProps<"/[lang]/reports/point-adjustments">, "searchParams">) {
  const [d, { t }] = await Promise.all([getAdjustments("points", await searchParams), getI18n()]);
  return <AdjustReport d={d} t={t} />;
}
