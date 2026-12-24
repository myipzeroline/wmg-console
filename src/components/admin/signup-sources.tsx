"use client";

import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Megaphone, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { Table, Td, Th } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/field";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { SOURCE_LANGS, SOURCE_NAME_MAX, type SourceI18n } from "@/domain/signup-sources";
import { useI18n } from "@/i18n/client";
import { fmt, formatNumber } from "@/i18n/format";
import { archiveSourceAction, moveSourceAction, saveSourceAction, setSourceRequiredAction } from "@/server/actions/sources";
import type { SourceView } from "@/server/data/signup-sources";

type Draft = { name: string; i18n: SourceI18n; active: boolean };
type Editing = { id: number | null };

/**
 * The sign-up sources staff keep: what members pick from when they sign up ("where did you hear of us?"), in
 * the order they see it, each with how many members named it; and whether picking one is required.
 */
export function SignupSources({ sources, required }: { sources: SourceView[]; required: boolean }) {
  const { t } = useI18n();
  const s = t.admin.content.sources;
  const toast = useToast();
  const ask = useConfirm();
  const ids = { name: useId(), en: useId(), km: useId(), lo: useId(), my: useId() };
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState<Draft>({ name: "", i18n: {}, active: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [pending, start] = useTransition();

  const live = sources.filter((x) => x.archivedAt === null);
  const archived = sources.filter((x) => x.archivedAt !== null);
  const shown = showArchived ? [...live, ...archived] : live;

  const open = (source: SourceView | null) => {
    setErrors({});
    setFormError(null);
    setDraft(source ? { name: source.name, i18n: { ...source.i18n }, active: source.active } : { name: "", i18n: {}, active: true });
    setEditing({ id: source?.id ?? null });
  };
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? s.saved);
        after?.();
      } else {
        setErrors(r.fieldErrors ?? {});
        setFormError(r.fieldErrors ? null : r.error);
        if (!editing) toast.error(r.error);
      }
    });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={required}
            disabled={pending}
            onChange={(e) => run(() => setSourceRequiredAction(e.target.checked))}
            className="mt-0.5 size-4 accent-brand"
          />
          <span>
            <span className="font-medium">{s.required}</span>
            <span className="block text-xs text-ink-3">{s.requiredHint}</span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/reports/signupsources" className="text-sm font-semibold text-brand hover:underline">
            {s.report}
          </Link>
          {archived.length > 0 && (
            <Button variant="ghost" size="sm" aria-pressed={showArchived} onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? s.hideArchived : fmt(s.showArchived, { n: archived.length })}
            </Button>
          )}
          <Button size="sm" onClick={() => open(null)}>
            <Plus className="size-4" aria-hidden="true" />
            {s.add}
          </Button>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-card border border-line bg-surface shadow-card">
          <EmptyState icon={<Megaphone className="size-5" aria-hidden="true" />} title={s.emptyTitle} description={s.emptyText} />
        </div>
      ) : (
        <Table minWidth={720}>
          <thead>
            <tr>
              <Th>{s.name}</Th>
              <Th>{s.status}</Th>
              <Th align="right">{s.members}</Th>
              <Th align="right">{s.actions}</Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const at = live.findIndex((l) => l.id === x.id);
              const others = SOURCE_LANGS.map((l) => x.i18n[l]).filter(Boolean);
              return (
                <tr key={x.id}>
                  <Td>
                    <span className="font-semibold">{x.name}</span>
                    {others.length > 0 && <span className="block text-xs text-ink-3">{others.join(" · ")}</span>}
                  </Td>
                  <Td>
                    {x.archivedAt !== null ? <Badge tone="outline">{s.archived}</Badge> : x.active ? <Badge tone="success">{s.shown}</Badge> : <Badge tone="warning">{s.hidden}</Badge>}
                  </Td>
                  <Td align="right">
                    <Link href={`/members?source=${x.id}`} className="tnum text-brand hover:underline">
                      {formatNumber(x.members)}
                    </Link>
                  </Td>
                  <Td align="right">
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      {x.archivedAt === null && (
                        <>
                          <Button variant="ghost" size="iconSm" disabled={pending || at <= 0} onClick={() => run(() => moveSourceAction(x.id, "up"))} aria-label={s.up}>
                            <ArrowUp className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            disabled={pending || at < 0 || at >= live.length - 1}
                            onClick={() => run(() => moveSourceAction(x.id, "down"))}
                            aria-label={s.down}
                          >
                            <ArrowDown className="size-4" aria-hidden="true" />
                          </Button>
                          <Button variant="ghost" size="iconSm" onClick={() => open(x)} aria-label={s.edit}>
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                        </>
                      )}
                      <Button
                        variant="ghost"
                        size="iconSm"
                        disabled={pending}
                        aria-label={x.archivedAt === null ? s.archive : s.restore}
                        onClick={async () => {
                          if (x.archivedAt === null) {
                            const answer = await ask({ title: s.archiveTitle, details: [[s.name, x.name]], note: s.archiveNote, confirmLabel: s.archive });
                            if (!answer.ok) return;
                          }
                          run(() => archiveSourceAction(x.id, x.archivedAt === null));
                        }}
                      >
                        {x.archivedAt === null ? <Archive className="size-4" aria-hidden="true" /> : <ArchiveRestore className="size-4" aria-hidden="true" />}
                      </Button>
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? s.editTitle : s.addTitle}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t.admin.shell.confirm.cancel}
            </Button>
            <Button loading={pending} onClick={() => run(() => saveSourceAction(editing?.id ?? null, draft), () => setEditing(null))}>
              {s.save}
            </Button>
          </div>
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveSourceAction(editing?.id ?? null, draft), () => setEditing(null));
          }}
        >
          <FormError message={formError} />
          <Field label={s.name} htmlFor={ids.name} hint={s.nameHint} error={errors.name}>
            <Input id={ids.name} value={draft.name} maxLength={SOURCE_NAME_MAX} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {SOURCE_LANGS.map((l) => (
              <Field key={l} label={s.langs[l]} htmlFor={ids[l]} optional error={errors.i18n}>
                <Input
                  id={ids[l]}
                  value={draft.i18n[l] ?? ""}
                  maxLength={SOURCE_NAME_MAX}
                  onChange={(e) => setDraft((d) => ({ ...d, i18n: { ...d.i18n, [l]: e.target.value } }))}
                />
              </Field>
            ))}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={draft.active} onChange={(e) => setDraft((d) => ({ ...d, active: e.target.checked }))} className="mt-0.5 size-4 accent-brand" />
            <span>
              {s.activeLabel}
              <span className="block text-xs text-ink-3">{s.activeHint}</span>
            </span>
          </label>
          <button type="submit" hidden />
        </form>
      </Sheet>
    </section>
  );
}
