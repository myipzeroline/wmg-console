import { ReviewButtons } from "@/components/admin/forms";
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
import { Badge, Money, type BadgeTone } from "@/components/ui/primitives";
import type { Dict } from "@/i18n/dictionaries";
import { fmt } from "@/i18n/format";
import { bankShort } from "@/i18n/labels";
import type { DepositListRow, DepositsPage } from "@/server/data/money";

const STATUS_TONE: Record<string, BadgeTone> = { awaiting: "neutral", pending: "warning", approved: "success", rejected: "danger", expired: "outline" };

/**
 * The deposits list as a payments console shows transactions: the row's place and a button that opens the
 * deposit, its number (and the gateway's transaction, or the slip), its state and how long crediting took,
 * the channel it came through with who credited it, the account it was paid from, the amounts, the member,
 * and when it was made and credited. It scrolls sideways; what staff can do stays at the right edge.
 */
export function DepositsTable({ d, t }: { d: DepositsPage; t: Dict }) {
  const m = t.admin.ops.money;
  const dp = m.deposits;
  const first = (d.filter.page - 1) * d.filter.per;
  // The actions column is pinned to the right edge only while a row on this page has something to do.
  const manage = d.can.deposit && d.rows.some((r) => r.status === "pending");
  return (
    <Table minWidth={1360}>
      <thead>
        <tr>
          <Th align="right">{m.cols.no}</Th>
          <Th align="center">{m.cols.view}</Th>
          <Th>{dp.cols.ref}</Th>
          <Th align="center">{dp.cols.status}</Th>
          <Th align="right">{dp.cols.amount}</Th>
          <Th>{dp.cols.channel}</Th>
          <Th>{dp.cols.payer}</Th>
          <Th>{dp.cols.member}</Th>
          <Th>{dp.cols.time}</Th>
          {manage && (
            <Th align="right" className={STICKY}>
              {dp.cols.manage}
            </Th>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {d.rows.map((r, i) => (
          <DepositRow key={`d${r.id}`} no={first + i + 1} r={r} d={d} t={t} manage={manage} />
        ))}
      </tbody>
    </Table>
  );
}

type Deposit = Extract<DepositListRow, { kind: "deposit" }>;

function DepositRow({ no, r, d, t, manage }: { no: number; r: Deposit; d: DepositsPage; t: Dict; manage: boolean }) {
  const m = t.admin.ops.money;
  const dp = m.deposits;
  const waiting = r.status === "pending";
  // Who credited it: staff by name, or the system (a QR payment always is).
  const by = r.status !== "approved" ? null : r.reviewer ? fmt(dp.by, { name: r.reviewer }) : r.channel === "qr" ? null : dp.auto;
  return (
    <tr className={waiting ? WAIT_ROW : undefined}>
      <NoCell no={no} />
      <ViewCell refText={r.ref} m={m} />
      <Td>
        <RefCell refText={r.ref} m={m}>
          {r.channel === "qr" && r.txn && (
            <KeyLine label={m.keys.txn}>
              <KeyRef text={r.txn} m={m} />
            </KeyLine>
          )}
          {r.channel === "bank" && r.slip && (
            <KeyLine label={m.keys.slip}>
              <a href={`/media/${r.slip}`} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">
                {dp.slip}
              </a>
            </KeyLine>
          )}
        </RefCell>
      </Td>
      <StatusCell
        badge={
          <>
            <Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{dp.status[r.status]}</Badge>
            {r.held && (
              <Badge tone={r.held === "waiting" ? "warning" : "outline"}>
                {dp.held[r.held]}
              </Badge>
            )}
          </>
        }
      >
        {r.creditedAt !== null || r.status === "pending" || r.status === "awaiting" ? (
          <span className="text-xs whitespace-nowrap text-ink-3">
            {r.creditedAt !== null ? durationText(r.creditedAt - r.createdAt, m) : fmt(m.waited, { time: durationText(d.serverNow - r.createdAt, m) })}
          </span>
        ) : (
          r.note && <span className="max-w-44 text-xs text-ink-3">{r.note}</span>
        )}
      </StatusCell>
      <Td align="right">
        <Figures
          rows={[
            // A QR deposit: what the member typed (shown only), what the QR asked, and, if it differs, what arrived
            ...(r.typed !== null ? [{ label: dp.typed, value: <Money satang={r.typed} /> }] : []),
            ...(r.toPay !== null
              ? [
                  { label: dp.toPay, value: <Money satang={r.toPay} />, strong: true },
                  ...(r.amount !== r.toPay ? [{ label: dp.received, value: <Money satang={r.amount} /> }] : []),
                ]
              : [{ label: r.channel === "staff" ? dp.credited : dp.requested, value: <Money satang={r.amount} />, strong: true }]),
            ...(r.received !== null ? [{ label: dp.received, value: <Money satang={r.received} /> }] : []),
            ...(r.bonus > 0 ? [{ label: dp.bonus, value: <Money satang={r.bonus} /> }] : []),
            // Credited by staff by hand: what they typed with it (the bank's reference).
            ...(r.staffNote ? [{ label: dp.staffNote, value: <span className="text-ink-2">{r.staffNote}</span> }] : []),
            // Credited without its promotion's bonus because of the credit guard's line, and why.
            ...(r.noBonus ? [{ label: dp.bonus, value: <span className="text-warning">{r.noBonus}</span> }] : []),
          ]}
        />
      </Td>
      <Td>
        {r.to?.kind === "gateway" ? (
          <LogoName
            logo={<LogoImg src={r.to.logo} />}
            name={
              <span className="flex items-center gap-1.5">
                {r.to.name}
                {r.to.sandbox && <Badge tone="warning">{dp.sandbox}</Badge>}
              </span>
            }
            sub={[dp.channel[r.channel], by].filter(Boolean).join(" · ")}
          />
        ) : r.to?.kind === "bank" ? (
          <LogoName
            logo={<BankTile code={r.to.bankCode} />}
            name={`${bankShort(r.to.bankCode, t)} ··${r.to.last4}`}
            sub={[dp.channel[r.channel], by].filter(Boolean).join(" · ")}
          />
        ) : (
          <span className="text-xs text-ink-3">{dp.channel[r.channel]}</span>
        )}
        {r.channel === "bank" && !r.slip && r.status !== "approved" && <span className="mt-1 block pl-[2.875rem] text-xs text-ink-3">{dp.noSlip}</span>}
      </Td>
      <Td>
        {r.payer ? (
          <AccountCell bankCode={null} bankText={r.payer.bank} holder={r.payer.name} account={r.payer.account} m={m} />
        ) : (
          <AccountCell bankCode={r.memberBank.code} holder={r.memberBank.name} account={r.memberBank.account} m={m} />
        )}
      </Td>
      <Td>
        <MemberCell userId={r.userId} name={r.member} phone={r.phone} blocked={r.blocked} link={d.can.members} blockedLabel={t.admin.people.member.blocked} />
      </Td>
      <Td>
        <Times
          rows={[
            { label: m.stamp.created, title: m.stamp.createdTitle, at: r.createdAt },
            { label: m.stamp.success, title: m.stamp.successTitle, at: r.creditedAt },
          ]}
        />
      </Td>
      {manage && (
        <Td align="right" className={STICKY}>
          {waiting && (
            <ReviewButtons
              kind="deposit"
              id={r.id}
              summary={{
                member: `${r.member} ${r.phone ?? ""}`.trim(),
                amount: r.amount,
                account: `${bankShort(r.memberBank.code, t)} ${r.memberBank.account ?? ""}`.trim(),
              }}
            />
          )}
        </Td>
      )}
    </tr>
  );
}
