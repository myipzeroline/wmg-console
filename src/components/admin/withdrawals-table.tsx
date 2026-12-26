import {
  AccountCell,
  BankTile,
  durationText,
  Figures,
  KeyLine,
  KeyRef,
  LogoImg,
  LogoName,
  MemberCell,
  NoCell,
  RefCell,
  StatusCell,
  STICKY,
  Times,
  ViewCell,
  WAIT_ROW,
} from "@/components/admin/money-cells";
import { Table, Td, Th } from "@/components/admin/ui";
import { WithdrawalReview } from "@/components/admin/withdrawal-review";
import { Badge, Money } from "@/components/ui/primitives";
import type { Dict } from "@/i18n/dictionaries";
import { fmt } from "@/i18n/format";
import { formatCredits } from "@/lib/credits";
import { bankName, bankShort } from "@/i18n/labels";
import type { WithdrawalsPage } from "@/server/data/money";

/**
 * The withdrawals list as a payments console shows payouts: the row's place and a button that opens the
 * withdrawal, its number (and the gateway's transaction, or the bank's reference and the slip), its state and
 * how long paying took, how it was paid and by whom, the member's account to pay (whole, and copied, for
 * staff who pay), the amounts, the member, and when it was asked for and paid. It scrolls sideways; paying or
 * refusing stays at the right edge.
 */
export function WithdrawalsTable({ d, t }: { d: WithdrawalsPage; t: Dict }) {
  const m = t.admin.ops.money;
  const wd = m.withdrawals;
  const first = (d.filter.page - 1) * d.filter.per;
  // The actions column is pinned to the right edge only while a row on this page can be paid or refused.
  const manage = d.can.withdraw && d.rows.some((r) => r.status === "pending" && r.payout);
  return (
    <Table minWidth={1360}>
      <thead>
        <tr>
          <Th align="right">{m.cols.no}</Th>
          <Th align="center">{m.cols.view}</Th>
          <Th>{wd.cols.ref}</Th>
          <Th align="center">{wd.cols.status}</Th>
          <Th align="right">{wd.cols.amount}</Th>
          <Th>{wd.cols.method}</Th>
          <Th>{wd.cols.to}</Th>
          <Th>{wd.cols.member}</Th>
          <Th>{wd.cols.time}</Th>
          {manage && (
            <Th align="right" className={STICKY}>
              {wd.cols.manage}
            </Th>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {d.rows.map((r, i) => {
          const waiting = r.status === "pending";
          const sending = waiting && r.payout?.inFlight;
          const byHand = !r.gateway && (r.method === "manual" || r.status === "approved");
          const by = r.status !== "pending" && r.reviewer ? fmt(wd.by, { name: r.reviewer }) : null;
          return (
            <tr key={r.id} className={waiting ? WAIT_ROW : undefined}>
              <NoCell no={first + i + 1} />
              <ViewCell refText={r.ref} m={m} />
              <Td>
                <RefCell refText={r.ref} m={m}>
                  {r.gateway?.txn && (
                    <KeyLine label={m.keys.txn}>
                      <KeyRef text={r.gateway.txn} m={m} />
                    </KeyLine>
                  )}
                  {byHand && r.transferRef && (
                    <KeyLine label={m.keys.ref}>
                      <span className="tnum">{r.transferRef}</span>
                    </KeyLine>
                  )}
                  {byHand && r.slip && (
                    <KeyLine label={m.keys.slip}>
                      <a href={`/media/${r.slip}`} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">
                        {wd.slip}
                      </a>
                    </KeyLine>
                  )}
                </RefCell>
              </Td>
              <StatusCell
                badge={
                  <Badge tone={sending ? "brand" : waiting ? "warning" : r.status === "approved" ? "success" : "danger"}>
                    {sending ? wd.status.sending : wd.status[r.status]}
                  </Badge>
                }
              >
                {waiting || (r.status === "approved" && r.doneAt) ? (
                  <span className="text-xs whitespace-nowrap text-ink-3">
                    {waiting ? fmt(m.waited, { time: durationText(d.serverNow - r.createdAt, m) }) : durationText(r.doneAt! - r.createdAt, m)}
                  </span>
                ) : (
                  r.note && <span className="max-w-44 text-xs text-ink-3">{r.note}</span>
                )}
                {r.paidTwice && <span className="max-w-44 text-xs font-semibold text-danger">{wd.paidTwice}</span>}
              </StatusCell>
              <Td align="right">
                <Figures
                  rows={[
                    { label: wd.requested, value: <Money satang={r.amount} />, strong: true },
                    // The credits the member typed, to match what they quote; the dollars above are what staff pay.
                    { label: wd.asCredits, value: t.admin.shell.credits.replace("{n}", formatCredits(r.amount)) },
                    ...(r.paid !== null && r.paid !== r.amount ? [{ label: wd.paid, value: <Money satang={r.paid} /> }] : []),
                    ...(r.fee ? [{ label: wd.fee, value: <Money satang={r.fee} /> }] : []),
                    // Cut above the member's withdrawal cap as they withdrew: kept by the site, not paid.
                    ...(r.capCut ? [{ label: wd.capCut, value: <Money satang={r.capCut} className="text-danger" /> }] : []),
                  ]}
                />
              </Td>
              <Td>
                {r.gateway ? (
                  <LogoName
                    logo={<LogoImg src={r.gateway.logo} />}
                    name={
                      <span className="flex items-center gap-1.5">
                        {r.gateway.name}
                        {r.gateway.sandbox && <Badge tone="warning">{m.deposits.sandbox}</Badge>}
                      </span>
                    }
                    sub={by ?? undefined}
                  />
                ) : byHand ? (
                  <LogoName
                    logo={<BankTile code={r.paidFrom?.bankCode} />}
                    name={wd.byHand}
                    sub={
                      [r.paidFrom ? fmt(wd.from, { bank: bankShort(r.paidFrom.bankCode, t), last4: r.paidFrom.last4 }) : null, by]
                        .filter(Boolean)
                        .join(" · ") || undefined
                    }
                  />
                ) : (
                  <span className="text-ink-3">-</span>
                )}
              </Td>
              <Td>
                <AccountCell bankCode={r.to.bankCode} holder={r.to.name} account={r.to.account} copy={d.can.withdraw} m={m} />
              </Td>
              <Td>
                <MemberCell
                  userId={r.userId}
                  name={r.member}
                  phone={r.phone}
                  blocked={r.blocked}
                  link={d.can.members}
                  blockedLabel={t.admin.people.member.blocked}
                />
              </Td>
              <Td>
                <Times
                  rows={[
                    { label: m.stamp.created, title: m.stamp.createdTitle, at: r.createdAt },
                    { label: m.stamp.success, title: m.stamp.successTitle, at: r.status === "approved" ? r.doneAt : null },
                  ]}
                />
              </Td>
              {manage && (
                <Td align="right" className={STICKY}>
                  {waiting && r.payout && (
                    <WithdrawalReview
                      id={r.id}
                      summary={{
                        member: `${r.member} ${r.phone ?? ""}`.trim(),
                        amount: r.amount,
                        account: `${bankName(r.to.bankCode, t)} ${r.to.account} · ${r.to.name}`,
                      }}
                      payFrom={d.payFrom.map((a) => ({ id: a.id, label: `${bankShort(a.bankCode, t)} ${a.last4} · ${a.accountName}` }))}
                      payout={r.payout}
                    />
                  )}
                </Td>
              )}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
