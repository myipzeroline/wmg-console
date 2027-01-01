import { Badge } from "@/components/ui/primitives";
import type { MemberEdit } from "@/domain/member-edits";
import type { Locale } from "@/i18n/config";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatDateTime } from "@/i18n/format";
import { bankName } from "@/i18n/labels";

/**
 * A member's edit history (member page, History › Edits): each staff change, newest first, with who made it,
 * the fields from what to what (phone and account as this viewer may see them), and the reason given.
 */
export function MemberEditList({ edits, lang, t: d }: { edits: MemberEdit[]; lang: Locale; t: Dict }) {
  const mb = d.admin.people.member;
  const mm = d.admin.people.members;
  return (
    <div className="divide-y divide-line">
      {edits.length === 0 && <p className="py-6 text-center text-sm text-ink-3">{mb.noEdits}</p>}
      {edits.map((e, i) => (
        <div key={i} className="py-2.5 text-sm">
          <p className="flex flex-wrap items-center gap-x-2">
            <span className="font-medium">{mb.editKinds[e.kind]}</span>
            {e.status && (
              <Badge tone={e.status === "active" ? "success" : "danger"}>
                {e.status === "active" ? mm.active : e.status === "closed" ? mm.closed : mm.suspended}
              </Badge>
            )}
          </p>
          <p className="text-xs text-ink-3">
            {formatDateTime(e.at, lang)} · {e.by ?? "-"}
          </p>
          {e.fields.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1">
              {e.fields.map((f) => (
                <li key={f.field} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 text-[0.875rem]">
                  <span className="text-ink-3">{mb.editFields[f.field]}</span>
                  <span className="tnum min-w-0 break-words">
                    <span className="text-ink-3 line-through">{(f.field === "bank_code" ? bankName(f.before, d) : f.before) || "-"}</span>
                    {" → "}
                    <span className="font-medium">{(f.field === "bank_code" ? bankName(f.after, d) : f.after) || "-"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {e.reason && <p className="mt-1 text-xs text-ink-2">{fmt(mb.editReason, { reason: e.reason })}</p>}
        </div>
      ))}
    </div>
  );
}
