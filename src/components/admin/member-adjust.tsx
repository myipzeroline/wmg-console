"use client";

import { ArrowDownToLine, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Card, CreditChange, CreditMoney } from "@/components/ui/primitives";
import { creditsChangeText, creditsText, money } from "@/domain/confirm";
import { cleanAdjustInput, signedAdjust, type AdjustDirection, type AdjustKind } from "@/domain/member-adjust";
import { pointsFor, type PointRule } from "@/domain/points";
import { depositAmountProblem, depositPreview, promoAmountProblem, promoUnavailable } from "@/domain/promo-bonus";
import { useI18n } from "@/i18n/client";
import { fmt, formatStamp } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { CREDITS_PER_DOLLAR, formatCredits } from "@/lib/credits";
import { askedAmount } from "@/server/payments/rules";
import { adjustCreditAction, adjustPointsAction, staffDepositAction } from "@/server/actions/admin";
import type { DepositForm } from "@/server/data/admin";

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

/** Add, deduct, or credit a deposit the customer sent (with a promotion: services/finance staffDeposit). */
type Mode = AdjustDirection | "deposit";

/**
 * Why the promotion doesn't take this deposit, in staff's words (domain/promo-bonus promoAmountProblem), with amounts
 * as `credits` writes them. The late-bonus card says it the same way.
 */
export function promoMisfitText(
  why: "exact" | "min" | "max" | "most",
  p: { minDeposit: number; maxDeposit: number; withdrawCapMax: number },
  credits: (units: number) => string,
  m: { depositPromoExact: string; depositPromoMin: string; depositPromoMaxDeposit: string; depositPromoMax: string },
): string {
  if (why === "exact") return fmt(m.depositPromoExact, { amount: credits(p.minDeposit) });
  if (why === "min") return fmt(m.depositPromoMin, { min: credits(p.minDeposit) });
  if (why === "max") return fmt(m.depositPromoMaxDeposit, { max: credits(p.maxDeposit) });
  return fmt(m.depositPromoMax, { max: credits(p.withdrawCapMax) });
}

/**
 * Add or deduct a member's credit or points: pick, type an amount and a reason, then confirm. Credit is typed in
 * credits, as staff and members count it, with what it is in dollars shown as it is typed. With the deposit
 * permission (`deposit`), a third way: money the customer sent that the system didn't credit, credited as a deposit
 * with the promotion they wanted, its bonus, turnover and withdrawal cap shown before it is saved. `bound`: the
 * member is under the credit guard's condition, so no credit is added or deposited by hand.
 */
export function MemberAdjust({
  userId,
  balance,
  points,
  pointRule,
  canCredit,
  canPoints,
  deposit = null,
  bound = false,
}: {
  userId: number;
  /** current main balance in stored units (hundredths of a credit) */
  balance: number;
  points: number;
  /** the points rule, to show what a credit top-up earns */
  pointRule: PointRule;
  canCredit: boolean;
  canPoints: boolean;
  deposit?: DepositForm | null;
  bound?: boolean;
}) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const unit = t.admin.shell.credits;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [kind, setKind] = useState<AdjustKind>(canCredit || deposit ? "credit" : "points");
  // Credit for staff who may only credit a deposit starts on the deposit; anyone else on "add".
  const [mode, setMode] = useState<Mode>(!canCredit && deposit ? "deposit" : "add");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [promotionId, setPromotionId] = useState<number | null>(null);
  // Where a deposit's money came in: one of the member's open QR deposits (its id) or "other"; then a site account (its
  // id) or "gateway". Nothing chosen until staff choose: a wrong guess would pay twice or move the wrong balance.
  const [source, setSource] = useState<number | "other" | null>(null);
  const [accountChoice, setAccountChoice] = useState("");
  // The form's own key: the same submission sent twice makes one deposit (a new one after each save).
  const [key, setKey] = useState(() => crypto.randomUUID());

  const credit = kind === "credit";
  const depositing = credit && mode === "deposit" && deposit !== null;
  const direction: AdjustDirection = mode === "deduct" ? "deduct" : "add";
  // Credit: signed stored units (500 credits → 50000); points: signed points.
  const delta = signedAdjust(kind, direction, amount);
  // A deposit with a promotion: what it comes to, worked out as the approval pays it (the server has the last word).
  const promo = depositing ? (deposit.promos.find((p) => p.id === promotionId) ?? null) : null;
  // Money for the member's own QR deposit: the promotion is judged on what they typed (the QR may ask a few cents
  // less; payments/rules askedAmount), as the server credits it.
  const qrPicked = depositing && typeof source === "number" ? deposit.qr.find((d) => d.id === source) : undefined;
  const asked = delta !== null ? (qrPicked ? askedAmount(delta, qrPicked.typed ?? qrPicked.amount) : delta) : null;
  const preview = depositing && delta !== null ? depositPreview(delta, promo, asked ?? delta) : null;
  // A deposit the promotion doesn't take (domain/promo-bonus promoAmountProblem): under its minimum, not the one amount
  // it takes, over its most deposit, or over its fixed withdrawal most (whose cap would cut the member's own money).
  const misfit = promo !== null && asked !== null ? promoAmountProblem(asked, promo) : null;
  // The guard's line by the main balance, as the form sees it; the server counts Pussy888's and 918Kiss's credit too.
  const overLine = promo !== null && deposit?.line !== null && deposit?.line !== undefined && balance >= deposit.line;
  const bonus = preview && !misfit && !overLine ? preview.bonus : 0;
  // A deposit's amount is checked as it is typed: whole cents within the site's deposit limits.
  const amountProblem = depositing && delta !== null ? depositAmountProblem(delta, deposit) : null;
  // Credit added or deposited by hand is refused while the member is under a condition (the server says so too).
  const blocked = bound && credit && mode !== "deduct";
  const before = credit ? balance : points;
  const after = before + (delta ?? 0) + bonus;
  const signed = credit ? unit.replace("{n}", formatCredits(delta ?? 0, { sign: true })) : `${(delta ?? 0) > 0 ? "+" : ""}${n(delta ?? 0)}`;
  const earned = credit && delta !== null && direction === "add" ? pointsFor(delta, pointRule) : 0;
  const qrOpen = depositing ? deposit.qr : [];
  const qrChosen = typeof source === "number" ? qrOpen.find((d) => d.id === source) : undefined;
  const sourceReady = qrOpen.length === 0 || source !== null;
  const accountReady = !depositing || qrChosen !== undefined || deposit.accounts.length === 0 || accountChoice !== "";
  // A deposit the promotion doesn't take is refused whole by the server: it can't be saved with it.
  const ready = delta !== null && note.trim().length >= 3 && sourceReady && accountReady && !blocked && !amountProblem && !(depositing && misfit);
  const account = depositing && accountChoice !== "" && accountChoice !== "gateway" ? deposit.accounts.find((a) => String(a.id) === accountChoice) : undefined;
  const qrText = (d: { at: number; amount: number; status: string }) =>
    fmt(m.depositQrItem, {
      time: formatStamp(d.at).slice(5, 16),
      amount: unit.replace("{n}", formatCredits(d.amount)),
      status: m.depositQrStatus[d.status as keyof typeof m.depositQrStatus] ?? d.status,
    });
  const accountText = qrChosen
    ? qrText(qrChosen)
    : accountChoice === "gateway"
      ? m.depositViaGateway
      : account
        ? `${account.bankCode.toUpperCase()} ···${account.last4}`
        : "-";
  const clear = () => {
    setAmount("");
    setNote("");
    setPromotionId(null);
    setSource(null);
    setAccountChoice("");
    setKey(crypto.randomUUID());
  };

  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          if (depositing) {
            // What is about to be credited. `line`: the guard's line takes the promotion's bonus, as the server read the
            // member's credit (Pussy888's and 918Kiss's counted; null: a game didn't answer); without it, as the form
            // sees the main balance. Then the dialog says so first and shows the deposit without the bonus.
            const confirmDeposit = (line?: { credit: number | null; games: boolean }) => {
              const seen = line ?? (promo !== null && overLine ? { credit: balance, games: false } : null);
              const paid = seen ? 0 : bonus;
              return ask({
                title: k.depositTitle,
                warning: !seen
                  ? undefined
                  : seen.credit === null
                    ? k.depositLineUnknown
                    : fmt(seen.games ? k.depositLineWarnGames : k.depositLineWarn, { credit: creditsText(seen.credit, unit) }),
                details: [
                  [k.amount, creditsText(delta, unit, true)],
                  ...(qrChosen || deposit.accounts.length > 0 || accountChoice === "gateway" ? ([[qrChosen ? m.depositFrom : k.account, accountText]] as [string, string][]) : []),
                  // Deposits already credited today: the same transfer twice shows here.
                  ...(deposit.recent.length > 0
                    ? ([
                        [
                          k.depositRecent,
                          deposit.recent.map((r) => `${formatStamp(r.at).slice(11, 16)} · ${unit.replace("{n}", formatCredits(r.amount))}${r.by ? ` (${r.by})` : ""}`).join(", "),
                        ],
                      ] as [string, string][])
                    : []),
                  [m.depositPromo, promo ? promo.title : m.noPromo],
                  ...(promo && preview
                    ? ([
                        [k.bonus, paid > 0 ? creditsText(paid, unit, true) : "0"],
                        [k.turnover, creditsText(paid > 0 ? preview.turnover : 0, unit)],
                        ...(preview.cap !== null && paid > 0 ? [[k.cap, creditsText(preview.cap, unit)]] : []),
                      ] as [string, string][])
                    : []),
                  [k.balance, creditsChangeText(before, before + delta + paid, unit)],
                  ...(earned > 0 ? ([[k.pointsEarn, `+${n(earned)}`]] as [string, string][]) : []),
                  [k.reason, note.trim()],
                ],
                note: k.depositNote,
              });
            };
            const send = (noBonusOk: boolean) =>
              staffDepositAction(userId, delta, {
                promotionId: promo?.id ?? null,
                qrDepositId: qrChosen ? qrChosen.id : null,
                notQr: source === "other",
                bankAccountId: qrChosen ? null : (account?.id ?? null),
                viaGateway: !qrChosen && accountChoice === "gateway",
                key,
                note,
                noBonusOk,
              });
            if (!(await confirmDeposit()).ok) return;
            run(async () => {
              // Told already when the form saw the line; else the server may find it (the games' credit), nothing saved yet.
              const r = await send(promo !== null && overLine);
              if (r.ok || !("noBonus" in r)) return r;
              if (!(await confirmDeposit(r.noBonus)).ok) return null;
              return send(true);
            }, clear);
            return;
          }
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
        {(canCredit || deposit !== null) && canPoints && (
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
              setMode(v === "credit" && !canCredit ? "deposit" : "add");
              clear();
            }}
          />
        )}
        <Switch<Mode>
          label={m.direction}
          value={mode}
          options={[
            ...((credit ? canCredit : canPoints)
              ? [
                  {
                    value: "add" as const,
                    activeClass: "bg-success-soft text-success shadow-card",
                    label: (
                      <>
                        <Plus className="size-4" aria-hidden="true" />
                        {m.add}
                      </>
                    ),
                  },
                  {
                    value: "deduct" as const,
                    activeClass: "bg-danger-soft text-danger shadow-card",
                    label: (
                      <>
                        <Minus className="size-4" aria-hidden="true" />
                        {m.deduct}
                      </>
                    ),
                  },
                ]
              : []),
            ...(credit && deposit !== null
              ? [
                  {
                    value: "deposit" as const,
                    activeClass: "bg-brand-soft text-brand shadow-card",
                    label: (
                      <>
                        <ArrowDownToLine className="size-4" aria-hidden="true" />
                        {m.depositMode}
                      </>
                    ),
                  },
                ]
              : []),
          ]}
          onChange={setMode}
        />
        {blocked && <p className="rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">{m.boundNote}</p>}
        {depositing && <p className="-mt-1 text-xs text-ink-3">{m.depositHint}</p>}
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{depositing ? m.depositAmount : credit ? m.amountCredits : m.pointsAmount}</span>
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
          {amountProblem && (
            <p role="alert" className="tnum -mt-1 text-right text-xs text-danger">
              {amountProblem === "amount"
                ? t.errors.admin.staffDepositAmount
                : fmt(t.errors.admin.staffDepositRange, { min: formatCredits(deposit!.min), max: formatCredits(deposit!.max) })}
            </p>
          )}
        </div>
        {depositing && qrOpen.length > 0 && (
          // The member's QR deposits the gateway may still credit: money for one of them credits that deposit itself.
          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="mb-1 text-xs text-ink-3">{m.depositFrom}</legend>
            {qrOpen.map((d) => (
              <label key={d.id} className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name={`deposit-source-${userId}`}
                  checked={source === d.id}
                  onChange={() => {
                    setSource(d.id);
                    // The promotion the member chose with it, when it is still on.
                    if (d.promotionId !== null && deposit.promos.some((p) => p.id === d.promotionId && !promoUnavailable(p, deposit))) setPromotionId(d.promotionId);
                  }}
                  className="size-4 accent-[var(--color-brand)]"
                />
                <span className="tnum">{qrText(d)}</span>
              </label>
            ))}
            <label className="inline-flex items-center gap-2">
              <input type="radio" name={`deposit-source-${userId}`} checked={source === "other"} onChange={() => setSource("other")} className="size-4 accent-[var(--color-brand)]" />
              {m.depositNotQr}
            </label>
            <p className="text-xs text-ink-3">{m.depositQrHint}</p>
          </fieldset>
        )}
        {depositing && !qrChosen && (deposit.accounts.length > 0 || qrOpen.length > 0) && (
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
        {depositing && (
          <div className="flex flex-col gap-1 text-sm">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-ink-3">{m.depositPromo}</span>
              <select value={promotionId ?? ""} onChange={(e) => setPromotionId(e.target.value ? Number(e.target.value) : null)} className={`${box} h-11`}>
                <option value="">{m.noPromo}</option>
                {deposit.promos.map((p) => (
                  // A first-deposit promotion for a member who has deposited: shown, not chosen (the server refuses it too).
                  <option key={p.id} value={p.id} disabled={promoUnavailable(p, deposit) !== null}>
                    {promoUnavailable(p, deposit) ? `${p.title} (${m.depositFirstTaken})` : p.title}
                  </option>
                ))}
              </select>
            </label>
            {promo && preview && (
              // What the promotion gives on this deposit; the server checks the promotion's rules again as it credits.
              <p aria-live="polite" className="tnum text-xs text-ink-2">
                {misfit
                  ? promoMisfitText(misfit, promo, (u) => unit.replace("{n}", formatCredits(u)), m)
                  : overLine
                    ? fmt(m.depositOverLine, { line: unit.replace("{n}", formatCredits(deposit.line ?? 0)) })
                    : [
                        fmt(m.depositPreview, { bonus: unit.replace("{n}", formatCredits(preview.bonus)), turnover: unit.replace("{n}", formatCredits(preview.turnover)) }),
                        ...(preview.cap !== null ? [fmt(m.depositCap, { cap: unit.replace("{n}", formatCredits(preview.cap)) })] : []),
                      ].join(" · ")}
                {promo.oncePerUser && !overLine && !misfit ? <span className="block text-ink-3">{m.depositOnce}</span> : null}
                {promo.firstDepositOnly && !overLine && !misfit ? <span className="block text-ink-3">{m.depositFirstOnly}</span> : null}
              </p>
            )}
          </div>
        )}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{depositing ? m.depositReason : m.reason}</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={depositing ? m.depositReasonHint : m.reasonHint}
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
        <Button type="submit" size="lg" variant={mode === "deduct" ? "danger" : "primary"} loading={pending} disabled={!ready}>
          {depositing ? m.depositSave : credit ? m.saveAdjust : m.savePoints}
          {delta !== null && <span className="tnum">({signed})</span>}
        </Button>
      </form>
    </Card>
  );
}
