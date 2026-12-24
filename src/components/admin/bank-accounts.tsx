"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState, useTransition } from "react";
import { BANKS } from "@/domain/banks";
import type { BankAccountKind } from "@/domain/bank-accounts";
import { clockText, MEMBER_GROUPS, NO_RULES, parseAccountRules, type AccountRules, type DepositRules, type MemberGroup } from "@/domain/deposit-accounts";
import { bahtText, groupRuleText, groupsText, hoursText } from "@/components/admin/bank-rules-text";
import { useConfirm } from "@/components/admin/confirm";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { bankName, bankShort } from "@/i18n/labels";
import { changedRows, money, toSatang } from "@/domain/confirm";
import type { AnyActionResult } from "@/lib/action";
import {
  adjustBankAccountAction,
  archiveBankAccountAction,
  moveBankAccountAction,
  saveBankAccountAction,
  saveDepositRulesAction,
  setDepositCapAction,
} from "@/server/actions/admin";
import { formatBaht } from "@/core/rules/money";

const box = "h-10 rounded-control border border-line-strong bg-surface px-3";

/** Same behaviour as the other back-office forms: a toast with the server's message, then `after`. */
function useRun() {
  const done = useI18n().t.admin.content.done;
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<AnyActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? done);
        after?.();
      } else toast.error(r.error);
    });
  return { pending, run };
}

export interface BankAccountView {
  id: number;
  kind: BankAccountKind;
  bankCode: string;
  accountNo: string;
  accountName: string;
  active: boolean;
  note: string | null;
  /** deposit accounts: who is given it, when, and its daily cap */
  rules?: AccountRules;
  /** recorded balance in satang, shown before → after when adjusting */
  balance?: number;
}

/** A daily cap as the form shows it: "100,000", or empty for none. */
const capInput = (satang: number | null) => (satang === null ? "" : formatBaht(satang, { decimals: "never" }));

/**
 * Add (account null) or edit a website bank account. The balance is not editable here. `rulesReady`: the
 * rule columns exist (migration 32), so a deposit account's groups, hours and daily cap can be set.
 */
export function BankAccountForm({
  account,
  onDone,
  rulesReady = false,
}: {
  account: BankAccountView | null;
  onDone?: () => void;
  rulesReady?: boolean;
}) {
  const { t } = useI18n();
  const b = t.admin.content.banks;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const toast = useToast();
  const { pending, run } = useRun();
  const [v, setV] = useState({
    kind: account?.kind ?? ("deposit" as BankAccountKind),
    bankCode: account?.bankCode ?? BANKS[0].code,
    accountNo: account?.accountNo ?? "",
    accountName: account?.accountName ?? "",
    active: account?.active ?? true,
    note: account?.note ?? "",
  });
  const saved = account?.rules ?? NO_RULES;
  const [groups, setGroups] = useState<MemberGroup[]>(saved.groups ?? [...MEMBER_GROUPS]);
  const [allDay, setAllDay] = useState(saved.hours === null);
  const [from, setFrom] = useState(saved.hours ? clockText(saved.hours.from) : "08:00");
  const [until, setUntil] = useState(saved.hours ? clockText(saved.hours.until) : "22:00");
  const [cap, setCap] = useState(capInput(saved.dailyCap));
  const withRules = rulesReady && v.kind === "deposit";
  const capText = (satang: number | null) => (satang === null ? b.noCap : bahtText(satang));
  return (
    <form
      className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const rulesInput = withRules ? { groups, allDay, from, until, cap } : undefined;
        const input = { ...v, ...(rulesInput ? { rules: rulesInput } : {}) };
        // Rules the form can tell are wrong go straight to the server, which says what is wrong.
        const rules = rulesInput ? parseAccountRules(rulesInput) : null;
        if (rules && !rules.ok) {
          run(() => saveBankAccountAction(account?.id ?? null, input), onDone);
          return;
        }
        const kindText = (x: BankAccountKind) => (x === "deposit" ? b.deposit : b.withdraw);
        const onOff = (x: boolean) => (x ? t.common.on : t.common.off);
        const before = account?.rules ?? NO_RULES;
        const after = rules?.ok ? rules.value : null;
        const rows = changedRows<string>([
          { label: b.kind, before: account ? kindText(account.kind) : "", after: kindText(v.kind) },
          { label: b.bank, before: account ? bankName(account.bankCode, t) : "", after: bankName(v.bankCode, t) },
          { label: b.accountNo, before: account?.accountNo ?? "", after: v.accountNo },
          { label: b.accountName, before: account?.accountName ?? "", after: v.accountName },
          { label: k.inUse, before: account ? onOff(account.active) : "", after: onOff(v.active) },
          { label: b.note, before: account?.note ?? "", after: v.note },
          ...(after
            ? [
                { label: b.showWho, before: account ? groupsText(before.groups, b) : "", after: groupsText(after.groups, b) },
                { label: b.showWhen, before: account ? hoursText(before.hours, b) : "", after: hoursText(after.hours, b) },
                { label: b.cap, before: account ? capText(before.dailyCap) : "", after: capText(after.dailyCap) },
              ]
            : []),
        ]);
        if (rows.length === 0) {
          toast.info(k.noChanges);
          return;
        }
        // A new account lists what will be created; an edit lists only what changes, before → after.
        const answer = await ask({
          title: k.saveBank,
          tone: account && rows.some((r) => r.label === b.accountNo || r.label === b.bank) ? "danger" : "default",
          details: rows.map((r): [string, string] => [r.label, account ? `${r.before || "-"} → ${r.after || "-"}` : r.after || "-"]),
          note: k.saveBankNote,
        });
        if (!answer.ok) return;
        run(() => saveBankAccountAction(account?.id ?? null, input), onDone);
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{b.kind}</span>
        <select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as BankAccountKind })} className={box}>
          <option value="deposit">{b.deposit}</option>
          <option value="withdraw">{b.withdraw}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{b.bank}</span>
        <select value={v.bankCode} onChange={(e) => setV({ ...v, bankCode: e.target.value })} className={box}>
          {BANKS.map((x) => (
            <option key={x.code} value={x.code}>
              {bankName(x.code, t)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{b.accountNo}</span>
        <input
          value={v.accountNo}
          onChange={(e) => setV({ ...v, accountNo: e.target.value.replace(/\D/g, "") })}
          inputMode="numeric"
          className={`${box} tnum`}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{b.accountName}</span>
        <input value={v.accountName} onChange={(e) => setV({ ...v, accountName: e.target.value })} className={box} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="text-xs text-ink-3">{b.note}</span>
        <input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} className={box} />
      </label>
      {v.kind === "deposit" &&
        (withRules ? (
          <fieldset className="flex flex-col gap-4 rounded-control border border-line p-3 sm:col-span-2">
            <legend className="px-1 text-sm font-semibold">{b.showTitle}</legend>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-ink-3">
                {b.showWho} · {b.showWhoHint}
              </span>
              <div className="flex flex-wrap gap-2">
                {MEMBER_GROUPS.map((g) => {
                  const on = groups.includes(g);
                  return (
                    <label
                      key={g}
                      className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-control border px-3 text-sm ${on ? "border-brand bg-brand-soft" : "border-line-strong"}`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          setGroups(e.target.checked ? MEMBER_GROUPS.filter((x) => x === g || groups.includes(x)) : groups.filter((x) => x !== g))
                        }
                        className="size-4 accent-[var(--color-brand)]"
                      />
                      {b.groupNames[g]}
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-ink-3">{b.showWhen}</span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <label className="inline-flex min-h-10 items-center gap-2">
                  <input type="radio" name="bank-hours" checked={allDay} onChange={() => setAllDay(true)} className="size-4 accent-[var(--color-brand)]" />
                  {b.showAllDay}
                </label>
                <label className="inline-flex min-h-10 items-center gap-2">
                  <input type="radio" name="bank-hours" checked={!allDay} onChange={() => setAllDay(false)} className="size-4 accent-[var(--color-brand)]" />
                  {b.showSomeHours}
                </label>
                {!allDay && (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={b.showFrom} className={`${box} tnum`} />
                    <span className="text-ink-3">{b.showUntil}</span>
                    <input type="time" value={until} onChange={(e) => setUntil(e.target.value)} aria-label={b.showUntil} className={`${box} tnum`} />
                  </span>
                )}
              </div>
              {!allDay && <span className="text-xs text-ink-3">{b.showOvernight}</span>}
            </div>
            <label className="flex max-w-xs flex-col gap-1 text-sm">
              <span className="text-xs text-ink-3">{b.cap}</span>
              <input
                value={cap}
                onChange={(e) => setCap(e.target.value.replace(/[^\d,]/g, ""))}
                placeholder={b.capPlaceholder}
                inputMode="numeric"
                className={`${box} tnum text-right`}
              />
              <span className="text-xs text-ink-3">{b.capHint}</span>
            </label>
          </fieldset>
        ) : (
          <p className="text-xs text-ink-3 sm:col-span-2">{b.rulesNotReady}</p>
        ))}
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
        {b.active}
      </label>
      <Button type="submit" size="sm" loading={pending} className="self-start">
        {b.save}
      </Button>
    </form>
  );
}

export function AddBankAccount({ rulesReady }: { rulesReady?: boolean }) {
  const b = useI18n().t.admin.content.banks;
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="rounded-card border border-line bg-surface p-5">
      <p className="mb-3 text-sm font-semibold">{b.add}</p>
      <BankAccountForm account={null} onDone={() => setOpen(false)} rulesReady={rulesReady} />
    </div>
  ) : (
    <Button size="sm" onClick={() => setOpen(true)} className="self-start">
      {b.add}
    </Button>
  );
}

/** Edit, adjust, and delete buttons under one account, each shown only with its permission. */
export function BankAccountTools({
  account,
  canManage,
  canAdjust,
  rulesReady,
}: {
  account: BankAccountView;
  canManage: boolean;
  canAdjust: boolean;
  rulesReady?: boolean;
}) {
  const { t } = useI18n();
  const b = t.admin.content.banks;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const label = `${bankShort(account.bankCode, t)} ${account.accountNo} · ${account.accountName}`;
  const [mode, setMode] = useState<"none" | "edit" | "adjust">("none");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {canAdjust && (
          <Button size="sm" variant="secondary" onClick={() => setMode(mode === "adjust" ? "none" : "adjust")}>
            {b.adjust}
          </Button>
        )}
        {canManage && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setMode(mode === "edit" ? "none" : "edit")}>
              {b.edit}
            </Button>
            <Button
              size="sm"
              variant="dangerGhost"
              loading={pending}
              onClick={async () => {
                const answer = await ask({
                  title: k.archiveBank,
                  tone: "danger",
                  details: [[k.account, label], ...(account.balance !== undefined ? ([[b.balance, money(account.balance)]] as [string, string][]) : [])],
                  note: k.archiveBankNote,
                  confirmLabel: b.archive,
                });
                if (answer.ok) run(() => archiveBankAccountAction(account.id));
              }}
            >
              {b.archive}
            </Button>
          </>
        )}
      </div>
      {mode === "edit" && <BankAccountForm account={account} onDone={() => setMode("none")} rulesReady={rulesReady} />}
      {mode === "adjust" && (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const satang = toSatang(amount);
            // Invalid input goes straight to the server, which explains what is wrong.
            if (satang !== null && satang !== 0) {
              const answer = await ask({
                title: k.adjustBank,
                tone: satang < 0 ? "danger" : "default",
                details: [
                  [k.account, label],
                  [k.amount, money(satang, true)],
                  ...(account.balance !== undefined
                    ? ([[k.balance, `${money(account.balance)} → ${money(account.balance + satang)}`]] as [string, string][])
                    : []),
                  [k.reason, reason.trim() || "-"],
                ],
                note: k.adjustBankNote,
              });
              if (!answer.ok) return;
            }
            run(
              () => adjustBankAccountAction(account.id, Number(amount), reason),
              () => {
                setAmount("");
                setReason("");
                setMode("none");
              },
            );
          }}
        >
          <div className="flex flex-wrap gap-2">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.-]/g, ""))}
              placeholder={b.adjustAmount}
              aria-label={b.adjustAmount}
              inputMode="decimal"
              className={`${box} tnum w-40 text-right`}
            />
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={b.adjustReason}
              aria-label={b.adjustReason}
              className={`${box} min-w-0 flex-1`}
            />
          </div>
          <Button type="submit" size="sm" loading={pending} className="self-start">
            {b.saveAdjust}
          </Button>
        </form>
      )}
    </div>
  );
}

/** An account's place in its list, with arrows to move it: deposit accounts are tried in this order. */
export function BankOrderButtons({ id, index, count, label, canManage }: { id: number; index: number; count: number; label: string; canManage: boolean }) {
  const b = useI18n().t.admin.content.banks;
  const { pending, run } = useRun();
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-ink-3">
      <span className="tnum mr-1 font-semibold text-ink-2">{fmt(b.order, { n: index + 1 })}</span>
      {canManage && count > 1 && (
        <>
          <Button
            size="iconSm"
            variant="ghost"
            disabled={pending || index === 0}
            onClick={() => run(() => moveBankAccountAction(id, -1))}
            aria-label={`${b.moveUp}: ${label}`}
          >
            <ChevronUp className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="iconSm"
            variant="ghost"
            disabled={pending || index === count - 1}
            onClick={() => run(() => moveBankAccountAction(id, 1))}
            aria-label={`${b.moveDown}: ${label}`}
          >
            <ChevronDown className="size-4" aria-hidden="true" />
          </Button>
        </>
      )}
    </span>
  );
}

/** The account each member group is given now; null: that group cannot deposit by bank transfer now. */
export type GroupRoute = { group: MemberGroup; account: string | null };
type Levels = { on: boolean; tiers: string[] };

/**
 * Who is given which deposit account now, group by group, with the switch that stops accounts at their
 * daily cap and the group settings. Staff see at a glance a group left without an account.
 */
export function DepositRouting({ routes, rules, levels, canManage }: { routes: GroupRoute[]; rules: DepositRules; levels: Levels; canManage: boolean }) {
  const { t } = useI18n();
  const b = t.admin.content.banks;
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="deposit-routing" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h3 id="deposit-routing" className="text-sm font-semibold">
            {b.routingTitle}
          </h3>
          <p className="mt-0.5 text-xs text-ink-3">{b.routingHint}</p>
        </div>
        {canManage && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {b.editGroups}
          </Button>
        )}
      </div>
      <ul className="divide-y divide-line rounded-control border border-line">
        {routes.map((r) => (
          <li key={r.group} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
            <span className="min-w-0">
              <span className="font-medium">{b.groupNames[r.group]}</span>
              <span className="ml-2 text-xs text-ink-3">{groupRuleText(r.group, rules, levels, b)}</span>
            </span>
            {r.account ? <span className="tnum text-sm text-ink-2">{r.account}</span> : <span className="text-sm font-medium text-danger">{b.noAccount}</span>}
          </li>
        ))}
      </ul>
      <CapSwitch on={rules.capOn} canManage={canManage} />
      {open && <GroupsSheet rules={rules} levels={levels} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** On: an account stops being given once its deposits today reach its daily cap, and the next one takes over. */
function CapSwitch({ on, canManage }: { on: boolean; canManage: boolean }) {
  const { t } = useI18n();
  const b = t.admin.content.banks;
  const ask = useConfirm();
  const { pending, run } = useRun();
  return (
    <div className="flex items-center justify-between gap-3 rounded-control border border-line px-3 py-2">
      <span className="text-sm">
        <span className="font-medium">{b.capSwitch}</span>
        <span className={`ml-2 ${on ? "text-success" : "text-ink-3"}`}>{on ? t.common.on : t.common.off}</span>
        <span className="block text-xs text-ink-3">{b.capSwitchHint}</span>
      </span>
      {canManage && (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={b.capSwitch}
          aria-busy={pending || undefined}
          disabled={pending}
          onClick={async () => {
            const answer = await ask(
              on
                ? { title: b.capOffConfirm, tone: "danger", note: b.capOffNote, confirmLabel: b.turnOff }
                : { title: b.capOnConfirm, note: b.capOnNote, confirmLabel: b.turnOn },
            );
            if (answer.ok) run(() => setDepositCapAction(!on));
          }}
          className={`inline-flex h-8 w-14 shrink-0 items-center rounded-full px-1 transition-colors disabled:opacity-50 ${on ? "justify-end bg-success" : "justify-start bg-ink-3"}`}
        >
          <span className="size-6 rounded-full bg-white shadow-card" />
        </button>
      )}
    </div>
  );
}

/** The numbers that put members in groups, checked top to bottom as the member site does. */
function GroupsSheet({ rules, levels, onClose }: { rules: DepositRules; levels: Levels; onClose: () => void }) {
  const { t } = useI18n();
  const b = t.admin.content.banks;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [v, setV] = useState({
    newDays: String(rules.newDays),
    vipLevel: Math.min(rules.vipLevel, Math.max(0, levels.tiers.length - 1)),
    regularCount: String(rules.regularCount),
    regularDays: String(rules.regularDays),
  });
  const num = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);
  const field = (label: string, key: "newDays" | "regularCount" | "regularDays", hint?: string) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-ink-3">{label}</span>
      <input
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: e.target.value.replace(/\D/g, "") })}
        inputMode="numeric"
        aria-describedby={hint ? `dr-${key}-hint` : undefined}
        className={`${box} tnum w-32 text-right`}
      />
      {hint && (
        <span id={`dr-${key}-hint`} className="text-xs text-ink-3">
          {hint}
        </span>
      )}
    </label>
  );
  const save = async () => {
    const next = { capOn: rules.capOn, newDays: num(v.newDays), vipLevel: v.vipLevel, regularCount: num(v.regularCount), regularDays: num(v.regularDays) };
    const draft: DepositRules = { ...rules, ...next };
    const valid = [next.newDays, next.regularCount, next.regularDays].every(Number.isInteger);
    // Numbers the form can tell are wrong go straight to the server, which says what is wrong.
    if (valid) {
      const answer = await ask({
        title: b.saveGroupsConfirm,
        details: (["new", "vip", "regular"] as const).map((g): [string, string] => [b.groupNames[g], groupRuleText(g, draft, levels, b)]),
        note: b.saveGroupsNote,
        confirmLabel: b.saveGroups,
      });
      if (!answer.ok) return;
    }
    run(() => saveDepositRulesAction(next), onClose);
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={b.groupsTitle}
      description={b.groupsHint}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {t.admin.shell.confirm.cancel}
          </Button>
          <Button loading={pending} onClick={save}>
            {b.saveGroups}
          </Button>
        </div>
      }
    >
      <ol className="flex flex-col gap-4">
        <li className="flex flex-col gap-2 rounded-control border border-line p-3">
          <p className="text-sm font-semibold">1. {b.groupNames.new}</p>
          {field(b.newDays, "newDays", b.newDaysHint)}
        </li>
        <li className="flex flex-col gap-2 rounded-control border border-line p-3">
          <p className="text-sm font-semibold">2. {b.groupNames.vip}</p>
          {levels.on && levels.tiers.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-ink-3">{b.vipLevel}</span>
              <select value={v.vipLevel} onChange={(e) => setV({ ...v, vipLevel: Number(e.target.value) })} className={`${box} w-48`}>
                {levels.tiers.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-sm text-ink-2">{b.vipLevelsOff}</p>
          )}
        </li>
        <li className="flex flex-col gap-2 rounded-control border border-line p-3">
          <p className="text-sm font-semibold">3. {b.groupNames.regular}</p>
          <div className="flex flex-wrap gap-4">
            {field(b.regularCount, "regularCount")}
            {field(b.regularDays, "regularDays")}
          </div>
        </li>
        <li className="flex flex-col gap-1 rounded-control border border-line p-3">
          <p className="text-sm font-semibold">4. {b.groupNames.general}</p>
          <p className="text-sm text-ink-2">{b.groupRuleGeneral}</p>
        </li>
      </ol>
    </Sheet>
  );
}
