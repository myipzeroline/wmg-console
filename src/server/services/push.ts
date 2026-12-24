import "server-only";
import {
  audienceKey,
  broadcastMessage,
  parseAudience,
  PUSH_GIVE_UP_AFTER,
  pushLang,
  pushMessage,
  pushRetryDelay,
  type Audience,
  type BroadcastTexts,
  type PushKind,
  type PushMessage,
  type PushVars,
  broadcastWords,
} from "@/domain/push";
import { json, q, q1, run, tolerateMissingColumn, tolerateMissingTable } from "@/server/db";
import { bkkDay } from "@/domain/promo-rules";
import { getSetting } from "./settings";
import { memberSiteUrl } from "@/server/member-site";
import { sendWebPush, vapidKeysValid, type Vapid } from "@/server/push/web-push";
import { audit } from "./audit";

/*
 * Phone notifications to members. The member site keeps each device that turned them on (push_subscriptions);
 * this side decides what to say and sends: money decided for a member (queued in push_outbox inside the same
 * transaction, sent by the scheduler, tried again while the push service is down) and broadcasts staff write
 * (push_broadcasts, sent in batches). Without the VAPID keys in the environment nothing is queued or sent.
 */

let checked: { key: string; config: Vapid | null } | null = null;

/** The site's VAPID keys (WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY; the member site has the same public key). */
export function pushConfig(): Vapid | null {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.WEB_PUSH_SUBJECT?.trim() || memberSiteUrl() || "mailto:admin@localhost";
  const key = `${publicKey}|${privateKey}|${subject}`;
  if (checked?.key !== key)
    checked = { key, config: publicKey && privateKey && vapidKeysValid({ publicKey, privateKey }) ? { publicKey, privateKey, subject } : null };
  return checked.config;
}

/**
 * Queue a notification for a member, when push is set up and the member turned it on on some device. Call it
 * inside the transaction that decided what it says, so both stand or fall together; `dedupe` keeps it to once.
 */
export async function queuePush(userId: number, kind: PushKind, vars: PushVars, dedupe: string, now = Date.now()) {
  if (!pushConfig()) return;
  // Before migration 24 there are no tables: nothing to queue.
  await tolerateMissingTable(
    () =>
      run(
        `INSERT IGNORE INTO push_outbox (user_id, kind, dedupe, vars, status, attempts, next_at, created_at)
         SELECT ?, ?, ?, ?, 'pending', 0, ?, ? FROM DUAL WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = ?)`,
        userId,
        kind,
        dedupe.slice(0, 80),
        JSON.stringify(vars),
        now,
        now,
        userId,
      ),
    undefined,
  );
}

type SubRow = { id: number; endpoint: string; p256dh: string; auth: string; locale: string; failures: number };
type Delivery = { state: "sent" | "gone" | "retry"; error?: string };

/** A device that keeps failing this many times in a row is forgotten. */
const MAX_FAILURES = 20;

/** One message to one device: sent, gone (the device is forgotten now), or to try again. */
async function deliver(s: SubRow, message: PushMessage, vapid: Vapid, opts: { urgency: "normal" | "high"; ttl: number }): Promise<Delivery> {
  const lang = pushLang(s.locale);
  const r = await sendWebPush(s, { ...message, lang }, vapid, { ...opts, topic: message.tag });
  if (r.ok) {
    if (Number(s.failures) > 0) await run("UPDATE push_subscriptions SET failures = 0 WHERE id = ?", s.id);
    return { state: "sent" };
  }
  if (r.gone || Number(s.failures) + 1 >= MAX_FAILURES) {
    await run("DELETE FROM push_subscriptions WHERE id = ?", s.id);
    return { state: "gone", error: r.error };
  }
  await run("UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?", s.id);
  return { state: "retry", error: r.error };
}

/** Ten devices at a time. */
async function inBatches<T, R>(items: T[], fn: (item: T) => Promise<R>, size = 10): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const SUB_COLUMNS = "s.id, s.endpoint, s.p256dh, s.auth, s.locale, s.failures";

/** Member notifications due: each to every device of the member; one that reached a device is done. */
export async function sendPushTick(now = Date.now()): Promise<number> {
  const vapid = pushConfig();
  if (!vapid) return 0;
  const rows = await q<{ id: number; user_id: number; kind: PushKind; vars: string; attempts: number }>(
    "SELECT id, user_id, kind, vars, attempts FROM push_outbox WHERE status = 'pending' AND next_at <= ? ORDER BY id LIMIT 50",
    now,
  );
  let sent = 0;
  for (const r of rows) {
    const vars = json.parse<PushVars>(r.vars, { amount: 0 });
    const subs = await q<SubRow>(`SELECT ${SUB_COLUMNS} FROM push_subscriptions s WHERE s.user_id = ?`, r.user_id);
    // Money news: right away, and still worth showing for a day if the phone is off.
    const results = await inBatches(subs, (s) => deliver(s, pushMessage(r.kind, vars, pushLang(s.locale)), vapid, { urgency: "high", ttl: 86_400 }));
    const attempts = Number(r.attempts) + 1;
    const at = Date.now();
    const error = results.find((x) => x.error)?.error ?? null;
    if (results.some((x) => x.state === "sent") || !results.some((x) => x.state === "retry")) {
      await run(
        "UPDATE push_outbox SET status = 'sent', sent_at = ?, attempts = ?, error = ? WHERE id = ?",
        at,
        attempts,
        results.length ? null : "no device",
        r.id,
      );
      sent++;
      continue;
    }
    await run(
      "UPDATE push_outbox SET status = ?, attempts = ?, next_at = ?, error = ? WHERE id = ?",
      attempts >= PUSH_GIVE_UP_AFTER ? "failed" : "pending",
      attempts,
      at + pushRetryDelay(attempts),
      error?.slice(0, 255) ?? null,
      r.id,
    );
  }
  return sent;
}

const DAY = 86_400_000;

/**
 * SQL that keeps the devices of the members a broadcast is for, as of `now`. VIP levels and the welcome missions
 * come from the activities settings as they are; a group whose feature is off reaches no one.
 */
async function audienceFilter(a: Audience, now: number): Promise<[string, unknown[]]> {
  switch (a.kind) {
    case "all":
      return ["", []];
    case "away":
      // Members who deposited before, but not in the last `days` days (never-depositors have no MAX: left out).
      return [
        "AND (SELECT MAX(COALESCE(d.reviewed_at, d.created_at)) FROM deposits d WHERE d.user_id = s.user_id AND d.status = 'approved') <= ?",
        [now - a.days * DAY],
      ];
    case "nodeposit":
      return ["AND s.user_id IN (SELECT u.id FROM users u WHERE u.role = 'member' AND u.first_deposit_at IS NULL AND u.created_at <= ?)", [now - a.days * DAY]];
    case "points":
      return ["AND (SELECT p.points FROM member_points p WHERE p.user_id = s.user_id) >= ?", [a.min]];
    case "birthday":
      return ["AND (SELECT SUBSTRING(u.birth_date, 6, 2) FROM users u WHERE u.id = s.user_id) = ?", [bkkDay(now).slice(5, 7)]];
    case "welcome": {
      const { welcome } = await getSetting("activities");
      if (!welcome.enabled) return ["AND 1 = 0", []];
      return [
        "AND s.user_id IN (SELECT u.id FROM users u WHERE u.role = 'member' AND u.created_at >= ? AND NOT EXISTS (SELECT 1 FROM member_welcome w WHERE w.user_id = u.id))",
        [welcome.withinDays > 0 ? now - welcome.withinDays * DAY : 0],
      ];
    }
    case "vipnear": {
      // Lifetime wagers (game_daily_stats, as the levels count them) in the last stretch before a level: from
      // `pct`% of its threshold (and past the level below) up to it.
      const { levels } = await getSetting("activities");
      if (!levels.enabled || levels.tiers.length < 2) return ["AND 1 = 0", []];
      const bands = levels.tiers.slice(1).map((t, i) => [Math.max(levels.tiers[i].minBets, Math.ceil((t.minBets * a.pct) / 100)), t.minBets]);
      return [
        `AND s.user_id IN (SELECT w.user_id FROM (SELECT g.user_id, SUM(g.bets) AS b FROM game_daily_stats g WHERE g.user_id IN (SELECT user_id FROM push_subscriptions) GROUP BY g.user_id) w WHERE ${bands.map(() => "(w.b >= ? AND w.b < ?)").join(" OR ")})`,
        bands.flat(),
      ];
    }
  }
}

const BATCH = 300;

/** The oldest broadcast being sent: its next batch of devices. Sent once each; devices that are gone are forgotten. */
export async function sendBroadcastTick(now = Date.now()): Promise<number> {
  const vapid = pushConfig();
  if (!vapid) return 0;
  const b = await q1<{ id: number; texts: string; link: string; audience: string; cursor_id: number; created_at: number }>(
    "SELECT id, texts, link, audience, cursor_id, created_at FROM push_broadcasts WHERE status = 'sending' ORDER BY id LIMIT 1",
  );
  if (!b) return 0;
  const audience = parseAudience(b.audience) ?? { kind: "all" };
  const texts = json.parse<BroadcastTexts>(b.texts, {});
  // The audience as it stood when staff sent it, not as it drifts while the batches go out.
  const [filter, params] = await audienceFilter(audience, Number(b.created_at));
  const subs = await q<SubRow>(`SELECT ${SUB_COLUMNS} FROM push_subscriptions s WHERE s.id > ? ${filter} ORDER BY s.id LIMIT ?`, b.cursor_id, ...params, BATCH);
  const results = await inBatches(
    subs,
    (s) => deliver(s, broadcastMessage(b.id, texts, b.link, pushLang(s.locale)), vapid, { urgency: "normal", ttl: 12 * 3600 }),
    20,
  );
  const sent = results.filter((x) => x.state === "sent").length;
  const last = subs.at(-1)?.id ?? b.cursor_id;
  const done = subs.length < BATCH;
  await run(
    `UPDATE push_broadcasts SET cursor_id = ?, sent = sent + ?, failed = failed + ?${done ? ", status = 'done', finished_at = ?" : ""} WHERE id = ? AND status = 'sending'`,
    last,
    sent,
    results.length - sent,
    ...(done ? [now] : []),
    b.id,
  );
  return sent;
}

/** Whether there is anything to send now: one cheap query for the scheduler's quick watch. */
export async function pushWaiting(now = Date.now()): Promise<boolean> {
  if (!pushConfig()) return false;
  const r = await tolerateMissingTable(
    () =>
      q1<{ w: number }>(
        "SELECT (EXISTS (SELECT 1 FROM push_outbox WHERE status = 'pending' AND next_at <= ?) OR EXISTS (SELECT 1 FROM push_broadcasts WHERE status = 'sending')) AS w",
        now,
      ),
    undefined,
  );
  return Number(r?.w) === 1;
}

/* ---------- the back office's page ---------- */

/** Members with notifications on that a broadcast to `audience` would reach now. */
export async function audienceSize(audience: Audience, now = Date.now()): Promise<number> {
  const [filter, params] = await audienceFilter(audience, now);
  // A group whose table or column a newer migration adds reaches no one until it has run.
  const r = await tolerateMissingColumn(
    () => tolerateMissingTable(() => q1<{ n: number }>(`SELECT COUNT(DISTINCT s.user_id) AS n FROM push_subscriptions s WHERE 1 = 1 ${filter}`, ...params), undefined),
    undefined,
  );
  return Number(r?.n ?? 0);
}

export async function createBroadcast(
  actor: { id: number; ip: string | null },
  b: { texts: BroadcastTexts; link: string; audience: Audience },
  now = Date.now(),
): Promise<number> {
  const id = (
    await run(
      "INSERT INTO push_broadcasts (texts, link, audience, status, cursor_id, sent, failed, created_by, created_at) VALUES (?, ?, ?, 'sending', 0, 0, 0, ?, ?)",
      JSON.stringify(b.texts),
      b.link,
      audienceKey(b.audience),
      actor.id,
      now,
    )
  ).lastId;
  await audit(actor.id, "push.broadcast", `push_broadcast:${id}`, { title: broadcastWords(b.texts).title, audience: audienceKey(b.audience), link: b.link }, now, actor.ip);
  return id;
}

export async function cancelBroadcast(id: number, actor: { id: number; ip: string | null }, now = Date.now()): Promise<boolean> {
  const changed = (await run("UPDATE push_broadcasts SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'sending'", now, id)).changes;
  if (changed) await audit(actor.id, "push.broadcast.cancel", `push_broadcast:${id}`, undefined, now, actor.ip);
  return changed > 0;
}

export interface BroadcastSummary {
  id: number;
  title: string;
  audience: string;
  link: string;
  status: "sending" | "done" | "cancelled";
  sent: number;
  failed: number;
  by: string | null;
  createdAt: number;
}

export interface PushView {
  /** the VAPID keys are set and belong together */
  ready: boolean;
  /** migration 24 has run */
  installed: boolean;
  members: number;
  devices: number;
  waiting: number;
  failed: number;
  broadcasts: BroadcastSummary[];
  /** what the groups need: VIP levels and the welcome missions on, and the shop's cheapest item (points) */
  groups: { levels: boolean; welcome: boolean; shopMin: number | null };
}

export async function pushView(): Promise<PushView> {
  const ready = !!pushConfig();
  const { levels, welcome, shop } = await getSetting("activities");
  const prices = shop.items.filter((i) => i.active).map((i) => i.points);
  const groups = { levels: levels.enabled && levels.tiers.length > 1, welcome: welcome.enabled, shopMin: shop.enabled && prices.length > 0 ? Math.min(...prices) : null };
  const counts = await tolerateMissingTable(
    () =>
      q1<{ members: number; devices: number; waiting: number; failed: number }>(
        `SELECT (SELECT COUNT(DISTINCT user_id) FROM push_subscriptions) AS members, (SELECT COUNT(*) FROM push_subscriptions) AS devices,
                (SELECT COUNT(*) FROM push_outbox WHERE status = 'pending') AS waiting, (SELECT COUNT(*) FROM push_outbox WHERE status = 'failed') AS failed`,
      ),
    null,
  );
  if (!counts) return { ready, installed: false, members: 0, devices: 0, waiting: 0, failed: 0, broadcasts: [], groups };
  const rows = await q<{
    id: number;
    texts: string;
    audience: string;
    link: string;
    status: BroadcastSummary["status"];
    sent: number;
    failed: number;
    by: string | null;
    created_at: number;
  }>(
    `SELECT b.id, b.texts, b.audience, b.link, b.status, b.sent, b.failed, e.name AS \`by\`, b.created_at
     FROM push_broadcasts b LEFT JOIN employees e ON e.id = b.created_by ORDER BY b.id DESC LIMIT 20`,
  );
  return {
    ready,
    installed: true,
    members: Number(counts.members),
    devices: Number(counts.devices),
    waiting: Number(counts.waiting),
    failed: Number(counts.failed),
    broadcasts: rows.map((r) => ({
      id: Number(r.id),
      title: broadcastWords(json.parse<BroadcastTexts>(r.texts, {})).title,
      audience: r.audience,
      link: r.link,
      status: r.status,
      sent: Number(r.sent),
      failed: Number(r.failed),
      by: r.by,
      createdAt: Number(r.created_at),
    })),
    groups,
  };
}
