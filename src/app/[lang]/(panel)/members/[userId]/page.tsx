import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MemberBirthdayForm, MemberCloseForm, MemberEditForm, MemberPasswordForm, MemberStatusForm } from "@/components/admin/forms";
import { MemberBlockForm, MemberUnblockForm } from "@/components/admin/blocklist";
import { LateBonus } from "@/components/admin/late-bonus";
import { MemberAdjust } from "@/components/admin/member-adjust";
import { MemberEditList } from "@/components/admin/member-edit-list";
import { ModalButton } from "@/components/admin/modal-button";
import { Figure, Table, Td, Th } from "@/components/admin/ui";
import { CopyButton } from "@/components/ui/action-button";
import { Badge, Card, CreditChange, CreditMoney, InfoRow, Money, PageHeader, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { KeyRef } from "@/components/admin/money-cells";
import { formatBaht } from "@/core/rules/money";
import { txActor, type TxActor } from "@/domain/tx-actor";
import { fmt, formatDate, formatStamp } from "@/i18n/format";
import { dayStartMs } from "@/core/rules/time";
import { bankName } from "@/i18n/labels";
import { getI18n, titled } from "@/i18n/rsc";
import { cn } from "@/lib/cn";
import { getMember } from "@/server/data/admin";
import { BankLogo } from "@/components/admin/bank-logo";
import { MemberTransferCard, TransferMovesTable } from "@/components/admin/transfer-games";
import { GamePlayButton } from "@/components/admin/game-play-check";
import { getMemberTransferGames } from "@/server/data/transfer-games";
import { SetReferrer } from "@/components/admin/set-referrer";
import { GuardRelease } from "@/components/admin/credit-guard";

export const generateMetadata = () => titled((t) => t.admin.people.member.title);

/** Notes the system writes for these types repeat the type itself; staff-written notes are kept. */
const STAFF_NOTE_TYPES = new Set(["adjust", "withdraw_refund"]);

export default function AdminMemberPage({ params }: PageProps<"/[lang]/members/[userId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[640px] rounded-card" />}>
      <MemberBody params={params} />
    </Suspense>
  );
}

async function MemberBody({ params }: Pick<PageProps<"/[lang]/members/[userId]">, "params">) {
  const { userId } = await params;
  const [data, i18n] = await Promise.all([getMember(Number(userId)), getI18n()]);
  if (!data) notFound();
  const { lang, t: d } = i18n;
  const mb = d.admin.people.member;
  const mm = d.admin.people.members;
  const mc = d.admin.content.member;
  const { user, totals, tx, upline, adjustments, game } = data;
  const ga = d.admin.content.games;
  const closed = user.status === "closed";
  const canAdjustAny = !closed && (data.can.adjust || data.can.points || data.deposit !== null);
  const blocks = data.blocks.map((b) => ({
    id: b.id,
    kind: b.kind,
    value: b.kind === "bank" ? `${b.bankCode ? bankName(b.bankCode, d) : d.admin.people.blocklist.anyBank} ${b.display}` : b.display,
    detail: fmt(mb.blockedBy, { reason: b.reason, staff: b.creator ?? "-", time: formatStamp(b.createdAt) }),
    others: b.others,
  }));
  const blocked = blocks.length > 0;
  const time = (at: number | null) => (at ? formatStamp(at) : "-");
  const actorName = (a: TxActor) => (a.by === "staff" ? a.name : a.by === "member" ? user.name || user.phone || "-" : mb.txSystem);

  return (
    <>
      <PageHeader
        back={{ href: "/members", label: mb.back }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {user.name || user.phone || "-"}
            {user.status === "active" ? <Badge tone="success">{mm.active}</Badge> : <Badge tone="danger">{closed ? mm.closed : mm.suspended}</Badge>}
            {data.level && (
              <Badge tone="brand">VIP {data.level.name}</Badge>
            )}
            {data.blocks.length > 0 && <Badge tone="danger">{mb.blocked}</Badge>}
          </span>
        }
        description={fmt(mb.summary, { phone: user.phone ?? "-", date: formatDate(user.created_at, lang, "long"), ref: user.ref_code })}
        actions={
          <>
            {data.can.edit && !closed && (
              <ModalButton label={mc.editShort} title={mc.edit}>
                <MemberEditForm
                  userId={user.id}
                  showContact={data.can.contact}
                  current={{ name: user.name, phone: user.phone, bankCode: user.bank_code, bankAccount: user.bank_account, bankName: user.bank_name }}
                />
              </ModalButton>
            )}
            {blocked && data.can.block && (
              <ModalButton label={mc.unblockShort} title={mc.unblockTitle} variant="danger">
                <MemberUnblockForm blocks={blocks} suspended={user.status === "suspended"} />
              </ModalButton>
            )}
            {data.can.manage && !closed && (
              <ModalButton label={mc.setPassword} title={mc.resetPassword}>
                <MemberPasswordForm userId={user.id} />
              </ModalButton>
            )}
            {(data.can.close || (!closed && (data.can.manage || (data.can.block && !blocked)))) && (
              <ModalButton label={mc.manage} title={mc.manage}>
                <div className="flex flex-col divide-y divide-line [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
                  {data.can.block && !closed && !blocked && <MemberBlockForm userId={user.id} />}
                  {/* Reopening a closed account is the way back, so it sits outside the danger zone. */}
                  {data.can.close && closed && <MemberCloseForm userId={user.id} closed />}
                  {!closed && (data.can.manage || data.can.close) && (
                    <div>
                      <section aria-labelledby="danger-zone" className="rounded-card border border-danger bg-danger-soft/40">
                        <h3 id="danger-zone" className="flex items-center gap-2 border-b border-danger/30 px-4 py-2.5 text-sm font-semibold text-danger">
                          <TriangleAlert className="size-4" aria-hidden="true" />
                          {mc.dangerZone}
                        </h3>
                        <div className="flex flex-col divide-y divide-danger/20 px-4 [&>*]:py-4">
                          {data.can.manage && <MemberStatusForm userId={user.id} status={user.status} />}
                          {data.can.close && <MemberCloseForm userId={user.id} closed={false} />}
                        </div>
                      </section>
                    </div>
                  )}
                </div>
              </ModalButton>
            )}
          </>
        }
      />
      <section aria-labelledby="game-account" className="mb-6 rounded-card border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="mr-auto min-w-0">
            <h2 id="game-account" className="text-sm font-semibold text-ink-2">
              {ga.account.title}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-3">{ga.gameUser}</span>
              <span className="font-mono text-lg font-semibold">{game.username}</span>
              <CopyButton text={game.username} />
            </p>
            <p className="mt-1 max-w-prose text-xs text-ink-3">{ga.account.note}</p>
            <div className="mt-3">
              <GamePlayButton userId={user.id} username={game.username} />
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm text-ink-3">{ga.account.balance}</p>
            <p className="text-2xl font-semibold">
              <Money satang={user.balance} />
            </p>
            {game.openBets > 0 && (
              <p className="text-xs text-warning">
                {ga.account.openBets} {fmt(ga.account.openBetsLine, { n: game.openBets.toLocaleString("en-US") })} · <Money satang={game.openStake} decimals="auto" />
              </p>
            )}
          </div>
        </div>
      </section>
      {/* Read live from the games: its own boundary, so a slow game never holds up the rest of the page. */}
      <Suspense fallback={<Skeleton className="mb-6 h-48 rounded-card" />}>
        <MemberTransferGames userId={user.id} mainBalance={user.balance} closed={closed} />
      </Suspense>
      {closed && (
        <p role="status" className="mb-6 rounded-card border border-danger bg-danger-soft px-4 py-3 text-sm text-danger">
          {fmt(mb.closedBanner, {
            time: user.closed_at ? formatStamp(user.closed_at) : "-",
            staff: user.closed_by_name ?? "-",
            reason: user.close_reason ?? "-",
          })}
        </p>
      )}
      {data.blocks.length > 0 && (
        <section role="status" className="mb-6 rounded-card border border-danger bg-danger-soft px-4 py-3 text-sm">
          <p className="font-semibold text-danger">{mb.blockedBanner}</p>
          <ul className="mt-2 flex flex-col gap-2">
            {blocks.map((b) => (
              <li key={b.id} className="text-ink">
                <span className="font-medium">
                  {d.admin.people.blocklist.kinds[b.kind]}: <span className="tnum">{b.value}</span>
                </span>
                <span className="block text-xs text-ink-2">{b.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <dl className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure
          label={ga.account.balance}
          hint={game.openBets > 0 ? <>{ga.account.openBets} <Money satang={game.openStake} decimals="auto" /></> : undefined}
        >
          <Money satang={user.balance} />
        </Figure>
        <Figure
          label={mb.points}
          hint={
            data.pointRule.enabled
              ? fmt(mb.pointsHint, { amount: formatBaht(data.pointRule.every, { decimals: "auto" }), n: data.pointRule.points.toLocaleString("en-US") })
              : mb.pointsOff
          }
        >
          <span className="tnum">{data.points.toLocaleString("en-US")}</span>
        </Figure>
        <Figure label={mb.rewards}>
          <Money satang={user.cashback_balance} decimals="auto" /> / <Money satang={user.affiliate_balance} decimals="auto" />
        </Figure>
        <Figure
          label={ga.account.memberResult}
          tone={-totals.houseWin >= 0 ? "good" : "bad"}
          hint={
            <>
              {ga.account.totalBets} <Money satang={totals.bets} decimals="auto" />
            </>
          }
        >
          <Money satang={-totals.houseWin} sign decimals="auto" />
        </Figure>
      </dl>

      {data.guard && (data.guard.on || data.guard.condition || data.guard.held.amount > 0 || data.guard.history.length > 0) && (
        <GuardSection
          guard={data.guard}
          d={d}
          member={`${user.name || "-"} (${user.phone ?? `#${user.id}`})`}
          userId={user.id}
          turnover={Number(user.turnover_required)}
          canRelease={data.can.adjust && !closed}
        />
      )}

      <div className={cn("mb-6 grid grid-cols-1 gap-6 lg:items-start", canAdjustAny && "lg:grid-cols-[380px_minmax(0,1fr)]")}>
        {canAdjustAny && (
          <div className="flex min-w-0 flex-col gap-6">
            <MemberAdjust
              key={user.id}
              userId={user.id}
              balance={user.balance}
              points={data.points}
              pointRule={data.pointRule}
              canCredit={data.can.adjust}
              canPoints={data.can.points}
              deposit={data.deposit}
              bound={data.guard?.condition?.status === "bound"}
            />
            {/* A credited deposit that didn't get its promotion: given it late (finance.deposit). */}
            {data.deposit && <LateBonus key={`late-${user.id}`} userId={user.id} deposit={data.deposit} />}
          </div>
        )}
        <section aria-labelledby="info" className="min-w-0">
          <Card className="p-5">
            <h2 id="info" className="mb-2 text-lg font-semibold">
              {mb.title}
            </h2>
            <dl className="divide-y divide-line">
              <InfoRow label={mc.bank}>
                <span className="inline-flex items-center gap-2">
                  <BankLogo code={user.bank_code} size={20} />
                  {bankName(user.bank_code, d)}
                </span>
              </InfoRow>
              <InfoRow label={mc.account}>
                <span className="tnum tracking-[0.04em]">{user.bank_account ?? "-"}</span>
              </InfoRow>
              <InfoRow label={mc.accountName}>{user.bank_name ?? "-"}</InfoRow>
              <InfoRow label={mb.upline}>
                {upline ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Link href={`/members/${upline.id}`} className="text-brand hover:underline">
                      {upline.name || "-"} ({upline.phone ?? `#${upline.id}`})
                    </Link>
                    <Link href={`/members?ref=${upline.id}`} className="text-xs text-ink-3 hover:underline">
                      {mb.referrer.friendsOf}
                    </Link>
                  </span>
                ) : data.can.edit && !closed ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span className="text-ink-3">{mb.referrer.none}</span>
                    <SetReferrer userId={user.id} member={`${user.name || "-"} (${user.phone ?? `#${user.id}`})`} />
                  </span>
                ) : (
                  <span className="text-ink-3">{mb.referrer.none}</span>
                )}
              </InfoRow>
              <InfoRow label={mb.referrer.friends}>
                <Link href={`/members?ref=${user.id}`} className="text-brand hover:underline">
                  {mb.referrer.seeFriends}
                </Link>
              </InfoRow>
              <InfoRow label={mb.referrer.source}>{data.origin.source ?? <span className="text-ink-3">{mb.referrer.noSource}</span>}</InfoRow>
              {data.origin.createdBy && <InfoRow label={mb.referrer.createdBy}>{data.origin.createdBy}</InfoRow>}
              <InfoRow label={mb.deposits}>
                <Money satang={totals.deposits} />
              </InfoRow>
              <InfoRow label={mb.withdrawals}>
                <Money satang={totals.withdrawals} />
              </InfoRow>
              <InfoRow label={mc.birthday}>
                <span className="inline-flex flex-wrap items-center gap-2">
                  {data.birthday ? (
                    <span>
                      {formatDate(Date.parse(`${data.birthday.date}T00:00:00+07:00`), lang, "long")}
                      <span className="text-ink-3"> · {fmt(mc.age, { n: data.birthday.age })}</span>
                    </span>
                  ) : (
                    <span className="text-ink-3">{mc.noBirthday}</span>
                  )}
                  {data.can.edit && !closed && (
                    <ModalButton label={mc.editBirthday} title={mc.editBirthday}>
                      <MemberBirthdayForm userId={user.id} current={data.birthday?.date ?? null} />
                    </ModalButton>
                  )}
                </span>
              </InfoRow>
              <InfoRow label={mb.firstDeposit}>{time(user.first_deposit_at)}</InfoRow>
              <InfoRow label={mb.lastChange}>
                {data.lastChange ? (
                  <>
                    {time(data.lastChange.at)}
                    <span className="text-ink-3"> · {data.lastChange.by ? fmt(mm.byStaff, { name: data.lastChange.by }) : mm.bySelf}</span>
                  </>
                ) : (
                  "-"
                )}
              </InfoRow>
              <InfoRow label={mb.lastLogin}>{time(user.last_login_at)}</InfoRow>
              <InfoRow label={mb.lastIp}>
                <span className="tnum break-all">{user.last_ip ?? "-"}</span>
              </InfoRow>
              {user.turnover_required > 0 && (
                <InfoRow label={mb.turnoverLeft}>
                  {data.guard?.condition?.turnoverGoes ? (
                    // Freed by the line (credit under it, no game to ask): the turnover goes at their next credit.
                    <span className="flex flex-col items-end gap-0.5">
                      <Money satang={user.turnover_required} className="text-ink-3 line-through" />
                      <span className="text-xs font-normal text-ink-3">{mb.turnoverGoes}</span>
                    </span>
                  ) : (
                    <Money satang={user.turnover_required} className="text-warning" />
                  )}
                </InfoRow>
              )}
              {user.staff_note && (
                <InfoRow label={mb.staffNote}>
                  <span className="break-words whitespace-pre-line">{user.staff_note}</span>
                </InfoRow>
              )}
            </dl>
          </Card>
        </section>
      </div>

      <section aria-labelledby="history">
        <SectionTitle id="history">{mb.history}</SectionTitle>
        <div className="flex flex-wrap gap-2">
          <ModalButton size="lg" label={<HistoryLabel text={mb.histEdits} count={data.edits.length} limit={30} />} title={mb.editHistory} description={mb.editHint}>
            <MemberEditList edits={data.edits} lang={lang} t={d} />
          </ModalButton>
          <ModalButton
            size="lg"
            label={<HistoryLabel text={ga.memberGames} count={game.history.length} limit={30} />}
            title={ga.memberGames}
            description={fmt(mb.latest, { n: game.history.length })}
          >
            <div className="divide-y divide-line">
              {game.history.length === 0 && <p className="py-6 text-center text-sm text-ink-3">{ga.noMemberGames}</p>}
              {game.history.map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {x.game}{" "}
                      <Badge tone={x.status === "SETTLED" ? "success" : x.status === "OPEN" || x.status === "WAITING" ? "warning" : "outline"}>
                        {(ga.txnStatus as Record<string, string>)[x.status] ?? x.status}
                      </Badge>
                    </span>
                    <span className="block text-xs text-ink-3">
                      {formatStamp(x.at)} · {x.product} · {(ga.kinds as Record<string, string>)[x.kind] ?? x.kind} · <span className="font-mono">{x.txnId}</span>
                    </span>
                    <span className="block text-xs text-ink-3">
                      {ga.account.stake} <Money satang={x.bet} decimals="auto" /> · {ga.account.payout} <Money satang={x.payout} decimals="auto" />
                    </span>
                  </span>
                  <Money satang={x.net} sign decimals="auto" className={x.net > 0 ? "font-semibold text-success" : x.net < 0 ? "font-semibold text-danger" : "font-semibold"} />
                </div>
              ))}
            </div>
          </ModalButton>
          <ModalButton
            size="lg"
            label={<HistoryLabel text={mb.histTx} count={tx.length} limit={20} />}
            title={mb.tx}
            description={fmt(mb.latest, { n: tx.length })}
          >
            <div className="divide-y divide-line">
              {tx.length === 0 && <p className="py-6 text-center text-sm text-ink-3">{mb.noTx}</p>}
              {tx.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span>
                    <span className="block font-medium">
                      {d.ledger.tx[t.type as keyof typeof d.ledger.tx] ?? t.type}
                      {t.wallet !== "balance" && (
                        <span className="ml-1.5 text-xs text-ink-3">
                          ({t.wallet === "cashback" ? mb.cashbackWallet : t.wallet === "held" ? mb.guard.held : mb.affiliateWallet})
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-ink-3">
                      {formatStamp(t.created_at)}
                      {t.note && STAFF_NOTE_TYPES.has(t.type) && ` · ${t.note}`}
                      {t.ref && <span className="tnum"> · {t.ref}</span>}
                    </span>
                    <span className="block text-xs text-ink-2">{fmt(mb.txBy, { name: actorName(txActor(t.type, t.actor_id, t.staff)) })}</span>
                  </span>
                  <Money satang={t.amount} sign className={t.amount > 0 ? "font-semibold text-success" : "font-semibold"} />
                </div>
              ))}
            </div>
          </ModalButton>
          <ModalButton
            size="lg"
            label={<HistoryLabel text={mb.histPoints} count={data.pointMoves.length} limit={50} />}
            title={mb.pointsHistory}
            description={fmt(mb.latest, { n: data.pointMoves.length })}
          >
            <div className="overflow-x-auto">
              {data.pointMoves.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-ink-3">{mb.noPointMoves}</p>
              ) : (
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-ink-3">
                      <th className="px-4 py-2 font-medium">{mb.colTime}</th>
                      <th className="px-4 py-2 font-medium">{mb.colKind}</th>
                      <th className="px-4 py-2 font-medium">{mb.colStaff}</th>
                      <th className="px-4 py-2 text-right font-medium">{mb.colPoints}</th>
                      <th className="px-4 py-2 text-right font-medium">{mb.colPointsBalance}</th>
                      <th className="px-4 py-2 font-medium">{mb.colReason}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.pointMoves.map((p) => (
                      <tr key={p.id} className="align-top">
                        <td className="tnum px-4 py-2 whitespace-nowrap text-ink-2">{formatStamp(p.created_at)}</td>
                        <td className="px-4 py-2">
                          {mb.pointKinds[p.kind as keyof typeof mb.pointKinds] ?? p.kind}
                          {p.ref && <span className="tnum block text-xs text-ink-3">{p.ref}</span>}
                        </td>
                        <td className="px-4 py-2">{p.staff ?? "-"}</td>
                        <td className={`tnum px-4 py-2 text-right font-semibold ${p.amount > 0 ? "text-success" : "text-danger"}`}>
                          {p.amount > 0 ? "+" : ""}
                          {Number(p.amount).toLocaleString("en-US")}
                        </td>
                        <td className="tnum px-4 py-2 text-right whitespace-nowrap text-ink-2">
                          {p.before.toLocaleString("en-US")} → {Number(p.balance_after).toLocaleString("en-US")}
                        </td>
                        <td className="px-4 py-2 break-words text-ink-2">{p.note ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </ModalButton>
          <ModalButton size="lg" label={<HistoryLabel text={ga.account.play} count={data.days.length} limit={31} />} title={ga.account.play} description={ga.dailyHint}>
            {data.days.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-3">{ga.account.noPlay}</p>
            ) : (
              <Table minWidth={420}>
                <thead>
                  <tr>
                    <Th>{ga.cols.day}</Th>
                    <Th align="right">{ga.cols.bets}</Th>
                    <Th align="right">{ga.account.memberResult}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.days.map((x) => (
                    <tr key={x.day}>
                      <Td>{formatDate(dayStartMs(x.day), lang)}</Td>
                      <Td align="right">
                        <Money satang={x.bets} decimals="auto" />
                      </Td>
                      <Td align="right">
                        <Money satang={-x.houseWin} sign decimals="auto" className={x.houseWin < 0 ? "text-success" : x.houseWin > 0 ? "text-danger" : ""} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </ModalButton>
          <ModalButton
            size="lg"
            label={<HistoryLabel text={mb.histAdjust} count={adjustments.length} limit={50} />}
            title={mb.adjustHistory}
            description={fmt(mb.latest, { n: adjustments.length })}
          >
            <div className="overflow-x-auto">
              {adjustments.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-ink-3">{mb.noAdjustments}</p>
              ) : (
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-ink-3">
                      <th className="px-4 py-2 font-medium">{mb.colTime}</th>
                      <th className="px-4 py-2 font-medium">{mb.colStaff}</th>
                      <th className="px-4 py-2 text-right font-medium">{mb.colAmount}</th>
                      <th className="px-4 py-2 text-right font-medium">{mb.colBalance}</th>
                      <th className="px-4 py-2 font-medium">{mb.colReason}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {adjustments.map((a) => (
                      <tr key={a.id} className="align-top">
                        <td className="tnum px-4 py-2 whitespace-nowrap text-ink-2">
                          {formatStamp(a.created_at)}
                          {a.ref && (
                            <span className="mt-0.5 block text-xs text-ink-3">
                              <KeyRef text={a.ref} m={d.admin.ops.money} />
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2">{a.staff ?? "-"}</td>
                        <td className="px-4 py-2 text-right">
                          {/* In credits, as staff typed them, with their dollars under them. */}
                          <CreditMoney
                            units={a.amount}
                            unit={d.admin.shell.credits}
                            sign
                            className={a.amount > 0 ? "font-semibold text-success" : "font-semibold text-danger"}
                          />
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap text-ink-2">
                          <span className="inline-flex items-center gap-2">
                            {/* Credit the guard held: before and after are the held credit, not the main wallet. */}
                            {a.wallet === "held" && <Badge tone="warning">{mb.guard.held}</Badge>}
                            <CreditChange before={a.before} after={Number(a.balance_after)} unit={d.admin.shell.credits} />
                          </span>
                        </td>
                        <td className="px-4 py-2 break-words text-ink-2">{a.note ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </ModalButton>
        </div>
      </section>
    </>
  );
}

/** A history button's label: the name and how many rows were loaded ("20+" when the list is full). */
/** The member's Pussy888 and 918Kiss: accounts, the credit in them, and their money moves. */
async function MemberTransferGames({ userId, mainBalance, closed }: { userId: number; mainBalance: number; closed: boolean }) {
  const [data, { t }] = await Promise.all([getMemberTransferGames(userId), getI18n()]);
  // Before the back office's migration, or while neither game is set up and the member has no account there.
  if (!data || !data.products.some((p) => p.configured || p.account)) return null;
  const tm = t.admin.content.transferGames.member;
  const open = data.moves.some((m) => m.status === "pending" || m.status === "unknown");
  return (
    <section aria-labelledby="transfer-games" className="mb-6">
      <SectionTitle id="transfer-games">{tm.title}</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.products.map((p) => (
          <MemberTransferCard key={p.id} userId={userId} product={p} mainBalance={mainBalance} canGame={data.can.game} canAdjust={data.can.adjust} closed={closed} />
        ))}
      </div>
      {data.moves.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-semibold text-ink-2">{tm.moves}</h3>
          <TransferMovesTable moves={data.moves} showMember={false} settle={data.can.game && open} />
        </div>
      )}
    </section>
  );
}

function HistoryLabel({ text, count, limit }: { text: string; count: number; limit: number }) {
  return (
    <>
      {text}
      <span className="tnum rounded-full bg-panel px-2 text-xs text-ink-2">{count >= limit ? `${limit}+` : count}</span>
    </>
  );
}

type MemberGuard = NonNullable<NonNullable<Awaited<ReturnType<typeof getMember>>>["guard"]>;
type Dict = Awaited<ReturnType<typeof getI18n>>["t"];

/**
 * The credit guard on a member's page: the condition they are under and the line, the credit held for them and
 * what it brings along when topped up, staff's release (members.adjust), and their latest conditions.
 */
function GuardSection({ guard, d, member, userId, turnover, canRelease }: { guard: MemberGuard; d: Dict; member: string; userId: number; turnover: number; canRelease: boolean }) {
  const g = d.admin.people.member.guard;
  const sourceName = (s: string | null) => (s && s in g.sources ? g.sources[s as keyof typeof g.sources] : (s ?? "-"));
  const c = guard.condition;
  const tone = c?.status === "bound" ? "warning" : "neutral";
  const release = canRelease && (c !== null || guard.held.amount > 0);
  return (
    <section aria-labelledby="credit-guard" className="mb-6 rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="credit-guard" className="text-lg font-semibold">
            {g.title}
          </h2>
          <p className="text-sm text-ink-3">{guard.on ? fmt(g.line, { amount: formatBaht(guard.line) }) : g.off}</p>
        </div>
        {release && <GuardRelease userId={userId} member={member} held={guard.held.amount} turnover={turnover} />}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-control border border-line px-3 py-2.5">
          <dt className="text-xs text-ink-3">{g.condition}</dt>
          <dd className="mt-1 text-sm">
            {c ? (
              <>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={tone}>{sourceName(c.source)}</Badge>
                  {c.note && <span className="font-medium">{c.note}</span>}
                </span>
                <span className="mt-1 block text-xs text-ink-3">
                  {g.status[c.status]}
                  {c.since ? ` · ${fmt(g.since, { time: formatStamp(c.since) })}` : ""}
                </span>
                {c.cap && (
                  <span className="mt-1 block text-xs tnum">
                    {fmt(g.cap, { total: formatBaht(c.cap.total), withdrawn: formatBaht(c.cap.withdrawn), left: formatBaht(c.cap.left) })}
                  </span>
                )}
              </>
            ) : (
              <span className="text-ink-3">{g.none}</span>
            )}
          </dd>
        </div>
        <div className="rounded-control border border-line px-3 py-2.5">
          <dt className="text-xs text-ink-3">{g.held}</dt>
          <dd className="mt-1 text-sm">
            {guard.held.amount > 0 ? (
              <>
                <Money satang={guard.held.amount} className="text-base font-semibold text-warning" />
                {guard.held.turnover > 0 && (
                  <span className="mt-1 block text-xs text-ink-3">
                    {guard.held.source
                      ? fmt(g.heldBrings, { turnover: formatBaht(guard.held.turnover), source: sourceName(guard.held.source) })
                      : fmt(g.heldTurnover, { turnover: formatBaht(guard.held.turnover) })}
                  </span>
                )}
              </>
            ) : (
              <span className="text-ink-3">{g.heldNone}</span>
            )}
          </dd>
        </div>
      </dl>
      {guard.history.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand">{g.history}</summary>
          <Table className="mt-2">
            <thead>
              <tr>
                <Th>{g.colSource}</Th>
                <Th>{g.colStart}</Th>
                <Th>{g.colEnd}</Th>
              </tr>
            </thead>
            <tbody>
              {guard.history.map((h) => (
                <tr key={h.id}>
                  <Td>
                    <span className="font-medium">{sourceName(h.source)}</span>
                    {h.note && <span className="block text-xs text-ink-3">{h.note}</span>}
                    {h.cap !== null && <span className="block text-xs text-ink-3 tnum">{fmt(g.capWas, { amount: formatBaht(h.cap) })}</span>}
                  </Td>
                  <Td className="whitespace-nowrap tnum">{formatStamp(h.startedAt)}</Td>
                  <Td>
                    {h.endedAt === null ? (
                      <Badge tone="warning">{g.open}</Badge>
                    ) : (
                      <>
                        <span className="whitespace-nowrap tnum">{formatStamp(h.endedAt)}</span>
                        <span className="block text-xs text-ink-3">
                          {[
                            h.endedBy && h.endedBy in g.ended ? g.ended[h.endedBy as keyof typeof g.ended] : h.endedBy,
                            h.actor,
                            h.endedBy === "bust" && h.creditLeft !== null ? fmt(g.creditLeft, { amount: formatBaht(h.creditLeft) }) : null,
                            h.turnoverCleared > 0 ? fmt(g.cleared, { amount: formatBaht(h.turnoverCleared) }) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </details>
      )}
    </section>
  );
}
