"use client";

import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { dollarsOfUnits } from "@/lib/credits";
import { saveAmbLowCreditAction } from "@/server/actions/admin";

/** The line under which the team's Telegram hears the AMB agent's credit is running low (dollars; 0: no alert). */
export function AmbCreditLine({ line }: { line: number }) {
  const { t } = useI18n();
  const ga = t.admin.content.games;
  const toast = useToast();
  const id = useId();
  const [value, setValue] = useState(String(dollarsOfUnits(line)));
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAmbLowCreditAction(value);
          if (r.ok) toast.success(r.message ?? ga.ambLowSave);
          else toast.error(r.error);
        });
      }}
    >
      <label htmlFor={id} className="flex flex-col gap-1 text-sm">
        <span className="text-ink-3">{ga.ambLowLabel}</span>
        <input
          id={id}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="decimal"
          className="tnum h-9 w-32 rounded-control border border-line-strong bg-surface px-2 text-right"
        />
      </label>
      <Button type="submit" variant="secondary" size="sm" loading={pending}>
        {ga.ambLowSave}
      </Button>
      <p className="w-full text-xs text-ink-3">{ga.ambLowHint}</p>
    </form>
  );
}
