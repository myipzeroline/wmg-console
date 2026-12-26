import Link from "next/link";
import { Search } from "lucide-react";
import { FilterSelect } from "@/components/admin/filter-select";
import { filterParams, REPORT_FILTERS, SEARCH_MAX, type FilterChoices, type ReportFilter } from "@/domain/report-filters";
import type { ReportId } from "@/domain/reports";
import type { Dict } from "@/i18n/dictionaries";
import { cn } from "@/lib/cn";

type Words = Dict["admin"]["reports"]["filter"];

/** The reports whose search box looks at more than members' names and phones. */
const PLACEHOLDER: Partial<Record<ReportId, keyof Words["placeholder"]>> = {
  finance: "finance",
  bets: "bets",
  vouchers: "vouchers",
  signins: "signins",
  referrers: "referrers",
};

/**
 * A list report's filters, under its period: its views (kinds or events) as chips, then its selects and a search in
 * one GET form that keeps the period and the view; "clear" keeps the period only. Plain links and a form, so it
 * works before any script loads. `keep` is the period's parameters (none for a report about now).
 */
export function ReportFilters({
  id,
  basePath,
  keep,
  filter,
  choices,
  words,
  className,
}: {
  id: ReportId;
  basePath: string;
  keep: Record<string, string>;
  filter: ReportFilter;
  choices: FilterChoices;
  words: Words;
  className?: string;
}) {
  const spec = REPORT_FILTERS[id];
  if (!spec) return null;
  const href = (params: Record<string, string>) => {
    const qs = new URLSearchParams({ ...keep, ...params }).toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const view = spec.kinds ? ("kind" as const) : spec.events ? ("event" as const) : null;
  const views = view === "kind" ? choices.kinds : view === "event" ? choices.events : undefined;
  const current = view ? filter[view] : undefined;
  const set = filterParams(filter);
  const placeholder = words.placeholder[PLACEHOLDER[id] ?? "member"];
  const selects = [
    { name: "status", on: spec.statuses, list: choices.statuses, label: words.status, all: words.allStatuses, value: filter.status },
    { name: "product", on: spec.product, list: choices.products, label: words.product, all: words.allProducts, value: filter.product },
    { name: "promo", on: spec.promo, list: choices.promos, label: words.promo, all: words.allPromos, value: filter.promo?.toString() },
    { name: "staff", on: spec.staff, list: choices.staff, label: words.staff, all: words.allStaff, value: filter.staff?.toString() },
  ];
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {view && views && (
        <nav aria-label={words.label} className="no-scrollbar -mx-1 flex max-w-full min-w-0 gap-1.5 overflow-x-auto px-1">
          {[{ id: undefined, label: words.all }, ...views].map((c) => {
            const on = current === c.id;
            return (
              <Link
                key={c.id ?? ""}
                href={href(filterParams({ ...filter, [view]: c.id }))}
                aria-current={on ? "true" : undefined}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors",
                  on ? "bg-ink text-white" : "border border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                {c.label}
              </Link>
            );
          })}
        </nav>
      )}
      {/* Keyed by the filters applied, so a link that changes them shows them, not what was typed and never applied. */}
      <form key={JSON.stringify(set)} method="get" action={basePath} role="search" aria-label={words.label} className="flex flex-wrap items-center gap-2">
        {Object.entries({ ...keep, ...(view && current ? { [view]: current } : {}) }).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        {selects.map((s) => (s.on && s.list ? <FilterSelect key={s.name} name={s.name} label={s.label} all={s.all} value={s.value} choices={s.list} /> : null))}
        <label className="relative min-w-0 flex-1 basis-64 sm:max-w-md">
          <span className="sr-only">{placeholder}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            name="q"
            defaultValue={filter.q ?? ""}
            maxLength={SEARCH_MAX}
            placeholder={placeholder}
            className="h-10 w-full rounded-control border border-line-strong bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-ink-3"
          />
        </label>
        <button type="submit" className="h-10 shrink-0 rounded-control bg-ink px-4 text-sm font-semibold text-white hover:bg-ink/90">
          {words.search}
        </button>
        {Object.keys(set).length > 0 && (
          <Link href={href({})} className="inline-flex h-10 shrink-0 items-center rounded-control px-2.5 text-sm text-brand hover:bg-brand-soft">
            {words.clear}
          </Link>
        )}
      </form>
    </div>
  );
}
