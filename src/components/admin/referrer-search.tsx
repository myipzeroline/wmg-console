"use client";

import { LoaderCircle, Search, UserRound, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { findReferrersAction } from "@/server/actions/members";
import type { ReferrerOption } from "@/server/data/member-search";

/**
 * Finding the member a customer says referred them: as staff type the phone (any writing, part of it too), the
 * name, the invite code, the member number or the game username, the matches show; one press picks.
 */
export function ReferrerSearch({ onPick, excludeId, autoFocus }: { onPick: (r: ReferrerOption) => void; excludeId?: number; autoFocus?: boolean }) {
  const { t } = useI18n();
  const p = t.admin.people.members.picker;
  const id = useId();
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ q: string; rows: ReferrerOption[]; error: string | null } | null>(null);
  const asked = useRef(0);
  const q = typed.trim();

  // A short pause after the last key, then the search; an answer to an older search is dropped.
  useEffect(() => {
    if (q.length < 2) return;
    const n = ++asked.current;
    const timer = setTimeout(async () => {
      const r = await findReferrersAction(q);
      if (n !== asked.current) return;
      setResult(r.ok ? { q, rows: r.data.filter((x) => x.id !== excludeId), error: null } : { q, rows: [], error: r.error });
    }, 300);
    return () => clearTimeout(timer);
  }, [q, excludeId]);
  const state = q.length >= 2 && result?.q === q ? result : null;
  const loading = q.length >= 2 && result?.q !== q;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        {p.search}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <input
          id={id}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={p.search}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          className="h-11 w-full rounded-control border border-line-strong bg-surface pr-10 pl-9 text-base"
        />
        {loading && <LoaderCircle className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-ink-3" aria-hidden="true" />}
      </div>
      <p className="text-xs text-ink-3">{p.hint}</p>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      {state && !state.error && state.rows.length === 0 && <p className="py-3 text-center text-sm text-ink-3">{fmt(p.empty, { q: state.q })}</p>}
      {state && state.rows.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-control border border-line" aria-label={p.results}>
          {state.rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r)}
                disabled={r.status !== "active"}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-panel disabled:cursor-not-allowed disabled:opacity-60"
              >
                <UserRound className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="truncate font-semibold">{r.name || "-"}</span>
                    {r.status !== "active" && <Badge tone="danger">{p.inactive}</Badge>}
                  </span>
                  <span className="tnum mt-0.5 flex flex-wrap gap-x-2 text-xs text-ink-3">
                    <span className="text-ink-2">{r.phone ?? "-"}</span>
                    <span className="font-mono">{r.refCode}</span>
                    <span className="font-mono">{r.gameUser}</span>
                    <span>#{r.id}</span>
                  </span>
                </span>
                <span className="tnum shrink-0 text-xs text-ink-3">{fmt(p.friends, { n: r.friends })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The chosen referrer in a form: who it is, with a way to take it off. */
export function ReferrerChip({ referrer, onClear, className }: { referrer: ReferrerOption; onClear?: () => void; className?: string }) {
  const p = useI18n().t.admin.people.members.picker;
  return (
    <div className={cn("flex items-center gap-3 rounded-control border border-line bg-panel px-3 py-2.5 text-sm", className)}>
      <UserRound className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{referrer.name || "-"}</span>
        <span className="tnum block text-xs text-ink-3">
          {referrer.phone ?? "-"} · <span className="font-mono">{referrer.refCode}</span> · #{referrer.id}
        </span>
      </span>
      {onClear && (
        <Button variant="ghost" size="sm" onClick={onClear} aria-label={p.clear}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

/** The search in a dialog of its own (the member list's filter, a member page). */
export function ReferrerPicker({
  open,
  onClose,
  onPick,
  title,
  description,
  excludeId,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (r: ReferrerOption) => void;
  title: string;
  description?: string;
  excludeId?: number;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} description={description}>
      <ReferrerSearch onPick={onPick} excludeId={excludeId} autoFocus />
    </Sheet>
  );
}
