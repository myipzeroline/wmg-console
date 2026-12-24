import Link from "next/link";
import { Suspense } from "react";
import { GameTable } from "@/components/admin/game-table";
import { AmbCreditLine } from "@/components/admin/amb-credit";
import { GameSyncButton } from "@/components/admin/games-admin";
import { Table, Td, Th } from "@/components/admin/ui";
import { CopyButton } from "@/components/ui/action-button";
import { Money, PageHeader, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { dayStartMs } from "@/core/rules/time";
import { CATEGORIES } from "@/domain/game-products";
import { fmt, formatDate, formatDateTime, formatNumber } from "@/i18n/format";
import { getI18n, titled } from "@/i18n/rsc";
import { getAdminGames } from "@/server/data/admin";
import { ambCreditNow } from "@/server/services/amb-credit";

export const generateMetadata = () => titled((t) => t.admin.content.games.title);

export default async function AdminGamesPage() {
  const ga = (await getI18n()).t.admin.content.games;
  return (
    <>
      <PageHeader title={ga.title} description={ga.description} />
      <Suspense fallback={<Skeleton className="h-[640px] rounded-card" />}>
        <GamesBody />
      </Suspense>
    </>
  );
}

async function GamesBody() {
  const [data, { lang, t }] = await Promise.all([getAdminGames(), getI18n()]);
  const ga = t.admin.content.games;
  // After the page's own permission check (getAdminGames): AMB's answer is kept a minute.
  const credit = await ambCreditNow();
  return (
    <div className="flex flex-col gap-8">
      {!data.ready && <p className="rounded-card border border-warning bg-warning-soft px-4 py-3 text-sm">{ga.notReady}</p>}

      <section aria-label={ga.connection} className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
        <div className="mr-auto text-sm">
          <p className={data.connection.ready ? "font-medium" : "font-medium text-warning"}>
            {data.connection.ready ? ga.apiReady : ga.apiMissing}
          </p>
          <p className="text-ink-3">
            {fmt(ga.identity, { prefix: data.connection.prefix, currency: data.connection.currency })} ·{" "}
            {data.lastSync ? fmt(ga.lastSync, { time: formatDateTime(data.lastSync, lang) }) : ga.never}
          </p>
        </div>
        <GameSyncButton ready={data.connection.ready && data.ready} />
        <div className="flex w-full flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
          <div className="mr-auto min-w-0">
            <p className="text-ink-3">{ga.callbackUrl}</p>
            {data.callbackUrl ? <p className="break-all font-mono">{data.callbackUrl}</p> : <p className="text-warning">{ga.callbackMissing}</p>}
          </div>
          {data.callbackUrl && <CopyButton text={data.callbackUrl} />}
        </div>
        {credit.state !== "off" && (
          <div className="flex w-full flex-wrap items-start gap-4 border-t border-line pt-3 text-sm">
            <div className="mr-auto min-w-0">
              <p className="text-ink-3">{ga.ambCredit}</p>
              {credit.state === "ok" ? (
                <p className={credit.low ? "font-semibold text-danger" : "font-semibold"}>
                  <span className="tnum text-lg">{fmt(ga.ambCreditValue, { credits: (credit.units / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</span>{" "}
                  <span className="tnum font-normal text-ink-3">(<Money satang={credit.units} />)</span>
                  {credit.low && <span className="ml-2 text-xs">{ga.ambLow}</span>}
                </p>
              ) : credit.state === "ip" ? (
                <p className="text-warning">{fmt(ga.ambCreditIp, { ip: credit.ip })}</p>
              ) : (
                <p className="text-warning">{fmt(ga.ambCreditError, { message: credit.message })}</p>
              )}
              <p className="text-xs text-ink-3">{fmt(ga.ambCreditAt, { time: formatDateTime(credit.at, lang) })}</p>
            </div>
            <AmbCreditLine line={credit.line} />
          </div>
        )}
      </section>

      <section aria-labelledby="game-products">
        <SectionTitle id="game-products">{ga.products}</SectionTitle>
        {data.products.length === 0 ? (
          <p className="rounded-card border border-line bg-surface px-4 py-6 text-center text-sm text-ink-3">{ga.noProducts}</p>
        ) : (
          <GameTable products={data.products} />
        )}
      </section>

      <section aria-labelledby="game-stats">
        <SectionTitle id="game-stats">{ga.stats}</SectionTitle>
        <Table minWidth={640}>
          <thead>
            <tr>
              <Th>{ga.group}</Th>
              <Th align="right">{ga.today}</Th>
              <Th align="right">{ga.week}</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {CATEGORIES.map((k) => (
              <tr key={k}>
                <Td>{ga.categories[k]}</Td>
                {[data.today[k], data.week[k]].map((s, i) => (
                  <Td key={i} align="right">
                    <span className="block font-semibold">
                      <Money satang={s.bets - s.paid} sign decimals="auto" />
                    </span>
                    <span className="tnum block text-xs text-ink-3">
                      {fmt(ga.statLine, { n: s.n.toLocaleString("en-US") })} · {ga.bets} <Money satang={s.bets} decimals="auto" /> · {ga.paid}{" "}
                      <Money satang={s.paid} decimals="auto" />
                    </span>
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-2 text-xs text-ink-3">{ga.netHint}</p>
      </section>

      <section aria-labelledby="game-daily">
        <SectionTitle id="game-daily">{ga.daily}</SectionTitle>
        <p className="-mt-2 mb-3 text-sm text-ink-2">
          {ga.dailyHint} · {data.sync ? fmt(ga.statsSync, { time: formatDateTime(data.sync.at, lang), n: formatNumber(data.sync.players) }) : ga.statsSyncNever}
        </p>
        <Table minWidth={480}>
          <thead>
            <tr>
              <Th>{ga.cols.day}</Th>
              <Th align="right">{ga.cols.players}</Th>
              <Th align="right">{ga.cols.bets}</Th>
              <Th align="right">{ga.cols.result}</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.daily.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-ink-3">
                  {ga.noDaily}
                </td>
              </tr>
            )}
            {data.daily.map((d) => (
              <tr key={d.day}>
                <Td>{formatDate(dayStartMs(d.day), lang)}</Td>
                <Td align="right" className="tnum">
                  {formatNumber(d.players)}
                </Td>
                <Td align="right">
                  <Money satang={d.bets} decimals="auto" />
                </Td>
                <Td align="right">
                  <Money satang={d.houseWin} sign decimals="auto" className={d.houseWin < 0 ? "text-danger" : d.houseWin > 0 ? "text-success" : ""} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section aria-labelledby="game-shortfalls">
        <SectionTitle id="game-shortfalls">{ga.shortfalls}</SectionTitle>
        <p className="mb-2 text-sm text-ink-3">{ga.shortfallsHint}</p>
        {data.shortfalls.length === 0 ? (
          <p className="rounded-card border border-line bg-surface px-4 py-6 text-center text-sm text-ink-3">{ga.noShortfalls}</p>
        ) : (
          <Table minWidth={560}>
            <tbody className="divide-y divide-line">
              {data.shortfalls.map((s) => (
                <tr key={s.id}>
                  <Td className="whitespace-nowrap text-ink-2">{formatDateTime(s.created_at, lang)}</Td>
                  <Td>
                    <Link href={`/members/${s.user_id}`} className="font-medium hover:text-brand">
                      {s.name}
                    </Link>
                    <span className="tnum block text-xs text-ink-3">{s.phone}</span>
                  </Td>
                  <Td className="font-mono text-xs">
                    {s.product_id} · {s.txn_id}
                    <span className="block font-sans text-ink-3">{(ga.actions as Record<string, string>)[s.action] ?? s.action}</span>
                  </Td>
                  <Td align="right">
                    <Money satang={s.shortfall} className="font-semibold text-danger" />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}
