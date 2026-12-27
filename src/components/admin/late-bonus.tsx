"use client";

import { Gift } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { creditsText } from "@/domain/confirm";
import { depositOverMost } from "@/domain/credit-guard";
import { depositPreview, LATE_BONUS_DAYS } from "@/domain/promo-bonus";
import { useI18n } from "@/i18n/client";
import { fmt, formatStamp } from "@/i18n/format";
import { formatCredits } from "@/lib/credits";
import { lateBonusAction } from "@/server/actions/admin";
import type { DepositForm } from "@/server/data/admin";

const box = "rounded-control border border-line-strong bg-surface px-3";

/**
 * "ให้โปรย้อนหลัง": give a deposit credited lately the promotion it didn't get (services/finance lateBonus), when staff
 * credited it without one by mistake or its bonus was dropped. Only the deposits it may still go to are offered
 * (depositForm.late: the last LATE_BONUS_DAYS, no bonus, nothing withdrawn since); the bonus, turnover and cap show as
 * the approval would have paid them, on what the member asked; the server checks everything again.
 */
export function LateBonus({ userId, deposit }: { userId: number; deposit: DepositForm }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const unit = t.admin.shell.credits;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [depositId, setDepositId] = useState<number | null>(null);
  const [promotionId, setPromotionId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  if (deposit.late.length === 0) return null;

  const d = deposit.late.find((x) => x.id === depositId) ?? null;
  const promo = deposit.promos.find((p) => p.id === promotionId) ?? null;
  const preview = d && promo ? depositPreview(d.amount, promo, d.asked) : null;
  const belowMin = !!d && !!promo && d.asked < promo.minDeposit;
  const aboveMost = !!d && !!promo && depositOverMost(d.asked, promo.withdrawCapMax);
  const ready = d !== null && promo !== null && !belowMin && !aboveMost && note.trim().length >= 3;
  const credits = (u: number) => unit.replace("{n}", formatCredits(u));
  const item = (x: { at: number; amount: number }) => fmt(m.lateItem, { time: formatStamp(x.at).slice(5, 16), amount: credits(x.amount) });
  const clear = () => {
    setDepositId(null);
    setPromotionId(null);
    setNote("");
  };

  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || !d || !promo || !preview) return;
          const answer = await ask({
            title: k.lateTitle,
            details: [
              [m.lateDeposit, item(d)],
              [m.depositPromo, promo.title],
              [k.bonus, creditsText(preview.bonus, unit, true)],
              [k.turnover, creditsText(preview.turnover, unit)],
              ...(preview.cap !== null ? ([[k.cap, creditsText(preview.cap, unit)]] as [string, string][]) : []),
              [k.reason, note.trim()],
            ],
            note: k.lateNote,
          });
          if (!answer.ok) return;
          run(() => lateBonusAction(userId, d.id, promo.id, note), clear);
        }}
      >
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{m.lateTitle}</h2>
          <p className="text-xs text-ink-3">{fmt(m.lateHint, { days: LATE_BONUS_DAYS })}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{m.lateDeposit}</span>
          <select
            value={depositId ?? ""}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              setDepositId(id);
              // The promotion the deposit was meant to have, when it is still on.
              const x = deposit.late.find((y) => y.id === id);
              setPromotionId(x && x.promotionId !== null && deposit.promos.some((p) => p.id === x.promotionId) ? x.promotionId : null);
            }}
            className={`${box} tnum h-11`}
          >
            <option value="">{m.lateChoose}</option>
            {deposit.late.map((x) => (
              <option key={x.id} value={x.id}>
                {item(x)}
                {x.note ? ` · ${x.note}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{m.depositPromo}</span>
          <select value={promotionId ?? ""} onChange={(e) => setPromotionId(e.target.value ? Number(e.target.value) : null)} className={`${box} h-11`}>
            <option value="">{m.latePromoChoose}</option>
            {deposit.promos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        {d && promo && preview && (
          // What the promotion gives this deposit; the server checks its rules again as it pays.
          <p aria-live="polite" className="tnum -mt-2 text-xs text-ink-2">
            {belowMin
              ? fmt(m.depositPromoMin, { min: credits(promo.minDeposit) })
              : aboveMost
                ? fmt(m.depositPromoMax, { max: credits(promo.withdrawCapMax) })
                : [
                    fmt(m.depositPreview, { bonus: credits(preview.bonus), turnover: credits(preview.turnover) }),
                    ...(preview.cap !== null ? [fmt(m.depositCap, { cap: credits(preview.cap) })] : []),
                  ].join(" · ")}
          </p>
        )}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{m.reason}</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={m.lateReasonHint} maxLength={120} className={`${box} h-11`} />
        </label>
        <Button type="submit" size="lg" loading={pending} disabled={!ready}>
          <Gift className="size-4" aria-hidden="true" />
          {m.lateSubmit}
        </Button>
      </form>
    </Card>
  );
}
