"use client";

import { ArrowDownToLine, ArrowUpFromLine, Eye, EyeOff, KeyRound, Lock, LockOpen, RefreshCw, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { TransferAuditButton } from "@/components/admin/transfer-audit";
import { Table, Td, Th } from "@/components/admin/ui";
import { CopyButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import { Badge, Card, Money, type BadgeTone } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { money } from "@/domain/confirm";
import { MIN_MOVE_BAHT, TRANSFER_GAME_NAME, TRANSFER_LOGO, type TransferGameId, type TransferGameSetting } from "@/domain/transfer-games";
import { useI18n } from "@/i18n/client";
import { fmt, formatDate, formatStamp } from "@/i18n/format";
import { cn } from "@/lib/cn";
import type { AdminMove, LiveAccount } from "@/server/data/transfer-games";
import {
  checkTransferGamesAction,
  openTransferAccountAction,
  resetTransferPasswordAction,
  saveTransferGameAction,
  setTransferAccountAction,
  settleTransferMoveAction,
  transferMoveForMemberAction,
  transferPasswordAction,
} from "@/server/actions/admin";
import { CREDITS_PER_DOLLAR, dollarsOfUnits, unitsOfDollars } from "@/lib/credits";

const box = "rounded-control border border-line-strong bg-surface px-3";
const STATUS_TONE: Record<AdminMove["status"], BadgeTone> = { pending: "warning", unknown: "warning", done: "success", failed: "danger", returned: "neutral" };

/**
 * A game's logo at the height of a line of text. The back office keeps it under /static (public/static/brand),
 * which the sign-in check lets through, as a plain image like the bank logos.
 */
export function TransferLogo({ product, className }: { product: TransferGameId; className?: string }) {
  const logo = TRANSFER_LOGO[product];
  // A small file at a small size, behind no sign-in: nothing for the image optimiser to do.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/static${logo.src}`} alt="" width={logo.width} height={logo.height} decoding="async" className={cn("h-8 w-auto shrink-0", className)} />;
}

/* ---------- the page's settings and checks ---------- */

/** Whether members see the game, where they download its app, and where they play it on the web. */
export function TransferGameSettings({ product, name, setting }: { product: TransferGameId; name: string; setting: TransferGameSetting }) {
  const tg = useI18n().t.admin.content.transferGames;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [shown, setShown] = useState(setting.shown);
  const [android, setAndroid] = useState(setting.android);
  const [ios, setIos] = useState(setting.ios);
  const [web, setWeb] = useState(setting.web);
  const [low, setLow] = useState(String(Math.round(dollarsOfUnits(setting.lowCredit))));
  const changed = shown !== setting.shown || android.trim() !== setting.android || ios.trim() !== setting.ios || web.trim() !== setting.web || unitsOfDollars(Number(low || 0)) !== setting.lowCredit;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!changed) return;
        // Taking a game off the site is said out loud before it happens: members stop seeing it at once.
        if (setting.shown && !shown) {
          const answer = await ask({ title: fmt(tg.hideConfirm, { game: name }), tone: "danger", note: tg.showHint, confirmLabel: tg.hide });
          if (!answer.ok) return;
        }
        run(() => saveTransferGameAction(product, { shown, android, ios, web, lowCredit: Number(low || 0) }));
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{fmt(tg.showSwitch, { game: name })}</p>
          <p className="text-xs text-ink-3">{tg.showHint}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={shown}
          aria-label={fmt(tg.showSwitch, { game: name })}
          onClick={() => setShown((v) => !v)}
          className={cn(
            "inline-flex h-8 w-14 shrink-0 items-center rounded-full px-1 transition-colors",
            shown ? "justify-end bg-success" : "justify-start bg-ink-3",
          )}
        >
          <span className="size-6 rounded-full bg-white shadow-card" />
        </button>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{tg.android}</span>
        <input
          value={android}
          onChange={(e) => setAndroid(e.target.value)}
          inputMode="url"
          placeholder="https://"
          maxLength={300}
          className={`${box} h-11 font-mono text-sm`}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{tg.ios}</span>
        <input
          value={ios}
          onChange={(e) => setIos(e.target.value)}
          inputMode="url"
          placeholder="https://"
          maxLength={300}
          className={`${box} h-11 font-mono text-sm`}
        />
      </label>
      <p className="text-xs text-ink-3">{tg.linkHint}</p>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{tg.web}</span>
        <input
          value={web}
          onChange={(e) => setWeb(e.target.value)}
          inputMode="url"
          placeholder="https://"
          maxLength={300}
          className={`${box} h-11 font-mono text-sm`}
        />
        <span className="text-xs text-ink-3">{tg.webHint}</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs text-ink-3">{tg.lowCredit}</span>
        <input
          value={low}
          onChange={(e) => setLow(e.target.value.replace(/\D/g, "").slice(0, 8))}
          inputMode="numeric"
          placeholder="10000"
          className={`${box} tnum h-11 max-w-48 text-right`}
        />
        <span className="text-xs text-ink-3">{tg.lowCreditHint}</span>
      </label>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={pending} disabled={!changed}>
          {tg.save}
        </Button>
      </div>
    </form>
  );
}

/** Ask the games about every unconfirmed move and read their reports now. */
export function TransferCheckButton() {
  const tg = useI18n().t.admin.content.transferGames;
  const { pending, run } = useRun();
  return (
    <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => checkTransferGamesAction())}>
      {!pending && <RefreshCw className="size-4" aria-hidden="true" />}
      {tg.checkNow}
    </Button>
  );
}

/** Close an unconfirmed move after checking it in the game's own back office. */
function SettleButtons({ move }: { move: AdminMove }) {
  const { t } = useI18n();
  const tg = t.admin.content.transferGames;
  const ask = useConfirm();
  const { pending, run } = useRun();
  if (move.status !== "pending" && move.status !== "unknown") return null;
  if (!move.settleable) return <span className="text-xs text-ink-3">{tg.settling}</span>;
  const details: [string, string][] = [
    [tg.col.order, move.orderId],
    [tg.col.game, move.username],
    [tg.col.amount, `${move.amount > 0 ? tg.into : tg.outOf} ${money(Math.abs(move.amount))}`],
  ];
  const settle = async (verdict: "done" | "failed") => {
    const answer = await ask({
      title: verdict === "done" ? tg.confirmDone : tg.confirmFailed,
      tone: verdict === "done" ? "default" : "danger",
      details,
      note: verdict === "done" ? tg.confirmDoneNote : move.amount > 0 ? tg.confirmFailedNoteIn : tg.confirmFailedNoteOut,
    });
    if (answer.ok) run(() => settleTransferMoveAction(move.id, verdict));
  };
  return (
    <div className="flex justify-end gap-2">
      <Button size="sm" variant="secondary" loading={pending} onClick={() => void settle("done")}>
        {tg.settleDone}
      </Button>
      <Button size="sm" variant="dangerGhost" disabled={pending} onClick={() => void settle("failed")}>
        {tg.settleFailed}
      </Button>
    </div>
  );
}

/**
 * Moves as a table: when, whose (on the page, not on the member's own page), which game, which way and how
 * much, who moved it, how it ended, the game's order number. `settle`: buttons for moves the game never
 * confirmed.
 */
export function TransferMovesTable({ moves, showMember, settle = false }: { moves: AdminMove[]; showMember: boolean; settle?: boolean }) {
  const { t } = useI18n();
  const tg = t.admin.content.transferGames;
  if (moves.length === 0)
    return <p className="rounded-card border border-line bg-surface px-4 py-6 text-center text-sm text-ink-3">{settle ? tg.noOpen : tg.noMoves}</p>;
  return (
    <Table minWidth={showMember ? 980 : 760}>
      <thead>
        <tr>
          <Th>{tg.col.time}</Th>
          {showMember && <Th>{tg.col.member}</Th>}
          <Th>{tg.col.game}</Th>
          <Th align="right">{tg.col.amount}</Th>
          <Th>{tg.col.by}</Th>
          <Th>{tg.col.status}</Th>
          <Th>{tg.col.order}</Th>
          {settle && <Th align="right">{tg.col.actions}</Th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {moves.map((m) => (
          <tr key={m.id}>
            <Td className="whitespace-nowrap text-ink-2 tnum">{formatStamp(m.createdAt)}</Td>
            {showMember && (
              <Td>
                <Link href={`/members/${m.userId}`} className="font-medium text-brand hover:underline">
                  {m.name || m.phone || `#${m.userId}`}
                </Link>
                {m.name && m.phone ? <span className="block text-xs text-ink-3 tnum">{m.phone}</span> : null}
              </Td>
            )}
            <Td>
              <span className="block font-medium">{TRANSFER_GAME_NAME[m.product]}</span>
              <span className="block font-mono text-xs text-ink-3">{m.username}</span>
            </Td>
            <Td align="right" className="whitespace-nowrap">
              <span className={cn("inline-flex items-center gap-1 font-semibold tnum", m.amount > 0 ? "text-ink" : "text-success")}>
                {m.amount > 0 ? <ArrowDownToLine className="size-3.5" aria-hidden="true" /> : <ArrowUpFromLine className="size-3.5" aria-hidden="true" />}
                <Money satang={Math.abs(m.amount)} decimals="auto" />
              </span>
              <span className="block text-xs text-ink-3">{m.amount > 0 ? tg.into : tg.outOf}</span>
            </Td>
            <Td>
              <span className="block">{m.reason === "member" ? tg.by.member : m.reason === "close" ? tg.by.close : tg.by.staff}</span>
              {m.staff && <span className="block text-xs text-ink-3">{m.staff}</span>}
            </Td>
            <Td>
              <Badge tone={STATUS_TONE[m.status]}>{tg.status[m.status]}</Badge>
              {(m.status === "pending" || m.status === "unknown") && m.checks > 0 && (
                <span className="mt-1 block text-xs text-ink-3">{fmt(tg.checks, { n: m.checks })}</span>
              )}
              {/* The game's own words matter only when a move did not simply go through ("success" otherwise). */}
              {m.message && m.status !== "done" && (
                <span className="mt-1 block max-w-60 truncate text-xs text-ink-3" title={m.message}>
                  {m.message}
                </span>
              )}
            </Td>
            <Td>
              <span className="flex items-center gap-1">
                <span className="max-w-36 truncate font-mono text-xs" title={m.orderId}>
                  {m.orderId}
                </span>
                <CopyButton text={m.orderId} />
              </span>
            </Td>
            {settle && (
              <Td align="right">
                <SettleButtons move={m} />
              </Td>
            )}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/* ---------- a member's accounts ---------- */

export interface MemberTransferProduct {
  id: TransferGameId;
  name: string;
  configured: boolean;
  reports: boolean;
  rate: number;
  account: { username: string; status: "active" | "disabled"; createdAt: number; live: LiveAccount } | null;
  days30: { bets: number; houseWin: number; days: number };
}

/** One game on the member's page: the account, its credit, and what staff may do with it. */
export function MemberTransferCard({
  userId,
  product,
  mainBalance,
  canGame,
  canAdjust,
  closed,
}: {
  userId: number;
  product: MemberTransferProduct;
  /** the member's main balance, satang */
  mainBalance: number;
  canGame: boolean;
  canAdjust: boolean;
  closed: boolean;
}) {
  const { t, lang } = useI18n();
  const tg = t.admin.content.transferGames;
  const tm = tg.member;
  const ask = useConfirm();
  const toast = useToast();
  const { pending, run } = useRun();
  const [reading, startReading] = useTransition();
  const [password, setPassword] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const { id, name, account } = product;
  const live = account?.live;

  // Each look at the password is logged; a refusal says why, a success just shows it.
  const reveal = () => {
    if (password) return setShown((v) => !v);
    startReading(async () => {
      const r = await transferPasswordAction(userId, id);
      if (!r.ok) return toast.error(r.error);
      setPassword(r.data.password);
      setShown(true);
    });
  };
  const reset = async () => {
    const answer = await ask({
      title: fmt(tm.resetConfirm, { game: name }),
      tone: "danger",
      details: [[tm.username, account?.username ?? ""]],
      note: tm.resetNote,
    });
    if (!answer.ok) return;
    run(async () => {
      const r = await resetTransferPasswordAction(userId, id);
      if (r.ok) {
        setPassword(r.data.password);
        setShown(true);
      }
      return r;
    });
  };
  const lock = async (enabled: boolean) => {
    const answer = await ask(
      enabled
        ? { title: fmt(tm.unlockConfirm, { game: name }), details: [[tm.username, account?.username ?? ""]] }
        : { title: fmt(tm.lockConfirm, { game: name }), tone: "danger", details: [[tm.username, account?.username ?? ""]], note: tm.lockNote },
    );
    if (answer.ok) run(() => setTransferAccountAction(userId, id, enabled));
  };
  const open = async () => {
    const answer = await ask({ title: fmt(tm.openConfirm, { game: name }) });
    if (answer.ok) run(() => openTransferAccountAction(userId, id));
  };

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-3 text-base font-semibold">
          <TransferLogo product={id} />
          {name}
        </h3>
        {!product.configured ? (
          <Badge tone="neutral">{tm.notConfigured}</Badge>
        ) : !account ? (
          <Badge tone="outline">{tm.noAccount}</Badge>
        ) : account.status === "active" ? (
          <Badge tone="success">{tm.active}</Badge>
        ) : (
          <Badge tone="danger">{tm.locked}</Badge>
        )}
      </div>

      {!account ? (
        product.configured &&
        canGame &&
        !closed && (
          <div>
            <Button size="sm" variant="secondary" loading={pending} onClick={() => void open()}>
              {!pending && <UserPlus className="size-4" aria-hidden="true" />}
              {tm.open}
            </Button>
          </div>
        )
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-ink-3">{tm.username}</dt>
              <dd className="mt-0.5 flex items-center gap-1">
                <span className="font-mono text-base font-semibold">{account.username}</span>
                <CopyButton text={account.username} />
              </dd>
              <dd className="text-xs text-ink-3">{fmt(tm.opened, { date: formatDate(account.createdAt, lang) })}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">{tm.credit}</dt>
              {live?.ok ? (
                <dd className="mt-0.5">
                  <span className="text-xl font-semibold tnum">
                    <Money satang={live.balance} decimals="auto" />
                  </span>
                  <span className="ml-2 text-xs text-ink-3 tnum">
                    {fmt(tg.agentCredits, { n: (live.credits / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) })}
                  </span>
                  {live.inGame && (
                    <Badge tone="warning" className="ml-2">
                      {tm.inGame}
                    </Badge>
                  )}
                </dd>
              ) : (
                <dd className="mt-0.5 text-sm text-warning">{live && !live.ok && live.missing ? tm.missing : tm.creditUnknown}</dd>
              )}
              {product.reports && (
                <dd className="text-xs text-ink-3 tnum">{fmt(tm.played30, { bets: money(product.days30.bets), house: money(product.days30.houseWin) })}</dd>
              )}
            </div>
          </dl>

          {/* What the game itself recorded: for every staff member who sees the member, a closed account too. */}
          {product.configured &&
            (product.reports ? (
              <div>
                <TransferAuditButton userId={userId} product={id} name={name} username={account.username} />
              </div>
            ) : (
              <p className="text-xs text-ink-3">{fmt(tm.check.noReports, { game: name })}</p>
            ))}

          {canGame && !closed && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" loading={reading} disabled={pending} onClick={reveal}>
                {reading ? null : shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                {shown ? tm.hidePassword : tm.showPassword}
              </Button>
              {shown && password && (
                <span className="flex items-center gap-1 rounded-control bg-panel px-2 py-1">
                  <span className="font-mono text-sm font-semibold">{password}</span>
                  <CopyButton text={password} />
                </span>
              )}
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => void reset()}>
                <KeyRound className="size-4" aria-hidden="true" />
                {tm.resetPassword}
              </Button>
              <Button
                size="sm"
                variant={account.status === "active" ? "dangerGhost" : "ghost"}
                disabled={pending}
                onClick={() => void lock(account.status !== "active")}
              >
                {account.status === "active" ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}
                {account.status === "active" ? tm.lock : tm.unlock}
              </Button>
            </div>
          )}

          {canAdjust && product.configured && <MoveForm userId={userId} product={product} mainBalance={mainBalance} closed={closed} />}
        </>
      )}
    </Card>
  );
}

/** Move the member's money in or out of the game for them, with a reason, after a confirmation. */
function MoveForm({ userId, product, mainBalance, closed }: { userId: number; product: MemberTransferProduct; mainBalance: number; closed: boolean }) {
  const { t } = useI18n();
  const tg = t.admin.content.transferGames;
  const tm = tg.member;
  const k = t.admin.shell.confirm;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [direction, setDirection] = useState<"in" | "out">(closed ? "out" : "in");
  const [amount, setAmount] = useState("");
  const [all, setAll] = useState(false);
  const [note, setNote] = useState("");
  const live = product.account?.live;
  const inGame = live?.ok ? live.balance : null;
  const baht = Number(amount);
  // Whole dollars typed; the smallest move is one game credit (MIN_MOVE_BAHT site credits).
  const minDollars = Math.max(1, Math.ceil(MIN_MOVE_BAHT / CREDITS_PER_DOLLAR));
  const whole = /^\d+$/.test(amount) && baht >= minDollars;
  const ready = (all || whole) && note.trim().length >= 3;
  const clear = () => {
    setAmount("");
    setAll(false);
    setNote("");
  };
  return (
    <form
      className="flex flex-col gap-3 border-t border-line pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        const shownAmount = all ? (inGame !== null ? money(inGame) : tm.all) : money(unitsOfDollars(baht));
        const answer = await ask({
          title: fmt(direction === "in" ? tm.moveConfirmIn : tm.moveConfirmOut, { game: product.name }),
          details: [
            [k.amount, shownAmount],
            [tm.mainBalance, money(mainBalance)],
            ...(inGame !== null ? ([[tm.credit, money(inGame)]] as [string, string][]) : []),
            [k.reason, note.trim()],
          ],
          note: tm.moveNote,
        });
        if (!answer.ok) return;
        run(() => transferMoveForMemberAction({ userId, product: product.id, direction, amount: all ? "all" : baht, note }), clear);
      }}
    >
      <p className="text-sm font-semibold">{tm.move}</p>
      <div role="radiogroup" aria-label={tm.move} className="grid grid-cols-2 gap-1 rounded-control bg-panel p-1">
        {(["in", "out"] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={direction === d}
            disabled={d === "in" && closed}
            onClick={() => {
              setDirection(d);
              setAll(false);
            }}
            className={cn(
              "flex h-10 items-center justify-center gap-1.5 rounded-[8px] text-sm font-semibold transition-colors disabled:opacity-50",
              direction === d ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink",
            )}
          >
            {d === "in" ? <ArrowDownToLine className="size-4" aria-hidden="true" /> : <ArrowUpFromLine className="size-4" aria-hidden="true" />}
            {d === "in" ? tm.moveIn : tm.moveOut}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{tm.amount}</span>
          <input
            value={all ? "" : amount}
            disabled={all}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 7))}
            placeholder={all ? tm.all : String(minDollars)}
            inputMode="numeric"
            autoComplete="off"
            className={`${box} tnum h-11 text-right text-lg font-semibold disabled:bg-panel`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-ink-3">{tm.reason}</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={tm.reasonHint} maxLength={40} className={`${box} h-11`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {direction === "out" ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4 accent-brand" />
            {tm.all}
            {inGame !== null && <span className="text-ink-3 tnum">({money(inGame)})</span>}
          </label>
        ) : (
          <span className="text-xs text-ink-3 tnum">
            {tm.mainBalance} {money(mainBalance)}
          </span>
        )}
        <Button type="submit" size="sm" loading={pending} disabled={!ready}>
          {tm.moveButton}
        </Button>
      </div>
    </form>
  );
}
