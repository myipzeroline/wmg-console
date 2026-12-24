"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActivityCard, Field, baht, box, int, toSatang, useActivitySave } from "@/components/admin/activities/shared";
import { Button } from "@/components/ui/button";
import { LEVEL_MAX_TIERS, type LevelSettings, type LevelTier } from "@/domain/activities";
import { money } from "@/domain/confirm";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";

const pct = (bp: number) => String(bp / 100);
const toBp = (v: string) => Math.round((Number(v.replace(/[^\d.]/g, "")) || 0) * 100);

/**
 * VIP levels: tiers by lifetime game wagers, each with its weekly cashback rate, daily withdrawal
 * limit and a bonus paid once on reaching it. The member site shows the same tiers.
 */
export function LevelsForm({ initial }: { initial: LevelSettings }) {
  const { t } = useI18n();
  const ac = t.admin.content.activities;
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const { saved, pending, save } = useActivitySave("levels", initial);
  const [l, setL] = useState(initial);
  const patch = (i: number, p: Partial<LevelTier>) => setL({ ...l, tiers: l.tiers.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const limit = (satang: number) => (satang > 0 ? money(satang) : ac.levelNoLimit);
  const describe = (tiers: LevelTier[]) =>
    tiers.map((x) => `${x.name}: ${money(x.minBets)} · ${pct(x.cashbackBp)}% · ${limit(x.withdrawDaily)} · +${money(x.bonus)}`).join(" | ") || "-";

  const submit = () => {
    void save(
      l,
      [
        { label: ac.levelsOn, before: onOff(saved.enabled), after: onOff(l.enabled) },
        { label: ac.levels, before: describe(saved.tiers), after: describe(l.tiers) },
        { label: `${ac.levels} · ${ac.turnover}`, before: String(saved.turnoverX), after: String(l.turnoverX) },
      ],
      false,
    );
  };

  const addTier = () => {
    const last = l.tiers[l.tiers.length - 1];
    const tier: LevelTier = last
      ? { name: `VIP ${l.tiers.length + 1}`, minBets: last.minBets > 0 ? last.minBets * 2 : 10_000_00, cashbackBp: last.cashbackBp, withdrawDaily: last.withdrawDaily, bonus: 0 }
      : { name: "VIP 1", minBets: 0, cashbackBp: 500, withdrawDaily: 0, bonus: 0 };
    setL({ ...l, tiers: [...l.tiers, tier] });
  };

  return (
    <ActivityCard title={ac.levels} switchLabel={ac.levelsOn} enabled={l.enabled} onEnabled={(enabled) => setL({ ...l, enabled })} pending={pending} onSave={submit}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-3">
              {["#", ac.levelName, ac.levelMinBets, ac.levelCashback, ac.levelWithdraw, ac.levelBonus].map((h) => (
                <th key={h} className="py-1.5 pr-2 font-medium">
                  {h}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {l.tiers.map((tier, i) => {
              const num = (label: string, value: string, set: (v: string) => void, width: string, suffix: string, disabled = false) => (
                <td className="py-1 pr-2">
                  <span className="flex items-center gap-1.5">
                    <input
                      aria-label={`${label} ${i + 1}`}
                      inputMode="decimal"
                      value={value}
                      disabled={disabled}
                      onChange={(e) => set(e.target.value)}
                      className={`${box} tnum ${width} text-right disabled:opacity-50`}
                    />
                    <span className="text-xs text-ink-3">{suffix}</span>
                  </span>
                </td>
              );
              return (
                <tr key={i} className="border-t border-line">
                  <td className="tnum py-1 pr-2 text-ink-3">{i + 1}</td>
                  <td className="py-1 pr-2">
                    <input aria-label={`${ac.levelName} ${i + 1}`} value={tier.name} maxLength={20} onChange={(e) => patch(i, { name: e.target.value })} className={`${box} w-32`} />
                  </td>
                  {/* The first level is where every member starts: always $0. */}
                  {num(ac.levelMinBets, baht(tier.minBets), (v) => patch(i, { minBets: toSatang(v) }), "w-32", "$", i === 0)}
                  {num(ac.levelCashback, pct(tier.cashbackBp), (v) => patch(i, { cashbackBp: toBp(v) }), "w-20", "%")}
                  {num(ac.levelWithdraw, baht(tier.withdrawDaily), (v) => patch(i, { withdrawDaily: toSatang(v) }), "w-32", "$")}
                  {num(ac.levelBonus, baht(tier.bonus), (v) => patch(i, { bonus: toSatang(v) }), "w-28", "$")}
                  <td className="py-1 text-right">
                    <Button
                      size="iconSm"
                      variant="ghost"
                      disabled={i === 0}
                      aria-label={fmt(ac.levelRemove, { n: i + 1 })}
                      onClick={() => setL({ ...l, tiers: l.tiers.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3">
        <Button size="sm" variant="secondary" disabled={l.tiers.length >= LEVEL_MAX_TIERS} onClick={addTier}>
          <Plus className="size-4" aria-hidden="true" />
          {ac.levelAdd}
        </Button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label={`${ac.levelBonus} · ${ac.turnover}`} value={String(l.turnoverX)} onChange={(v) => setL({ ...l, turnoverX: int(v) })} suffix="×" />
      </div>
      <p className="mt-2 text-xs text-ink-3">{ac.levelsHint}</p>
      <p className="mt-2 rounded-control bg-panel px-3 py-2 text-sm">{ac.levelsEffect}</p>
    </ActivityCard>
  );
}
