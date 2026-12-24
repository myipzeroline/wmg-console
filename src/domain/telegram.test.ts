import { describe, expect, test } from "vitest";
import { GIVE_UP_AFTER, agentLowText, cleanTelegramContact, escapeHtml, isBotToken, isChatId, retryDelay, transferStuckText } from "./telegram";

describe("the admin's Telegram on the settings page", () => {
  test("a username however it is typed, an invite link as it is, empty for none", () => {
    for (const typed of ["winmega_support", "@winmega_support", "t.me/winmega_support", "https://t.me/winmega_support", " https://telegram.me/winmega_support/ "])
      expect(cleanTelegramContact(typed), typed).toBe("@winmega_support");
    expect(cleanTelegramContact("https://t.me/+AbCdEf123456")).toBe("https://t.me/+AbCdEf123456");
    expect(cleanTelegramContact("")).toBe("");
    expect(cleanTelegramContact(undefined)).toBe("");
  });

  test("anything else is refused: too short, a digit first, spaces, other sites", () => {
    for (const typed of ["abc", "@1winmega", "win mega", "https://line.me/R/ti/p/@genz", "https://t.me/", "@" + "a".repeat(33)])
      expect(cleanTelegramContact(typed), typed).toBeNull();
  });
});

describe("Telegram settings", () => {
  test("knows a bot token and a chat id when it sees one", () => {
    expect(isBotToken("123456789:TEST_token_not_real_0000000000000000")).toBe(true);
    expect(isBotToken("123456789:short")).toBe(false);
    expect(isBotToken("bot123:TEST_token_not_real_0000000000000000")).toBe(false);
    expect(isChatId("-1001234567890")).toBe(true);
    expect(isChatId("123456789")).toBe(true);
    expect(isChatId("@pussymobi_deposits")).toBe(true);
    expect(isChatId("12")).toBe(false);
    expect(isChatId("https://t.me/x")).toBe(false);
  });
});

describe("messages", () => {
  test("text is escaped for Telegram's HTML", () => {
    expect(escapeHtml(`<b>"A&B"</b>`)).toBe("&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;");
  });
});

describe("Pussy888 and 918Kiss alerts", () => {
  test("an agent running low says how much is left against the line staff set", () => {
    const text = agentLowText({ game: "918Kiss", balance: 1_000_00, credits: "100.00", line: 10_000_00 });
    expect(text).toContain("<b>เครดิตเอเย่นต์ 918Kiss เหลือน้อย</b>");
    // 100 game credits are 1,000 site credits: $100 at 10 credits a dollar.
    expect(text).toContain("เหลือ <b>$100.00</b> (100.00 เครดิตในเกมส์) ต่ำกว่าที่ตั้งไว้ $1,000.00");
  });

  test("a move the game has not confirmed: which way, how much, whose (masked), and its order number to copy", () => {
    const text = transferStuckText({ game: "Pussy888", orderId: "01a2<b>", amount: -500_00, phone: "0812345678", at: Date.UTC(2026, 11, 21, 7, 51) });
    expect(text).toContain("โยกเงิน Pussy888 รอผลจากเกมส์</b> <code>01a2&lt;b&gt;</code>");
    expect(text).toContain("ออกจากเกมส์ <b>$50.00</b>");
    expect(text).not.toContain("0812345678");
  });
});

describe("sending again after a failure", () => {
  test("waits longer each time, at most ten minutes, then gives up", () => {
    expect(retryDelay(1)).toBe(5_000);
    expect(retryDelay(2)).toBeGreaterThan(retryDelay(1));
    expect(retryDelay(50)).toBe(10 * 60_000);
    expect(GIVE_UP_AFTER).toBeGreaterThan(5);
  });
});
