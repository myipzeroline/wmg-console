"use client";

import { useState } from "react";
import { ActivityCard, Field, baht, int, toSatang, useActivitySave } from "@/components/admin/activities/shared";
import { WELCOME_STEPS, type WelcomeSettings } from "@/domain/activities";
import { money } from "@/domain/confirm";
import { fmt } from "@/i18n/format";
import { useI18n } from "@/i18n/client";

/**
 * The welcome missions: within their first days a new member adds a bank account, makes a first deposit of at
 * least the amount set and plays a first game; then claims the reward once, in credit with its turnover.
 */
export function WelcomeForm({ initial }: { initial: WelcomeSettings }) {
  const { t } = useI18n();
  const ac = t.admin.content.activities;
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const days = (n: number) => (n === 0 ? ac.welcomeNoLimit : fmt(ac.welcomeDaysTerm, { n }));
  const { saved, pending, save } = useActivitySave("welcome", initial);
  const [w, setW] = useState(initial);
  const submit = () => {
    void save(
      w,
      [
        { label: `${ac.welcome} · ${ac.enabled}`, before: onOff(saved.enabled), after: onOff(w.enabled) },
        { label: `${ac.welcome} · ${ac.welcomeReward}`, before: money(saved.reward), after: money(w.reward) },
        { label: `${ac.welcome} · ${ac.turnover}`, before: String(saved.turnoverX), after: String(w.turnoverX) },
        { label: `${ac.welcome} · ${ac.welcomeMinDeposit}`, before: money(saved.minDeposit), after: money(w.minDeposit) },
        { label: `${ac.welcome} · ${ac.welcomeDays}`, before: days(saved.withinDays), after: days(w.withinDays) },
      ],
      false,
    );
  };
  const steps = { bank: ac.welcomeStepBank, deposit: fmt(ac.welcomeStepDeposit, { amount: money(w.minDeposit) }), game: ac.welcomeStepGame };
  return (
    <ActivityCard title={ac.welcome} switchLabel={ac.enabled} enabled={w.enabled} onEnabled={(enabled) => setW({ ...w, enabled })} pending={pending} onSave={submit}>
      <p className="text-sm text-ink-2">{ac.welcomeIntro}</p>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {WELCOME_STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2.5 rounded-control bg-panel px-3 py-2.5 text-sm">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-white" aria-hidden="true">
              {i + 1}
            </span>
            {steps[s]}
          </li>
        ))}
      </ol>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label={ac.welcomeReward} value={baht(w.reward)} onChange={(v) => setW({ ...w, reward: toSatang(v) })} suffix="$" />
        <Field label={ac.turnover} value={String(w.turnoverX)} onChange={(v) => setW({ ...w, turnoverX: int(v) })} suffix="×" />
        <Field label={ac.welcomeMinDeposit} value={baht(w.minDeposit)} onChange={(v) => setW({ ...w, minDeposit: toSatang(v) })} suffix="$" />
        <Field label={ac.welcomeDays} value={String(w.withinDays)} onChange={(v) => setW({ ...w, withinDays: int(v) })} />
      </div>
      <p className="mt-2 text-xs text-ink-3">{ac.welcomeHint}</p>
      <p className="mt-3 rounded-control bg-panel px-3 py-2 text-sm">
        {fmt(ac.welcomeSummary, { reward: money(w.reward), x: w.turnoverX, turnover: money(w.reward * w.turnoverX), days: days(w.withinDays) })}
      </p>
    </ActivityCard>
  );
}
