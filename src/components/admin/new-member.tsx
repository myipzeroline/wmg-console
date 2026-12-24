"use client";

import { Check, Eye, EyeOff, RefreshCw, UserPlus } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { ReferrerChip, ReferrerSearch } from "@/components/admin/referrer-search";
import { CopyButton } from "@/components/ui/action-button";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { BANKS } from "@/domain/banks";
import { NOTE_MAX, PASSWORD_MAX, passwordFrom, welcomeMessage, WELCOME_LANGS, type WelcomeLang } from "@/domain/member-create";
import { useI18n } from "@/i18n/client";
import { bankName } from "@/i18n/labels";
import { cambodianMobile } from "@/lib/phone";
import { createMemberAction } from "@/server/actions/members";
import type { ReferrerOption } from "@/server/data/member-search";

type Draft = {
  phone: string;
  password: string;
  ownPassword: boolean;
  name: string;
  bankCode: string;
  bankAccount: string;
  bankName: string;
  sourceId: string;
  note: string;
};

const newPassword = () => passwordFrom(crypto.getRandomValues(new Uint8Array(8)));
const blank = (): Draft => ({ phone: "", password: newPassword(), ownPassword: true, name: "", bankCode: "", bankAccount: "", bankName: "", sourceId: "", note: "" });

type Made = { userId: number; phone: string; password: string; refCode: string; ownPassword: boolean };

/**
 * "Add member" on the member list: staff sign up a customer who can't do it on the site, with the referrer the
 * customer names (found by phone, name or invite code) and where they heard of the site; then the details to send
 * the customer, ready to copy in the customer's language.
 */
export function NewMember({ sources, site, brand }: { sources: { id: number; name: string }[]; site: string | null; brand: string }) {
  const { t } = useI18n();
  const a = t.admin.people.members.add;
  const toast = useToast();
  const ask = useConfirm();
  const ids = { phone: useId(), password: useId(), name: useId(), bank: useId(), account: useId(), accountName: useId(), source: useId(), note: useId() };
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(blank);
  const [referrer, setReferrer] = useState<ReferrerOption | null>(null);
  const [show, setShow] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [lang, setLang] = useState<WelcomeLang>("km");
  const [pending, start] = useTransition();

  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const reset = () => {
    setDraft(blank());
    setReferrer(null);
    setErrors({});
    setFormError(null);
    setMade(null);
    setShow(true);
  };
  const close = () => {
    setOpen(false);
    reset();
  };

  const submit = async () => {
    const phone = cambodianMobile(draft.phone);
    const source = sources.find((s) => String(s.id) === draft.sourceId);
    const answer = await ask({
      title: a.confirmTitle,
      details: [
        [a.phone, phone ?? draft.phone],
        ...(draft.name.trim() ? ([[a.name, draft.name.trim()]] as [string, string][]) : []),
        ...(draft.bankCode ? ([[a.bank, `${bankName(draft.bankCode, t)} ${draft.bankAccount} ${draft.bankName}`]] as [string, string][]) : []),
        [a.referrer, referrer ? `${referrer.name || "-"} (${referrer.phone ?? referrer.refCode})` : a.noReferrer],
        [a.source, source?.name ?? a.noSource],
        [a.passwordRule, draft.ownPassword ? a.ownPassword : a.keepPassword],
      ],
      confirmLabel: a.submit,
    });
    if (!answer.ok) return;
    start(async () => {
      const r = await createMemberAction({
        phone: draft.phone,
        password: draft.password,
        ownPassword: draft.ownPassword,
        name: draft.name,
        bankCode: draft.bankCode,
        bankAccount: draft.bankAccount,
        bankName: draft.bankName,
        referrerId: referrer?.id ?? null,
        sourceId: draft.sourceId ? Number(draft.sourceId) : null,
        note: draft.note,
      });
      if (r.ok) {
        toast.success(r.message ?? a.doneTitle);
        setErrors({});
        setFormError(null);
        setMade({ ...r.data, password: draft.password, ownPassword: draft.ownPassword });
      } else {
        setErrors(r.fieldErrors ?? {});
        setFormError(r.error);
      }
    });
  };

  const message = made ? welcomeMessage(lang, { brand, site, phone: made.phone, password: made.password, ownPassword: made.ownPassword }) : "";

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus className="size-4" aria-hidden="true" />
        {a.button}
      </Button>
      <Sheet
        open={open}
        onClose={close}
        size="lg"
        title={made ? a.doneTitle : a.title}
        description={made ? a.doneText : a.description}
        footer={
          made ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={reset}>
                {a.another}
              </Button>
              <ButtonLink href={`/members/${made.userId}`} onClick={close}>
                {a.openMember}
              </ButtonLink>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={close}>
                {t.admin.shell.confirm.cancel}
              </Button>
              <Button onClick={submit} loading={pending}>
                {a.submit}
              </Button>
            </div>
          )
        }
      >
        {made ? (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-control border border-line bg-panel p-4 text-sm">
              <dt className="text-ink-3">{a.site}</dt>
              <dd className="break-all">{site ?? "-"}</dd>
              <dt className="text-ink-3">{a.phone}</dt>
              <dd className="tnum font-semibold">{made.phone}</dd>
              <dt className="text-ink-3">{a.password}</dt>
              <dd className="font-mono font-semibold">{made.password}</dd>
              <dt className="text-ink-3">{a.refCode}</dt>
              <dd className="font-mono">{made.refCode}</dd>
            </dl>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{a.message}</p>
                <div role="radiogroup" aria-label={a.messageLang} className="flex gap-1 rounded-control bg-panel p-1">
                  {WELCOME_LANGS.map((l) => (
                    <button
                      key={l}
                      type="button"
                      role="radio"
                      aria-checked={lang === l}
                      onClick={() => setLang(l)}
                      className={lang === l ? "rounded-[8px] bg-surface px-2.5 py-1 text-xs font-semibold shadow-card" : "px-2.5 py-1 text-xs text-ink-2"}
                    >
                      {a.langs[l]}
                    </button>
                  ))}
                </div>
              </div>
              <pre className="rounded-control border border-line bg-surface p-3 text-sm leading-relaxed whitespace-pre-wrap">{message}</pre>
              <CopyButton text={message} label={a.copyMessage} />
            </div>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <FormError message={formError && Object.keys(errors).length === 0 ? formError : null} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={a.phone} htmlFor={ids.phone} hint={a.phoneHint} error={errors.phone}>
                <Input
                  id={ids.phone}
                  value={draft.phone}
                  onChange={(e) => set({ phone: e.target.value })}
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="012345678"
                  aria-invalid={errors.phone ? true : undefined}
                />
              </Field>
              <Field label={a.password} htmlFor={ids.password} hint={a.passwordHint} error={errors.password}>
                <div className="flex gap-2">
                  <Input
                    id={ids.password}
                    value={draft.password}
                    onChange={(e) => set({ password: e.target.value })}
                    type={show ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={PASSWORD_MAX}
                    spellCheck={false}
                    className="font-mono"
                    aria-invalid={errors.password ? true : undefined}
                  />
                  <Button variant="secondary" onClick={() => setShow((v) => !v)} aria-label={show ? a.hide : a.show}>
                    {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </Button>
                  <Button variant="secondary" onClick={() => set({ password: newPassword() })} aria-label={a.generate}>
                    <RefreshCw className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </Field>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={draft.ownPassword} onChange={(e) => set({ ownPassword: e.target.checked })} className="mt-0.5 size-4 accent-brand" />
              <span>
                {a.ownPassword}
                <span className="block text-xs text-ink-3">{a.ownPasswordHint}</span>
              </span>
            </label>
            <Field label={a.name} htmlFor={ids.name} optional error={errors.name}>
              <Input id={ids.name} value={draft.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" maxLength={80} />
            </Field>

            <fieldset className="flex flex-col gap-3 rounded-control border border-line p-3">
              <legend className="px-1 text-sm font-medium">
                {a.bankTitle} <span className="font-normal text-ink-3">({t.common.optional})</span>
              </legend>
              <p className="text-xs text-ink-3">{a.bankHint}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={a.bank} htmlFor={ids.bank} error={errors.bankCode}>
                  <Select id={ids.bank} value={draft.bankCode} onChange={(e) => set({ bankCode: e.target.value })}>
                    <option value="">{a.noBank}</option>
                    {BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {bankName(b.code, t)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={a.account} htmlFor={ids.account} error={errors.bankAccount}>
                  <Input id={ids.account} value={draft.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} inputMode="numeric" autoComplete="off" />
                </Field>
                <Field label={a.accountName} htmlFor={ids.accountName} error={errors.bankName}>
                  <Input id={ids.accountName} value={draft.bankName} onChange={(e) => set({ bankName: e.target.value })} autoComplete="off" maxLength={100} />
                </Field>
              </div>
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                {a.referrer} <span className="font-normal text-ink-3">({t.common.optional})</span>
              </p>
              {referrer ? <ReferrerChip referrer={referrer} onClear={() => setReferrer(null)} /> : <ReferrerSearch onPick={setReferrer} />}
              {errors.referrer && <p className="text-sm text-danger">{errors.referrer}</p>}
              {referrer && (
                <p className="flex items-center gap-1.5 text-xs text-ink-3">
                  <Check className="size-3.5 text-success" aria-hidden="true" />
                  {a.referrerNote}
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={a.source} htmlFor={ids.source} optional error={errors.source}>
                <Select id={ids.source} value={draft.sourceId} onChange={(e) => set({ sourceId: e.target.value })}>
                  <option value="">{a.noSource}</option>
                  {sources.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={a.note} htmlFor={ids.note} optional error={errors.note}>
                <Textarea id={ids.note} value={draft.note} onChange={(e) => set({ note: e.target.value })} maxLength={NOTE_MAX} className="min-h-11" rows={2} />
              </Field>
            </div>
            <button type="submit" hidden />
          </form>
        )}
      </Sheet>
    </>
  );
}
