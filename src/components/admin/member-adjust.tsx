"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Card, CreditChange, CreditMoney } from "@/components/ui/primitives";
import { creditsChangeText, creditsText, money } from "@/domain/confirm";
import { cleanAdjustInput, QUICK_AMOUNTS, signedAdjust, type AdjustDirection, type AdjustKind } from "@/domain/member-adjust";
import { pointsFor, type PointRule } from "@/domain/points";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { CREDITS_PER_DOLLAR, formatCredits } from "@/lib/credits";
import { adjustCreditAction, adjustPointsAction } from "@/server/actions/admin";

const box = "rounded-control border border-line-strong bg-surface px-3";
const n = (v: number) => v.toLocaleString("en-US");

function Switch<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: React.ReactNode; activeClass?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-control bg-panel p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-10 items-center justify-center gap-1.5 rounded-[8px] text-sm font-semibold transition-colors",
            value === o.value ? (o.activeClass ?? "bg-surface text-ink shadow-card") : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Add or deduct a member's credit or points: pick, type an amount and a reason, then confirm. Credit is typed in
 * credits, as staff and members count it, with what it is in dollars shown as it is typed.
 */
export function MemberAdjust({
  userId,
  balance,
  points,
  pointRule,
  canCredit,
  canPoints,
}: {
  userId: number;
  /** current main balance in stored units (hundredths of a credit) */
  balance: number;
  points: number;
  /** the points rule, to show what a credit top-up earns */
  pointRule: PointRule;
  canCredit: boolean;
  canPoints: boolean;
}) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const unit = t.admin.shell.credits;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [kind, setKind] = useState<AdjustKind>(canCredit ? "credit" : "points");
  const [direction, setDirection] = useState<AdjustDirection>("add");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const credit = kind === "credit";
  // Credit: signed stored units (500 credits → 50000); points: signed points.
  const delta = signedAdjust(kind, direction, amount);
  const before = credit ? balance : points;
  const after = before + (delta ?? 0);
  const signed = credit ? unit.replace("{n}", formatCredits(delta ?? 0, { sign: true })) : `${(delta ?? 0) > 0 ? "+" : ""}${n(delta ?? 0)}`;
  const earned = credit && delta !== null ? pointsFor(delta, pointRule) : 0;
  const ready = delta !== null && note.trim().length >= 3;
  const clear = () => {
    setAmount("");
    setNote("");
  };

  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          const adding = delta > 0;
          const answer = await ask({
            title: credit ? (adding ? k.adjustAdd : k.adjustDeduct) : adding ? k.pointsAdd : k.pointsDeduct,
            tone: adding ? "default" : "danger",
            details: [
              [credit ? k.amount : k.points, credit ? creditsText(delta, unit, true) : signed],
              [credit ? k.balance : k.pointsBalance, credit ? creditsChangeText(before, after, unit) : `${n(before)} → ${n(after)}`],
              // Back-office top-ups earn points like a deposit.
              ...(earned > 0 ? ([[k.pointsEarn, `+${n(earned)}`]] as [string, string][]) : []),
              [k.reason, note.trim()],
            ],
            note: credit ? k.adjustNote : k.pointsNote,
          });
          if (!answer.ok) return;
          run(() => (credit ? adjustCreditAction(userId, delta, note) : adjustPointsAction(userId, delta, note)), clear);
        }}
      >
        <h2 className="text-lg font-semibold">{m.adjustTitle}</h2>
        {canCredit && canPoints && (
          <Switch
            label={m.adjustKind}
            value={kind}
            options={[
              { value: "credit", label: m.credit },
              { value: "points", label: m.points },
            ]}
            onChange={(v) => {
              // An amount typed for one must never be saved as the other.
              setKind(v);
              setDirection("add");
              clear();
            }}
          />
        )}
        <Switch
          label={m.direction}
          value={direction}
          options={[
            {
              value: "add",
              activeClass: "bg-success-soft text-success shadow-card",
              label: (
                <>
                  <Plus className="size-4" aria-hidden="true" />
                  {m.add}
                </>
              ),
            },
            {
              value: "deduct",
              activeClass: "bg-danger-soft text-danger shadow-card",
              label: (
                <>
                  <Minus className="size-4" aria-hidden="true" />
                  {m.deduct}
                </>
              ),
            },
          ]}
          onChange={setDirection}
        />
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{credit ? m.amountCredits : m.pointsAmount}</span>
            <input
              value={amount}
              onChange={(e) => setAmount(cleanAdjustInput(kind, e.target.value))}
              placeholder="0"
              inputMode={credit ? "decimal" : "numeric"}
              autoComplete="off"
              aria-describedby={credit ? `adjust-dollars-${userId}` : undefined}
              className={`${box} tnum h-14 text-right text-2xl font-semibold`}
            />
          </label>
          {credit && (
            // What the credit typed is in dollars, as it is typed; the rate until then.
            <p id={`adjust-dollars-${userId}`} aria-live="polite" className="tnum -mt-1 text-right text-xs text-ink-3">
              {delta !== null ? fmt(m.inDollars, { amount: money(Math.abs(delta)) }) : fmt(m.rate, { n: CREDITS_PER_DOLLAR })}
            </p>
          )}
          <div className="grid grid-cols-4 gap-2">
            {QUICK_AMOUNTS[kind].map((q) => (
              <Button key={q} size="sm" variant="secondary" className="tnum px-1" onClick={() => setAmount(String(q))}>
                {n(q)}
              </Button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{m.reason}</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={m.reasonHint}
            maxLength={120}
            className={`${box} h-11`}
          />
        </label>
        <dl className="rounded-control bg-panel px-3 py-2.5 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="text-ink-2">{credit ? k.balance : k.pointsBalance}</dt>
            <dd className={cn("tnum font-semibold", after < 0 && "text-danger")}>
              {credit ? (
                delta !== null ? (
                  <CreditChange before={before} after={after} unit={unit} />
                ) : (
                  <CreditMoney units={before} unit={unit} />
                )
              ) : (
                <>
                  {n(before)}
                  {delta !== null && (
                    <>
                      {" → "}
                      <span className={after < 0 ? "text-danger" : undefined}>{n(after)}</span>
                    </>
                  )}
                </>
              )}
            </dd>
          </div>
          {earned > 0 && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="text-ink-2">{k.pointsEarn}</dt>
              <dd className="tnum font-semibold text-success">+{n(earned)}</dd>
            </div>
          )}
        </dl>
        <Button type="submit" size="lg" variant={direction === "deduct" ? "danger" : "primary"} loading={pending} disabled={!ready}>
          {credit ? m.saveAdjust : m.savePoints}
          {delta !== null && <span className="tnum">({signed})</span>}
        </Button>
      </form>
    </Card>
  );
}
