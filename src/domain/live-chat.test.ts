import { describe, expect, test } from "vitest";
import { cleanLiveChat, liveChatSnippet } from "./live-chat";

const PASTED = `<script src="https://chat.example.com/widget.js" data-widget-key="wk_0123456789abcdef01234567" defer></script>`;

describe("the live chat staff paste on the settings page", () => {
  test("the provider's tag as pasted keeps its https address and its data settings", () => {
    expect(cleanLiveChat(PASTED)).toEqual({ src: "https://chat.example.com/widget.js", attrs: { "data-widget-key": "wk_0123456789abcdef01234567" } });
  });

  test("single quotes, line breaks and the address alone are read the same way", () => {
    expect(cleanLiveChat(`<script\n  src='https://chat.example.com/w.js'\n  data-id='7'\n  async></script>`)).toEqual({ src: "https://chat.example.com/w.js", attrs: { "data-id": "7" } });
    expect(cleanLiveChat(" https://chat.example.com/w.js ")).toEqual({ src: "https://chat.example.com/w.js", attrs: {} });
  });

  test("nothing means no chat", () => {
    for (const empty of ["", "   ", null, undefined]) expect(cleanLiveChat(empty)).toBeNull();
  });

  test("only the address and data settings are kept: an event handler or any other attribute is dropped", () => {
    expect(cleanLiveChat(`<script src="https://chat.example.com/w.js" onload="alert(1)" type="module" data-x="1"></script>`)).toEqual({
      src: "https://chat.example.com/w.js",
      attrs: { "data-x": "1" },
    });
  });

  test.each([
    ["an address that isn't https", `<script src="http://chat.example.com/w.js"></script>`],
    ["a javascript: address", "javascript:alert(1)"],
    ["a tag with no address", `<script data-widget-key="wk_1"></script>`],
    ["code inside the tag", `<script>alert(1)</script>`],
    ["code after an address", `<script src="https://chat.example.com/w.js">alert(1)</script>`],
    ["two tags", `${PASTED}${PASTED}`],
    ["another kind of tag", `<img src="x" onerror="alert(1)">`],
    ["an address with a user and password", "https://user:pass@chat.example.com/w.js"],
    ["a data value that leaves its quotes", `<script src="https://chat.example.com/w.js" data-x="a>b"></script>`],
  ])("%s is refused", (_why, text) => {
    expect(cleanLiveChat(text)).toBe("invalid");
  });

  test("what is kept reads back as the tag the provider gave, for the settings field", () => {
    const chat = cleanLiveChat(PASTED);
    expect(chat).not.toBe("invalid");
    expect(liveChatSnippet(chat === "invalid" ? null : chat)).toBe(PASTED);
    expect(liveChatSnippet(null)).toBe("");
  });
});
