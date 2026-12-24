import "server-only";
import { io } from "next/cache";
import { telegramView } from "@/server/services/telegram";
import { requireEmployee } from "@/server/session";

/** The Telegram page: the settings without the token, and how the message queue stands. */
export async function getTelegramPage() {
  await requireEmployee("settings.manage");
  await io();
  return telegramView();
}

export type TelegramPage = Awaited<ReturnType<typeof getTelegramPage>>;
