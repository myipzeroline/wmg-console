"use client";

import { RotateCcw, Send } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { useRun } from "@/components/admin/forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Badge, Card } from "@/components/ui/primitives";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { retryTelegramAction, saveTelegramAction, testTelegramAction } from "@/server/actions/admin";
import type { TelegramPage } from "@/server/data/telegram";

/**
 * Where the staff hear about deposits matched from bank notifications: a Telegram bot (its token typed in
 * once, kept sealed, never shown again) and the chats it writes to. A test sends to the chats at once.
 */
export function TelegramForm({ view }: { view: TelegramPage }) {
  const { t } = useI18n();
  const p = t.admin.content.telegram;
  const ask = useConfirm();
  const { pending, run } = useRun();
  const [v, setV] = useState({ enabled: view.enabled, token: "", clearToken: false, matchedChat: view.matchedChat, alertsChat: view.alertsChat });
  const onOff = (b: boolean) => (b ? t.common.on : t.common.off);

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4 p-5">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const answer = await ask({
              title: p.confirm,
              details: [
                [p.enabled, `${onOff(view.enabled)} → ${onOff(v.enabled)}`],
                [p.token, v.token ? p.tokenNew : v.clearToken ? p.tokenCleared : view.hasToken ? p.tokenKept : "-"],
                [p.matchedChat, `${view.matchedChat || "-"} → ${v.matchedChat || "-"}`],
                [p.alertsChat, `${view.alertsChat || "-"} → ${v.alertsChat || "-"}`],
              ],
            });
            if (answer.ok)
              run(
                () => saveTelegramAction(v),
                () => setV({ ...v, token: "", clearToken: false }),
              );
          }}
        >
          {!view.keyReady && <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning">{p.noKey}</p>}
          {view.hasToken && !view.tokenReadable && view.keyReady && (
            <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning">{p.unreadable}</p>
          )}
          <label className="inline-flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={v.enabled}
              onChange={(e) => setV({ ...v, enabled: e.target.checked })}
              className="size-4 accent-[var(--color-brand)]"
            />
            {p.enabled}
          </label>
          <Field label={p.token} htmlFor="tg-token" hint={p.tokenHint}>
            <Input
              id="tg-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={v.token}
              placeholder={view.hasToken ? p.tokenSet : "123456789:AA…"}
              onChange={(e) => setV({ ...v, token: e.target.value.trim(), clearToken: false })}
            />
          </Field>
          {view.hasToken && !v.token && (
            <label className="-mt-2 inline-flex items-center gap-2 text-sm text-ink-2">
              <input
                type="checkbox"
                checked={v.clearToken}
                onChange={(e) => setV({ ...v, clearToken: e.target.checked })}
                className="size-4 accent-[var(--color-brand)]"
              />
              {p.clearToken}
            </label>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={p.matchedChat} htmlFor="tg-matched">
              <Input
                id="tg-matched"
                inputMode="text"
                value={v.matchedChat}
                placeholder="-1001234567890"
                onChange={(e) => setV({ ...v, matchedChat: e.target.value.trim() })}
                className="tnum"
              />
            </Field>
            <Field label={p.alertsChat} htmlFor="tg-alerts" optional>
              <Input
                id="tg-alerts"
                inputMode="text"
                value={v.alertsChat}
                placeholder="-1009876543210"
                onChange={(e) => setV({ ...v, alertsChat: e.target.value.trim() })}
                className="tnum"
              />
            </Field>
          </div>
          <p className="text-sm text-ink-3">{p.chatHint}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={pending}>
              {p.save}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending || (!v.token && !view.tokenReadable) || !v.matchedChat}
              onClick={() => run(() => testTelegramAction(v))}
            >
              <Send className="size-4" aria-hidden="true" />
              {p.test}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="flex flex-col gap-3 p-5">
        <h2 className="font-semibold">{p.sendsTitle}</h2>
        <ul className="flex flex-col gap-1.5 text-sm text-ink-2">
          <li>{p.sendsMatched}</li>
          <li>{p.sendsReview}</li>
          <li>{p.sendsStaff}</li>
          <li>{p.sendsGames}</li>
        </ul>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
          <span className="font-medium">{p.queue}</span>
          <Badge tone={view.waiting > 0 ? "brand" : "neutral"}>{fmt(p.waiting, { n: view.waiting })}</Badge>
          <Badge tone={view.failed > 0 ? "danger" : "neutral"}>{fmt(p.failed, { n: view.failed })}</Badge>
          {view.failed > 0 && (
            <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => retryTelegramAction())}>
              <RotateCcw className="size-4" aria-hidden="true" />
              {p.retry}
            </Button>
          )}
        </div>
        {view.lastError && <p className="text-xs break-all text-danger">{fmt(p.lastError, { error: view.lastError })}</p>}
      </Card>
    </div>
  );
}
