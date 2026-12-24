import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { abaSign, abaVerifyWebhook, abateleg, payinStateOf, toPayin } = await import("./abateleg");

// Golden values computed with abateleg's own code (src/security.js apiSignature, src/webhook.js signWebhook).
const SECRET = "sk_test_secret_123";
const HOOK = "whsec_test_ABCdef123456789012345678";
const BODY = JSON.stringify({ order_ref: "01a2-x", amount: "12.50", currency: "USD", account_id: 1 });
const EVENT = JSON.stringify({
  id: "evt_7_paid",
  type: "payment.paid",
  created_at: "2026-12-24T10:00:00.000Z",
  data: { id: "Q2x1", order_ref: "01a2-x", status: "paid", amount: "12.50", pay_amount: "12.49" },
});

describe("abateleg (ABA KHQR, matched from Telegram)", () => {
  test("signs requests as its Merchant API checks them", () => {
    expect(abaSign(SECRET, 1798080000, "n0nce_abc", "POST", "/v1/payments", BODY)).toBe("v1=7107daed7d07503d3cb63a844ea37aefb32b68ce4bf1bc2dfecca86615818092");
  });

  test("believes a webhook signed with our webhook secret over its raw body, recently, and nothing else", () => {
    const signature = "sha256=491a02c59d38b6d1d950c8c6a1bedc766065a1e832feef93a5b236b5ee633199";
    const at = 1798080000 * 1000;
    expect(abaVerifyWebhook(HOOK, { timestamp: "1798080000", signature }, EVENT, at + 60_000)).toBe(true);
    expect(abaVerifyWebhook(HOOK, { timestamp: "1798080000", signature }, EVENT.replace("12.49", "99.99"), at)).toBe(false);
    expect(abaVerifyWebhook("whsec_other", { timestamp: "1798080000", signature }, EVENT, at)).toBe(false);
    expect(abaVerifyWebhook(HOOK, { timestamp: "1798080000", signature }, EVENT, at + 600_000)).toBe(false);
    expect(abaVerifyWebhook(HOOK, { timestamp: null, signature }, EVENT, at)).toBe(false);
    expect(abaVerifyWebhook(HOOK, { timestamp: "1798080000", signature: "v1=abc" }, EVENT, at)).toBe(false);
  });

  test("refuses every callback until staff type in the webhook secret", () => {
    const headers = new Headers({ "x-webhook-timestamp": String(Math.floor(Date.now() / 1000)), "x-webhook-signature": "sha256=00" });
    expect(abateleg.verifyCallback({ apiKey: "mk_1", secret: SECRET }, "/api/payments/abateleg/payin/t", headers, JSON.parse(EVENT), EVENT)).toBe(false);
  });

  test("reads its payment as a payin: the amount asked in credits' hundredths, its state and when it runs out", () => {
    const p = toPayin({
      id: "Q2x1",
      order_ref: "01a2-x",
      status: "pending",
      currency: "USD",
      amount: "12.50",
      pay_amount: "12.49",
      pay_url: "https://abax.chokprathan.com/pay/Q2x1",
      expires_at: "2026-12-01T13:30:00.000+07:00",
    });
    expect(p).toEqual({
      txnId: "Q2x1",
      ref: "01a2-x",
      status: "pending",
      state: "open",
      amount: 12_500, // $12.50 = 125 credits at 10 credits per dollar
      payAmount: 12_490, // the QR asks a cent less, so no two open requests match
      received: null,
      currency: "USD",
      payUrl: "https://abax.chokprathan.com/pay/Q2x1",
      expiresAt: Date.parse("2026-12-01T06:30:00.000Z"),
      sandbox: false,
      account: null,
    });
    // The account it is on, when abateleg says (its ABA or Woori account): staff link it to a site bank account.
    expect(toPayin({ id: "x", status: "pending", account_id: 7, bank: "woori" })?.account).toEqual({ id: "7", bank: "WOORI" });
    expect(toPayin({ id: "x", status: "pending", amount: "12.505" })?.amount).toBe(-1);
    expect(toPayin({ id: "x", status: "pending", pay_url: "http://insecure" })?.payUrl).toBeNull();
    expect(toPayin({ status: "paid" })).toBeNull();
  });

  test("a paid payment says what arrived: its bank transaction's amount", () => {
    const p = toPayin({ id: "Q2x1", status: "paid", currency: "USD", amount: "1.00", pay_amount: "0.99", adjustment: "-0.01", transaction: { amount: "0.99", currency: "USD" } });
    expect([p?.amount, p?.payAmount, p?.received, p?.state]).toEqual([1_000, 990, 990, "paid"]);
  });

  test("knows its statuses, and its two webhook events", () => {
    expect(["pending", "paid", "expired", "cancelled"].map(payinStateOf)).toEqual(["open", "paid", "expired", "cancelled"]);
    expect(abateleg.readCallback(JSON.parse(EVENT), new Headers())).toEqual({ txnId: "Q2x1", status: "paid", ref: "01a2-x", kind: "payin", sandbox: false });
    const unlinked = { ...JSON.parse(EVENT), type: "payment.unlinked", data: { id: "Q2x1", order_ref: "01a2-x", status: "cancelled" } };
    expect(abateleg.readCallback(unlinked, new Headers())?.status).toBe("cancelled");
    expect(abateleg.readCallback({ type: "payment.other", data: { id: "Q", status: "paid" } }, new Headers())).toBeNull();
  });

  test("takes whole cents from any member's bank (KHQR), and pays nothing out", () => {
    expect(abateleg.amountOk(10_000)).toBe(true); // $10
    expect(abateleg.amountOk(10_005)).toBe(false); // half a cent
    expect(abateleg.platformOf("aba")).toBe("KHQR");
    expect(abateleg.platformOf("woori")).toBe("KHQR");
    expect(abateleg.payoutAmountOk(10_000)).toBe(false);
    expect(abateleg.webhookSecret).toBe(true);
  });
});
