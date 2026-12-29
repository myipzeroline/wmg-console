import { describe, expect, test } from "vitest";
import { applyChannelChoices, memberChannels, mergeChannels, readChannels, siteAccountOf, type GatewayChannel } from "./channels";

const aba: GatewayChannel = { accountId: "1", bank: "ABA", label: "Main", name: "WINMEGA CO", ready: true, show: true, bankAccountId: 3 };
const woori: GatewayChannel = { accountId: "2", bank: "WOORI", label: "Woori", name: "WINMEGA CO", ready: true, show: true, bankAccountId: null };

describe("a gateway's deposit channels (abateleg: its ABA and Woori accounts)", () => {
  test("read from what is stored, whatever is stored", () => {
    expect(readChannels(JSON.stringify([aba, woori]))).toEqual([aba, woori]);
    expect(readChannels(JSON.stringify([{ accountId: 5 }, { bank: "ABA" }, "x"]))).toEqual([]);
    expect(readChannels("not json")).toEqual([]);
    expect(readChannels(null)).toEqual([]);
  });

  test("read again from the gateway: staff's choices stay, new accounts show unlinked, gone ones go", () => {
    const merged = mergeChannels(
      [{ ...aba, show: false }, woori],
      [
        { id: "1", bank: "ABA", label: "Main", name: "WINMEGA CO", ready: false },
        { id: "9", bank: "ABA", label: "Second", name: "WINMEGA CO", ready: true },
      ],
    );
    expect(merged).toEqual([
      { ...aba, show: false, ready: false },
      { accountId: "9", bank: "ABA", label: "Second", name: "WINMEGA CO", ready: true, show: true, bankAccountId: null },
    ]);
  });

  test("staff's choices: shown or not, and the site bank account each pays into", () => {
    expect(applyChannelChoices([aba, woori], [{ accountId: "2", show: false, bankAccountId: 7 }], [3, 7])).toEqual({
      ok: true,
      value: [aba, { ...woori, show: false, bankAccountId: 7 }],
    });
    expect(applyChannelChoices([aba], [{ accountId: "1", show: true, bankAccountId: 99 }], [3])).toEqual({ ok: false });
    expect(applyChannelChoices([aba], [{ accountId: "8", show: true, bankAccountId: null }], [3])).toEqual({ ok: false });
  });

  test("members choose a bank among the accounts shown and ready", () => {
    expect(memberChannels([aba, woori, { ...aba, accountId: "4" }], [3])).toEqual([
      { bank: "ABA", accountIds: ["1", "4"] },
      { bank: "WOORI", accountIds: ["2"] },
    ]);
    expect(memberChannels([{ ...aba, ready: false }, { ...woori, show: false }], [3])).toEqual([]);
  });

  test("an account paying into a site bank account switched off (or removed) is not offered; one not linked still is", () => {
    expect(memberChannels([aba, woori], [])).toEqual([{ bank: "WOORI", accountIds: ["2"] }]);
    expect(memberChannels([aba, { ...aba, accountId: "4", bankAccountId: 5 }], [5])).toEqual([{ bank: "ABA", accountIds: ["4"] }]);
    expect(memberChannels([aba], [7])).toEqual([]);
  });

  test("the site bank account a payment went into", () => {
    expect(siteAccountOf([aba, woori], "1")).toBe(3);
    expect(siteAccountOf([aba, woori], "2")).toBeNull();
    expect(siteAccountOf([aba, woori], null)).toBeNull();
  });
});
