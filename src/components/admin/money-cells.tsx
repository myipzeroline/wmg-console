import Link from "next/link";
import { Eye, Landmark, User } from "lucide-react";
import type { ReactNode } from "react";
import { BankLogo } from "@/components/admin/bank-logo";
import { CopyRef } from "@/components/admin/copy-ref";
import { Td } from "@/components/admin/ui";
import { Badge } from "@/components/ui/primitives";
import { bankByCode } from "@/domain/banks";
import { shortId } from "@/domain/reference";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatStamp } from "@/i18n/format";

/*
 * The cells the deposits and withdrawals lists share, laid out as payment consoles lay out a transaction:
 * the row's number and a button that opens the request, its number shortened, its state with how long it
 * took, logos beside names, the amounts with small labels, and when it was made and went through.
 */

type Words = Dict["admin"]["ops"]["money"];

/** "38 วินาที", "1 นาที 25 วินาที", "2 ชม. 5 นาที", "3 วัน" */
export function durationText(ms: number, m: Words): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return fmt(m.seconds, { n: s });
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return s % 60 ? fmt(m.minSec, { m: minutes, s: s % 60 }) : fmt(m.minutes, { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return fmt(m.hours, { h: hours, m: minutes % 60 });
  return fmt(m.days, { n: Math.floor(hours / 24) });
}

/** The row's place in the whole list, across pages. */
export function NoCell({ no }: { no: number }) {
  return (
    <Td align="right" className="tnum w-12 text-ink-3">
      {no}
    </Td>
  );
}

/** Opens the request's full record (the lookup: everything written for it). Empty for a row that is no request. */
export function ViewCell({ refText, m }: { refText: string | null; m: Words }) {
  return (
    <Td align="center" className="w-14">
      {refText && (
        <Link
          href={`/lookup?q=${encodeURIComponent(refText)}`}
          aria-label={fmt(m.view, { ref: refText })}
          title={fmt(m.view, { ref: refText })}
          className="inline-grid size-9 place-items-center rounded-control border border-line bg-surface text-ink-2 shadow-card transition-colors hover:border-line-strong hover:text-brand"
        >
          <Eye className="size-4" aria-hidden />
        </Link>
      )}
    </Td>
  );
}

/** The request's number, shortened, with a button that copies it whole; under it, the reference that goes with it. */
export function RefCell({ refText, m, children }: { refText: string; m: Words; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="flex items-center gap-0.5">
        <span className="font-mono text-[0.8125rem] font-semibold whitespace-nowrap text-ink" title={refText}>
          {shortId(refText)}
        </span>
        <CopyRef text={refText} label={fmt(m.copy, { ref: refText })} />
      </span>
      {children}
    </div>
  );
}

/** A labelled reference under a request number: "TXN 01a2…276c", "อ้างอิง 6510-22", a slip. */
export function KeyLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-ink-2">
      <span className="rounded-[6px] border border-line bg-surface px-1.5 text-[0.75rem] leading-[1.125rem] font-medium text-ink-3">{label}</span>
      {children}
    </span>
  );
}

/** A long reference in a key line, shortened, copied whole. */
export function KeyRef({ text, m }: { text: string; m: Words }) {
  return (
    <span className="flex items-center">
      <span className="font-mono" title={text}>
        {shortId(text)}
      </span>
      <CopyRef text={text} label={fmt(m.copy, { ref: text })} className="-my-1.5" />
    </span>
  );
}

/** The state, centred, with what to know about it under it (how long it took, why it was refused). */
export function StatusCell({ badge, children }: { badge: ReactNode; children?: ReactNode }) {
  return (
    <Td align="center">
      <span className="flex flex-col items-center gap-1">
        {badge}
        {children}
      </span>
    </Td>
  );
}

/** A logo in its tile, beside a name and a line under it: the channel the money went through. */
export function LogoName({ logo, name, sub }: { logo: ReactNode; name: ReactNode; sub?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-surface">{logo}</span>
      <span className="min-w-0">
        <span className="block font-medium whitespace-nowrap text-ink">{name}</span>
        {sub && <span className="block text-xs whitespace-nowrap text-ink-3">{sub}</span>}
      </span>
    </span>
  );
}

/** A bank's logo filling its tile, or a plain bank mark when the bank is not one we know. */
export function BankTile({ code }: { code: string | null | undefined }) {
  return code && bankByCode(code) ? (
    <BankLogo code={code} size={36} className="size-full object-cover" />
  ) : (
    <Landmark className="size-4 text-ink-3" aria-hidden />
  );
}

/** A gateway's logo in its tile. */
export function LogoImg({ src }: { src: string | null }) {
  return src ? (
    // A small logo at its own size (uploaded or bundled): nothing for the image optimiser to do.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={36} height={36} loading="lazy" decoding="async" className="size-full object-contain p-1" />
  ) : (
    <Landmark className="size-4 text-ink-3" aria-hidden />
  );
}

/**
 * A bank account as payment consoles show one: the bank's logo, whose account it is with the bank's code
 * beside the name, and the number under it (copied whole when the viewer may see it whole).
 */
export function AccountCell({
  bankCode,
  bankText,
  holder,
  account,
  copy,
  m,
}: {
  bankCode: string | null;
  /** the bank as a message named it, when there is no code */
  bankText?: string | null;
  holder: string | null;
  account: string | null;
  /** the number is shown whole: offer to copy it */
  copy?: boolean;
  m: Words;
}) {
  const bank = bankCode ? bankCode.toUpperCase() : bankText || null;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-surface">
        <BankTile code={bankCode} />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="font-medium text-ink">{holder || "-"}</span>
          {bank && <span className="rounded-[6px] bg-panel px-1.5 text-[0.75rem] leading-[1.125rem] font-semibold tracking-wide text-ink-2">{bank}</span>}
        </span>
        {account && (
          <span className="flex items-center text-xs whitespace-nowrap text-ink-3">
            <span className="tnum">{account}</span>
            {copy && <CopyRef text={account} label={fmt(m.copy, { ref: account })} className="-my-1.5" />}
          </span>
        )}
      </span>
    </span>
  );
}

/** "ส" for สมชาย, "เ" never: a Thai name's first consonant (past its leading vowel), or a Latin initial; none without a name. */
function initialOf(name: string): string | null {
  const c = name
    .trim()
    .replace(/^[เแโใไ]/, "")
    .charAt(0);
  return c && !/[\d+(-]/.test(c) ? c.toUpperCase() : null;
}

/** The member: an initial, their name (opening their page for staff who may), their phone, and a warning when blocked. */
export function MemberCell({
  userId,
  name,
  phone,
  blocked,
  link,
  blockedLabel,
}: {
  userId: number;
  name: string;
  phone: string | null;
  blocked: boolean;
  link: boolean;
  blockedLabel: string;
}) {
  const label = name || phone || "-";
  const initial = initialOf(name);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-panel text-sm font-semibold text-ink-2">
        {initial ?? <User className="size-4 text-ink-3" />}
      </span>
      <span className="min-w-0">
        {link ? (
          <Link href={`/members/${userId}`} className="block max-w-44 truncate font-medium text-ink hover:text-brand">
            {label}
          </Link>
        ) : (
          <span className="block max-w-44 truncate font-medium text-ink">{label}</span>
        )}
        <span className="flex items-center gap-1.5">
          {name && phone && <span className="tnum text-xs whitespace-nowrap text-ink-3">{phone}</span>}
          {/* On the blocklist: check before crediting or paying anything. */}
          {blocked && <Badge tone="danger">{blockedLabel}</Badge>}
        </span>
      </span>
    </span>
  );
}

/** Amounts, right-aligned, each with a small label: "ขอ ฿500.00 / เข้าจริง ฿500.00". */
export function Figures({ rows }: { rows: { label: string; value: ReactNode; strong?: boolean }[] }) {
  return (
    <dl className="ml-auto grid w-max grid-cols-[auto_auto] items-baseline gap-x-3 gap-y-1">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-right text-[0.75rem] font-medium tracking-wide whitespace-nowrap text-ink-3 uppercase">{r.label}</dt>
          <dd className={r.strong ? "tnum text-right font-semibold whitespace-nowrap text-ink" : "tnum text-right whitespace-nowrap text-ink-2"}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * When a request was made (C) and when it went through (S), or a notice's moments, each to the second as
 * payment gateways show them (2026-12-15 19:20:39), so staff can hold them against the gateway's own page.
 * A moment that has not come yet is left out.
 */
export function Times({ rows }: { rows: { label: string; title: string; at: number | null }[] }) {
  return (
    <dl className="grid w-max grid-cols-[auto_auto] items-baseline gap-x-1.5 gap-y-1 text-[0.875rem] text-ink-2">
      {rows
        .filter((r) => r.at !== null)
        .map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-ink-3" title={r.title}>
              <span aria-hidden>{r.label}:</span>
              <span className="sr-only">{r.title}</span>
            </dt>
            <dd className="tnum whitespace-nowrap">
              <time dateTime={new Date(r.at!).toISOString()}>{formatStamp(r.at!)}</time>
            </dd>
          </div>
        ))}
    </dl>
  );
}

/**
 * The actions column stays at the right edge while a wide list scrolls sideways, on its row's own colour
 * (striped, lit or waiting: globals.css .data-table), so nothing shows through it.
 */
export const STICKY = "sticky right-0 z-[1] border-l border-line bg-inherit";
/** A row that waits for staff: gold, over the stripes (globals.css .data-table). */
export const WAIT_ROW = "row-wait";
