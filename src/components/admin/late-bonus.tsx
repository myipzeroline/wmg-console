"use client";

import { Gift } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { promoMisfitText } from "@/components/admin/member-adjust";
import { creditsText } from "@/domain/confirm";
import { depositPreview, LATE_BONUS_DAYS, promoAmountProblem } from "@/domain/promo-bonus";
import { useI18n } from "@/i18n/client";
import { fmt, formatStamp } from "@/i18n/format";
import { formatCredits } from "@/lib/credits";
import { lateBonusAction, lateTopUpBonusAction } from "@/server/actions/admin";
import type { DepositForm } from "@/server/data/admin";

const box = "rounded-control border border-line-strong bg-surface px-3";

type Late = DepositForm["late"][number];
const keyOf = (x: Pick<Late, "kind" | "id">) => `${x.kind}:${x.id}`;

/**
 * "ให้โปรย้อนหลัง": give a deposit or a staff top-up ("เพิ่ม") of the last LATE_BONUS_DAYS the promotion it didn't get
 * (services/finance lateBonus; lateTopUpBonus turns a top-up into a deposit with it, into the account chosen). Each is
 * listed with whether its money is untouched since (the user's rule: no play, no other money record, the balance as it
 * left it): one that isn't shows as forfeited and can't be chosen. The bonus, turnover and cap show as the approval
 * would have paid them, on what the member asked; the server checks everything again.
 */
export function LateBonus({ userId, deposit }: { userId: number; deposit: DepositForm }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const unit = t.admin.shell.credits;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [pick, setPick] = useState("");
  const [promotionId, setPromotionId] = useState<number | null>(null);
  const [accountChoice, setAccountChoice] = useState("");
  const [note, setNote] = useState("");
  if (deposit.late.length === 0) return null;

  const d = deposit.late.find((x) => keyOf(x) === pick && x.problem === null) ?? null;
  const topUp = d?.kind === "topup";
  const promo = deposit.promos.find((p) => p.id === promotionId) ?? null;
  const preview = d && promo ? depositPreview(d.amount, promo, d.asked) : null;
  // The promotion's deposit rules on what the member asked (domain/promo-bonus promoAmountProblem), as the server judges them.
  const misfit = d && promo ? promoAmountProblem(d.asked, promo) : null;
  // A top-up becomes a deposit: the account the money came into, chosen as a deposit by hand asks (none to choose, none asked).
  const account = topUp && accountChoice !== "" && accountChoice !== "gateway" ? deposit.accounts.find((a) => String(a.id) === accountChoice) : undefined;
  const accountReady = !topUp || deposit.accounts.length === 0 || accountChoice !== "";
  const ready = d !== null && promo !== null && !misfit && accountReady && note.trim().length >= 3;
  const credits = (u: number) => unit.replace("{n}", formatCredits(u));
  const item = (x: Late) => {
    const text = fmt(x.kind === "topup" ? m.lateTopUpItem : m.lateDepositItem, { time: formatStamp(x.at).slice(5, 16), amount: credits(x.amount) });
    return x.problem ? `${text} · ${m.lateForfeit[x.problem]}` : `${text}${x.note ? ` · ${x.note}` : ""}`;
  };
  const forfeited = deposit.late.some((x) => x.problem !== null);
  const accountText = accountChoice === "gateway" ? m.depositViaGateway : account ? `${account.bankCode.toUpperCase()} ···${account.last4}` : "-";
  const clear = () => {
    setPick("");
    setPromotionId(null);
    setAccountChoice("");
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
              ...(topUp && (deposit.accounts.length > 0 || accountChoice === "gateway") ? ([[k.account, accountText]] as [string, string][]) : []),
              [m.depositPromo, promo.title],
              [k.bonus, creditsText(preview.bonus, unit, true)],
              [k.turnover, creditsText(preview.turnover, unit)],
              ...(preview.cap !== null ? ([[k.cap, creditsText(preview.cap, unit)]] as [string, string][]) : []),
              [k.reason, note.trim()],
            ],
            note: topUp ? k.lateTopUpNote : k.lateNote,
          });
          if (!answer.ok) return;
          run(
            () =>
              topUp
                ? lateTopUpBonusAction(userId, d.id, promo.id, { bankAccountId: account?.id ?? null, viaGateway: accountChoice === "gateway" }, note)
                : lateBonusAction(userId, d.id, promo.id, note),
            clear,
          );
        }}
      >
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{m.lateTitle}</h2>
          <p className="text-xs text-ink-3">{fmt(m.lateHint, { days: LATE_BONUS_DAYS })}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{m.lateDeposit}</span>
          <select
            value={pick}
            onChange={(e) => {
              setPick(e.target.value);
              setAccountChoice("");
              // The promotion the deposit was meant to have, when it is still on.
              const x = deposit.late.find((y) => keyOf(y) === e.target.value);
              setPromotionId(x && x.promotionId !== null && deposit.promos.some((p) => p.id === x.promotionId) ? x.promotionId : null);
            }}
            className={`${box} tnum h-11`}
          >
            <option value="">{m.lateChoose}</option>
            {deposit.late.map((x) => (
              // Forfeited (played, or the balance moved since): shown with why, not chosen.
              <option key={keyOf(x)} value={keyOf(x)} disabled={x.problem !== null}>
                {item(x)}
              </option>
            ))}
          </select>
          {forfeited && <span className="text-xs text-ink-3">{m.lateForfeitHint}</span>}
        </label>
        {topUp && deposit.accounts.length > 0 && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{m.depositAccount}</span>
            <select value={accountChoice} onChange={(e) => setAccountChoice(e.target.value)} className={`${box} h-11`}>
              <option value="">{m.depositChoose}</option>
              {deposit.accounts.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {a.bankCode.toUpperCase()} ···{a.last4} · {a.name}
                </option>
              ))}
              <option value="gateway">{m.depositViaGateway}</option>
            </select>
          </label>
        )}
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
            {misfit
              ? promoMisfitText(misfit, promo, credits, m)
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
