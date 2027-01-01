"use client";

import { ArrowRight, BanknoteArrowDown, BanknoteArrowUp, Bell, BellOff, CircleCheck, Landmark, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { BankLogo } from "@/components/admin/bank-logo";
import { useSetLiveCounts } from "@/components/admin/live-counts";
import { isUnder } from "@/components/admin/nav-items";
import { money } from "@/domain/confirm";
import { alertHref, freshAlerts, needsStaff, stillUp, type AlertKind, type MoneyAlert } from "@/domain/money-alerts";
import { useI18n } from "@/i18n/client";
import { stripLocale } from "@/i18n/config";
import { fmt, formatClock } from "@/i18n/format";
import { cn } from "@/lib/cn";
import { staffAlertsAction } from "@/server/actions/admin";

/*
 * Finance staff's alerts, on every back-office page: a card for each deposit or withdrawal that comes in,
 * at the top right above everything (an open window included), with its amount, who and how, and a button
 * that opens it on its list. Cards staff act on stay until the item is handled, by anyone, or closed; a
 * deposit credited by itself is news and goes by itself. A chime per kind, which staff may turn off, and,
 * when they allow it, the computer's own notifications while the back office is not the tab in view.
 *
 * What waits is asked every 10 seconds while the tab is in view (every 30 behind other tabs): the counts go
 * to the menus, so one a colleague finished drops off at once, and the list in view is drawn again.
 */

const EVERY_VISIBLE = 10_000;
const EVERY_HIDDEN = 30_000;
/** Cards on screen at once; the rest are counted under them. */
const SHOWN = 4;
/** How long a credited deposit's card stays (the pointer on it holds it). */
const NEWS_MS = 8_000;

/* ---------- what staff chose: sound, the computer's notifications (this browser) ---------- */

type Prefs = { sound: boolean; desktop: boolean };
const PREFS_KEY = "genz-console.alerts";
const prefsListeners = new Set<() => void>();
const readPrefs = (raw: string): Prefs => {
  try {
    const v = JSON.parse(raw || "{}") as Partial<Prefs>;
    return { sound: v.sound !== false, desktop: v.desktop === true };
  } catch {
    return { sound: true, desktop: false };
  }
};
const prefsStore = {
  subscribe(fn: () => void) {
    prefsListeners.add(fn);
    window.addEventListener("storage", fn);
    return () => {
      prefsListeners.delete(fn);
      window.removeEventListener("storage", fn);
    };
  },
  snapshot: () => window.localStorage.getItem(PREFS_KEY) ?? "",
  server: () => "",
  write(p: Prefs) {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    for (const fn of prefsListeners) fn();
  },
};
const usePrefs = () => readPrefs(useSyncExternalStore(prefsStore.subscribe, prefsStore.snapshot, prefsStore.server));

/** The items this tab has seen, so a reload raises nothing old (sessionStorage: this tab only). */
const SEEN_KEY = "genz-console.alerts.seen";
const readSeen = (): string[] | null => {
  try {
    const v = window.sessionStorage.getItem(SEEN_KEY);
    return v ? (JSON.parse(v) as string[]) : null;
  } catch {
    return null;
  }
};
const writeSeen = (keys: string[]) => {
  try {
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify(keys));
  } catch {
    // private mode: alerts still work, a reload just learns again
  }
};

/* ---------- sound ---------- */

/** Notes per kind: money in rises, money out falls, a deposit credited by itself is one soft note. */
const TUNE: Record<AlertKind, number[]> = { deposit: [880, 1320], notice: [880, 1320], credited: [1175], withdrawal: [1320, 988, 784] };
/** The most pressing kind in a batch sets the tune. */
const URGENCY: AlertKind[] = ["withdrawal", "deposit", "notice", "credited"];

/** Made on the spot (no sound file). Browsers keep it silent until the page has been used. */
function chime(kind: AlertKind) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const start = ctx.currentTime;
    TUNE[kind].forEach((hz, i) => {
      const at = start + i * 0.17;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(kind === "credited" ? 0.1 : 0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.3);
    });
    window.setTimeout(() => void ctx.close(), 1200);
  } catch {
    // no audio here: the cards still show
  }
}

/* ---------- the alerts ---------- */

const LOOK: Record<AlertKind, { icon: LucideIcon; tile: string; bar: string }> = {
  deposit: { icon: BanknoteArrowDown, tile: "bg-success-soft text-success", bar: "bg-success" },
  notice: { icon: Landmark, tile: "bg-brand-soft text-brand", bar: "bg-brand" },
  credited: { icon: CircleCheck, tile: "bg-success-soft text-success", bar: "bg-success" },
  withdrawal: { icon: BanknoteArrowUp, tile: "bg-warning-soft text-warning", bar: "bg-warning" },
};

const SAMPLE: MoneyAlert = { key: "sample", kind: "deposit", id: 0, amount: 100_00, at: 0, who: null, gateway: null, bank: null, account: null };

export function StaffAlerts() {
  const { t } = useI18n();
  const a = t.admin.shell.alerts;
  const router = useRouter();
  const pathname = usePathname();
  const setLive = useSetLiveCounts();
  const prefs = usePrefs();
  const [shown, setShown] = useState<MoneyAlert[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const last = useRef<{ deposits: number; withdrawals: number } | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  /** Who and how, in one line: the member, and the gateway, the bank transfer, or the account to pay. */
  const describe = (x: MoneyAlert) => {
    const how =
      x.kind === "withdrawal"
        ? [
            x.bank ? ((t.ledger.banks as Record<string, { short: string } | undefined>)[x.bank]?.short ?? x.bank.toUpperCase()) : null,
            x.account ? `•${x.account}` : null,
          ]
            .filter(Boolean)
            .join(" ")
        : x.kind === "notice"
          ? null
          : (x.gateway ?? (x.kind === "credited" ? a.lineMatched : a.bankTransfer));
    return [x.who, how].filter(Boolean).join(" · ");
  };

  /** The computer's own notifications, when staff allowed them and the back office is behind other tabs. */
  const notifyComputer = (alerts: MoneyAlert[]) => {
    if (!prefs.desktop || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const x of alerts) {
      try {
        const n = new Notification(`${a.kinds[x.kind]} ${money(x.amount)}`, { body: describe(x), tag: x.key, icon: "/api/brand-icon" });
        n.onclick = () => {
          window.focus();
          router.push(alertHref(x));
          n.close();
        };
      } catch {
        // some browsers allow them only from a service worker: the cards and the sound still do
      }
    }
  };

  // What one check's answer does. An effect event: it reads this render's page and choices, while the
  // checking below keeps one timer for the whole visit.
  const onAnswer = useEffectEvent((r: { deposits: number; withdrawals: number; at: number; items: MoneyAlert[] }) => {
    setLive({ deposits: r.deposits, withdrawals: r.withdrawals, at: r.at });
    setWaiting(r.deposits + r.withdrawals);
    const before = last.current;
    last.current = { deposits: r.deposits, withdrawals: r.withdrawals };
    const { fresh, seen } = freshAlerts(readSeen(), r.items);
    writeSeen(seen);
    setShown((list) => {
      const kept = stillUp(list, r.items).filter((x) => !fresh.some((f) => f.key === x.key));
      return [...fresh, ...kept];
    });
    const page = stripLocale(pathname ?? "");
    if (fresh.length > 0) {
      const top = URGENCY.find((k) => fresh.some((f) => f.kind === k)) ?? "deposit";
      if (prefs.sound) chime(top);
      if (document.visibilityState === "hidden") notifyComputer(fresh.slice(0, 3));
      // The lists and the counts show them too.
      router.refresh();
      return;
    }
    // Fewer waiting: a colleague finished some. The list in view is drawn again without them.
    if (before && ((r.deposits < before.deposits && isUnder(page, "/deposits")) || (r.withdrawals < before.withdrawals && isUnder(page, "/withdrawals"))))
      router.refresh();
  });

  useEffect(() => {
    let stopped = false;
    let busy = false;
    let timer = 0;
    const check = async () => {
      if (stopped || busy) return;
      busy = true;
      const r = await staffAlertsAction().catch(() => null);
      busy = false;
      if (stopped) return;
      if (r?.ok) onAnswer(r);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), document.visibilityState === "visible" ? EVERY_VISIBLE : EVERY_HIDDEN);
    };
    // Back to the tab: ask at once rather than at the next turn.
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    void check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Re-enter the top layer on every change, so the cards stay above an open window (as the toasts do).
  useEffect(() => {
    const el = layer.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (shown.length > 0) el.showPopover();
  }, [shown]);

  const close = (key: string) => setShown((list) => list.filter((x) => x.key !== key));

  const settingsId = "money-alert-settings";
  const desktopOn = prefs.desktop && permission === "granted";
  const allowDesktop = async (on: boolean) => {
    if (!on) return prefsStore.write({ ...prefs, desktop: false });
    if (typeof Notification === "undefined") return setPermission("unsupported");
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPermission(p);
    prefsStore.write({ ...prefs, desktop: p === "granted" });
  };
  const tryIt = () => {
    if (prefs.sound) chime("deposit");
    setShown((list) => [{ ...SAMPLE, at: Date.now(), who: a.sample }, ...list.filter((x) => x.key !== SAMPLE.key)]);
  };
  const extra = shown.length - SHOWN;

  return (
    <>
      <button
        type="button"
        popoverTarget={settingsId}
        aria-label={waiting > 0 ? fmt(a.bellWaiting, { n: waiting }) : a.bell}
        onClick={() => setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission)}
        className="relative grid size-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-panel hover:text-ink"
      >
        {prefs.sound ? <Bell className="size-5" aria-hidden="true" /> : <BellOff className="size-5" aria-hidden="true" />}
        {waiting > 0 && (
          <span className="tnum absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-gold px-1 text-center text-[12px] leading-5 font-semibold text-ink">
            {waiting > 99 ? "99+" : waiting}
          </span>
        )}
      </button>
      <div
        id={settingsId}
        popover="auto"
        className="fixed inset-auto top-14 right-4 m-0 w-80 rounded-card border border-line bg-surface p-4 text-ink shadow-float"
      >
        <p className="text-sm font-semibold">{a.settings}</p>
        <div className="mt-3 flex flex-col gap-3">
          <Toggle label={a.sound} hint={a.soundHint} on={prefs.sound} onChange={(on) => prefsStore.write({ ...prefs, sound: on })} />
          <Toggle
            label={a.desktop}
            hint={permission === "denied" ? a.desktopDenied : permission === "unsupported" ? a.desktopUnsupported : a.desktopHint}
            warn={permission === "denied" || permission === "unsupported"}
            on={desktopOn}
            onChange={(on) => void allowDesktop(on)}
          />
        </div>
        <button type="button" onClick={tryIt} className="mt-4 h-9 w-full rounded-control border border-line-strong text-sm font-medium hover:bg-panel">
          {a.test}
        </button>
      </div>

      <div ref={layer} popover="manual" role="region" aria-label={a.region} aria-live="polite" className="money-alerts">
        <div className="flex flex-col gap-2">
          {shown.length > 1 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShown([])}
                className="rounded-full bg-surface/95 px-3 py-1 text-xs font-medium text-ink-2 shadow-card ring-1 ring-line hover:text-ink"
              >
                {a.closeAll}
              </button>
            </div>
          )}
          {shown.slice(0, SHOWN).map((x) => (
            <AlertCard key={x.key} alert={x} line={describe(x)} onClose={() => close(x.key)} />
          ))}
          {extra > 0 && (
            <p className="rounded-card bg-surface/95 px-4 py-2 text-center text-xs font-medium text-ink-2 shadow-card ring-1 ring-line">
              {fmt(a.more, { n: extra })}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

/** One deposit or withdrawal that came in: what it is, how much, who and how, and the way to it. */
function AlertCard({ alert: x, line, onClose }: { alert: MoneyAlert; line: string; onClose: () => void }) {
  const { t } = useI18n();
  const a = t.admin.shell.alerts;
  const look = LOOK[x.kind];
  const Icon = look.icon;
  const [held, setHeld] = useState(false);
  const goes = !needsStaff(x.kind) || x.key === SAMPLE.key;
  // News (and the sample) goes by itself unless the pointer holds it; what staff act on stays.
  const closeNow = useEffectEvent(onClose);
  useEffect(() => {
    if (!goes || held) return;
    const timer = window.setTimeout(() => closeNow(), NEWS_MS);
    return () => window.clearTimeout(timer);
  }, [goes, held]);
  return (
    <div
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      className="relative flex animate-toast-in gap-3 overflow-hidden rounded-card border border-line bg-surface py-3 pr-2 pl-4 shadow-float"
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", look.bar)} aria-hidden="true" />
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-full", look.tile)}>
        <Icon className="size-5" strokeWidth={1.9} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 truncate text-sm font-semibold text-ink">{a.kinds[x.kind]}</p>
          <span className="tnum ml-auto shrink-0 text-xs text-ink-3">{formatClock(x.at)}</span>
        </div>
        <p className="tnum mt-0.5 text-xl leading-tight font-semibold text-ink">{money(x.amount)}</p>
        {line && (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2">
            {x.bank && <BankLogo code={x.bank} size={16} className="rounded-sm" />}
            <span className="min-w-0 truncate">{line}</span>
          </p>
        )}
        {x.key !== SAMPLE.key && (
          <Link
            href={alertHref(x)}
            onClick={onClose}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-control bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/90"
          >
            {a.open[x.kind]}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t.common.closeNotification}
        className="grid size-8 shrink-0 place-items-center self-start rounded-full text-ink-3 hover:bg-panel hover:text-ink"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function Toggle({ label, hint, on, warn = false, onChange }: { label: string; hint: string; on: boolean; warn?: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className={cn("text-xs", warn ? "text-warning" : "text-ink-3")}>{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={cn(
          "inline-flex h-7 w-12 shrink-0 items-center rounded-full px-0.5 transition-colors",
          on ? "justify-end bg-success" : "justify-start bg-ink-3",
        )}
      >
        <span className="size-6 rounded-full bg-white shadow-card" />
      </button>
    </div>
  );
}
