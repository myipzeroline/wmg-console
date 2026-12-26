"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { money } from "@/domain/confirm";
import { payWithdrawalByHandAction, reviewWithdrawalAction, sendWithdrawalToGatewayAction } from "@/server/actions/admin";

export type PayoutView = {
  status: string | null;
  paid: number | null;
  inFlight: boolean;
  canHand: boolean;
  canRefund: boolean;
  /** satang still owed (less than the amount after a partial payout) */
  owed: number;
  gateways: { id: number; name: string; sandbox: boolean; logo: string | null }[];
};

const box = "h-9 rounded-control border border-line-strong bg-surface px-2.5 text-sm";

/**
 * One pending withdrawal: send it through a payment gateway, record that staff paid it by hand (account,
 * and the bank's reference, both required), or reject it (the member gets the money back).
 */
export function WithdrawalReview({
  id,
  summary,
  payFrom,
  payout,
}: {
  id: number;
  summary: { member: string; amount: number; account: string };
  payFrom: { id: number; label: string }[];
  payout: PayoutView;
}) {
  const { t } = useI18n();
  const rv = t.admin.content.review;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [hand, setHand] = useState(false);
  const [gatewayId, setGatewayId] = useState<number | null>(payout.gateways[0]?.id ?? null);
  const [from, setFrom] = useState<number | null>(payFrom[0]?.id ?? null);
  const [ref, setRef] = useState("");
  const base: [string, string][] = [
    [k.member, summary.member],
    [k.amount, money(summary.amount)],
    [k.payTo, summary.account],
  ];
  const gateway = payout.gateways.find((g) => g.id === gatewayId) ?? null;

  if (payout.inFlight) {
    return <Badge tone="brand">{fmt(rv.inFlight, { status: payout.status ?? "-" })}</Badge>;
  }

  const notice =
    payout.status === "partial_success"
      ? fmt(rv.payoutPartial, { paid: money(payout.paid ?? 0), left: money(payout.owed) })
      : payout.status === "failed" || payout.status === "expired"
        ? fmt(rv.payoutFailed, { status: payout.status })
        : payout.status === "rejected" || payout.status === "refunded"
          ? rv.payoutReversed
          : null;

  return (
    <div className="flex flex-col items-end gap-2">
      {notice && <p className="max-w-72 text-right text-xs text-danger">{notice}</p>}
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        {payout.gateways.length > 1 && (
          <select aria-label={rv.gateway} value={gatewayId ?? ""} onChange={(e) => setGatewayId(Number(e.target.value))} className={`${box} max-w-40 text-xs`}>
            {payout.gateways.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.sandbox ? ` (${rv.sandbox})` : ""}
              </option>
            ))}
          </select>
        )}
        {gateway && (
          <Button
            size="sm"
            loading={pending}
            onClick={async () => {
              const answer = await ask({
                title: rv.confirmSend,
                tone: "danger",
                details: [...base, [rv.gateway, `${gateway.name}${gateway.sandbox ? ` (${rv.sandbox})` : ""}`]],
                note: payout.status === "failed" ? `${rv.confirmSendNote} ${rv.gatewayWarnFailed}` : rv.confirmSendNote,
                confirmLabel: fmt(rv.sendGateway, { name: gateway.name }),
              });
              if (answer.ok) run(() => sendWithdrawalToGatewayAction(id, gateway.id));
            }}
          >
            {gateway.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={gateway.logo} alt="" width={18} height={18} className="size-[18px] object-contain" />
            ) : (
              <Send className="size-4" aria-hidden="true" />
            )}
            {fmt(rv.sendGateway, { name: gateway.name })}
          </Button>
        )}
        {payout.canHand && (
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => setHand(!hand)} aria-expanded={hand}>
            {rv.byHand}
          </Button>
        )}
        {payout.canRefund && (
          <Button
            size="sm"
            variant="dangerGhost"
            disabled={pending}
            onClick={async () => {
              const answer = await ask({
                title: k.rejectWithdrawal,
                tone: "danger",
                details: base,
                note: k.rejectWithdrawalNote,
                input: { label: k.rejectReason, placeholder: rv.rejectPrompt },
                confirmLabel: rv.reject,
              });
              if (answer.ok) run(() => reviewWithdrawalAction(id, false, answer.text));
            }}
          >
            {rv.reject}
          </Button>
        )}
      </span>
      {hand && (
        <form
          className="flex w-full max-w-80 flex-col gap-2 rounded-control border border-line bg-panel p-3 text-left"
          onSubmit={async (e) => {
            e.preventDefault();
            const fromLabel = payFrom.find((a) => a.id === from)?.label ?? "-";
            const answer = await ask({
              title: rv.confirmHand,
              tone: "danger",
              details: [...base, [rv.owed, money(payout.owed)], [rv.payFrom, fromLabel], [rv.transferRef, ref.trim() || "-"]],
              note: rv.handNote,
              confirmLabel: rv.saveByHand,
            });
            if (!answer.ok) return;
            const form = new FormData();
            if (from !== null) form.set("paidFrom", String(from));
            form.set("transferRef", ref);
            run(() => payWithdrawalByHandAction(id, form), () => setHand(false));
          }}
        >
          <p className="text-xs font-semibold">{fmt(rv.byHandTitle, { amount: money(payout.owed) })}</p>
          {payout.status === "failed" && <p className="text-xs text-danger">{rv.gatewayWarnFailed}</p>}
          {payFrom.length > 0 && (
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-ink-3">{rv.payFrom}</span>
              <select value={from ?? ""} onChange={(e) => setFrom(Number(e.target.value))} className={box}>
                {payFrom.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-ink-3">{rv.transferRef}</span>
            <input value={ref} onChange={(e) => setRef(e.target.value.slice(0, 64))} required minLength={4} className={`${box} tnum`} autoComplete="off" />
          </label>
          <p className="text-xs text-ink-3">{rv.handNote}</p>
          <Button type="submit" size="sm" loading={pending} disabled={ref.trim().length < 4} className="self-start">
            {rv.saveByHand}
          </Button>
        </form>
      )}
    </div>
  );
}
