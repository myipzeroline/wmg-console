import { beforeEach, describe, expect, test } from "vitest";
import { run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { waitingAlerts } from "./money-alerts";

const now = Date.UTC(2026, 11, 23, 8, 0);

async function member(phone: string, o: { simulated?: boolean; bank?: string } = {}) {
  const id = (
    await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'สมชาย ทดสอบ', ?, ?)", phone, `A${phone.slice(-6)}`, now)
  ).lastId;
  if (o.simulated) await run("UPDATE users SET is_simulated = 1 WHERE id = ?", id);
  if (o.bank) await run("UPDATE users SET bank_code = ? WHERE id = ?", o.bank, id);
  return id;
}

describe.skipIf(!hasTestDb)("the alerts' items, on MariaDB", () => {
  beforeEach(resetDb);

  test("what waits for staff, and deposits credited by themselves in the last minutes, newest first, with what the cards show", async () => {
    const a = await member("0813333301", { bank: "aba" });
    const sim = await member("0813333302", { simulated: true });
    const gw = (await run("INSERT INTO payment_gateways (provider, name, mode, callback_token) VALUES ('demo', 'AETHERPAY', 'live', 'tok')")).lastId;
    const dep = (
      await run("INSERT INTO deposits (user_id, amount, status, created_at, expires_at) VALUES (?, 500_00, 'pending', ?, ?)", a, now - 60_000, now + 3_600_000)
    ).lastId;
    const qr = (
      await run(
        "INSERT INTO deposits (user_id, amount, status, method, gateway_id, created_at, expires_at, reviewed_at) VALUES (?, 100_00, 'approved', 'gateway', ?, ?, ?, ?)",
        a,
        gw,
        now - 120_000,
        now + 3_600_000,
        now - 30_000,
      )
    ).lastId;
    // Credited by staff, or by itself too long ago: no news.
    const byStaff = (
      await run(
        "INSERT INTO deposits (user_id, amount, status, created_at, expires_at, reviewed_at, reviewed_by) VALUES (?, 100_00, 'approved', ?, ?, ?, 1)",
        a,
        now - 50_000,
        now,
        now - 10_000,
      )
    ).lastId;
    const old = (
      await run(
        "INSERT INTO deposits (user_id, amount, status, created_at, expires_at, reviewed_at) VALUES (?, 100_00, 'approved', ?, ?, ?)",
        a,
        now - 3_600_000,
        now,
        now - 600_000,
      )
    ).lastId;
    // Simulated members are left out, as the lists leave them out.
    const simulated = (
      await run("INSERT INTO deposits (user_id, amount, status, created_at, expires_at) VALUES (?, 100_00, 'pending', ?, ?)", sim, now - 5_000, now)
    ).lastId;
    const notice = (
      await run(
        "INSERT INTO bank_notices (line_message_id, sender_mid, source, kind, amount, received_at, status, from_name, from_bank) VALUES ('m-a1', 'U1', 'line', 'incoming', 300_00, ?, 'review', 'นาย ก', 'SCB')",
        now - 20_000,
      )
    ).lastId;
    const wd = (
      await run(
        "INSERT INTO withdrawals (user_id, amount, status, bank_code, bank_account, bank_name, created_at) VALUES (?, 1_000_00, 'pending', 'acleda', '1234567890', 'สมชาย', ?)",
        a,
        now - 10_000,
      )
    ).lastId;

    const items = await waitingAlerts(now);
    const ours = items.filter((i) => [`deposit:${dep}`, `credited:${qr}`, `notice:${notice}`, `withdrawal:${wd}`].includes(i.key));
    expect(ours).toEqual([
      {
        key: `withdrawal:${wd}`,
        kind: "withdrawal",
        id: wd,
        amount: 1_000_00,
        at: now - 10_000,
        who: "สมชาย ทดสอบ",
        gateway: null,
        bank: "acleda",
        account: "7890",
      },
      { key: `notice:${notice}`, kind: "notice", id: notice, amount: 300_00, at: now - 20_000, who: "นาย ก · SCB", gateway: null, bank: null, account: null },
      {
        key: `credited:${qr}`,
        kind: "credited",
        id: qr,
        amount: 100_00,
        at: now - 30_000,
        who: "สมชาย ทดสอบ",
        gateway: "AETHERPAY",
        bank: "aba",
        account: null,
      },
      { key: `deposit:${dep}`, kind: "deposit", id: dep, amount: 500_00, at: now - 60_000, who: "สมชาย ทดสอบ", gateway: null, bank: "aba", account: null },
    ]);
    const keys = items.map((i) => i.key);
    for (const k of [`credited:${byStaff}`, `credited:${old}`, `deposit:${simulated}`]) expect(keys).not.toContain(k);
  });
});
