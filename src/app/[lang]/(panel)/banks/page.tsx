import Link from "next/link";
import { Suspense } from "react";
import { AddBankAccount, BankAccountTools, BankOrderButtons, DepositRouting } from "@/components/admin/bank-accounts";
import { BankLogo } from "@/components/admin/bank-logo";
import { bahtText, groupsText, hoursText } from "@/components/admin/bank-rules-text";
import { Badge, Card, Money, PageHeader, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { fmt, formatStamp } from "@/i18n/format";
import { bankName, bankShort } from "@/i18n/labels";
import { getI18n, titled } from "@/i18n/rsc";
import { accountByGroup, capApplies, MEMBER_GROUPS, skipReason } from "@/domain/deposit-accounts";
import { getBanksPage } from "@/server/data/admin";

export const generateMetadata = () => titled((t) => t.admin.content.banks.title);

export default async function AdminBanksPage({ searchParams }: PageProps<"/[lang]/banks">) {
  const b = (await getI18n()).t.admin.content.banks;
  return (
    <>
      <PageHeader title={b.title} description={b.description} />
      <Suspense fallback={<Skeleton className="h-[520px] rounded-card" />}>
        <BanksBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function BanksBody({ searchParams }: Pick<PageProps<"/[lang]/banks">, "searchParams">) {
  const sp = await searchParams;
  const selected = Number(Array.isArray(sp.account) ? sp.account[0] : sp.account) || undefined;
  const [data, { t }] = await Promise.all([getBanksPage(selected), getI18n()]);
  const b = t.admin.content.banks;
  const groups = (["deposit", "withdraw"] as const).map((kind) => ({ kind, accounts: data.accounts.filter((a) => a.kind === kind) }));
  const label = (a: { bankCode: string; accountNo: string; accountName: string }) => `${bankShort(a.bankCode, t)} ${a.accountNo} · ${a.accountName}`;
  // Who is given which deposit account now, worked out as the member site does (domain/deposit-accounts.ts).
  const dep = data.deposits;
  const used = (id: number) => dep.used[id] ?? 0;
  const inUse = groups[0].accounts.filter((a) => a.archivedAt === null);
  const byGroup = accountByGroup(inUse, dep.now, dep.rules, used);
  const routes = MEMBER_GROUPS.map((group) => ({ group, account: byGroup[group] ? label(byGroup[group]!) : null }));
  /** The status of a deposit account now: off, outside its hours, at its cap, given to some groups, or waiting. */
  const status = (a: (typeof inUse)[number]) => {
    const skip = skipReason(a, null, dep.now, dep.rules, used(a.id));
    if (skip === "off") return null;
    if (skip === "hours") return <Badge tone="warning">{b.statusHours}</Badge>;
    if (skip === "full") return <Badge tone="danger">{b.statusFull}</Badge>;
    const forGroups = MEMBER_GROUPS.filter((g) => byGroup[g]?.id === a.id);
    return forGroups.length > 0 ? (
      <Badge tone="success">
        {b.statusShowing} · {forGroups.length === MEMBER_GROUPS.length ? b.everyone : forGroups.map((g) => b.groupNames[g]).join(", ")}
      </Badge>
    ) : (
      <span title={b.standbyHint}>
        <Badge tone="neutral">{b.statusStandby}</Badge>
      </span>
    );
  };
  return (
    <div className="flex flex-col gap-8">
      {data.can.manage && <AddBankAccount rulesReady={dep.ready} />}
      {groups.map(({ kind, accounts }) => (
        <section key={kind} aria-labelledby={`banks-${kind}`}>
          <SectionTitle id={`banks-${kind}`}>
            {kind === "deposit" ? b.deposit : b.withdraw}
            <span className="ml-2 text-sm font-normal text-ink-3">
              {b.total} <Money satang={accounts.filter((a) => a.archivedAt === null).reduce((s, a) => s + a.balance, 0)} />
            </span>
          </SectionTitle>
          {kind === "deposit" && inUse.length > 0 && (
            <div className="mb-3">
              <DepositRouting routes={routes} rules={dep.rules} levels={dep.levels} canManage={data.can.manage} />
            </div>
          )}
          {accounts.length === 0 ? (
            <Card className="px-4 py-6 text-center text-sm text-ink-3">{b.none}</Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {accounts.map((a) => {
                const live = accounts.filter((x) => x.archivedAt === null);
                const place = live.findIndex((x) => x.id === a.id);
                const cap = a.kind === "deposit" ? a.rules.dailyCap : null;
                const usedToday = used(a.id);
                return (
                  <Card key={a.id} className={`flex flex-col gap-3 p-4 ${a.id === data.current?.id ? "ring-2 ring-brand" : ""}`}>
                    {a.archivedAt === null && (
                      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
                        <BankOrderButtons id={a.id} index={place} count={live.length} label={label(a)} canManage={data.can.manage} />
                        {a.kind === "deposit" && status(a)}
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <BankLogo code={a.bankCode} size={40} className="mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {bankName(a.bankCode, t)}
                            {!a.active && a.archivedAt === null && (
                              <Badge tone="neutral" className="ml-2">
                                {b.inactive}
                              </Badge>
                            )}
                            {a.archivedAt !== null && (
                              <Badge tone="danger" className="ml-2">
                                {b.archived}
                              </Badge>
                            )}
                          </p>
                          <p className="tnum text-sm tracking-[0.04em]">{a.accountNo}</p>
                          <p className="truncate text-sm text-ink-2">{a.accountName}</p>
                          {a.note && <p className="mt-1 text-xs text-ink-3">{a.note}</p>}
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-ink-3">{b.balance}</p>
                        <Money satang={a.balance} className={`text-lg font-semibold ${a.balance < 0 ? "text-danger" : ""}`} />
                      </div>
                    </div>
                    {a.kind === "deposit" && a.archivedAt === null && (
                      <div className="flex flex-col gap-1.5 rounded-control bg-panel px-3 py-2 text-xs text-ink-2">
                        <p>
                          {groupsText(a.rules.groups, b)} · {hoursText(a.rules.hours, b)}
                        </p>
                        {cap === null ? (
                          <p className="text-ink-3">{b.noCap}</p>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <p className="tnum">
                              {fmt(b.capProgress, { used: bahtText(usedToday), cap: bahtText(cap) })}
                              {!capApplies(a, dep.rules) && <span className="ml-1 text-ink-3">({b.capIgnored})</span>}
                            </p>
                            <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                              <div
                                className={`h-full rounded-full ${usedToday >= cap ? "bg-danger" : usedToday >= cap * 0.8 ? "bg-warning" : "bg-success"}`}
                                style={{ width: `${Math.min(100, Math.round((usedToday / cap) * 100))}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {a.balance < 0 && <p className="text-xs text-danger">{b.negative}</p>}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <Link
                        href={`/banks?account=${a.id}#history`}
                        className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-brand hover:underline"
                      >
                        {b.viewHistory}
                      </Link>
                    </div>
                    {a.archivedAt === null && (data.can.manage || data.can.adjust) && (
                      <BankAccountTools
                        account={{
                          id: a.id,
                          kind: a.kind,
                          bankCode: a.bankCode,
                          accountNo: a.accountNo,
                          accountName: a.accountName,
                          active: a.active,
                          note: a.note,
                          rules: a.rules,
                          balance: a.balance,
                        }}
                        canManage={data.can.manage}
                        canAdjust={data.can.adjust}
                        rulesReady={dep.ready}
                      />
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      ))}

      {data.current && (
        <section id="history" aria-labelledby="banks-history">
          <SectionTitle id="banks-history">{fmt(b.history, { account: `${bankShort(data.current.bankCode, t)} ${data.current.accountNo}` })}</SectionTitle>
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                [b.balance, data.current.balance, ""],
                [b.colIn, data.moves.reduce((s, m) => s + Math.max(0, Number(m.amount)), 0), "text-success"],
                [b.colOut, data.moves.reduce((s, m) => s + Math.max(0, -Number(m.amount)), 0), "text-danger"],
              ] as const
            ).map(([label, satang, tone]) => (
              <Card key={label} className="px-4 py-3">
                <p className="text-xs text-ink-3">{label}</p>
                <Money satang={satang} className={`text-lg font-semibold ${tone}`} />
              </Card>
            ))}
          </div>
          <p className="mb-2 text-xs text-ink-3">{b.statementHint}</p>
          <Card className="overflow-x-auto">
            {data.moves.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-3">{b.noMoves}</p>
            ) : (
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-3">
                    <th className="px-4 py-2 font-medium">{b.colTime}</th>
                    <th className="px-4 py-2 font-medium">{b.colKind}</th>
                    <th className="px-4 py-2 font-medium">{b.colRef}</th>
                    <th className="px-4 py-2 text-right font-medium">{b.colIn}</th>
                    <th className="px-4 py-2 text-right font-medium">{b.colOut}</th>
                    <th className="px-4 py-2 text-right font-medium">{b.colBalance}</th>
                    <th className="px-4 py-2 font-medium">{b.colStaff}</th>
                    <th className="px-4 py-2 font-medium">{b.colNote}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.moves.map((m) => (
                    <tr key={m.id} className="align-top">
                      <td className="tnum px-4 py-2 whitespace-nowrap text-ink-2">{formatStamp(Number(m.created_at))}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{b.kinds[m.kind]}</td>
                      <td className="tnum px-4 py-2 text-ink-2">{m.ref ?? "-"}</td>
                      <td className="px-4 py-2 text-right">
                        {Number(m.amount) > 0 ? <Money satang={Number(m.amount)} className="font-semibold text-success" /> : "-"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {Number(m.amount) < 0 ? <Money satang={-Number(m.amount)} className="font-semibold text-danger" /> : "-"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <Money satang={Number(m.balance_after)} className={Number(m.balance_after) < 0 ? "text-danger" : ""} />
                      </td>
                      <td className="px-4 py-2">{m.staff ?? "-"}</td>
                      <td className="px-4 py-2 break-words text-ink-2">{m.note ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </section>
      )}
    </div>
  );
}
