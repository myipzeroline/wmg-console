"use client";

import { Pencil } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  customFields,
  hasBetLimit,
  MAX_AMOUNT,
  parseBetLimit,
  type BetField,
  type BetLimitInput,
  type BetLimitSetting,
  type FieldRule,
} from "@/domain/bet-limits";
import type { AdminProduct } from "@/domain/game-admin";
import { useI18n } from "@/i18n/client";
import { fmt, formatNumber } from "@/i18n/format";
import { betLimitProblemText } from "@/i18n/labels";
import type { AmbBetLimit } from "@/server/amb";
import { gameBetLimitGroupsAction, setGameBetLimitAction } from "@/server/actions/admin";

type Games = ReturnType<typeof useI18n>["t"]["admin"]["content"]["games"];

/** A setting as one short line: "Group 3", "30–10,000 +1", or the provider's default. */
function summary(setting: BetLimitSetting, ga: Games): string {
  if (setting.group !== null) return fmt(ga.betLimitGroupName, { n: String(setting.group) });
  const c = setting.custom;
  if (!c) return ga.betLimitDefault;
  const { min_bet: min, max_bet: max } = c;
  const both = min !== undefined && max !== undefined;
  const head = both ? `${formatNumber(min)}–${formatNumber(max)}` : max !== undefined ? fmt(ga.betLimitUpTo, { max: formatNumber(max) }) : "";
  const rest = Object.keys(c).length - (both ? 2 : max !== undefined ? 1 : 0);
  return [head, rest > 0 ? fmt(ga.betLimitMore, { n: rest }) : ""].filter(Boolean).join(" ");
}

const rangeText = (min: number | null, max: number | null, ga: Games) =>
  min !== null && max !== null ? fmt(ga.betLimitRange, { min: formatNumber(min), max: formatNumber(max) }) : null;

/** The range is worth showing only where AMB documents one narrower than any amount. */
const rangeHint = (r: FieldRule, ga: Games) => (r.min !== 1 || r.max !== MAX_AMOUNT ? rangeText(r.min, r.max, ga) : null);

/** A provider's bet limit in the provider table: what it is now, opening the form that changes it. */
export function GameBetLimitCell({ product }: { product: AdminProduct }) {
  const ga = useI18n().t.admin.content.games;
  const [open, setOpen] = useState(false);
  if (!product.betLimitKind) {
    return (
      <span className="text-ink-3" title={ga.betLimitNone}>
        -<span className="sr-only">{ga.betLimitNone}</span>
      </span>
    );
  }
  const text = summary(product.betLimit, ga);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${fmt(ga.betLimitEdit, { name: product.name })}: ${text}`}
        onClick={() => setOpen(true)}
        className="group -mx-2 inline-flex min-h-9 max-w-52 items-center gap-1.5 rounded-control px-2 text-left text-sm hover:bg-panel"
      >
        <span className={hasBetLimit(product.betLimit) ? "tnum font-medium" : "text-ink-3"}>{text}</span>
        <Pencil className="size-3.5 shrink-0 text-ink-3 group-hover:text-brand" aria-hidden="true" />
      </button>
      {open && <BetLimitSheet product={product} onClose={() => setOpen(false)} />}
    </>
  );
}

type Groups = { status: "loading" } | { status: "ok"; list: AmbBetLimit[] } | { status: "failed"; error: string };

function BetLimitSheet({ product, onClose }: { product: AdminProduct; onClose: () => void }) {
  const { t } = useI18n();
  const ga = t.admin.content.games;
  const ask = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  const kind = product.betLimitKind ?? "custom";
  const rules = customFields(product.id);
  const [group, setGroup] = useState(product.betLimit.group === null ? "" : String(product.betLimit.group));
  const [amounts, setAmounts] = useState<Partial<Record<BetField, string>>>(() =>
    Object.fromEntries(rules.map((r) => [r.field, product.betLimit.custom?.[r.field] === undefined ? "" : formatNumber(product.betLimit.custom[r.field]!)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [groups, setGroups] = useState<Groups>({ status: "loading" });

  // A live casino's groups come from AMB each time the form opens: they are AMB's to change.
  useEffect(() => {
    if (kind !== "group") return;
    let live = true;
    gameBetLimitGroupsAction(product.id).then(
      (r) => live && setGroups(r.ok ? { status: "ok", list: r.data } : { status: "failed", error: r.error }),
      () => live && setGroups({ status: "failed", error: ga.betLimitNoGroups }),
    );
    return () => {
      live = false;
    };
  }, [kind, product.id, ga.betLimitNoGroups]);

  const list = groups.status === "ok" ? groups.list : [];
  const chosen = group.trim();
  // Without AMB's list (refused, or none for this provider) the number is typed instead.
  const typed = groups.status === "failed" || (groups.status === "ok" && list.length === 0);

  const describe = (value: BetLimitSetting): [string, string][] => {
    if (value.group !== null) {
      const known = list.find((g) => g.limit === value.group);
      const range = known ? rangeText(known.min, known.max, ga) : null;
      return [[ga.betLimitCol, [fmt(ga.betLimitGroupName, { n: String(value.group) }), range].filter(Boolean).join(" · ")]];
    }
    if (!value.custom) return [[ga.betLimitCol, ga.betLimitDefault]];
    return rules.map((r) => [ga.betFields[r.field], value.custom?.[r.field] === undefined ? ga.betLimitUnlimited : formatNumber(value.custom[r.field]!)]);
  };

  const save = async (toDefault: boolean) => {
    const input: BetLimitInput = toDefault ? {} : kind === "group" ? { group } : { fields: amounts };
    // The server checks the same rules; checking here first saves a confirmation that would fail.
    const parsed = parseBetLimit(product.id, kind, input);
    if (!parsed.ok) {
      const message = betLimitProblemText(ga, product.id, parsed);
      setError(message);
      setFieldErrors({ [parsed.error === "group" ? "group" : (parsed.field ?? "")]: message });
      return;
    }
    setError(null);
    setFieldErrors({});
    const limited = hasBetLimit(parsed.value);
    const answer = await ask({
      title: fmt(limited ? ga.betLimitConfirm : ga.betLimitConfirmDefault, { name: product.name }),
      details: [[ga.productCol, product.name], ...describe(parsed.value)],
      note: ga.betLimitNote,
      confirmLabel: limited ? ga.betLimitSave : ga.betLimitUseDefault,
    });
    if (!answer.ok) return;
    start(async () => {
      const r = await setGameBetLimitAction(product.id, input);
      if (!r.ok) {
        setError(r.error);
        setFieldErrors(r.fieldErrors ?? {});
        return;
      }
      toast.success(r.message ?? ga.betLimitSave);
      onClose();
    });
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={fmt(ga.betLimitTitle, { name: product.name })}
      description={kind === "group" ? ga.betLimitGroupIntro : ga.betLimitCustomIntro}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {hasBetLimit(product.betLimit) && (
            <Button variant="ghost" className="mr-auto" disabled={pending} onClick={() => save(true)}>
              {ga.betLimitUseDefault}
            </Button>
          )}
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {t.admin.shell.confirm.cancel}
          </Button>
          <Button loading={pending} onClick={() => save(false)}>
            {ga.betLimitSave}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <FormError message={error} />
        {kind === "group" ? (
          <>
            {groups.status === "loading" && (
              <p className="text-sm text-ink-3" aria-live="polite">
                {ga.betLimitLoading}
              </p>
            )}
            {groups.status === "failed" && <p className="rounded-control border border-warning bg-warning-soft px-3 py-2 text-sm">{groups.error}</p>}
            {groups.status === "ok" && list.length === 0 && <p className="text-sm text-ink-3">{ga.betLimitNoGroups}</p>}
            {list.length > 0 && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 text-sm font-medium text-ink">{ga.betLimitGroups}</legend>
                <GroupChoice value="" chosen={chosen} label={ga.betLimitDefault} onPick={setGroup} />
                {list.map((g) => (
                  <GroupChoice
                    key={g.limit}
                    value={String(g.limit)}
                    chosen={chosen}
                    label={fmt(ga.betLimitGroupName, { n: String(g.limit) })}
                    detail={rangeText(g.min, g.max, ga)}
                    onPick={setGroup}
                  />
                ))}
                {/* A group saved before that AMB no longer lists stays visible, so it is not lost unseen. */}
                {chosen !== "" && !list.some((g) => String(g.limit) === chosen) && (
                  <GroupChoice value={chosen} chosen={chosen} label={fmt(ga.betLimitGroupMissing, { n: String(chosen) })} onPick={setGroup} />
                )}
              </fieldset>
            )}
            {typed && (
              <Field label={ga.betLimitGroupInput} htmlFor="bl-group" hint={ga.betLimitGroupHint} error={fieldErrors.group}>
                <Input
                  id="bl-group"
                  inputMode="numeric"
                  autoComplete="off"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  aria-invalid={fieldErrors.group ? true : undefined}
                  aria-describedby={fieldErrors.group ? "bl-group-error" : "bl-group-hint"}
                />
              </Field>
            )}
            {/* AMB's note for SA Gaming: two of its games always use the provider's own limit. */}
            {product.id === "SAGAME" && <p className="text-xs text-ink-3">{ga.betLimitSaNote}</p>}
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {rules.map((r) => {
              const id = `bl-${r.field}`;
              const hint = r.optional ? ga.betLimitNoCap : rangeHint(r, ga);
              const problem = fieldErrors[r.field];
              return (
                <Field key={r.field} label={ga.betFields[r.field]} htmlFor={id} optional={r.optional} hint={hint} error={problem}>
                  <Input
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    value={amounts[r.field] ?? ""}
                    onChange={(e) => setAmounts((a) => ({ ...a, [r.field]: e.target.value }))}
                    aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? `${id}-error` : hint ? `${id}-hint` : undefined}
                  />
                </Field>
              );
            })}
          </div>
        )}
        <p className="text-xs text-ink-3">{ga.betLimitNote}</p>
      </div>
    </Sheet>
  );
}

function GroupChoice({
  value,
  chosen,
  label,
  detail,
  onPick,
}: {
  value: string;
  chosen: string;
  label: string;
  detail?: string | null;
  onPick: (value: string) => void;
}) {
  const on = value === chosen;
  return (
    <label
      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-control border px-3 py-2 text-sm ${on ? "border-brand bg-brand-soft" : "border-line hover:bg-panel"}`}
    >
      <input type="radio" name="bl-group" value={value} checked={on} onChange={() => onPick(value)} className="size-4 accent-[var(--color-brand)]" />
      <span className="flex-1 font-medium">{label}</span>
      {detail && <span className="tnum text-ink-2">{detail}</span>}
    </label>
  );
}
