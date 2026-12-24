"use client";

import { ExternalLink, PlayCircle, ScanSearch, Search, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import {
  checkable,
  Loaded,
  PageTurn,
  PeriodPicker,
  presetSpan,
  todayKey,
  type Span,
  type Load,
  type Preset,
  type PresetId,
} from "@/components/admin/check-window";
import { Figure, Table, Td, Th } from "@/components/admin/ui";
import { Button, buttonClass } from "@/components/ui/button";
import { Badge, Money, type BadgeTone } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { formatBaht } from "@/core/rules/money";
import { PLAY_FOCUS, type PlayFocus } from "@/domain/game-play";
import { useI18n } from "@/i18n/client";
import { fmt, formatStamp } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { gamePlayAction, gameReplayAction } from "@/server/actions/admin";
import type { PlayPage, PlayRow } from "@/server/services/game-play";

/*
 * The check window on a member's AMB games card: every transaction the games made on the member's balance in
 * the period (as AMB's callbacks reported them), with the period's figures, the balance before and after each,
 * and the provider's own replay of a bet, asked of AMB when staff click. Every read starts from a click, so
 * the window holds its own state.
 */

type Ask = { span: Span; product: string; focus: PlayFocus; search: string; page: number };
type Replay = { state: "loading" } | { state: "ready"; url: string };

const STATUS_TONE: Record<string, BadgeTone> = {
  SETTLED: "success",
  OPEN: "warning",
  WAITING: "warning",
  REFUND: "neutral",
  REJECT: "neutral",
  VOID: "neutral",
  TIPS: "outline",
  DEBIT: "outline",
  CREDIT: "outline",
};
const WAITING = new Set(["OPEN", "WAITING"]);
/** Settled, refunded or voided this long after the bet: worth saying when. */
const LATER_MS = 60_000;

/** An amount inside a sentence, as the figures show it. */
const baht = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;
const resultTone = (satang: number) => (satang > 0 ? "text-success" : satang < 0 ? "text-danger" : "");

export function GamePlayButton({ userId, username }: { userId: number; username: string }) {
  const { t } = useI18n();
  const tk = t.admin.content.games.check;
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>("today");
  const [today, setToday] = useState("");
  const [ask, setAsk] = useState<Ask>({ span: { from: "", to: "" }, product: "", focus: "all", search: "", page: 1 });
  const [typed, setTyped] = useState("");
  const [load, setLoad] = useState<Load<PlayPage>>({ state: "loading" });
  // The providers of the latest reading: the list stays while the next one is read.
  const [products, setProducts] = useState<PlayPage["products"]>([]);
  const [replays, setReplays] = useState<Record<number, Replay>>({});
  const [replayError, setReplayError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // Only the answer to the latest question is shown: an earlier one may come back later.
  const asked = useRef(0);

  const read = (next: Ask) => {
    const n = ++asked.current;
    setAsk(next);
    setLoad({ state: "loading" });
    setReplays({});
    setReplayError(null);
    startTransition(async () => {
      const r = await gamePlayAction(userId, {
        from: next.span.from,
        to: next.span.to,
        product: next.product,
        focus: next.focus,
        search: next.search,
        page: next.page,
      });
      if (n !== asked.current) return;
      setLoad(r.ok ? { state: "ready", data: r.data } : { state: "error", error: r.error });
      if (r.ok) setProducts(r.data.products);
    });
  };

  const openWindow = () => {
    const now = todayKey();
    setToday(now);
    setPreset("today");
    setTyped("");
    setProducts([]);
    setOpen(true);
    read({ span: presetSpan("today", now), product: "", focus: "all", search: "", page: 1 });
  };
  const pick = (p: PresetId) => {
    setPreset(p);
    read({ ...ask, span: presetSpan(p, today), page: 1 });
  };
  const custom = (d: Span) => {
    setPreset("custom");
    // Read once both ends make a period the check takes; until then the fields just change.
    if (checkable(d)) read({ ...ask, span: d, page: 1 });
    else setAsk({ ...ask, span: d });
  };
  const find = (text: string) => {
    setTyped(text);
    read({ ...ask, search: text.trim(), page: 1 });
  };

  const replay = (id: number) => {
    // A new reading of the list clears the replays: an answer that comes back after it is dropped.
    const n = asked.current;
    setReplays((r) => ({ ...r, [id]: { state: "loading" } }));
    setReplayError(null);
    startTransition(async () => {
      const r = await gameReplayAction(userId, id);
      if (n !== asked.current) return;
      setReplays((all) => {
        const next = { ...all };
        if (r.ok) next[id] = { state: "ready", url: r.data.url };
        else delete next[id];
        return next;
      });
      if (!r.ok) setReplayError(r.error);
    });
  };

  return (
    <>
      <Button size="sm" variant="secondary" aria-haspopup="dialog" onClick={openWindow}>
        <ScanSearch className="size-4" aria-hidden="true" />
        {tk.open}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} size="xl" title={tk.title} description={fmt(tk.description, { username })}>
        <div className="flex flex-col gap-4">
          <PeriodPicker preset={preset} span={ask.span} today={today} labels={tk} onPreset={pick} onSpan={custom} />

          <PlayFilters ask={ask} products={products} typed={typed} onTyped={setTyped} onAsk={read} onFind={find} />

          <div aria-busy={load.state !== "ready"}>
            <Loaded load={load} retry={() => read(ask)} retryLabel={tk.retry}>
              {(data) => (
                <Play
                  data={data}
                  narrowed={ask.focus !== "all" || ask.search !== ""}
                  replays={replays}
                  replayError={replayError}
                  onReplay={replay}
                  onTurn={(page) => read({ ...ask, page })}
                />
              )}
            </Loaded>
          </div>
        </div>
      </Sheet>
    </>
  );
}

/** The provider, what to show, and a bet or round number to find: each change reads the first page again. */
function PlayFilters({
  ask,
  products,
  typed,
  onTyped,
  onAsk,
  onFind,
}: {
  ask: Ask;
  products: PlayPage["products"];
  typed: string;
  onTyped: (text: string) => void;
  onAsk: (next: Ask) => void;
  onFind: (text: string) => void;
}) {
  const tk = useI18n().t.admin.content.games.check;
  const all = products.reduce((sum, p) => sum + p.n, 0);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
        {tk.product}
        <select
          value={ask.product}
          onChange={(e) => onAsk({ ...ask, product: e.target.value, page: 1 })}
          className="h-9 max-w-[16rem] min-w-0 rounded-control border border-line-strong bg-surface px-2 text-sm text-ink"
        >
          <option value="">{fmt(tk.allProducts, { n: all.toLocaleString("en-US") })}</option>
          {/* One picked earlier stays listed when the period has none of it. */}
          {ask.product && !products.some((p) => p.id === ask.product) && (
            <option value={ask.product}>{fmt(tk.productOption, { name: ask.product, n: 0 })}</option>
          )}
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {fmt(tk.productOption, { name: p.name, n: p.n.toLocaleString("en-US") })}
            </option>
          ))}
        </select>
      </label>
      <div role="group" aria-label={tk.show} className="flex flex-wrap gap-1">
        {PLAY_FOCUS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={ask.focus === f}
            onClick={() => onAsk({ ...ask, focus: f, page: 1 })}
            className={cn(
              "inline-flex h-8 items-center rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors",
              ask.focus === f ? "bg-brand-soft text-brand-soft-ink" : "text-ink-2 hover:bg-panel hover:text-ink",
            )}
          >
            {tk.focus[f]}
          </button>
        ))}
      </div>
      <form
        role="search"
        className="flex min-w-[12rem] flex-1 items-center gap-1 sm:max-w-xs"
        onSubmit={(e) => {
          e.preventDefault();
          onFind(typed);
        }}
      >
        <input
          type="search"
          value={typed}
          maxLength={120}
          onChange={(e) => onTyped(e.target.value)}
          placeholder={tk.search}
          aria-label={tk.search}
          className="h-9 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-2.5 font-mono text-sm"
        />
        {ask.search ? (
          <Button size="iconSm" variant="ghost" aria-label={tk.clear} title={tk.clear} onClick={() => onFind("")}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        ) : (
          <Button size="iconSm" variant="ghost" type="submit" aria-label={tk.searchButton} title={tk.searchButton}>
            <Search className="size-4" aria-hidden="true" />
          </Button>
        )}
      </form>
    </div>
  );
}

function Play({
  data,
  narrowed,
  replays,
  replayError,
  onReplay,
  onTurn,
}: {
  data: PlayPage;
  narrowed: boolean;
  replays: Record<number, Replay>;
  replayError: string | null;
  onReplay: (id: number) => void;
  onTurn: (page: number) => void;
}) {
  const { t } = useI18n();
  const ga = t.admin.content.games;
  const tk = ga.check;
  const f = data.figures;
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label={tk.figures.count}>{f.count.toLocaleString("en-US")}</Figure>
        <Figure label={tk.figures.stake}>
          <Money satang={f.stake} decimals="auto" />
        </Figure>
        <Figure label={tk.figures.payout}>
          <Money satang={f.payout} decimals="auto" />
        </Figure>
        <Figure label={tk.figures.net} hint={tk.figures.netHint} tone={f.net > 0 ? "good" : f.net < 0 ? "bad" : undefined}>
          <Money satang={f.net} sign decimals="auto" />
        </Figure>
      </dl>
      {f.open > 0 && (
        <p className="self-start rounded-full bg-warning-soft px-3 py-1 text-sm text-warning">
          {fmt(tk.figures.open, { n: f.open.toLocaleString("en-US"), amount: baht(f.openStake) })}
        </p>
      )}
      {replayError && (
        <p role="alert" className="rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
          {replayError}
        </p>
      )}
      {data.rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">{narrowed ? tk.emptyNarrowed : tk.empty}</p>
      ) : (
        <Table minWidth={780}>
          <thead>
            <tr>
              <Th>{tk.cols.time}</Th>
              <Th>{tk.cols.game}</Th>
              <Th align="right">{tk.cols.stake}</Th>
              <Th align="right">{tk.cols.payout}</Th>
              <Th align="right">{tk.cols.net}</Th>
              <Th align="right">{tk.cols.balance}</Th>
              <Th>
                <span className="sr-only">{tk.replay}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id} className={r.shortfall > 0 ? "row-wait" : undefined}>
                <Td className="tnum align-top whitespace-nowrap text-ink-2">
                  {formatStamp(r.at)}
                  {!WAITING.has(r.status) && r.updatedAt - r.at >= LATER_MS && (
                    <span className="block text-xs text-ink-3">{fmt(tk.changed, { time: formatStamp(r.updatedAt) })}</span>
                  )}
                </Td>
                <Td className="align-top">
                  <GameCell row={r} />
                </Td>
                <Td align="right" className="align-top">
                  <Money satang={r.stake} decimals="auto" />
                </Td>
                <Td align="right" className="align-top">
                  <Money satang={r.payout} decimals="auto" />
                </Td>
                <Td align="right" className="align-top">
                  <Money satang={r.net} sign decimals="auto" className={cn("font-semibold", resultTone(r.net))} />
                </Td>
                <Td align="right" className="align-top">
                  {r.before === null || r.after === null ? (
                    <span className="text-ink-3">–</span>
                  ) : (
                    <span className="tnum whitespace-nowrap text-ink-2">
                      <Money satang={r.before} decimals="auto" /> → <Money satang={r.after} decimals="auto" />
                    </span>
                  )}
                  {r.shortfall > 0 && <span className="block text-xs font-medium text-danger">{fmt(ga.shortfall, { amount: baht(r.shortfall) })}</span>}
                </Td>
                <Td align="right" className="align-top">
                  {r.replay && <ReplayButton id={r.id} replay={replays[r.id]} onReplay={onReplay} />}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <PageTurn page={data.page} pages={data.pages} onTurn={onTurn} labels={tk} />
    </div>
  );
}

/** The game, the provider, the transaction's state and its numbers (the bet's, and the round's when it differs). */
function GameCell({ row }: { row: PlayRow }) {
  const ga = useI18n().t.admin.content.games;
  const tk = ga.check;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        {row.game && <span className="font-medium break-words">{row.game}</span>}
        {row.kind !== "bet" && <Badge tone="brand">{(ga.kinds as Record<string, string>)[row.kind] ?? row.kind}</Badge>}
        <Badge tone={STATUS_TONE[row.status] ?? "outline"}>{(ga.txnStatus as Record<string, string>)[row.status] ?? row.status}</Badge>
      </span>
      <span className="text-xs text-ink-3">{row.product}</span>
      <span className="font-mono text-xs break-all text-ink-3" title={tk.cols.bill}>
        {row.txnId}
      </span>
      {row.roundId && row.roundId !== row.txnId && <span className="font-mono text-xs break-all text-ink-3">{fmt(tk.round, { id: row.roundId })}</span>}
    </div>
  );
}

/** Ask AMB for the replay, then a link that opens it (a new tab only ever opens from staff's own click). */
function ReplayButton({ id, replay, onReplay }: { id: number; replay: Replay | undefined; onReplay: (id: number) => void }) {
  const tk = useI18n().t.admin.content.games.check;
  if (replay?.state === "ready")
    return (
      <a href={replay.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
        {tk.replayOpen}
        <ExternalLink className="size-4" aria-hidden="true" />
      </a>
    );
  return (
    <Button size="sm" variant="secondary" loading={replay?.state === "loading"} title={tk.replayHint} onClick={() => onReplay(id)}>
      {replay?.state !== "loading" && <PlayCircle className="size-4" aria-hidden="true" />}
      {tk.replay}
    </Button>
  );
}
