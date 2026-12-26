import "server-only";
import { BANKS } from "@/domain/banks";
import { applyMove, archiveBlocker, type BankAccountKind } from "@/domain/bank-accounts";
import {
  bangkokDayStart,
  clockText,
  COUNTS_TODAY,
  NO_RULES,
  parseAccountRules,
  parseDepositRules,
  readAccountRules,
  storedAccountRules,
  type AccountRules,
  type AccountRulesInput,
  type DepositRules,
  type RulesProblem,
} from "@/domain/deposit-accounts";
import { q, q1, run, tolerateMissingColumn, tx } from "@/server/db";
import { audit, changes } from "./audit";
import { getSetting, setSetting } from "./settings";

/**
 * The website's bank accounts: deposit accounts (members transfer into them) and withdraw
 * accounts (staff pay out from them). Balances move only through bankMove, which writes a row to
 * bank_account_moves, so every baht can be traced to a deposit, a withdrawal, or a named adjustment.
 */

export interface BankAccount {
  id: number;
  kind: BankAccountKind;
  bankCode: string;
  accountNo: string;
  accountName: string;
  balance: number;
  active: boolean;
  sort: number;
  note: string | null;
  archivedAt: number | null;
  /** deposit accounts: which members are given it, when, and up to how much a day (migration 32) */
  rules: AccountRules;
}

type Row = {
  id: number;
  kind: BankAccountKind;
  bank_code: string;
  account_no: string;
  account_name: string;
  balance: number;
  active: number;
  sort: number;
  note: string | null;
  archived_at: number | null;
  show_groups?: string | null;
  show_from?: number | null;
  show_until?: number | null;
  daily_cap?: number | string | null;
};

const toAccount = (r: Row): BankAccount => ({
  id: Number(r.id),
  kind: r.kind,
  bankCode: r.bank_code,
  accountNo: r.account_no,
  accountName: r.account_name,
  balance: Number(r.balance),
  active: r.active === 1,
  sort: Number(r.sort),
  note: r.note,
  archivedAt: r.archived_at === null ? null : Number(r.archived_at),
  rules: r.kind === "deposit" ? readAccountRules(r) : NO_RULES,
});

export async function listBankAccounts({ kind, includeArchived = false }: { kind?: BankAccountKind; includeArchived?: boolean } = {}): Promise<BankAccount[]> {
  const where = [includeArchived ? "1 = 1" : "archived_at IS NULL", ...(kind ? ["kind = ?"] : [])];
  const rows = await q<Row>(`SELECT * FROM bank_accounts WHERE ${where.join(" AND ")} ORDER BY kind, archived_at IS NOT NULL, sort, id`, ...(kind ? [kind] : []));
  return rows.map(toAccount);
}

/** The site's accounts members' money comes into, in use: where a deposit staff credit by hand arrived. */
export async function depositAccounts(): Promise<BankAccount[]> {
  return (await q<Row>("SELECT * FROM bank_accounts WHERE kind = 'deposit' AND active = 1 AND archived_at IS NULL ORDER BY sort, id")).map(toAccount);
}

export async function payoutAccounts(): Promise<BankAccount[]> {
  return (await q<Row>("SELECT * FROM bank_accounts WHERE kind = 'withdraw' AND active = 1 AND archived_at IS NULL ORDER BY sort, id")).map(toAccount);
}

/** Change a balance and record why. Call inside the transaction that justifies the move. */
export async function bankMove(accountId: number, amount: number, kind: "deposit" | "withdrawal" | "adjust", ref: string | null, note: string | null, actorId: number | null, now = Date.now()) {
  const row = await q1<{ balance: number }>("SELECT balance FROM bank_accounts WHERE id = ? FOR UPDATE", accountId);
  if (!row) throw new Error(`bank account ${accountId} not found`);
  const after = applyMove(Number(row.balance), amount);
  await run("UPDATE bank_accounts SET balance = ?, updated_at = ? WHERE id = ?", after, now, accountId);
  await run(
    "INSERT INTO bank_account_moves (account_id, amount, balance_after, kind, ref, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    accountId,
    amount,
    after,
    kind,
    ref,
    note?.slice(0, 255) ?? null,
    actorId,
    now,
  );
  return after;
}

/** The order (sort) is not part of the form: a new account goes last in its list, and the arrows move it. */
export interface BankAccountInput {
  kind: BankAccountKind;
  bankCode: string;
  accountNo: string;
  accountName: string;
  active: boolean;
  note: string;
  /** deposit accounts: who is given it, when, and its daily cap; left out, the stored rules stay */
  rules?: AccountRulesInput;
}

export type BankError = "notFound" | "invalid" | "duplicate" | "balance" | "open" | "amount" | RulesProblem | "notReady";

type Clean = Omit<BankAccountInput, "rules"> & { rules?: AccountRules };

function clean(input: BankAccountInput): { ok: true; value: Clean } | { ok: false; error: BankError } {
  const accountNo = String(input?.accountNo ?? "").replace(/\D/g, "");
  const accountName = String(input?.accountName ?? "").trim();
  if (input?.kind !== "deposit" && input?.kind !== "withdraw") return { ok: false, error: "invalid" };
  if (!BANKS.some((b) => b.code === input.bankCode)) return { ok: false, error: "invalid" };
  if (!/^\d{8,16}$/.test(accountNo) || accountName.length < 2 || accountName.length > 100) return { ok: false, error: "invalid" };
  const value: Clean = { kind: input.kind, bankCode: input.bankCode, accountNo, accountName, active: !!input.active, note: String(input.note ?? "").trim().slice(0, 255) };
  // Withdraw accounts are never given to members: whatever rules they had go.
  if (value.kind === "withdraw") value.rules = NO_RULES;
  else if (input.rules !== undefined) {
    const rules = parseAccountRules(input.rules);
    if (!rules.ok) return rules;
    value.rules = rules.value;
  }
  return { ok: true, value };
}

/** The rules as the audit log shows them: "all", "08:00-22:00", a cap in satang. */
const rulesDetail = (r: AccountRules) => ({
  groups: r.groups ? r.groups.join(",") : "all",
  hours: r.hours ? `${clockText(r.hours.from)}-${clockText(r.hours.until)}` : "all day",
  dailyCap: r.dailyCap,
});

/** Whether the rule columns are there yet (migration 32). */
export const rulesReady = () => tolerateMissingColumn(async () => (await q("SELECT show_groups, show_from, show_until, daily_cap FROM bank_accounts LIMIT 0"), true), false);

/**
 * Create (id null) or edit an account. The balance is never edited here: only adjustments move it.
 */
export async function saveBankAccount(
  id: number | null,
  input: BankAccountInput,
  actor: { id: number; ip: string | null },
  now = Date.now(),
): Promise<{ ok: true; id: number } | { ok: false; error: BankError }> {
  const cleaned = clean(input);
  if (!cleaned.ok) return cleaned;
  const v = cleaned.value;
  // Before migration 32 there is nowhere to keep rules: a deposit account's are refused rather than dropped,
  // and a withdraw account has none to clear.
  if (v.rules && !(await rulesReady())) {
    if (v.kind === "deposit") return { ok: false, error: "notReady" };
    delete v.rules;
  }
  const saved = await tx(async () => {
    const twin = await q1<{ id: number }>(
      "SELECT id FROM bank_accounts WHERE kind = ? AND bank_code = ? AND account_no = ? AND archived_at IS NULL AND id <> ?",
      v.kind,
      v.bankCode,
      v.accountNo,
      id ?? 0,
    );
    if (twin) return { ok: false as const, error: "duplicate" as const };
    const { rules, ...fields } = v;
    // A new account, or one moved to the other list, goes last in its list.
    const last = async () => Number((await q1<{ n: number | null }>("SELECT MAX(sort) AS n FROM bank_accounts WHERE kind = ? AND archived_at IS NULL", v.kind))?.n ?? 0) + 1;
    if (id === null) {
      const sort = await last();
      const newId = (
        await run(
          "INSERT INTO bank_accounts (kind, bank_code, account_no, account_name, active, sort, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          v.kind,
          v.bankCode,
          v.accountNo,
          v.accountName,
          v.active ? 1 : 0,
          sort,
          v.note || null,
          now,
          now,
        )
      ).lastId;
      if (rules && v.kind === "deposit") await writeRules(Number(newId), rules);
      await audit(actor.id, "bank.create", `bank:${newId}`, { after: { ...fields, sort, ...(rules && v.kind === "deposit" ? { rules: rulesDetail(rules) } : {}) } }, now, actor.ip);
      return { ok: true as const, id: Number(newId) };
    }
    const row = await q1<Row>("SELECT * FROM bank_accounts WHERE id = ? AND archived_at IS NULL FOR UPDATE", id);
    if (!row) return { ok: false as const, error: "notFound" as const };
    const before = toAccount(row);
    const sort = before.kind === v.kind ? before.sort : await last();
    await run(
      "UPDATE bank_accounts SET kind = ?, bank_code = ?, account_no = ?, account_name = ?, active = ?, sort = ?, note = ?, updated_at = ? WHERE id = ?",
      v.kind,
      v.bankCode,
      v.accountNo,
      v.accountName,
      v.active ? 1 : 0,
      sort,
      v.note || null,
      now,
      id,
    );
    if (rules) await writeRules(id, rules);
    await audit(
      actor.id,
      "bank.update",
      `bank:${id}`,
      changes(
        {
          kind: before.kind,
          bankCode: before.bankCode,
          accountNo: before.accountNo,
          accountName: before.accountName,
          active: before.active,
          note: before.note ?? "",
          rules: rulesDetail(before.rules),
        },
        { ...fields, ...(rules ? { rules: rulesDetail(rules) } : {}) },
      ),
      now,
      actor.ip,
    );
    return { ok: true as const, id };
  });
  return saved;
}

async function writeRules(id: number, rules: AccountRules) {
  const s = storedAccountRules(rules);
  await run("UPDATE bank_accounts SET show_groups = ?, show_from = ?, show_until = ?, daily_cap = ? WHERE id = ?", s.show_groups, s.show_from, s.show_until, s.daily_cap, id);
}

/**
 * Move an account one place up (-1) or down (1) in its list. Deposit accounts are tried in this order when a
 * member deposits; the list is numbered 1, 2, 3… again so the order is always plain.
 */
export async function moveBankAccount(id: number, dir: -1 | 1, actor: { id: number; ip: string | null }, now = Date.now()): Promise<{ ok: true } | { ok: false; error: BankError }> {
  return tx(async () => {
    const row = await q1<{ kind: BankAccountKind }>("SELECT kind FROM bank_accounts WHERE id = ? AND archived_at IS NULL", id);
    if (!row) return { ok: false as const, error: "notFound" as const };
    const list = await q<{ id: number }>("SELECT id FROM bank_accounts WHERE kind = ? AND archived_at IS NULL ORDER BY sort, id FOR UPDATE", row.kind);
    const i = list.findIndex((a) => Number(a.id) === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return { ok: true as const };
    [list[i], list[j]] = [list[j], list[i]];
    for (const [k, a] of list.entries()) await run("UPDATE bank_accounts SET sort = ? WHERE id = ?", k + 1, a.id);
    await audit(actor.id, "bank.move", `bank:${id}`, { after: { moved: dir < 0 ? "up" : "down", position: j + 1 } }, now, actor.ip);
    return { ok: true as const };
  });
}

/**
 * What each deposit account has taken today (Bangkok), in satang, as its daily cap counts it: credited,
 * waiting for staff, or still open for the member to pay (COUNTS_TODAY).
 */
export async function depositsToday(now = Date.now()): Promise<Map<number, number>> {
  const rows = await q<{ id: number; used: number | string | null }>(
    `SELECT bank_account_id AS id, SUM(amount) AS used FROM deposits
     WHERE bank_account_id IS NOT NULL AND created_at >= ? AND ${COUNTS_TODAY} GROUP BY bank_account_id`,
    bangkokDayStart(now),
    now,
  );
  return new Map(rows.map((r) => [Number(r.id), Number(r.used ?? 0)]));
}

export type DepositRulesError = keyof DepositRules;

/** The member groups and the daily-cap switch. `tiers`: how many VIP levels the levels page has. */
export async function saveDepositRules(
  input: Partial<Record<keyof DepositRules, unknown>>,
  tiers: number,
  actor: { id: number; ip: string | null },
  now = Date.now(),
): Promise<{ ok: true; changed: boolean; value: DepositRules } | { ok: false; error: DepositRulesError }> {
  const parsed = parseDepositRules(input, tiers);
  if (!parsed.ok) return parsed;
  const before = await getSetting("depositRules");
  const diff = changes(before as unknown as Record<string, unknown>, parsed.value as unknown as Record<string, unknown>);
  if (Object.keys(diff.after).length === 0) return { ok: true, changed: false, value: parsed.value };
  await setSetting("depositRules", parsed.value, now);
  await audit(actor.id, "bank.rules", "settings:depositRules", diff, now, actor.ip);
  return { ok: true, changed: true, value: parsed.value };
}

/** "Delete": hidden from use, history kept. Only at zero balance with no deposit still heading to it. */
export async function archiveBankAccount(id: number, actor: { id: number; ip: string | null }, now = Date.now()): Promise<{ ok: true } | { ok: false; error: BankError }> {
  return tx(async () => {
    const row = await q1<Row>("SELECT * FROM bank_accounts WHERE id = ? AND archived_at IS NULL FOR UPDATE", id);
    if (!row) return { ok: false as const, error: "notFound" as const };
    const open = await q1<{ n: number }>("SELECT COUNT(*) AS n FROM deposits WHERE bank_account_id = ? AND status IN ('awaiting','pending')", id);
    const blocker = archiveBlocker({ balance: Number(row.balance), openDeposits: Number(open?.n ?? 0) });
    if (blocker) return { ok: false as const, error: blocker };
    await run("UPDATE bank_accounts SET archived_at = ?, archived_by = ?, active = 0, updated_at = ? WHERE id = ?", now, actor.id, now, id);
    await audit(actor.id, "bank.archive", `bank:${id}`, { before: { archived: false }, after: { archived: true }, account: `${row.bank_code} ${row.account_no}` }, now, actor.ip);
    return { ok: true as const };
  });
}

/** A named correction (bank fee, money moved between accounts, counting error). */
export async function adjustBankAccount(id: number, amount: number, note: string, actor: { id: number; ip: string | null }, now = Date.now()): Promise<{ ok: true; balance: number } | { ok: false; error: BankError }> {
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000_000_00) return { ok: false, error: "amount" };
  return tx(async () => {
    const row = await q1<{ balance: number }>("SELECT balance FROM bank_accounts WHERE id = ? AND archived_at IS NULL", id);
    if (!row) return { ok: false as const, error: "notFound" as const };
    const balance = await bankMove(id, amount, "adjust", null, note, actor.id, now);
    await audit(actor.id, "bank.adjust", `bank:${id}`, { before: { balance: balance - amount }, after: { balance }, amount, reason: note }, now, actor.ip);
    return { ok: true as const, balance };
  });
}

export interface BankMoveRow {
  id: number;
  amount: number;
  balance_after: number;
  kind: "deposit" | "withdrawal" | "adjust";
  ref: string | null;
  note: string | null;
  created_at: number;
  staff: string | null;
}

export async function bankMoves(accountId: number, limit = 100): Promise<BankMoveRow[]> {
  return q<BankMoveRow>(
    `SELECT m.id, m.amount, m.balance_after, m.kind, m.ref, m.note, m.created_at, COALESCE(u.username, u.name) AS staff
     FROM bank_account_moves m LEFT JOIN employees u ON u.id = m.actor_id
     WHERE m.account_id = ? ORDER BY m.id DESC LIMIT ?`,
    accountId,
    limit,
  );
}
