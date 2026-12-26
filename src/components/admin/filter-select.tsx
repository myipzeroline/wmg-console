"use client";

import type { FilterChoice } from "@/domain/report-filters";

/** One filter of a report as a select in its filter form: a choice applies at once (before script loads, with the search button). */
export function FilterSelect({ name, label, all, value, choices }: { name: string; label: string; all: string; value?: string; choices: FilterChoice[] }) {
  return (
    <label className="flex min-w-0 items-center">
      <span className="sr-only">{label}</span>
      <select
        name={name}
        defaultValue={value ?? ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-10 max-w-60 min-w-0 rounded-control border border-line-strong bg-surface px-2.5 text-sm text-ink"
      >
        <option value="">{all}</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
