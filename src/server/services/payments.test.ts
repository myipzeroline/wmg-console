import { describe, expect, test } from "vitest";
import type { Payin } from "@/server/payments/providers";
import { nextDepositStep } from "./payments";

const payin = (over: Partial<Payin> = {}): Payin => ({
  txnId: "019db53f-0000-7000-8000-000000000001",
  ref: "PMX-1",
  status: "paid",
  state: "paid",
  amount: 1_100_00,
  currency: "USD",
  payUrl: null,
  expiresAt: null,
  sandbox: false,
  ...over,
});
const deposit = (status: string, amount = 1_100_00) => ({ status, amount });

describe("what a payin does to its deposit", () => {
  test("a paid payin credits a deposit that is still open, or one that ran out of time", () => {
    expect(nextDepositStep(deposit("awaiting"), payin())).toBe("credit");
    expect(nextDepositStep(deposit("pending"), payin())).toBe("credit");
    expect(nextDepositStep(deposit("expired"), payin())).toBe("credit");
  });

  test("a deposit that is approved or was rejected by staff is never credited again", () => {
    expect(nextDepositStep(deposit("approved"), payin())).toBe("note");
    expect(nextDepositStep(deposit("rejected"), payin())).toBe("note");
    expect(nextDepositStep(deposit("approved"), payin({ status: "expired", state: "expired" }))).toBe("note");
    expect(nextDepositStep(deposit("approved"), payin({ status: "refunded", state: "reversed" }))).toBe("note");
  });

  test("a payin that ended unpaid closes an open deposit", () => {
    expect(nextDepositStep(deposit("awaiting"), payin({ status: "failed", state: "failed" }))).toBe("close");
    expect(nextDepositStep(deposit("awaiting"), payin({ status: "expired", state: "expired" }))).toBe("close");
    expect(nextDepositStep(deposit("pending"), payin({ status: "cancelled", state: "cancelled" }))).toBe("close");
    expect(nextDepositStep(deposit("awaiting"), payin({ status: "refunded", state: "reversed" }))).toBe("close");
    expect(nextDepositStep(deposit("expired"), payin({ status: "expired", state: "expired" }))).toBe("note");
  });

  test("an open payin only updates what staff see", () => {
    expect(nextDepositStep(deposit("awaiting"), payin({ status: "processing", state: "open" }))).toBe("note");
  });

  test("a member is credited what they paid: the QR's few cents less (abateleg), or what the bank says arrived", () => {
    // Asked $1.00, the QR asked $0.99 and $0.99 arrived: credited as $0.99 (apply() stores that amount first).
    expect(nextDepositStep(deposit("awaiting", 1_000), payin({ amount: 1_000, payAmount: 990, received: 990 }))).toBe("credit");
    expect(nextDepositStep(deposit("awaiting", 990), payin({ amount: 1_000, payAmount: 990, received: 990 }))).toBe("credit");
    // More than a few cents (5 cents or 5%) away: staff look at it.
    expect(nextDepositStep(deposit("awaiting", 1_000), payin({ amount: 1_000, payAmount: 990, received: 500 }))).toBe("mismatch");
    expect(nextDepositStep(deposit("awaiting", 100_000), payin({ amount: 100_000, received: 90_000 }))).toBe("mismatch");
  });

  test("a paid payin for another amount or currency is held for staff", () => {
    expect(nextDepositStep(deposit("awaiting", 1_100_00), payin({ amount: 1_000_00 }))).toBe("mismatch");
    expect(nextDepositStep(deposit("awaiting"), payin({ currency: "KHR" }))).toBe("mismatch");
    expect(nextDepositStep(deposit("expired"), payin({ amount: -1 }))).toBe("mismatch");
    // closing needs no matching amount
    expect(nextDepositStep(deposit("awaiting", 1_100_00), payin({ status: "failed", state: "failed", amount: 5 }))).toBe("close");
  });
});
