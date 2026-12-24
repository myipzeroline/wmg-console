"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { ActivityCard, Field, baht, box, int, toSatang, useActivitySave } from "@/components/admin/activities/shared";
import { useConfirm } from "@/components/admin/confirm";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { TOURNAMENT_MAX_PRIZES, type TournamentSettings } from "@/domain/activities";
import { money } from "@/domain/confirm";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { payTournamentAction, settleTournamentAction, skipTournamentAction } from "@/server/actions/admin";

/** The tournament's settings: the prize for each place, the minimum wagers to place, the turnover on prizes. */
export function TournamentForm({ initial }: { initial: TournamentSettings }) {
  const { t } = useI18n();
  const tn = t.admin.content.tournament;
  const ac = t.admin.content.activities;
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const { saved, pending, save } = useActivitySave("tournament", initial);
  const [s, setS] = useState(initial);
  const describe = (prizes: number[]) => prizes.map((p, i) => `${i + 1}: ${money(p)}`).join(", ") || "-";
  const total = s.prizes.reduce((sum, p) => sum + p, 0);
  const submit = () => {
    void save(
      s,
      [
        { label: `${tn.title} · ${ac.enabled}`, before: onOff(saved.enabled), after: onOff(s.enabled) },
        { label: `${tn.title} · ${tn.prizes}`, before: describe(saved.prizes), after: describe(s.prizes) },
        { label: `${tn.title} · ${tn.minBets}`, before: money(saved.minBets), after: money(s.minBets) },
        { label: `${tn.title} · ${ac.turnover}`, before: String(saved.turnoverX), after: String(s.turnoverX) },
      ],
      false,
    );
  };
  return (
    <ActivityCard title={tn.settings} switchLabel={ac.enabled} enabled={s.enabled} onEnabled={(enabled) => setS({ ...s, enabled })} pending={pending} onSave={submit}>
      <p className="mb-2 text-sm font-medium">{tn.prizes}</p>
      <ol className="flex flex-col gap-2">
        {s.prizes.map((p, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="tnum w-16 text-sm text-ink-2">{fmt(tn.place, { n: i + 1 })}</span>
            <input
              aria-label={fmt(tn.place, { n: i + 1 })}
              inputMode="decimal"
              value={baht(p)}
              onChange={(e) => setS({ ...s, prizes: s.prizes.map((x, j) => (j === i ? toSatang(e.target.value) : x)) })}
              className={`${box} tnum w-32 text-right`}
            />
            <span className="text-xs text-ink-3">$</span>
            <Button size="iconSm" variant="ghost" aria-label={fmt(tn.removePlace, { n: i + 1 })} disabled={s.prizes.length <= 1} onClick={() => setS({ ...s, prizes: s.prizes.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={s.prizes.length >= TOURNAMENT_MAX_PRIZES}
          onClick={() => setS({ ...s, prizes: [...s.prizes, s.prizes.at(-1) ?? 100_00] })}
        >
          <Plus className="size-4" aria-hidden="true" />
          {tn.addPlace}
        </Button>
        <span className="tnum text-sm text-ink-2">{fmt(tn.weekCost, { amount: money(total) })}</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label={tn.minBets} value={baht(s.minBets)} onChange={(v) => setS({ ...s, minBets: toSatang(v) })} suffix="$" />
        <Field label={ac.turnover} value={String(s.turnoverX)} onChange={(v) => setS({ ...s, turnoverX: int(v) })} suffix="×" />
      </div>
      <p className="mt-3 text-xs text-ink-3">{tn.hint}</p>
    </ActivityCard>
  );
}

/** Settle a finished week: its places are written with today's prizes, waiting to be paid. */
export function SettleButton({ week, from, ready }: { week: string; from: string; ready: boolean }) {
  const { t } = useI18n();
  const tn = t.admin.content.tournament;
  const ask = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  if (!ready) return <span className="text-sm text-ink-3">{fmt(tn.settleFrom, { time: from })}</span>;
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={async () => {
        const answer = await ask({ title: tn.settleTitle, note: tn.settleNote, confirmLabel: tn.settle });
        if (!answer.ok) return;
        start(async () => {
          const r = await settleTournamentAction(week);
          if (r.ok) toast.success(r.message ?? t.admin.content.done);
          else toast.error(r.error);
        });
      }}
    >
      {tn.settle}
    </Button>
  );
}

/** Pay or skip one settled place. */
export function PlaceActions({ id, member, place, prize }: { id: number; member: string; place: number; prize: number }) {
  const { t } = useI18n();
  const tn = t.admin.content.tournament;
  const ask = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => ReturnType<typeof payTournamentAction>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? t.admin.content.done);
      else toast.error(r.error);
    });
  const details: [string, string][] = [
    [tn.member, member],
    [tn.placeCol, String(place)],
    [tn.prize, money(prize)],
  ];
  return (
    <span className="flex justify-end gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={async () => {
          const answer = await ask({ title: tn.skipTitle, details, confirmLabel: tn.skip, input: { label: tn.skipReason, required: true } });
          if (answer.ok) run(() => skipTournamentAction(id, answer.text));
        }}
      >
        {tn.skip}
      </Button>
      <Button
        size="sm"
        loading={pending}
        onClick={async () => {
          const answer = await ask({ title: tn.payTitle, tone: "danger", details, note: tn.payNote, confirmLabel: tn.pay });
          if (answer.ok) run(() => payTournamentAction(id));
        }}
      >
        {tn.pay}
      </Button>
    </span>
  );
}
