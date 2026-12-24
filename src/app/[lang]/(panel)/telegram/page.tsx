import { Suspense } from "react";
import { TelegramForm } from "@/components/admin/telegram-form";
import { PageHeader, Skeleton } from "@/components/ui/primitives";
import { getI18n, titled } from "@/i18n/rsc";
import { getTelegramPage } from "@/server/data/telegram";

export const generateMetadata = () => titled((t) => t.admin.content.telegram.title);

export default async function TelegramPage() {
  const p = (await getI18n()).t.admin.content.telegram;
  return (
    <>
      <PageHeader title={p.title} description={p.description} />
      <Suspense fallback={<Skeleton className="h-[480px] rounded-card" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const data = await getTelegramPage();
  return <TelegramForm view={data} />;
}
