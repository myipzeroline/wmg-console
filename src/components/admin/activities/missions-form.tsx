"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActivityCard, baht, box, int, toSatang, useActivitySave } from "@/components/admin/activities/shared";
import { Button } from "@/components/ui/button";
import { MISSION_KINDS, MISSION_MAX, type Mission, type MissionKind, type MissionSettings } from "@/domain/activities";
import { money } from "@/domain/confirm";
import { useI18n } from "@/i18n/client";
import { fmt, formatNumber } from "@/i18n/format";

const newMissionId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 16);

/** A new mission of a kind starts at a sensible goal. */
const START: Record<MissionKind, number> = { deposit: 300_00, play: 1_000_00, checkin: 1, spin: 1 };

/**
 * Daily missions: goals members reach today for points (deposit, play, check in, spin the wheel). A
 * check-in or wheel mission only shows to members while that activity is on (`checkinOn`, `wheelOn`).
 */
export function MissionsForm({ initial, checkinOn, wheelOn }: { initial: MissionSettings; checkinOn: boolean; wheelOn: boolean }) {
  const { t } = useI18n();
  const ac = t.admin.content.activities;
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const { saved, pending, save } = useActivitySave("missions", initial);
  const [s, setS] = useState(initial);
  const patch = (i: number, p: Partial<Mission>) => setS({ ...s, missions: s.missions.map((x, j) => (j === i ? { ...x, ...p } : x)) });

  const goal = (m: Pick<Mission, "kind" | "target">) =>
    m.kind === "deposit" || m.kind === "play" ? money(m.target) : m.kind === "spin" ? `${m.target} ${ac.timesUnit}` : ac.missionOnce;
  const describe = (list: Mission[]) =>
    list.map((m) => `${ac.missionKinds[m.kind]} ${goal(m)} → ${formatNumber(m.points)} ${ac.pointsUnit}${m.active ? "" : ` · ${t.common.off}`}`).join(", ") || "-";
  const submit = () => {
    void save(
      s,
      [
        { label: `${ac.missions} · ${ac.enabled}`, before: onOff(saved.enabled), after: onOff(s.enabled) },
        { label: `${ac.missions} · ${ac.missionList}`, before: describe(saved.missions), after: describe(s.missions) },
      ],
      false,
    );
  };
  const hidden = (kind: MissionKind) => s.missions.some((m) => m.active && m.kind === kind);

  return (
    <ActivityCard title={ac.missions} switchLabel={ac.enabled} enabled={s.enabled} onEnabled={(enabled) => setS({ ...s, enabled })} pending={pending} onSave={submit}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-3">
              {[ac.missionKind, ac.missionTarget, ac.missionPoints, ac.shopActive].map((h) => (
                <th key={h} className="py-1.5 pr-2 font-medium">
                  {h}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {s.missions.map((m, i) => (
              <tr key={m.id} className="border-t border-line">
                <td className="py-1 pr-2">
                  <select
                    aria-label={`${ac.missionKind} ${i + 1}`}
                    value={m.kind}
                    onChange={(e) => {
                      const kind = e.target.value as MissionKind;
                      patch(i, { kind, target: START[kind] });
                    }}
                    className={`${box} w-48`}
                  >
                    {MISSION_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {ac.missionKinds[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-2">
                  {m.kind === "checkin" ? (
                    <span className="text-ink-2">{ac.missionOnce}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <input
                        aria-label={`${ac.missionTarget} ${i + 1}`}
                        inputMode="decimal"
                        value={m.kind === "spin" ? String(m.target) : baht(m.target)}
                        onChange={(e) => patch(i, { target: m.kind === "spin" ? int(e.target.value) : toSatang(e.target.value) })}
                        className={`${box} tnum w-28 text-right`}
                      />
                      <span className="text-xs text-ink-3">{m.kind === "spin" ? ac.timesUnit : "$"}</span>
                    </span>
                  )}
                </td>
                <td className="py-1 pr-2">
                  <span className="inline-flex items-center gap-1.5">
                    <input
                      aria-label={`${ac.missionPoints} ${i + 1}`}
                      inputMode="numeric"
                      value={String(m.points)}
                      onChange={(e) => patch(i, { points: int(e.target.value) })}
                      className={`${box} tnum w-24 text-right`}
                    />
                    <span className="text-xs text-ink-3">{ac.pointsUnit}</span>
                  </span>
                </td>
                <td className="py-1 pr-2">
                  <input
                    type="checkbox"
                    aria-label={`${ac.shopActive} ${i + 1}`}
                    checked={m.active}
                    onChange={(e) => patch(i, { active: e.target.checked })}
                    className="size-4 accent-[var(--color-brand)]"
                  />
                </td>
                <td className="py-1 text-right">
                  <Button size="iconSm" variant="ghost" aria-label={fmt(ac.missionRemove, { n: i + 1 })} onClick={() => setS({ ...s, missions: s.missions.filter((_, j) => j !== i) })}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!checkinOn && hidden("checkin") && <p className="mt-3 rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">{ac.missionCheckinOff}</p>}
      {!wheelOn && hidden("spin") && <p className="mt-3 rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">{ac.missionWheelOff}</p>}
      <div className="mt-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={s.missions.length >= MISSION_MAX}
          onClick={() => setS({ ...s, missions: [...s.missions, { id: newMissionId(), kind: "deposit", target: START.deposit, points: 10, active: true }] })}
        >
          <Plus className="size-4" aria-hidden="true" />
          {ac.missionAdd}
        </Button>
      </div>
      <p className="mt-3 text-xs text-ink-3">{ac.missionHint}</p>
    </ActivityCard>
  );
}
