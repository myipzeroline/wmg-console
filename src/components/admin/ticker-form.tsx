"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { LangTabs } from "@/components/admin/lang-tabs";
import { Button } from "@/components/ui/button";
import { useNow } from "@/components/ui/clock";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Badge, Card, type BadgeTone } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { changedRows, money, toSatang } from "@/domain/confirm";
import { NOTE_LOCALES, NOTE_MAX, NOTES_MAX, TICKER_HOURS, cleanTicker, fromBkkInput, toBkkInput, type TickerNote, type TickerSettings } from "@/domain/ticker";
import { useI18n } from "@/i18n/client";
import type { Locale } from "@/i18n/config";
import { fmt } from "@/i18n/format";
import { saveTickerAction } from "@/server/actions/admin";
import { dollarsOfUnits } from "@/lib/credits";

type Form = Omit<TickerSettings, "notes"> & { notes: TickerNote[] };
type Kind = "withdraw" | "deposit" | "wheel" | "shop";
const KINDS: Kind[] = ["withdraw", "deposit", "wheel", "shop"];

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 16);
const clock = (ms: number | null) => (ms === null ? "…" : toBkkInput(ms).replace("T", " "));

/**
 * The ticker page: which real activity the home page's ticker shows, from what amount and how far back,
 * and the messages staff put between it (each in five languages, with an optional time to show).
 */
export function TickerForm({ initial, legacy, serverNow }: { initial: Form; legacy: boolean; serverNow: number }) {
  const { t } = useI18n();
  const p = t.admin.content.ticker;
  const ct = t.admin.content;
  const ask = useConfirm();
  const toast = useToast();
  const now = useNow(serverNow);
  const [pending, start] = useTransition();
  const [lang, setLang] = useState<Locale>("th");
  const [v, setV] = useState<Form>(initial);
  const [saved, setSaved] = useState<Form>(initial);
  // The old home-page announcement shows here until the first save stores it on this page.
  const [moving, setMoving] = useState(legacy);

  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const hoursLabel = (h: number) => (h === 168 ? p.week : fmt(p.hoursOption, { n: h }));
  const setNote = (i: number, patch: Partial<TickerNote>) => setV({ ...v, notes: v.notes.map((n, j) => (j === i ? { ...n, ...patch } : n)) });
  const moveNote = (i: number, dir: -1 | 1) => {
    const notes = [...v.notes];
    [notes[i], notes[i + dir]] = [notes[i + dir], notes[i]];
    setV({ ...v, notes });
  };
  const status = (n: TickerNote): [BadgeTone, string] =>
    !n.on
      ? ["neutral", p.status.off]
      : n.until !== null && n.until <= now
        ? ["outline", p.status.ended]
        : n.from !== null && n.from > now
          ? ["warning", p.status.scheduled]
          : ["success", p.status.live];
  const describe = (n?: TickerNote) =>
    n
      ? [
          n.text,
          ...NOTE_LOCALES.filter((l) => n.i18n[l]).map((l) => `${l}: ${n.i18n[l]}`),
          n.from === null && n.until === null ? p.always : `${clock(n.from)} → ${clock(n.until)}`,
          n.on ? "" : t.common.off,
        ]
          .filter(Boolean)
          .join(" · ")
      : "-";

  const submit = async () => {
    const r = cleanTicker(v);
    if (!r.ok) {
      toast.error(fmt(r.error === "noteEmpty" ? p.noteEmpty : p.noteRange, { n: r.note }));
      return;
    }
    const next = { ...r.ticker, notes: r.ticker.notes ?? [] };
    const rows = changedRows<string>([
      ...KINDS.map((k) => ({ label: p.kinds[k], before: onOff(saved[k]), after: onOff(next[k]) })),
      { label: p.minWithdraw, before: money(saved.minWithdraw), after: money(next.minWithdraw) },
      { label: p.minDeposit, before: money(saved.minDeposit), after: money(next.minDeposit) },
      { label: p.minReward, before: money(saved.minReward), after: money(next.minReward) },
      { label: p.hours, before: hoursLabel(saved.hours), after: hoursLabel(next.hours) },
      ...Array.from({ length: Math.max(saved.notes.length, next.notes.length) }, (_, i) => ({
        label: fmt(p.noteN, { n: i + 1 }),
        before: describe(saved.notes[i]),
        after: describe(next.notes[i]),
      })),
    ]);
    if (rows.length === 0 && !moving) {
      toast.info(t.admin.shell.confirm.noChanges);
      return;
    }
    const answer = await ask({
      title: p.confirm,
      details: rows.map((row): [string, string] => [row.label, `${row.before} → ${row.after}`]),
      note: p.confirmNote,
    });
    if (!answer.ok) return;
    start(async () => {
      const res = await saveTickerAction(next);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? ct.done);
      setSaved(next);
      setV(next);
      setMoving(false);
    });
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Card className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="font-semibold">{p.activityTitle}</h2>
          <p className="mt-1 text-xs text-ink-3">{p.activityHint}</p>
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {KINDS.map((k) => (
            <li key={k}>
              <label
                className={`flex h-full cursor-pointer items-start gap-3 rounded-control border p-3.5 transition-colors ${v[k] ? "border-brand bg-brand-soft/40" : "border-line hover:bg-panel"}`}
              >
                <input
                  type="checkbox"
                  checked={v[k]}
                  onChange={(e) => setV({ ...v, [k]: e.target.checked })}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{p.kinds[k]}</span>
                  <span className="mt-0.5 block text-xs text-ink-3">{p.examples[k]}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Amount id="ticker-min-withdraw" label={p.minWithdraw} suffix={p.baht} value={v.minWithdraw} onChange={(n) => setV({ ...v, minWithdraw: n })} />
          <Amount id="ticker-min-deposit" label={p.minDeposit} suffix={p.baht} value={v.minDeposit} onChange={(n) => setV({ ...v, minDeposit: n })} />
          <Amount id="ticker-min-reward" label={p.minReward} suffix={p.baht} value={v.minReward} onChange={(n) => setV({ ...v, minReward: n })} />
          <Field label={p.hours} htmlFor="ticker-hours">
            <Select id="ticker-hours" value={v.hours} onChange={(e) => setV({ ...v, hours: Number(e.target.value) })}>
              {TICKER_HOURS.map((h) => (
                <option key={h} value={h}>
                  {hoursLabel(h)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold">{p.notesTitle}</h2>
            <p className="mt-1 text-xs text-ink-3">{fmt(p.notesHint, { max: NOTES_MAX, chars: NOTE_MAX })}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={v.notes.length >= NOTES_MAX}
            onClick={() => setV({ ...v, notes: [...v.notes, { id: newId(), text: "", i18n: {}, from: null, until: null, on: true }] })}
          >
            <Plus className="size-4" aria-hidden="true" />
            {p.add}
          </Button>
        </div>
        {moving && <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning">{p.legacy}</p>}
        {v.notes.length === 0 ? (
          <p className="rounded-control border border-dashed border-line px-3 py-6 text-center text-sm text-ink-3">{p.empty}</p>
        ) : (
          <>
            <LangTabs value={lang} onChange={setLang} label={ct.langTabs} />
            {lang !== "th" && <p className="text-xs text-ink-3">{ct.langHint}</p>}
            <ol className="flex flex-col gap-3">
              {v.notes.map((n, i) => {
                const [tone, label] = status(n);
                const name = fmt(p.noteN, { n: i + 1 });
                return (
                  <li key={n.id} className="flex flex-col gap-3 rounded-control border border-line p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{name}</p>
                      <Badge tone={tone}>{label}</Badge>
                      <span className="ml-auto flex items-center">
                        <Button variant="ghost" size="iconSm" aria-label={`${p.up}: ${name}`} disabled={i === 0} onClick={() => moveNote(i, -1)}>
                          <ArrowUp className="size-4" aria-hidden="true" />
                        </Button>
                        <Button variant="ghost" size="iconSm" aria-label={`${p.down}: ${name}`} disabled={i === v.notes.length - 1} onClick={() => moveNote(i, 1)}>
                          <ArrowDown className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="dangerGhost"
                          size="iconSm"
                          aria-label={`${p.remove}: ${name}`}
                          onClick={() => setV({ ...v, notes: v.notes.filter((_, j) => j !== i) })}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </span>
                    </div>
                    {/* Two lines so a long message reads whole while it is written; the ticker shows it on one line. */}
                    <Textarea
                      aria-label={`${name} · ${p.text}`}
                      rows={2}
                      value={lang === "th" ? n.text : (n.i18n[lang] ?? "")}
                      placeholder={lang === "th" ? p.placeholder : n.text}
                      maxLength={NOTE_MAX}
                      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                      onChange={(e) => {
                        const text = e.target.value.replace(/\s*\n\s*/g, " ");
                        if (lang === "th") setNote(i, { text });
                        else setNote(i, { i18n: { ...n.i18n, [lang]: text } });
                      }}
                      className="min-h-0 resize-none"
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <Field label={p.from} htmlFor={`${n.id}-from`} optional>
                        <Input id={`${n.id}-from`} type="datetime-local" value={toBkkInput(n.from)} onChange={(e) => setNote(i, { from: fromBkkInput(e.target.value) })} />
                      </Field>
                      <Field label={p.until} htmlFor={`${n.id}-until`} optional>
                        <Input id={`${n.id}-until`} type="datetime-local" value={toBkkInput(n.until)} onChange={(e) => setNote(i, { until: fromBkkInput(e.target.value) })} />
                      </Field>
                      <label className="inline-flex h-11 items-center gap-2 text-sm font-medium">
                        <input type="checkbox" checked={n.on} onChange={(e) => setNote(i, { on: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
                        {p.show}
                      </label>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </Card>

      <Button type="submit" loading={pending} className="self-start">
        {p.save}
      </Button>
    </form>
  );
}

function Amount({ id, label, suffix, value, onChange }: { id: string; label: string; suffix: string; value: number; onChange: (satang: number) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <span className="flex items-center gap-2">
        <Input id={id} inputMode="numeric" value={String(dollarsOfUnits(value))} onChange={(e) => onChange(Math.max(0, toSatang(e.target.value) ?? 0))} className="tnum text-right" />
        <span className="shrink-0 text-sm text-ink-3">{suffix}</span>
      </span>
    </Field>
  );
}
