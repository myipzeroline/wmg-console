import Link from "next/link";
import { Download } from "lucide-react";
import { KeyRef, NoCell } from "@/components/admin/money-cells";
import { MoneyToolbar } from "@/components/admin/money-toolbar";
import { Pager } from "@/components/admin/pager";
import { Figure, Table, Td, Th } from "@/components/admin/ui";
import { Badge, Card, CreditChange, CreditMoney, PageHeader } from "@/components/ui/primitives";
import { money } from "@/domain/confirm";
import { ADJUST_PATH, ADJUST_VIEWS, type AdjustKind } from "@/domain/adjust-lists";
import { listQuery } from "@/domain/money-lists";
import type { Dict } from "@/i18n/dictionaries";
import { fmt, formatNumber, formatStamp } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { formatCredits } from "@/lib/credits";
import type { Adjustments } from "@/server/data/adjustments";

/**
 * An adjustment report (the page reads `d` with getAdjustments): every member's credit or points staff added or
 * took by hand over the period, newest first, with what was added and taken in all; searchable by member, staff
 * member, reason, reference or amount, and paged. A member's name opens their page. Credit reads in credits, as
 * staff typed it, with what it is in dollars under it.
 */
export function AdjustReport({ d, t }: { d: Adjustments; t: Dict }) {
  const kind: AdjustKind = d.kind;
  const ad = t.admin.reports.adjust;
  const words = ad[kind];
  const m = t.admin.ops.money;
  const f = d.filter;
  const s = d.summary;
  const path = ADJUST_PATH[kind];
  const first = (f.page - 1) * f.per;
  const unit = t.admin.shell.credits;
  // Credit in credits with its dollars under it, points as a count of points.
  const amount = (v: number, o: { sign?: boolean; className?: string } = {}) =>
    kind === "credit" ? (
      <CreditMoney units={v} unit={unit} sign={o.sign} className={o.className} />
    ) : (
      <span className={cn("tnum", o.className)}>{fmt(m.all.points, { n: `${o.sign && v > 0 ? "+" : ""}${formatNumber(v)}` })}</span>
    );
  // A tile: credit as credits, its dollars beside the count of entries; points as points.
  const tile = (v: number) =>
    kind === "credit" ? unit.replace("{n}", formatCredits(v, { sign: true })) : fmt(m.all.points, { n: `${v > 0 ? "+" : ""}${formatNumber(v)}` });
  const entries = (v: number, n: number) => {
    const count = fmt(ad.tiles.entries, { n: formatNumber(n) });
    return kind === "credit" ? `${money(Math.abs(v))} · ${count}` : count;
  };
  return (
    <>
      <PageHeader
        title={words.title}
        description={words.description}
        actions={
          d.canExport ? (
            <a
              href={`${path}/export${listQuery(f, { page: 1 })}`}
              className="inline-flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-panel"
              download
            >
              <Download className="size-4" aria-hidden="true" />
              {t.admin.reports.download}
            </a>
          ) : null
        }
      />
      <MoneyToolbar
        basePath={path}
        filter={f}
        // No counts on the views: a count there means work waiting. The tiles count.
        views={ADJUST_VIEWS.map((id) => ({ id, label: ad.views[id] }))}
        search={words.search}
        words={{ search: m.search, clear: m.clear, perPage: m.perPage, views: words.title }}
        note={d.rows.some((r) => r.held) ? ad.heldNote : null}
      />
      <dl className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {/* Credit given to members is not the website's profit: no green (the reports' colour rule, domain/report-figures.ts). */}
        <Figure label={ad.tiles.added} hint={entries(s.added, s.adds)}>
          {tile(s.added)}
        </Figure>
        <Figure label={ad.tiles.deducted} tone={s.deducted < 0 ? "bad" : undefined} hint={entries(s.deducted, s.deducts)}>
          {tile(s.deducted)}
        </Figure>
        {/* Not the website's profit or loss: red only below zero (more taken than given). */}
        <Figure label={ad.tiles.net} tone={s.net < 0 ? "bad" : undefined} hint={kind === "credit" ? money(s.net) : undefined}>
          {tile(s.net)}
        </Figure>
        <Figure label={ad.tiles.members} hint={fmt(ad.tiles.entries, { n: formatNumber(s.n) })}>
          {fmt(ad.tiles.people, { n: formatNumber(s.members) })}
        </Figure>
      </dl>
      {d.rows.length === 0 ? (
        <Card className="px-4 py-10 text-center text-sm text-ink-3">{words.empty}</Card>
      ) : (
        <Table minWidth={960}>
          <thead>
            <tr>
              <Th align="right">{m.cols.no}</Th>
              <Th>{ad.cols.time}</Th>
              <Th>{ad.cols.member}</Th>
              <Th align="right">{ad.cols.amount}</Th>
              <Th align="right">{ad.cols.balance}</Th>
              <Th>{ad.cols.staff}</Th>
              <Th>{ad.cols.reason}</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.rows.map((r, i) => {
              const who = (
                <>
                  <span className="block font-medium">{r.name || "-"}</span>
                  <span className="tnum block text-xs text-ink-3">{r.phone ?? ""}</span>
                </>
              );
              return (
                <tr key={r.id}>
                  <NoCell no={first + i + 1} />
                  <Td className="tnum whitespace-nowrap text-ink-2">
                    {formatStamp(r.at)}
                    {/* The reference the member's history shows, to find what a member quotes. */}
                    {r.ref && (
                      <span className="mt-0.5 block text-xs text-ink-3">
                        <KeyRef text={r.ref} m={m} />
                      </span>
                    )}
                  </Td>
                  <Td>
                    {d.members ? (
                      <Link href={`/members/${r.userId}`} className="block hover:text-brand">
                        {who}
                      </Link>
                    ) : (
                      who
                    )}
                  </Td>
                  <Td align="right" className="whitespace-nowrap">
                    {amount(r.amount, { sign: true, className: r.amount < 0 ? "font-semibold text-danger" : "font-semibold text-success" })}
                  </Td>
                  <Td align="right" className="whitespace-nowrap text-ink-2">
                    <span className="inline-flex items-center gap-2">
                      {/* Credit the guard held: before and after are the held credit, not the main wallet. */}
                      {r.held && <Badge tone="warning">{t.admin.ops.ledger.wallets.held}</Badge>}
                      {kind === "credit" ? (
                        <CreditChange before={r.before} after={r.after} unit={unit} />
                      ) : (
                        <>
                          {amount(r.before)} → {amount(r.after)}
                        </>
                      )}
                    </span>
                  </Td>
                  <Td className="text-ink-2">{r.staff ?? "-"}</Td>
                  <Td className="max-w-80 break-words text-ink-2">{r.note || "-"}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <Pager page={f.page} older={d.older} href={(page) => `${path}${listQuery(f, { page })}`} words={t.admin.ops.ledger} />
    </>
  );
}
