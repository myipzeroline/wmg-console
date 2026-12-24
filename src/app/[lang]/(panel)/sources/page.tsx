import { Megaphone } from "lucide-react";
import { Suspense } from "react";
import { SignupSources } from "@/components/admin/signup-sources";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/primitives";
import { getI18n, titled } from "@/i18n/rsc";
import { getSignupSources } from "@/server/data/signup-sources";

export const generateMetadata = () => titled((t) => t.admin.content.sources.title);

/** Where members heard of the site: the list members pick from when they sign up, kept by marketing staff. */
export default async function SourcesPage() {
  const s = (await getI18n()).t.admin.content.sources;
  return (
    <>
      <PageHeader title={s.title} description={s.description} />
      <Suspense fallback={<Skeleton className="h-[420px] rounded-card" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const [d, { t }] = await Promise.all([getSignupSources(), getI18n()]);
  if (!d.ready) {
    const s = t.admin.content.sources;
    return (
      <div className="rounded-card border border-line bg-surface shadow-card">
        <EmptyState icon={<Megaphone className="size-5" aria-hidden="true" />} title={s.notReadyTitle} description={s.notReadyText} />
      </div>
    );
  }
  return <SignupSources sources={d.sources} required={d.required} />;
}
