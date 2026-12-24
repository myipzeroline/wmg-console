"use client";

import { UsersRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ReferrerPicker } from "@/components/admin/referrer-search";
import { Button } from "@/components/ui/button";
import { memberListHref, type MemberListView } from "@/domain/member-list";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { cn } from "@/lib/cn";
import type { ReferrerOption } from "@/server/data/member-search";

/**
 * The member list's filters beside the search: one referrer's friends (their direct friends, or the friends those
 * brought in), and the sign-up source members named. Each is part of the address, so a filtered list can be shared.
 */
export function MemberFilters({
  view,
  referrer,
  sources,
}: {
  view: MemberListView;
  referrer: ReferrerOption | null;
  sources: { id: number; name: string }[];
}) {
  const { t } = useI18n();
  const f = t.admin.people.members.filters;
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const tab = (level: 1 | 2, label: string) => (
    <Link
      href={memberListHref(view, { refLevel: level })}
      aria-current={view.refLevel === level ? "true" : undefined}
      className={cn("rounded-[8px] px-2.5 py-1 text-xs", view.refLevel === level ? "bg-surface font-semibold shadow-card" : "text-ink-2 hover:text-ink")}
    >
      {label}
    </Link>
  );
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {view.ref !== null ? (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-brand/40 bg-brand-soft px-3 py-1.5 text-sm">
          <UsersRound className="size-4 text-brand" aria-hidden="true" />
          <span className="font-medium">{fmt(f.referredBy, { name: referrer ? `${referrer.name || "-"} (${referrer.phone ?? `#${referrer.id}`})` : `#${view.ref}` })}</span>
          <span className="flex gap-1 rounded-control bg-panel p-0.5">
            {tab(1, f.level1)}
            {tab(2, f.level2)}
          </span>
          <Link href={memberListHref(view, { ref: null, refLevel: 1 })} className="inline-flex size-7 items-center justify-center rounded-full hover:bg-panel" aria-label={f.clearReferrer}>
            <X className="size-4" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setPicking(true)}>
          <UsersRound className="size-4" aria-hidden="true" />
          {f.byReferrer}
        </Button>
      )}
      <label className="flex items-center gap-2 text-sm">
        <span className="text-ink-3">{f.source}</span>
        <select
          value={view.source === null ? "" : String(view.source)}
          onChange={(e) => router.push(memberListHref(view, { source: e.target.value === "" ? null : Number(e.target.value) }))}
          className="h-9 rounded-control border border-line-strong bg-surface px-2 text-sm"
        >
          <option value="">{f.allSources}</option>
          <option value="0">{f.noSource}</option>
          {sources.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <ReferrerPicker
        open={picking}
        onClose={() => setPicking(false)}
        title={f.pickTitle}
        description={f.pickText}
        onPick={(r) => {
          setPicking(false);
          router.push(memberListHref(view, { ref: r.id, refLevel: 1 }));
        }}
      />
    </div>
  );
}
