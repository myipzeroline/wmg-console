/**
 * The live chat on the member site (settings › site.liveChat): a chat provider's widget, kept as its script's
 * https address and its data-… settings only, never as the HTML staff paste. The member site builds the tag itself
 * (wmg-app src/lib/live-chat.ts checks the same shape again), so the settings page can't put code of its own on
 * the members' pages: no inline script, no event handlers, no other tags.
 */

export type LiveChat = { src: string; attrs: Record<string, string> };

/** data-… names and the values kept with them: plain text that can't leave its quotes. */
export const LIVE_CHAT_ATTR = /^data-[a-z0-9-]{1,40}$/;
export const LIVE_CHAT_VALUE = /^[^<>"'`]{0,200}$/;
const MAX_ATTRS = 10;

/** An https address with no user or password in it, or null. */
function httpsAddress(text: string): string | null {
  if (text.length > 500) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * What staff paste (the provider's <script …></script>, or just its https address) as kept: its address and
 * data-… settings (anything else on the tag is dropped); null for none; "invalid" when it is no such tag.
 */
export function cleanLiveChat(input: unknown): LiveChat | null | "invalid" {
  const text = String(input ?? "").trim();
  if (!text) return null;
  if (text.length > 2000) return "invalid";
  if (!text.startsWith("<")) {
    const src = httpsAddress(text);
    return src ? { src, attrs: {} } : "invalid";
  }
  // One tag, nothing inside it: <script …></script>.
  const tag = /^<script\b([^>]*)>\s*<\/script>$/i.exec(text);
  if (!tag) return "invalid";
  const found = new Map<string, string>();
  for (const m of tag[1].matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    found.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? "");
  }
  const src = httpsAddress(found.get("src") ?? "");
  if (!src) return "invalid";
  const attrs: Record<string, string> = {};
  for (const [name, value] of found) {
    if (!name.startsWith("data-")) continue;
    if (!LIVE_CHAT_ATTR.test(name) || !LIVE_CHAT_VALUE.test(value) || Object.keys(attrs).length >= MAX_ATTRS) return "invalid";
    attrs[name] = value;
  }
  return { src, attrs };
}

/** The tag again, as the settings field shows it: <script src="…" data-…="…" defer></script>; "" for none. */
export function liveChatSnippet(chat: LiveChat | null | undefined): string {
  if (!chat) return "";
  const attrs = Object.entries(chat.attrs).map(([name, value]) => ` ${name}="${value}"`);
  return `<script src="${chat.src}"${attrs.join("")} defer></script>`;
}
