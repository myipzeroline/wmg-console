import { expect, test } from "vitest";
import { deviceOf, maskTyped } from "./report-text";

test("a browser's user agent as staff read it: the system and the app or browser", () => {
  expect(
    deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"),
  ).toBe("iOS · Safari");
  expect(deviceOf("Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")).toBe(
    "Android · Chrome",
  );
  expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0")).toBe(
    "Windows · Edge",
  );
  // LINE's and Facebook's own browsers say so: members often open the site from a chat.
  expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0")).toBe(
    "iOS · LINE",
  );
  expect(
    deviceOf("Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/th_TH;FBAV/400.0]"),
  ).toBe("Android · Facebook");
  expect(deviceOf("curl/8.4.0")).toBe("curl/8.4.0");
  expect(deviceOf(null)).toBe("-");
});

test("what someone typed to sign in, masked like a phone number for staff who may not contact members", () => {
  expect(maskTyped("0812345678")).toBe("081-xxx-5678");
  expect(maskTyped("012345678")).toBe("012-xxx-678");
  expect(maskTyped("somchai99")).toBe("so•••9");
  expect(maskTyped("ab")).toBe("•••");
  expect(maskTyped(null)).toBe("-");
});
