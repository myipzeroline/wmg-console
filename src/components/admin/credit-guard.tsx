"use client";

import { LockKeyhole, ShieldCheck } from "lucide-react";
import { useId, useState, useTransition, type ReactNode } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Card } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { GUARD_SOURCES, type GuardSettings } from "@/domain/credit-guard";
import { formatBaht } from "@/core/rules/money";
import { money } from "@/domain/confirm";
import { fmt } from "@/i18n/format";
import { useI18n } from "@/i18n/client";
import { CREDITS_PER_DOLLAR, dollarsOfUnits } from "@/lib/credits";
import { saveGuardAction } from "@/server/actions/admin";
import { releaseGuardAction } from "@/server/actions/members";

function Check({ checked, onChange, disabled, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="inline-flex min-h-8 items-start gap-2 text-sm">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
      <span>{children}</span>
    </label>
  );
}

/**
 * The credit guard on the settings page (domain/credit-guard.ts): on or off, the line (dollars) a member's credit
 * must fall under to be free, which credit puts a member under a condition, and whether turnover done frees them too.
 */
export function GuardSettingsCard({ settings, now }: { settings: GuardSettings; now: { bound: number; held: number; amount: number } }) {
  const { t } = useI18n();
  const g = t.admin.content.settings.guard;
  const toast = useToast();
  const id = useId();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [line, setLine] = useState(String(dollarsOfUnits(settings.threshold)));
  const [sources, setSources] = useState(settings.sources);
  const [turnoverFrees, setTurnoverFrees] = useState(settings.turnoverFrees);
  const [pending, start] = useTransition();
  const dollars = Number(line.replace(/[,\s$]/g, ""));
  const credits = Number.isFinite(dollars) && dollars > 0 ? (dollars * CREDITS_PER_DOLLAR).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "-";

  return (
    <Card className="mt-6 p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveGuardAction({ enabled, line, sources, turnoverFrees });
            if (r.ok) toast.success(r.message ?? g.save);
            else toast.error(r.error);
          });
        }}
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{g.title}</h2>
            <p className="mt-1 max-w-prose text-sm text-ink-2">{g.intro}</p>
            <ul className="mt-2 flex max-w-prose list-disc flex-col gap-1 pl-5 text-sm text-ink-3">
              <li>{g.held}</li>
              <li>{g.refused}</li>
              <li>{g.bonusLine}</li>
              <li>{g.cap}</li>
            </ul>
          </div>
        </div>
        <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink-2 tnum">
          {fmt(g.now, { bound: now.bound.toLocaleString("en-US"), held: now.held.toLocaleString("en-US"), amount: formatBaht(now.amount) })}
        </p>
        <Check checked={enabled} onChange={setEnabled}>
          <span className="font-semibold">{g.enabled}</span>
        </Check>
        {!enabled && <p className="-mt-2 text-xs text-ink-3">{g.offNote}</p>}
        <Field label={g.line} htmlFor={`${id}-line`} hint={fmt(g.lineHint, { credits })} className="max-w-md">
          <Input id={`${id}-line`} value={line} onChange={(e) => setLine(e.target.value)} inputMode="decimal" className="tnum w-40 text-right" />
        </Field>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">{g.sources}</legend>
          {GUARD_SOURCES.map((k) => (
            <Check key={k} checked={sources[k]} onChange={(v) => setSources({ ...sources, [k]: v })}>
              {g.sourceNames[k]}
            </Check>
          ))}
        </fieldset>
        <div>
          <Check checked={turnoverFrees} onChange={setTurnoverFrees}>
            {g.turnoverFrees}
          </Check>
          <p className="pl-6 text-xs text-ink-3">{g.turnoverFreesHint}</p>
        </div>
        <div>
          <Button type="submit" loading={pending}>
            {g.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/**
 * On a member's page (members.adjust): lift their condition and top their held credit up into their balance, the
 * turnover left cleared when ticked; staff confirm what happens and give the reason.
 */
export function GuardRelease({ userId, member, held, turnover }: { userId: number; member: string; held: number; turnover: number }) {
  const { t } = useI18n();
  const g = t.admin.people.member.guard;
  const toast = useToast();
  const ask = useConfirm();
  const [clear, setClear] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2">
      {turnover > 0 && (
        <Check checked={clear} onChange={setClear}>
          {g.clearTurnover} <span className="tnum text-ink-3">({money(turnover)})</span>
        </Check>
      )}
      <Button
        variant="secondary"
        size="sm"
        loading={pending}
        onClick={async () => {
          const answer = await ask({
            title: g.confirmTitle,
            details: [
              [g.member, member],
              ...(held > 0 ? ([[g.topUp, money(held)]] as [string, ReactNode][]) : []),
              ...(turnover > 0 ? ([[g.turnover, clear ? `${g.turnoverClear} (${money(turnover)})` : `${g.turnoverKeep} (${money(turnover)})`]] as [string, ReactNode][]) : []),
            ],
            note: g.confirmNote,
            input: { label: g.reason, required: true, placeholder: g.reasonHint },
            confirmLabel: g.confirm,
          });
          if (!answer.ok) return;
          start(async () => {
            const r = await releaseGuardAction(userId, { reason: answer.text, clearTurnover: clear && turnover > 0 });
            if (r.ok) toast.success(r.message ?? g.confirm);
            else toast.error(r.error);
          });
        }}
      >
        <LockKeyhole className="size-4" aria-hidden="true" />
        {g.release}
      </Button>
    </div>
  );
}
