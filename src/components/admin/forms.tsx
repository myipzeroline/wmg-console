"use client";

import { BIRTHDAY_SCOPES, clockText, timeWindow, type BirthdayScope } from "@/domain/promo-rules";
import { BANKS } from "@/domain/banks";
import { bankName } from "@/i18n/labels";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { formatBaht } from "@/core/rules/money";
import { useConfirm } from "@/components/admin/confirm";
import { LangTabs, type Translations } from "@/components/admin/lang-tabs";
import { changedRows, money, toSatang } from "@/domain/confirm";
import { pointsFor, type PointRule } from "@/domain/points";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import type { Locale } from "@/i18n/config";
import { fmt } from "@/i18n/format";
import type { AnyActionResult } from "@/lib/action";
import type { RewardSettings, SiteSettings, WalletSettings } from "@/server/catalog";
import { imageSrc } from "@/domain/media-ref";
import { closeMemberAction, createVoucherAction, reopenMemberAction, resetMemberPasswordAction, reviewDepositAction, reviewWithdrawalAction, savePromotionAction, saveSettingsAction, setMemberBirthdayAction, setMemberStatusAction, setPromotionImageAction, toggleVoucherAction, updateMemberAction } from "@/server/actions/admin";
import { dollarsOfUnits, formatCredits, unitsOfDollars } from "@/lib/credits";
import { cleanLiveChat, liveChatSnippet } from "@/domain/live-chat";

const box = "h-10 rounded-control border border-line-strong bg-surface px-3";

export function useRun() {
  const done = useI18n().t.admin.content.done;
  const toast = useToast();
  const [pending, start] = useTransition();
  // `fn` may come back with null: nothing was done and there is nothing to say (staff cancelled a second question).
  const run = (fn: () => Promise<AnyActionResult | null>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r === null) return;
      if (r.ok) {
        toast.success(r.message ?? done);
        after?.();
      } else toast.error(r.error);
    });
  return { pending, run };
}

/* ---------- members ---------- */

/** Password reset (members.manage). */
export function MemberPasswordForm({ userId }: { userId: number }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [password, setPassword] = useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!(await ask({ title: k.resetPassword, note: k.resetPasswordNote })).ok) return;
        run(
          () => resetMemberPasswordAction(userId, password),
          () => setPassword(""),
        );
      }}
    >
      <div className="flex gap-2">
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={m.passwordPlaceholder}
          className={`${box} min-w-0 flex-1`}
          aria-label={m.newPassword}
        />
        <Button type="submit" size="sm" variant="secondary" className="h-10" loading={pending}>
          {m.setPassword}
        </Button>
      </div>
    </form>
  );
}

/** A member's birthday as staff set it (members.edit): the date, or nothing to clear it, and why. */
export function MemberBirthdayForm({ userId, current }: { userId: number; current: string | null }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const { pending, run } = useRun();
  const [date, setDate] = useState(current ?? "");
  const [reason, setReason] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setMemberBirthdayAction(userId, date, reason));
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{m.birthday}</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${box} tnum`} />
        <span className="text-xs text-ink-3">{m.birthdayHint}</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{m.reason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} className={box} placeholder={m.birthdayReason} />
      </label>
      <Button type="submit" loading={pending}>
        {m.saveBirthday}
      </Button>
    </form>
  );
}

/** Suspend or activate the account (members.manage). */
export function MemberStatusForm({ userId, status }: { userId: number; status: string }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const suspend = status === "active";
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{suspend ? m.suspend : m.activate}</p>
      {suspend && <p className="text-xs text-ink-2">{k.suspendNote}</p>}
      <Button
        size="sm"
        variant={suspend ? "dangerGhost" : "secondary"}
        className="self-start border border-line-strong bg-surface"
        loading={pending}
        onClick={async () => {
          if (!(await ask(suspend ? { title: k.suspend, note: k.suspendNote, tone: "danger" } : { title: k.activate })).ok) return;
          run(() => setMemberStatusAction(userId, suspend ? "suspended" : "active"));
        }}
      >
        {suspend ? m.suspend : m.activate}
      </Button>
    </div>
  );
}

/** Edit name, phone, and payout account. Staff without members.contact get blank phone/account fields: blank keeps the current value. */
export function MemberEditForm({
  userId,
  current,
  showContact,
}: {
  userId: number;
  current: { name: string; phone: string | null; bankCode: string | null; bankAccount: string | null; bankName: string | null };
  showContact: boolean;
}) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [v, setV] = useState({
    name: current.name,
    phone: showContact ? (current.phone ?? "") : "",
    bankCode: current.bankCode ?? "",
    bankAccount: showContact ? (current.bankAccount ?? "") : "",
    bankName: current.bankName ?? "",
  });
  const [reason, setReason] = useState("");
  const field = (key: keyof typeof v, label: string, extra: { inputMode?: "numeric" | "tel"; placeholder?: string } = {}) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-ink-3">{label}</span>
      <input value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} className={`${box} ${extra.inputMode ? "tnum" : ""}`} {...extra} />
    </label>
  );
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        const rows = changedRows([
          { label: m.name, before: current.name, after: v.name },
          ...(showContact || v.phone ? [{ label: m.phone, before: showContact ? (current.phone ?? "") : "", after: v.phone }] : []),
          { label: m.bank, before: current.bankCode ?? "", after: v.bankCode },
          ...(showContact || v.bankAccount ? [{ label: m.account, before: showContact ? (current.bankAccount ?? "") : "", after: v.bankAccount }] : []),
          { label: m.accountName, before: current.bankName ?? "", after: v.bankName },
        ]);
        const payoutChanged = rows.some((r) => r.label === m.bank || r.label === m.account || r.label === m.accountName);
        const show = (label: string, value: string) => (label === m.bank ? bankName(value, t) : value || "-");
        if (rows.length > 0) {
          const answer = await ask({
            title: k.editMember,
            tone: payoutChanged ? "danger" : "default",
            details: [
              ...rows.map((r): [string, string] => [r.label, `${show(r.label, r.before)} → ${show(r.label, r.after)}`]),
              [k.reason, reason.trim() || "-"],
            ],
            note: payoutChanged ? k.bankChangeNote : undefined,
          });
          if (!answer.ok) return;
        }
        run(
          () => updateMemberAction(userId, v, reason),
          () => setReason(""),
        );
      }}
    >
      <p className="text-sm font-semibold">{m.edit}</p>
      {field("name", m.name)}
      {field("phone", m.phone, { inputMode: "tel", placeholder: showContact ? undefined : m.keep })}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{m.bank}</span>
        <select value={v.bankCode} onChange={(e) => setV({ ...v, bankCode: e.target.value })} className={box}>
          {BANKS.map((b) => (
            <option key={b.code} value={b.code}>
              {bankName(b.code, t)}
            </option>
          ))}
        </select>
      </label>
      {field("bankAccount", m.account, { inputMode: "numeric", placeholder: showContact ? undefined : m.keep })}
      {field("bankName", m.accountName)}
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={m.editReason} aria-label={m.editReason} className={box} />
      <Button type="submit" size="sm" variant="secondary" loading={pending} className="self-start">
        {m.saveEdit}
      </Button>
    </form>
  );
}

/** Close ("delete") or reopen an account. Closing keeps every record and needs a reason. */
export function MemberCloseForm({ userId, closed }: { userId: number; closed: boolean }) {
  const { t } = useI18n();
  const m = t.admin.content.member;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [reason, setReason] = useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const answer = await ask(
          closed
            ? { title: k.reopenMember, details: [[k.reason, reason.trim() || "-"]] }
            : { title: k.closeMember, tone: "danger", details: [[k.reason, reason.trim() || "-"]], note: m.closeConfirm },
        );
        if (!answer.ok) return;
        run(
          () => (closed ? reopenMemberAction(userId, reason) : closeMemberAction(userId, reason)),
          () => setReason(""),
        );
      }}
    >
      <p className="text-sm font-semibold">{closed ? m.reopen : m.close}</p>
      {!closed && <p className="text-xs text-ink-3">{m.closeHint}</p>}
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={closed ? m.reopenReason : m.closeReason}
        aria-label={closed ? m.reopenReason : m.closeReason}
        className={box}
      />
      <Button type="submit" size="sm" variant={closed ? "secondary" : "dangerGhost"} loading={pending} className="self-start border border-line">
        {closed ? m.reopen : m.close}
      </Button>
    </form>
  );
}

/* ---------- finance ---------- */

/**
 * Approve or reject a deposit or withdrawal. For withdrawals, `payFrom` lists the website's withdraw
 * accounts: staff pick the one the money left from, and its recorded balance goes down.
 */
export function ReviewButtons({
  kind,
  id,
  summary,
  payFrom = [],
}: {
  kind: "deposit" | "withdraw";
  id: number;
  /** what the confirmation shows: who, how much, and the member's account */
  summary: { member: string; amount: number; account: string };
  payFrom?: { id: number; label: string }[];
}) {
  const { t } = useI18n();
  const rv = t.admin.content.review;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [from, setFrom] = useState<number | null>(payFrom[0]?.id ?? null);
  const deposit = kind === "deposit";
  const base: [string, string][] = [
    [k.member, summary.member],
    [k.amount, money(summary.amount)],
    [deposit ? k.payFrom : k.payTo, summary.account],
  ];
  const fromLabel = payFrom.find((a) => a.id === from)?.label;
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5">
      {kind === "withdraw" && payFrom.length > 0 && (
        <select
          aria-label={rv.payFrom}
          value={from ?? ""}
          onChange={(e) => setFrom(Number(e.target.value))}
          className="h-8 max-w-48 rounded-control border border-line bg-surface px-2 text-xs"
        >
          {payFrom.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      )}
      <Button
        size="sm"
        loading={pending}
        onClick={async () => {
          const answer = await ask(
            deposit
              ? { title: k.approveDeposit, details: base, note: k.approveDepositNote, confirmLabel: rv.approve }
              : {
                  title: k.payWithdrawal,
                  tone: "danger",
                  details: fromLabel ? [...base, [rv.payFrom, fromLabel]] : base,
                  note: k.payWithdrawalNote,
                  confirmLabel: rv.paid,
                },
          );
          if (!answer.ok) return;
          run(() => (deposit ? reviewDepositAction(id, true) : reviewWithdrawalAction(id, true, "", payFrom.length ? from : null)));
        }}
      >
        {deposit ? rv.approve : rv.paid}
      </Button>
      <Button
        size="sm"
        variant="dangerGhost"
        disabled={pending}
        onClick={async () => {
          const answer = await ask({
            title: deposit ? k.rejectDeposit : k.rejectWithdrawal,
            tone: "danger",
            details: base,
            note: deposit ? undefined : k.rejectWithdrawalNote,
            input: { label: k.rejectReason, placeholder: rv.rejectPrompt },
            confirmLabel: rv.reject,
          });
          if (!answer.ok) return;
          run(() => (deposit ? reviewDepositAction(id, false, answer.text) : reviewWithdrawalAction(id, false, answer.text)));
        }}
      >
        {rv.reject}
      </Button>
    </span>
  );
}

/* ---------- promotions ---------- */

type Promo = {
  id: number;
  title: string;
  summary: string;
  details: string;
  bonus_percent: number;
  max_bonus: number;
  min_deposit: number;
  turnover_x: number;
  once_per_user: number;
  /** only for members who haven't deposited in this many days; 0 for everyone */
  away_days?: number;
  /** happy hour (minutes of the day, Bangkok), birthday, deposit streak: domain/promo-rules */
  window_from?: number | null;
  window_to?: number | null;
  birthday?: BirthdayScope | null;
  streak_days?: number;
  /** withdrawals capped at the deposit times this (0: none; domain/credit-guard) */
  withdraw_cap_x?: number;
  /** a fixed most withdrawn (stored units; 0: none), only with a member's first deposit (migration 44) */
  withdraw_cap_max?: number;
  first_deposit_only?: number;
  /** the most a deposit may be to take it (stored units; 0: none; the same as the minimum: that deposit only; migration 45) */
  max_deposit?: number;
  active: number;
  i18n?: Translations<"title" | "summary" | "details">;
  /** picture reference (domain/media-ref), shown on the member site's promotions page */
  image?: string | null;
};

export function PromoEditor({ promo }: { promo: Promo | null }) {
  const { t } = useI18n();
  const ct = t.admin.content;
  const pr = ct.promotions;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<Locale>("th");
  const [tr, setTr] = useState<Translations<"title" | "summary" | "details">>(() => structuredClone(promo?.i18n ?? {}));
  const [file, setFile] = useState<File | null>(null);
  const [dropImage, setDropImage] = useState(false);
  const [preview, setPreview] = useState<string | null>(() => imageSrc(promo?.image, 720));
  const [v, setV] = useState(() => ({
    title: promo?.title ?? "",
    summary: promo?.summary ?? "",
    details: promo?.details ?? "",
    bonusPercent: String(promo?.bonus_percent ?? 0),
    maxBonus: String(dollarsOfUnits(promo?.max_bonus ?? 0)),
    minDeposit: String(dollarsOfUnits(promo?.min_deposit ?? 0)),
    maxDeposit: String(dollarsOfUnits(promo?.max_deposit ?? 0)),
    turnoverX: String(promo?.turnover_x ?? 0),
    withdrawCapX: String(promo?.withdraw_cap_x ?? 0),
    withdrawCapMax: String(dollarsOfUnits(promo?.withdraw_cap_max ?? 0)),
    oncePerUser: promo ? promo.once_per_user === 1 : true,
    firstDepositOnly: promo ? promo.first_deposit_only === 1 : false,
    awayDays: String(promo?.away_days ?? 0),
    hoursOn: timeWindow(promo?.window_from, promo?.window_to) !== null,
    hoursFrom: clockText(promo?.window_from ?? 20 * 60),
    hoursTo: clockText(promo?.window_to ?? 22 * 60),
    birthday: (promo?.birthday ?? "") as BirthdayScope | "",
    streakDays: String(promo?.streak_days ?? 0),
    active: promo ? promo.active === 1 : true,
  }));
  const streakDays = Math.max(0, Math.floor(Number(v.streakDays) || 0));
  const value = (k: "title" | "summary" | "details") => (lang === "th" ? v[k] : (tr[lang]?.[k] ?? ""));
  const text = (k: "title" | "summary" | "details") => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    lang === "th" ? setV({ ...v, [k]: e.target.value }) : setTr({ ...tr, [lang]: { ...tr[lang], [k]: e.target.value } });
  const hint = (k: "title" | "summary" | "details") => (lang === "th" ? undefined : v[k]);
  const awayDays = Math.max(0, Math.floor(Number(v.awayDays) || 0));
  // As typed (1.5 shows 1.5): the server keeps it to whole times 0 to 1,000 and says so.
  const capX = Number(v.withdrawCapX) || 0;
  const capMax = toSatang(v.withdrawCapMax) ?? 0;
  const minDep = toSatang(v.minDeposit) ?? 0;
  const maxDep = toSatang(v.maxDeposit) ?? 0;
  const numField = (k: "bonusPercent" | "maxBonus" | "minDeposit" | "maxDeposit" | "turnoverX" | "withdrawCapX" | "withdrawCapMax", label: string) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-ink-3">{label}</span>
      <input
        inputMode="decimal"
        value={v[k]}
        onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/[^\d.]/g, "") })}
        className={`${box} tnum text-right`}
      />
    </label>
  );
  return (
    <>
      <Button size="sm" variant={promo ? "secondary" : "primary"} onClick={() => setOpen(true)}>
        {promo ? pr.edit : pr.add}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={promo ? pr.editTitle : pr.add}
        footer={
          <Button
            size="lg"
            className="w-full"
            loading={pending}
            onClick={async () => {
              const answer = await ask({
                title: t.admin.shell.confirm.savePromotion,
                details: [
                  [pr.name, v.title || "-"],
                  [pr.bonusPercent, `${Number(v.bonusPercent) || 0}%`],
                  [pr.maxBonus, money(toSatang(v.maxBonus) ?? 0)],
                  [pr.minDeposit, money(minDep)],
                  [pr.maxDeposit, maxDep > 0 ? (maxDep === minDep ? fmt(pr.exactTerm, { amount: money(maxDep) }) : money(maxDep)) : pr.noMaxDeposit],
                  [pr.turnover, String(Number(v.turnoverX) || 0)],
                  [pr.withdrawCap, capX > 0 ? fmt(pr.capTerm, { x: capX }) : pr.noCap],
                  [pr.withdrawCapMax, capMax > 0 ? money(capMax) : pr.noCap],
                  [pr.oncePerUser, v.oncePerUser ? t.common.yes : t.common.no],
                  [pr.firstDepositOnly, v.firstDepositOnly ? t.common.yes : t.common.no],
                  [pr.awayDays, awayDays > 0 ? fmt(pr.awayTerm, { n: awayDays }) : pr.everyone],
                  [pr.hours, v.hoursOn ? fmt(pr.hoursTerm, { from: v.hoursFrom, to: v.hoursTo }) : pr.allDay],
                  [pr.birthday, v.birthday ? pr.birthdayTerms[v.birthday] : pr.birthdayNone],
                  [pr.streak, streakDays > 0 ? fmt(pr.streakTerm, { n: streakDays }) : pr.streakNone],
                  [pr.active, v.active ? t.common.on : t.common.off],
                ],
              });
              if (!answer.ok) return;
              run(
                async () => {
                  const saved = await savePromotionAction(promo?.id ?? null, {
                    ...v,
                    bonusPercent: Number(v.bonusPercent),
                    maxBonus: Number(v.maxBonus),
                    minDeposit: Number(v.minDeposit),
                    maxDeposit: Number(v.maxDeposit),
                    turnoverX: Number(v.turnoverX),
                    withdrawCapX: Number(v.withdrawCapX),
                    withdrawCapMax: Number(v.withdrawCapMax),
                    awayDays,
                    hoursFrom: v.hoursOn ? v.hoursFrom : null,
                    hoursTo: v.hoursOn ? v.hoursTo : null,
                    birthday: v.birthday || null,
                    streakDays,
                    i18n: tr,
                  });
                  if (!saved.ok || (!file && !dropImage)) return saved;
                  // The picture goes once the promotion exists (a new one has its id now).
                  let form: FormData | null = null;
                  if (file) {
                    form = new FormData();
                    form.set("image", file);
                  }
                  const pictured = await setPromotionImageAction(saved.data.id, form);
                  return pictured.ok ? saved : pictured;
                },
                () => {
                  setOpen(false);
                  setFile(null);
                  setDropImage(false);
                },
              );
            }}
          >
            {pr.save}
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="rounded-control bg-panel p-3 text-sm">
            <div className="flex gap-3">
              <span className="grid aspect-[2/1] w-40 shrink-0 place-items-center overflow-hidden rounded-control bg-surface text-xs text-ink-3">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="" className="size-full object-cover" />
                ) : (
                  pr.noImage
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{pr.image}</p>
                <p className="text-xs text-ink-3">{pr.imageHint}</p>
              </div>
            </div>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label={pr.image}
              className="mt-2 block w-full text-sm file:mr-3 file:rounded-[8px] file:border-0 file:bg-surface file:px-3 file:py-2 file:font-semibold"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                setDropImage(false);
                setPreview(f ? URL.createObjectURL(f) : imageSrc(promo?.image, 720));
              }}
            />
            {promo?.image && !file && (
              <label className="mt-2 inline-flex items-center gap-2 text-danger">
                <input
                  type="checkbox"
                  checked={dropImage}
                  onChange={(e) => {
                    setDropImage(e.target.checked);
                    setPreview(e.target.checked ? null : imageSrc(promo.image, 720));
                  }}
                  className="size-4"
                />
                {pr.removeImage}
              </label>
            )}
          </div>
          <LangTabs value={lang} onChange={setLang} label={ct.langTabs} />
          {lang !== "th" && <p className="-mt-1 text-xs text-ink-3">{ct.langHint}</p>}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{pr.name}</span>
            <input value={value("title")} onChange={text("title")} placeholder={hint("title")} className={box} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{pr.summary}</span>
            <input value={value("summary")} onChange={text("summary")} placeholder={hint("summary")} className={box} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{pr.details}</span>
            <textarea
              value={value("details")}
              onChange={text("details")}
              placeholder={hint("details")}
              rows={3}
              className="rounded-control border border-line-strong px-3 py-2"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            {numField("bonusPercent", pr.bonusPercent)}
            {numField("maxBonus", pr.maxBonus)}
            {numField("minDeposit", pr.minDeposit)}
            {numField("maxDeposit", pr.maxDeposit)}
            {numField("turnoverX", pr.turnover)}
            {numField("withdrawCapX", pr.withdrawCap)}
            {numField("withdrawCapMax", pr.withdrawCapMax)}
          </div>
          <p className="-mt-1 text-xs text-ink-3">{pr.maxDepositHint}</p>
          <p className="-mt-1 text-xs text-ink-3">{pr.withdrawCapHint}</p>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.oncePerUser}
              onChange={(e) => setV({ ...v, oncePerUser: e.target.checked })}
              className="size-4 accent-[var(--color-brand)]"
            />{" "}
            {pr.oncePerUser}
          </label>
          <label className="inline-flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.firstDepositOnly}
              onChange={(e) => setV({ ...v, firstDepositOnly: e.target.checked })}
              className="mt-0.5 size-4 accent-[var(--color-brand)]"
            />
            <span>
              {pr.firstDepositOnly}
              <span className="block text-xs text-ink-3">{pr.firstHint}</span>
            </span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{pr.awayDays}</span>
            <span className="flex items-center gap-2">
              <input
                inputMode="numeric"
                value={v.awayDays}
                onChange={(e) => setV({ ...v, awayDays: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                aria-describedby="promo-away-hint"
                className={`${box} tnum w-24 text-right`}
              />
              <span className="text-sm text-ink-2">{pr.days}</span>
            </span>
            <span id="promo-away-hint" className="text-xs text-ink-3">
              {pr.awayHint}
            </span>
          </label>
          {/* Happy hour, birthday, deposit streak (domain/promo-rules): a birthday or a streak, not both */}
          <fieldset className="flex flex-col gap-3 rounded-control border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-ink-2">{pr.conditions}</legend>
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.hoursOn} onChange={(e) => setV({ ...v, hoursOn: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
              {pr.hours}
            </label>
            {v.hoursOn && (
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-xs text-ink-3">{pr.hoursFrom}</span>
                  <input type="time" step={300} value={v.hoursFrom} onChange={(e) => setV({ ...v, hoursFrom: e.target.value })} className={`${box} tnum`} />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-xs text-ink-3">{pr.hoursTo}</span>
                  <input type="time" step={300} value={v.hoursTo} onChange={(e) => setV({ ...v, hoursTo: e.target.value })} className={`${box} tnum`} />
                </label>
                <span className="pb-2 text-xs text-ink-3">{pr.hoursHint}</span>
              </div>
            )}
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-ink-3">{pr.birthday}</span>
              <select
                value={v.birthday}
                disabled={streakDays > 0}
                onChange={(e) => setV({ ...v, birthday: e.target.value as BirthdayScope | "" })}
                aria-describedby="promo-birthday-hint"
                className={box}
              >
                <option value="">{pr.birthdayNone}</option>
                {BIRTHDAY_SCOPES.map((b) => (
                  <option key={b} value={b}>
                    {pr.birthdayOptions[b]}
                  </option>
                ))}
              </select>
              <span id="promo-birthday-hint" className="text-xs text-ink-3">
                {pr.birthdayHint}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-ink-3">{pr.streak}</span>
              <span className="flex items-center gap-2">
                <input
                  inputMode="numeric"
                  value={v.streakDays}
                  disabled={!!v.birthday}
                  onChange={(e) => setV({ ...v, streakDays: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                  aria-describedby="promo-streak-hint"
                  className={`${box} tnum w-24 text-right`}
                />
                <span className="text-sm text-ink-2">{pr.days}</span>
              </span>
              <span id="promo-streak-hint" className="text-xs text-ink-3">
                {pr.streakHint}
              </span>
            </label>
          </fieldset>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => setV({ ...v, active: e.target.checked })}
              className="size-4 accent-[var(--color-brand)]"
            />{" "}
            {pr.active}
          </label>
        </div>
      </Sheet>
    </>
  );
}

export function VoucherCreate() {
  const { t } = useI18n();
  const pr = t.admin.content.promotions;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [v, setV] = useState({
    code: "",
    value: "50",
    maxUses: "100",
    days: "30",
    note: "",
    withdrawCapX: "0",
  });
  const voucherCapX = Number(v.withdrawCapX) || 0;
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-surface p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const answer = await ask({
          title: t.admin.shell.confirm.createVoucher,
          details: [
            [pr.voucherCode, v.code || "-"],
            [pr.voucherValue, money(toSatang(v.value) ?? 0)],
            [pr.voucherUses, String(Number(v.maxUses) || 0)],
            [pr.voucherDays, String(Number(v.days) || 0)],
            [pr.withdrawCap, voucherCapX > 0 ? fmt(pr.voucherCapTerm, { x: voucherCapX }) : pr.noCap],
            [pr.voucherNote, v.note.trim() || "-"],
          ],
        });
        if (!answer.ok) return;
        run(
          () =>
            createVoucherAction({
              code: v.code,
              value: Number(v.value),
              maxUses: Number(v.maxUses),
              days: Number(v.days),
              note: v.note,
              withdrawCapX: Number(v.withdrawCapX),
            }),
          () => setV({ ...v, code: "", note: "" }),
        );
      }}
    >
      {(
        [
          ["code", pr.voucherCode, "w-36 uppercase"],
          ["value", pr.voucherValue, "w-28 text-right"],
          ["maxUses", pr.voucherUses, "w-28 text-right"],
          ["days", pr.voucherDays, "w-24 text-right"],
          ["withdrawCapX", pr.withdrawCap, "w-28 text-right"],
          ["note", pr.voucherNote, "w-48"],
        ] as const
      ).map(([k, label, cls]) => (
        <label key={k} className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{label}</span>
          <input
            value={v[k]}
            onChange={(e) =>
              setV({
                ...v,
                [k]: k === "code" ? e.target.value.toUpperCase() : e.target.value,
              })
            }
            className={`${box} tnum ${cls}`}
          />
        </label>
      ))}
      <Button type="submit" size="sm" className="h-10" loading={pending}>
        {pr.createVoucher}
      </Button>
      <p className="w-full text-xs text-ink-3">{pr.voucherCapHint}</p>
    </form>
  );
}

export function VoucherToggle({ id, code, active }: { id: number; code: string; active: boolean }) {
  const { t } = useI18n();
  const pr = t.admin.content.promotions;
  const ask = useConfirm();
  const { pending, run } = useRun();
  return (
    <Button
      size="sm"
      variant={active ? "dangerGhost" : "secondary"}
      loading={pending}
      onClick={async () => {
        const answer = await ask({
          title: t.admin.shell.confirm.toggleVoucher,
          tone: active ? "danger" : "default",
          details: [
            [pr.voucherCode, code],
            [pr.active, `${active ? t.common.on : t.common.off} → ${active ? t.common.off : t.common.on}`],
          ],
          confirmLabel: active ? pr.disable : pr.enable,
        });
        if (answer.ok) run(() => toggleVoucherAction(id, !active));
      }}
    >
      {active ? pr.disable : pr.enable}
    </Button>
  );
}

/* ---------- site settings ---------- */

export function SettingsForm({
  site,
  wallet,
  rewards,
  points,
  production,
  smsReady,
  levelsOn = false,
}: {
  site: SiteSettings;
  wallet: WalletSettings;
  rewards: RewardSettings;
  points: PointRule;
  production: boolean;
  smsReady: boolean;
  /** VIP levels are on: their rates replace the one cashback rate here */
  levelsOn?: boolean;
}) {
  const { t } = useI18n();
  const ct = t.admin.content;
  const st = ct.settings;
  const ask = useConfirm();
  const toast = useToast();
  const { pending, run } = useRun();
  const [s, setS] = useState(site);
  const [w, setW] = useState(wallet);
  const [r, setR] = useState(rewards);
  const [pt, setPt] = useState(points);
  // The live chat as staff paste it (the provider's <script> tag); what is kept of it is the address and data-….
  const [chat, setChat] = useState(liveChatSnippet(site.liveChat));
  const chatOf = (text: string) => {
    const c = cleanLiveChat(text);
    return c === "invalid" ? text : (c?.src ?? "");
  };
  // What the page last saved: the confirmation compares against it, and it moves forward after each save.
  const [saved, setSaved] = useState({ site, wallet, rewards, points });
  const baht = (n: number) => String(dollarsOfUnits(n));
  const satang = (v: string) => unitsOfDollars(Number(v.replace(/[^\d.]/g, "")) || 0);
  const pct = (bp: number) => String(bp / 100);
  const toBp = (v: string) => Math.round((Number(v.replace(/[^\d.]/g, "")) || 0) * 100);
  /** a withdrawal cap's multiple as typed: the server keeps it to whole times 0 to 1,000 */
  const times = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);
  const percent = (bp: number) => `${bp / 100}%`;

  const changes = () => {
    const a = saved;
    return changedRows<string>([
      { label: "Telegram", before: a.site.telegram, after: s.telegram },
      { label: st.liveChat, before: a.site.liveChat?.src ?? "", after: chatOf(chat) },
      { label: st.phone, before: a.site.phone, after: s.phone },
      { label: st.registration, before: onOff(a.site.registrationOpen), after: onOff(s.registrationOpen) },
      { label: st.otp, before: onOff(a.site.otpRequired), after: onOff(s.otpRequired) },
      { label: st.staffTotp, before: onOff(a.site.staffTotpRequired), after: onOff(s.staffTotpRequired) },
      { label: st.demo, before: onOff(a.site.demoMode), after: onOff(s.demoMode) },
      { label: st.depositMin, before: money(a.wallet.depositMin), after: money(w.depositMin) },
      { label: st.depositMax, before: money(a.wallet.depositMax), after: money(w.depositMax) },
      { label: st.depositWindow, before: String(a.wallet.depositWindowMin), after: String(w.depositWindowMin) },
      { label: st.withdrawMin, before: money(a.wallet.withdrawMin), after: money(w.withdrawMin) },
      { label: st.withdrawMax, before: money(a.wallet.withdrawMax), after: money(w.withdrawMax) },
      { label: st.withdrawPerDay, before: String(a.wallet.withdrawPerDay), after: String(w.withdrawPerDay) },
      { label: st.adjustMin, before: money(a.wallet.adjustMin), after: money(w.adjustMin) },
      { label: st.adjustMax, before: money(a.wallet.adjustMax), after: money(w.adjustMax) },
      { label: st.slipRequired, before: onOff(a.wallet.slipRequired), after: onOff(w.slipRequired) },
      { label: st.autoApprove, before: onOff(a.wallet.depositAutoApprove), after: onOff(w.depositAutoApprove) },
      { label: st.cashback, before: percent(a.rewards.cashbackBp), after: percent(r.cashbackBp) },
      { label: st.aff1, before: percent(a.rewards.aff1Bp), after: percent(r.aff1Bp) },
      { label: st.aff2, before: percent(a.rewards.aff2Bp), after: percent(r.aff2Bp) },
      { label: st.cashbackCap, before: String(a.rewards.cashbackCapX), after: String(r.cashbackCapX) },
      { label: st.affiliateCap, before: String(a.rewards.affiliateCapX), after: String(r.affiliateCapX) },
      { label: st.pointsOn, before: onOff(a.points.enabled), after: onOff(pt.enabled) },
      { label: st.pointsEvery, before: money(a.points.every), after: money(pt.every) },
      { label: st.pointsGive, before: String(a.points.points), after: String(pt.points) },
    ]);
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const kept = cleanLiveChat(chat);
        if (kept === "invalid") {
          toast.error(t.errors.admin.settingsLiveChat);
          return;
        }
        const rows = changes();
        if (rows.length === 0) {
          toast.info(t.admin.shell.confirm.noChanges);
          return;
        }
        const answer = await ask({
          title: t.admin.shell.confirm.saveSettings,
          details: rows.map((row): [string, string] => [row.label, `${row.before || "-"} → ${row.after || "-"}`]),
          note: t.admin.shell.confirm.saveSettingsNote,
        });
        if (!answer.ok) return;
        const next = { site: { ...s, liveChat: kept }, wallet: w, rewards: r, points: pt };
        run(
          () => saveSettingsAction({ ...next, liveChat: chat }),
          () => {
            setS(next.site);
            setChat(liveChatSnippet(kept));
            setSaved(next);
          },
        );
      }}
    >
      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="mb-3 font-semibold">{st.general}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{st.telegram}</span>
            <input
              value={s.telegram}
              onChange={(e) => setS({ ...s, telegram: e.target.value })}
              placeholder="@username"
              autoComplete="off"
              spellCheck={false}
              className={box}
            />
            <span className="text-xs text-ink-3">{st.telegramHint}</span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-ink-3">{st.phone}</span>
            <input value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} className={box} />
          </label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="text-xs text-ink-3">{st.liveChat}</span>
            <textarea
              value={chat}
              onChange={(e) => setChat(e.target.value)}
              placeholder='<script src="https://…" data-widget-key="…" defer></script>'
              rows={3}
              spellCheck={false}
              autoComplete="off"
              className={`${box} py-2 font-mono text-xs`}
            />
            <span className="text-xs text-ink-3">{st.liveChatHint}</span>
          </label>
          {/* The home-page announcement lives on the ticker page now (several, with times). */}
          <p className="text-xs text-ink-3 sm:col-span-2">
            {st.announcementMoved}{" "}
            <Link href="/ticker" className="font-medium text-brand underline-offset-2 hover:underline">
              {st.announcementLink}
            </Link>
          </p>
        </div>
        <div className="mt-4 flex flex-col gap-2.5 text-sm">
          <Check checked={s.registrationOpen} onChange={(v) => setS({ ...s, registrationOpen: v })}>
            {st.registration}
          </Check>
          <Check checked={s.otpRequired} onChange={(v) => setS({ ...s, otpRequired: v })}>
            {st.otp} {smsReady ? "" : st.smsMissing}
          </Check>
          <Check checked={s.staffTotpRequired} onChange={(v) => setS({ ...s, staffTotpRequired: v })}>
            {st.staffTotp}
          </Check>
          {!production && (
            <Check checked={s.demoMode} onChange={(v) => setS({ ...s, demoMode: v })}>
              {st.demo}
            </Check>
          )}
          {production && <p className="text-xs text-ink-3">{st.production}</p>}
        </div>
      </section>

      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="mb-3 font-semibold">{st.money}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Num label={st.depositMin} value={baht(w.depositMin)} onChange={(v) => setW({ ...w, depositMin: satang(v) })} />
          <Num label={st.depositMax} value={baht(w.depositMax)} onChange={(v) => setW({ ...w, depositMax: satang(v) })} />
          <Num label={st.depositWindow} value={String(w.depositWindowMin)} onChange={(v) => setW({ ...w, depositWindowMin: Math.round(Number(v) || 0) })} />
          <Num label={st.withdrawMin} value={baht(w.withdrawMin)} onChange={(v) => setW({ ...w, withdrawMin: satang(v) })} />
          <Num label={st.withdrawMax} value={baht(w.withdrawMax)} onChange={(v) => setW({ ...w, withdrawMax: satang(v) })} />
          <Num label={st.withdrawPerDay} value={String(w.withdrawPerDay)} onChange={(v) => setW({ ...w, withdrawPerDay: Math.round(Number(v) || 0) })} />
          {/* Staff type a member's adjustment in credits: the limits, in dollars here, say what they are in credits. */}
          <Num label={st.adjustMin} value={baht(w.adjustMin)} onChange={(v) => setW({ ...w, adjustMin: satang(v) })} hint={fmt(st.inCredits, { n: formatCredits(w.adjustMin) })} />
          <Num label={st.adjustMax} value={baht(w.adjustMax)} onChange={(v) => setW({ ...w, adjustMax: satang(v) })} hint={fmt(st.inCredits, { n: formatCredits(w.adjustMax) })} />
        </div>
        <div className="mt-4 flex flex-col gap-2.5 text-sm">
          <Check checked={w.slipRequired} onChange={(v) => setW({ ...w, slipRequired: v })}>
            {st.slipRequired}
          </Check>
          {!production && (
            <Check checked={w.depositAutoApprove} onChange={(v) => setW({ ...w, depositAutoApprove: v })}>
              {st.autoApprove}
            </Check>
          )}
        </div>
        <p className="mt-4 text-xs text-ink-3">{st.depositRangeNote}</p>
        <p className="mt-1 text-xs text-ink-3">{st.accountsMoved}</p>
      </section>

      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="mb-3 font-semibold">{st.rewards}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Num label={st.cashback} value={pct(r.cashbackBp)} onChange={(v) => setR({ ...r, cashbackBp: toBp(v) })} />
          <Num label={st.aff1} value={pct(r.aff1Bp)} onChange={(v) => setR({ ...r, aff1Bp: toBp(v) })} />
          <Num label={st.aff2} value={pct(r.aff2Bp)} onChange={(v) => setR({ ...r, aff2Bp: toBp(v) })} />
        </div>
        {/* Withdrawal caps (อั้นถอน): what a member claims into the main wallet, times this, while its condition lasts */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Num label={st.cashbackCap} value={String(r.cashbackCapX)} onChange={(v) => setR({ ...r, cashbackCapX: times(v) })} />
          <Num label={st.affiliateCap} value={String(r.affiliateCapX)} onChange={(v) => setR({ ...r, affiliateCapX: times(v) })} />
        </div>
        <p className="mt-2 text-xs text-ink-3">{st.capHint}</p>
        <p className="mt-3 text-xs text-ink-3">{fmt(st.example, { amount: formatBaht(Math.floor((unitsOfDollars(1_000) * r.cashbackBp) / 10_000)) })}</p>
        {levelsOn && <p className="mt-2 rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">{st.cashbackLevels}</p>}
      </section>

      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="mb-3 font-semibold">{st.points}</h2>
        <Check checked={pt.enabled} onChange={(v) => setPt({ ...pt, enabled: v })}>
          {st.pointsOn}
        </Check>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-md">
          <Num label={st.pointsEvery} value={baht(pt.every)} onChange={(v) => setPt({ ...pt, every: satang(v) })} />
          <Num label={st.pointsGive} value={String(pt.points)} onChange={(v) => setPt({ ...pt, points: Math.round(Number(v.replace(/[^\d]/g, "")) || 0) })} />
        </div>
        <p className="mt-3 text-xs text-ink-3">
          {fmt(st.pointsExample, {
            amount: formatBaht(1_000_00, { decimals: "auto" }),
            n: pointsFor(1_000_00, { ...pt, enabled: true }).toLocaleString("en-US"),
          })}
        </p>
      </section>

      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          {st.save}
        </Button>
      </div>
    </form>
  );
}

/**
 * A number field that keeps what was typed ("1." while typing 1.5) and reports every keystroke, so
 * pressing Enter saves, and the confirmation shows, the value on screen rather than the last one blurred.
 */
function Num({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const [text, setText] = useState(value);
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-ink-3">{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
        className={`${box} tnum text-right`}
      />
      {hint && <span className="tnum text-right text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="inline-flex min-h-8 items-start gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--color-brand)]" />
      <span>{children}</span>
    </label>
  );
}
