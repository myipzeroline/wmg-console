"use server";

import { refresh } from "next/cache";
import { cleanNewMember, type NewMemberError } from "@/domain/member-create";
import { fmt } from "@/i18n/format";
import type { ActionResult } from "@/lib/action";
import { findReferrers, type ReferrerOption } from "@/server/data/member-search";
import { createMember, setMemberReferrer, type CreateMemberError, type ReferrerError } from "@/server/services/members";
import { money } from "@/domain/confirm";
import { q1 } from "@/server/db";
import { audit } from "@/server/services/audit";
import { releaseHeld } from "@/server/services/credit-guard";
import { done, gate } from "./gate";

const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/**
 * Sign a member up for a customer who can't do it on the site (members.create). The answer carries what to give
 * the customer: the new member's number and invite code; staff saw the password as they typed it.
 */
export async function createMemberAction(input: unknown): Promise<ActionResult<{ userId: number; phone: string; refCode: string }>> {
  const g = await gate("members.create");
  if ("refusal" in g) return g.refusal;
  const e = g.e;
  const field: Record<NewMemberError, [string, string]> = {
    phone: ["phone", e.auth.phoneFormat],
    password: ["password", e.admin.passwordShort],
    name: ["name", e.auth.nameRequired],
    bank: ["bankCode", e.admin.bankInvalid],
    account: ["bankAccount", e.auth.accountDigits],
    accountName: ["bankName", e.auth.accountName],
    bankPartial: ["bankCode", e.admin.memberBankPartial],
    referrer: ["referrer", e.admin.memberReferrerInvalid],
    source: ["source", e.admin.memberSourceInvalid],
    note: ["note", e.admin.memberNoteLong],
  };
  const cleaned = cleanNewMember((input ?? {}) as Record<string, unknown>);
  if (!cleaned.ok) {
    const [at, message] = field[cleaned.error];
    return { ok: false, error: message, fieldErrors: { [at]: message } };
  }
  const r = await createMember(cleaned.value, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) {
    const m: Record<CreateMemberError, [string, string]> = {
      phoneTaken: ["phone", e.admin.memberPhoneTaken],
      bankTaken: ["bankAccount", e.admin.memberBankTaken],
      blocked: ["phone", e.admin.memberBlockedValue],
      referrer: ["referrer", e.admin.memberReferrerInvalid],
      source: ["source", e.admin.memberSourceInvalid],
    };
    const [at, message] = m[r.error];
    return { ok: false, error: message, fieldErrors: { [at]: message } };
  }
  refresh();
  return { ok: true, message: fmt(e.admin.memberCreated, { phone: cleaned.value.phone }), data: { userId: r.userId, phone: cleaned.value.phone, refCode: r.refCode } };
}

/** Members matching what the customer said about who referred them (the referrer picker). Reads only. */
export async function findReferrersAction(typed: unknown): Promise<ActionResult<ReferrerOption[]>> {
  const g = await gate("members.view");
  if ("refusal" in g) return g.refusal;
  return { ok: true, data: await findReferrers(g.viewer, typeof typed === "string" ? typed : "") };
}

/** The referrer of a member who has none yet (members.edit), with the reason for the audit log. */
export async function setMemberReferrerAction(userId: unknown, referrerId: unknown, reason: unknown): Promise<ActionResult> {
  const g = await gate("members.edit");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  if (!isId(referrerId)) return { ok: false, error: g.e.admin.memberReferrerInvalid };
  const why = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const r = await setMemberReferrer(userId, referrerId, why, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(g.e.admin.memberReferrerSet);
  const m: Record<ReferrerError, string> = {
    notFound: g.e.admin.memberNotFound,
    hasReferrer: g.e.admin.memberHasReferrer,
    referrer: g.e.admin.memberReferrerInvalid,
    loop: g.e.admin.memberReferrerLoop,
  };
  return { ok: false, error: m[r.error] };
}

/**
 * Lift a member's credit-guard condition by hand and top their held credit up into their main balance (members.adjust:
 * it moves money), clearing the turnover left when asked, with the reason for the audit log.
 */
export async function releaseGuardAction(userId: unknown, input: unknown): Promise<ActionResult> {
  const g = await gate("members.adjust");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const v = (input ?? {}) as { reason?: unknown; clearTurnover?: unknown };
  const why = typeof v.reason === "string" ? v.reason.trim().slice(0, 200) : "";
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.memberNotFound };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  const clearTurnover = v.clearTurnover === true;
  const now = Date.now();
  const r = await releaseHeld(userId, {
    force: true,
    clearTurnover,
    actorId: g.viewer.id,
    now,
    record: (d) => audit(g.viewer.id, "member.guard_release", `user:${userId}`, { amount: d.amount, turnover: d.turnover, lifted: d.lifted, clearTurnover, reason: why }, now, g.ip),
  });
  if (!r.ok) return { ok: false, error: g.e.admin.guardNothing };
  return done(r.amount > 0 ? fmt(g.e.admin.guardReleased, { amount: money(r.amount) }) : g.e.admin.guardLifted);
}
