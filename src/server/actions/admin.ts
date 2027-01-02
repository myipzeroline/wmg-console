"use server";

import type { ActivitySettings } from "@/domain/activities";
import { activityProblem, readActivity, type ActivityKind } from "@/domain/activity-input";
import { isBlockKind } from "@/domain/blocklist";
import { BANKS } from "@/domain/banks";
import { readDepositRules } from "@/domain/deposit-accounts";
import { addBlock, blockMember, removeBlock, type BlockError, removeBlocks } from "@/server/services/blocklist";
import type { Dict } from "@/i18n/dictionaries";
import { fmt } from "@/i18n/format";
import { payPlace, settleWeek, skipPlace } from "@/server/services/tournament";
import { serverI18n, serverLocale } from "@/i18n/server";
import { cleanContentI18n } from "@/server/content-i18n";
import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { pointRuleProblem, pointsAdjustProblem, type PointRule } from "@/domain/points";
import { ADJUST_CEILING, adjustLimitError } from "@/core/rules/adjust";
import { formatBaht } from "@/core/rules/money";
import { readCampaign, type CampaignField } from "@/domain/campaigns";
import { isDay, isSeasonTheme, SEASONS, type Seasons } from "@/domain/seasons";
import { BIRTHDAY_SCOPES, parseClock, STREAK_MAX, STREAK_MIN } from "@/domain/promo-rules";
import { isMainThemeId } from "@/domain/themes";
import { avatarOf, isAvatar } from "@/domain/avatar";
import { auditText, cleanBrandText, isBrandSlot, type BrandSlot, type BrandText } from "@/domain/branding";
import type { ActionResult } from "@/lib/action";
import { json, q1, run, tolerateMissingColumn, tx } from "@/server/db";
import type { RewardSettings, SiteSettings, WalletSettings } from "@/server/catalog";
import { InsufficientPointsError, awardPoints, movePoints, pointsNotMigrated } from "@/server/services/points";
import { audit, changes } from "@/server/services/audit";
import { archiveCampaign, createCampaign, updateCampaign, type CampaignError } from "@/server/services/campaigns";
import { hashPassword, type Employee } from "@/server/services/employee-auth";
import { revokeAllMemberSessions } from "@/server/services/member-sessions";
import { deleteBanner, moveBanner, saveBanner, setBannerImage } from "@/server/services/banners";
import { POPUP_SLIDES_MAX, SLIDE_ID, cleanSlideFields } from "@/domain/login-popup";
import { deleteSlide, moveSlide, saveSlide, setPopupEnabled, setSlideOn, type PopupError, type SlideImage } from "@/server/services/login-popup";
import {
  adjustBankAccount,
  archiveBankAccount,
  depositAccounts,
  moveBankAccount,
  saveBankAccount,
  saveDepositRules,
  type BankAccountInput,
  type BankError,
  type DepositRulesError,
} from "@/server/services/banks";
import { approveDeposit, approveWithdrawal, lateBonus, lateTopUpBonus, pendingCounts, rejectDeposit, rejectWithdrawal, staffDeposit } from "@/server/services/finance";
import { closeMember, type MemberEdit, type MemberEditError, reopenMember, setMemberBirthday, touchMember, updateMember } from "@/server/services/members";
import { limitLocal } from "@/server/services/ratelimit";
import { saveActivity } from "@/server/services/activity-settings";
import { getSetting, getSettings, setSetting } from "@/server/services/settings";
import { createStaff, deleteRole, deleteStaff, resetStaffPassword, resetStaffTotp, saveRole, updateStaff } from "@/server/services/employees";
import { InsufficientFundsError, move } from "@/server/services/wallet";
import { giveCredit, guarded } from "@/server/services/credit-guard";
import { GUARD_SOURCES, isCapX, isGuardLine, readGuard, type GuardSettings } from "@/domain/credit-guard";
import { removeImage, saveImage } from "@/server/uploads";
import { updateBranding } from "@/server/services/branding";
import { invalidate } from "@/server/cache";
import { isCategory, isProductId } from "@/domain/game-products";
import { MAX_BULK_PRODUCTS } from "@/domain/game-admin";
import { BET_FIELDS, hasBetLimit, sameBetLimit, type BetLimitInput } from "@/domain/bet-limits";
import { betLimitProblemText } from "@/i18n/labels";
import { AmbError, ambBetLimits, ambReady, type AmbBetLimit } from "@/server/amb";
import {
  findGamePicture,
  saveProductBetLimit,
  setProductCategory,
  setProductsEnabled,
  writeGamePicture,
  type GamePicture,
} from "@/server/services/game-products";
import { runSync } from "@/server/services/game-sync";
import type { GatewayInput } from "@/domain/payment-gateways";
import { moveBank, switchBank, type BankListError } from "@/server/services/bank-list";
import { saveTicker } from "@/server/services/ticker";
import { retryTelegram, saveTelegram, testTelegram, type TelegramInput } from "@/server/services/telegram";
import { sendWithdrawalToGateway } from "@/server/services/payouts";
import { cleanBroadcast, parseAudience } from "@/domain/push";
import { audienceSize, cancelBroadcast, createBroadcast, pushConfig } from "@/server/services/push";
import { archiveGateway, checkGateway, renewGatewayToken, saveGateway, setGatewayLogo, type GatewaySaveError } from "@/server/services/payment-gateways";
import { cleanLink, isTransferGameId, LOW_CREDIT_MAX, MIN_MOVE_BAHT, parseMoveBaht, readTransferGames, type TransferGameSetting } from "@/domain/transfer-games";
import {
  ensureAccount,
  moveIn,
  moveOut,
  passwordOf,
  reconcileMoves,
  setAccountEnabled,
  setPassword,
  settleByHand,
  type MoveError,
} from "@/server/services/transfer-games";
import { syncTransferStats } from "@/server/services/transfer-stats";
import { memberCredit, memberRounds, type CreditCheck, type LogFailure, type RoundsPage } from "@/server/services/transfer-logs";
import { memberPlay, memberReplay, type PlayPage } from "@/server/services/game-play";
import { betSearch, isPlayFocus } from "@/domain/game-play";
import { LOG_MAX_DAYS, logPeriod } from "@/domain/transfer-audit";
import type { MoneyAlert } from "@/domain/money-alerts";
import { waitingAlerts } from "@/server/services/money-alerts";
import { PRODUCT_NAME, transferReady, type TransferProduct } from "@/server/transfer-api";
import { CREDITS_PER_DOLLAR, formatCredits, unitsOfCents, unitsOfDollars, WITHDRAW_STEP } from "@/lib/credits";
import { uuidv7 } from "@/domain/uuid";
import { money } from "@/domain/confirm";
import { capMaxBelowMin, maxDepositBelowMin, promoComboProblem, staffDepositProblem } from "@/domain/promo-bonus";
import { cleanTelegramContact } from "@/domain/telegram";
import { cleanLiveChat } from "@/domain/live-chat";
import { done, gate } from "./gate";
import { mergeChannels, type GatewayChannel } from "@/server/payments/channels";
import { gatewayById } from "@/server/payments/gateways";
import { providerOf } from "@/server/payments/providers";


const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** { site: { phone } } → { "site.phone" }, so edit logs show each changed setting on its own. */
function flat(obj: Record<string, unknown>, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(out, flat(v as Record<string, unknown>, `${prefix}${k}.`));
    else out[`${prefix}${k}`] = v;
  }
  return out;
}

/* ---------- members ---------- */

/**
 * Add or deduct a member's credit by hand. `units` is the signed credit staff typed, in stored units (hundredths
 * of a credit: 500 credits are 50000). Named for credits since staff stopped typing dollars: a page still open
 * from before sent dollars to the old name and finds no action, instead of having a tenth of it credited.
 * The credit and the points it earns share one reference, which the member's history shows and staff can search.
 */
export async function adjustCreditAction(userId: number, units: number, note: string): Promise<ActionResult> {
  const g = await gate("members.adjust");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const amount = Number(units);
  if (!Number.isSafeInteger(amount)) return { ok: false, error: g.e.admin.adjustAmount };
  const { wallet } = await getSettings();
  const limit = adjustLimitError(amount, wallet);
  if (limit === "zero") return { ok: false, error: g.e.admin.adjustAmount };
  if (limit) {
    const bounds = { min: formatCredits(wallet.adjustMin), max: formatCredits(wallet.adjustMax), minDollars: money(wallet.adjustMin), maxDollars: money(wallet.adjustMax) };
    return { ok: false, error: fmt(g.e.admin.adjustLimit, bounds) };
  }
  const reason = String(note ?? "")
    .trim()
    .slice(0, 120);
  if (reason.length < 3) return { ok: false, error: g.e.admin.adjustReason };
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.adjustMemberOnly };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  const now = Date.now();
  const ref = uuidv7(now);
  const credits = amount / 100;
  const dollars = money(Math.abs(amount));
  let earned = 0;
  if (amount < 0) {
    // The games play with the main balance itself (AMB seamless): a deduction comes straight off it.
    try {
      await tx(async () => {
        await move(userId, "balance", amount, "adjust", { ref, note: reason, now, actorId: g.viewer.id });
        await audit(g.viewer.id, "member.adjust", `user:${userId}`, { amount, credits, ref, note: reason, points: 0 }, now, g.ip);
      });
    } catch (e) {
      if (e instanceof InsufficientFundsError) return { ok: false, error: g.e.admin.adjustInsufficient };
      throw e;
    }
    // Credit taken under the guard's line frees the member there and then ("busted": the condition and the turnover
    // left are cleared, as their next credit would), so the member page and the member site show it at once. The
    // games' credit counts as ever. The deduction stands whatever this says.
    await guarded(userId, async (guard) => guard.bound, { now }).catch((error) => console.error("[adjust] guard:", error instanceof Error ? error.message : error));
    return done(fmt(g.e.admin.adjusted, { credits: formatCredits(amount, { sign: true }), dollars }));
  }
  // No credit by hand for a member under the credit guard's condition (the user's rule: it would mix with the bonus
  // the condition guards): staff lift the condition on the member's page first if they must.
  const into = await guarded(
    userId,
    async (guard) => {
      // Bound only because a game could not be read is said so (try again), not "lift the condition".
      if (guard.bound) return guard.credit === null ? ("silent" as const) : ("bound" as const);
      const to = await giveCredit(guard, userId, amount, "adjust", { ref, note: reason, actorId: g.viewer.id });
      // Credit added through the back office earns points like a deposit (a deduction takes none back).
      earned = await awardPoints(userId, amount, "topup", { ref, note: reason, actorId: g.viewer.id, now: guard.now });
      await audit(g.viewer.id, "member.adjust", `user:${userId}`, { amount, credits, ref, note: reason, points: earned }, guard.now, g.ip);
      return to;
    },
    { now },
  );
  if (into === "bound") return { ok: false, error: g.e.admin.adjustBound };
  if (into === "silent") return { ok: false, error: g.e.admin.adjustGamesSilent };
  const message = fmt(g.e.admin.adjusted, { credits: formatCredits(amount, { sign: true }), dollars });
  return done(earned > 0 ? `${message} ${fmt(g.e.admin.pointsEarned, { n: earned.toLocaleString("en-US") })}` : message);
}

/**
 * Credit a deposit by hand for a member, with a promotion or none (the member page's "ฝาก (พร้อมโปร)"): the customer's
 * money came in outside the system. Needs the deposit approval permission; the deposit is made and credited at once,
 * as an approval would (services/finance staffDeposit). `units`: the credits staff typed, in stored units.
 */
/**
 * A staff deposit stopped before anything is made: the guard's line would take its promotion's bonus (services/finance
 * NoBonusAsk). The form asks staff with the credit it was judged on and sends it again with `noBonusOk`.
 */
export type StaffDepositResult = ActionResult | { ok: false; error: string; noBonus: { credit: number | null; games: boolean } };

export async function staffDepositAction(
  userId: number,
  units: number,
  input: {
    promotionId?: number | null;
    bankAccountId?: number | null;
    viaGateway?: boolean;
    qrDepositId?: number | null;
    notQr?: boolean;
    key?: string;
    note?: string;
    /** staff were shown that the guard's line takes the promotion's bonus and said to credit it without */
    noBonusOk?: boolean;
  },
): Promise<StaffDepositResult> {
  const g = await gate("finance.deposit");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const promotionId = input?.promotionId ?? null;
  const bankAccountId = input?.bankAccountId ?? null;
  const qrDepositId = input?.qrDepositId ?? null;
  if ((promotionId !== null && !isId(promotionId)) || (bankAccountId !== null && !isId(bankAccountId)) || (qrDepositId !== null && !isId(qrDepositId))) {
    return { ok: false, error: g.e.generic.invalid };
  }
  // The form's own key (a uuid), so the same submission sent twice makes one deposit.
  const key = typeof input?.key === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.key) ? input.key.toLowerCase() : null;
  const viaGateway = input?.viaGateway === true;
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.adjustMemberOnly };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  const amount = Number(units);
  const note = String(input?.note ?? "")
    .trim()
    .slice(0, 120);
  const [{ wallet }, accounts] = await Promise.all([getSettings(), depositAccounts()]);
  const problem = staffDepositProblem(
    { units: amount, accountId: bankAccountId, viaGateway, qrLinked: qrDepositId !== null, note },
    { min: wallet.depositMin, max: wallet.depositMax, accounts: accounts.map((a) => a.id) },
  );
  if (problem === "amount") return { ok: false, error: g.e.admin.staffDepositAmount };
  if (problem === "range") return { ok: false, error: fmt(g.e.admin.staffDepositRange, { min: formatCredits(wallet.depositMin), max: formatCredits(wallet.depositMax) }) };
  if (problem === "account") return { ok: false, error: g.e.admin.staffDepositAccount };
  if (problem === "note") return { ok: false, error: g.e.admin.staffDepositNote };
  const r = await staffDeposit(userId, amount, {
    promotionId,
    bankAccountId,
    qrDepositId,
    notQr: input?.notQr === true,
    key,
    note,
    noBonusOk: input?.noBonusOk === true,
    actorId: g.viewer.id,
    ip: g.ip,
  });
  if (!r.ok) return "noBonus" in r ? { ok: false, error: r.error, noBonus: r.noBonus } : { ok: false, error: r.error };
  const vars = { credits: formatCredits(amount), dollars: money(amount), bonus: formatCredits(r.bonus) };
  const message =
    r.noBonus === "line"
      ? g.e.admin.staffDepositNoBonusLine
      : r.noBonus === "unknown"
        ? g.e.admin.staffDepositNoBonusUnknown
        : r.bonus > 0
          ? g.e.admin.staffDepositBonus
          : g.e.admin.staffDeposited;
  return done(fmt(message, vars));
}

/**
 * Give a deposit credited lately the promotion it didn't get (the member page's "ให้โปรย้อนหลัง", services/finance
 * lateBonus). Needs finance.deposit and a reason.
 */
export async function lateBonusAction(userId: number, depositId: number, promotionId: number, note: string): Promise<ActionResult> {
  const g = await gate("finance.deposit");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId) || !isId(depositId) || !isId(promotionId)) return { ok: false, error: g.e.generic.invalid };
  const reason = String(note ?? "").trim();
  if (reason.length < 3) return { ok: false, error: g.e.admin.staffDepositNote };
  // A member's open account only, as a deposit by hand.
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.adjustMemberOnly };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  const r = await lateBonus(userId, depositId, { promotionId, note: reason, actorId: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: r.error };
  return done(fmt(g.e.admin.lateBonusDone, { bonus: formatCredits(r.bonus), title: r.title }));
}

/**
 * Give a staff top-up ("เพิ่ม") the promotion it didn't get, turning it into a deposit with it (the member page's
 * "ให้โปรย้อนหลัง", services/finance lateTopUpBonus). Needs finance.deposit and a reason; the receiving account is
 * chosen as a deposit by hand asks it (one of the site's deposit accounts, or the payment gateway: none).
 */
export async function lateTopUpBonusAction(
  userId: number,
  txId: number,
  promotionId: number,
  input: { bankAccountId?: number | null; viaGateway?: boolean },
  note: string,
): Promise<ActionResult> {
  const g = await gate("finance.deposit");
  if ("refusal" in g) return g.refusal;
  const bankAccountId = input?.bankAccountId ?? null;
  if (!isId(userId) || !isId(txId) || !isId(promotionId) || (bankAccountId !== null && !isId(bankAccountId))) return { ok: false, error: g.e.generic.invalid };
  const reason = String(note ?? "").trim();
  if (reason.length < 3) return { ok: false, error: g.e.admin.staffDepositNote };
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.adjustMemberOnly };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  // The account the money came into: one of the site's deposit accounts when there are any, or the payment gateway.
  const viaGateway = input?.viaGateway === true;
  const accounts = (await depositAccounts()).map((a) => a.id);
  if (viaGateway ? bankAccountId !== null : bankAccountId === null ? accounts.length > 0 : !accounts.includes(bankAccountId)) {
    return { ok: false, error: g.e.admin.staffDepositAccount };
  }
  const r = await lateTopUpBonus(userId, txId, { promotionId, bankAccountId, note: reason, actorId: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: r.error };
  return done(fmt(g.e.admin.lateTopUpDone, { bonus: formatCredits(r.bonus), title: r.title }));
}

/** Add or deduct a member's points by hand. Needs members.points and a reason; never below zero. */
export async function adjustPointsAction(userId: number, delta: number, note: string): Promise<ActionResult> {
  const g = await gate("members.points");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const amount = Number(delta);
  const problem = pointsAdjustProblem(amount);
  if (problem) return { ok: false, error: g.e.admin.pointsAmount };
  const reason = String(note ?? "")
    .trim()
    .slice(0, 120);
  if (reason.length < 3) return { ok: false, error: g.e.admin.adjustReason };
  const target = await q1<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = ?", userId);
  if (target?.role !== "member") return { ok: false, error: g.e.admin.adjustMemberOnly };
  if (target.status === "closed") return { ok: false, error: g.e.admin.memberAlreadyClosed };
  let balance = 0;
  try {
    await tx(async () => {
      balance = await movePoints(userId, amount, "adjust", { note: reason, actorId: g.viewer.id });
      await audit(g.viewer.id, "member.points", `user:${userId}`, { points: amount, balance, note: reason }, Date.now(), g.ip);
    });
  } catch (e) {
    if (e instanceof InsufficientPointsError) return { ok: false, error: g.e.admin.pointsInsufficient };
    if (pointsNotMigrated(e)) return { ok: false, error: g.e.admin.pointsNotReady };
    throw e;
  }
  return done(fmt(g.e.admin.pointsAdjusted, { n: `${amount > 0 ? "+" : ""}${amount.toLocaleString("en-US")}`, balance: balance.toLocaleString("en-US") }));
}

export async function setMemberStatusAction(userId: number, status: "active" | "suspended"): Promise<ActionResult> {
  const g = await gate("members.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId) || (status !== "active" && status !== "suspended")) return { ok: false, error: g.e.generic.invalid };
  // A closed account only reopens through reopenMemberAction (members.delete), never through suspend/activate.
  const changed = (await run("UPDATE users SET status = ? WHERE id = ? AND role = 'member' AND status <> 'closed'", status, userId)).changes;
  if (!changed) return { ok: false, error: g.e.admin.memberNotFound };
  await touchMember(userId, g.viewer.id);
  if (status === "suspended") await revokeAllMemberSessions(userId);
  // A suspended member cannot open games either: the member site launches them only for active members.
  await audit(g.viewer.id, "member.status", `user:${userId}`, { status }, Date.now(), g.ip);
  return done(status === "suspended" ? g.e.admin.suspended : g.e.admin.activated);
}

export async function resetMemberPasswordAction(userId: number, password: string): Promise<ActionResult> {
  const g = await gate("members.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  if (typeof password !== "string" || password.length < 4 || password.length > 64) return { ok: false, error: g.e.admin.passwordShort };
  const changed = (await run("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'member'", await hashPassword(password), userId)).changes;
  if (!changed) return { ok: false, error: g.e.admin.memberNotFound };
  await touchMember(userId, g.viewer.id);
  await revokeAllMemberSessions(userId);
  await audit(g.viewer.id, "member.password", `user:${userId}`, undefined, Date.now(), g.ip);
  return done(g.e.admin.passwordReset);
}

export async function saveMemberNoteAction(userId: number, note: string): Promise<ActionResult> {
  const g = await gate("members.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  await run(
    "UPDATE users SET staff_note = ? WHERE id = ? AND role = 'member'",
    String(note ?? "")
      .trim()
      .slice(0, 255) || null,
    userId,
  );
  await audit(g.viewer.id, "member.note", `user:${userId}`, undefined, Date.now(), g.ip);
  return done(g.e.admin.noteSaved);
}

const reasonOf = (v: unknown) =>
  String(v ?? "")
    .trim()
    .slice(0, 200);

export async function updateMemberAction(userId: number, input: MemberEdit, reason: string): Promise<ActionResult> {
  const g = await gate("members.edit");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const why = reasonOf(reason);
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const r = await updateMember(userId, input ?? {}, why, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(g.e.admin.memberUpdated);
  const m: Record<MemberEditError, string> = {
    notFound: g.e.admin.memberNotFound,
    nothing: g.e.admin.memberNothingChanged,
    name: g.e.auth.nameRequired,
    phone: g.e.auth.phoneFormat,
    bank: g.e.admin.bankInvalid,
    account: g.e.auth.accountDigits,
    accountName: g.e.auth.accountName,
    phoneTaken: g.e.admin.memberPhoneTaken,
    bankTaken: g.e.admin.memberBankTaken,
    blocked: g.e.admin.memberBlockedValue,
  };
  return { ok: false, error: m[r.error] };
}

/** A member's birthday ("YYYY-MM-DD", or empty to clear it), with the reason for the change. */
export async function setMemberBirthdayAction(userId: number, date: string, reason: string): Promise<ActionResult> {
  const g = await gate("members.edit");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const why = reasonOf(reason);
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const r = await setMemberBirthday(userId, String(date ?? "").trim() || null, why, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(g.e.admin.memberUpdated);
  const m = { notFound: g.e.admin.memberNotFound, date: g.e.admin.birthdayInvalid, nothing: g.e.admin.memberNothingChanged, unavailable: g.e.admin.birthdayNotReady };
  return { ok: false, error: m[r.error] };
}

export async function closeMemberAction(userId: number, reason: string): Promise<ActionResult> {
  const g = await gate("members.delete");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const why = reasonOf(reason);
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const r = await closeMember(userId, why, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(g.e.admin.memberClosed);
  if ("blockers" in r) {
    const { t } = await serverI18n();
    return { ok: false, error: fmt(g.e.admin.memberCloseBlocked, { list: r.blockers.map((b) => t.admin.content.member.blockers[b]).join(", ") }) };
  }
  return { ok: false, error: r.error === "already" ? g.e.admin.memberAlreadyClosed : g.e.admin.memberNotFound };
}

export async function reopenMemberAction(userId: number, reason: string): Promise<ActionResult> {
  const g = await gate("members.delete");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const why = reasonOf(reason);
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const r = await reopenMember(userId, why, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.memberReopened) : { ok: false, error: g.e.admin.memberNotClosed };
}

/* ---------- website bank accounts ---------- */

const bankMessage = (e: Dict["errors"], error: BankError) =>
  ({
    notFound: e.admin.bankNotFound,
    invalid: e.admin.bankInvalid,
    duplicate: e.admin.bankDuplicate,
    balance: e.admin.bankArchiveBalance,
    open: e.admin.bankArchiveOpen,
    amount: e.admin.bankAmount,
    groups: e.admin.bankGroups,
    hours: e.admin.bankHours,
    cap: e.admin.bankCap,
    notReady: e.admin.bankRulesNotReady,
  })[error];

export async function saveBankAccountAction(id: number | null, input: BankAccountInput): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (id !== null && !isId(id)) return { ok: false, error: g.e.admin.bankNotFound };
  const r = await saveBankAccount(id, input, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.bankSaved) : { ok: false, error: bankMessage(g.e, r.error) };
}

/** One place up (-1) or down (1) in its list: deposit accounts are tried in this order when a member deposits. */
export async function moveBankAccountAction(id: number, dir: -1 | 1): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.bankNotFound };
  const r = await moveBankAccount(id, dir === -1 ? -1 : 1, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.bankMoved) : { ok: false, error: bankMessage(g.e, r.error) };
}

const depositRulesMessage = (e: Dict["errors"], error: DepositRulesError) =>
  ({
    capOn: e.generic.invalid,
    newDays: e.admin.depositRulesNewDays,
    vipLevel: e.admin.depositRulesVipLevel,
    regularCount: e.admin.depositRulesRegularCount,
    regularDays: e.admin.depositRulesRegularDays,
  })[error];

/** How members are sorted into groups for the deposit accounts, and the daily-cap switch. */
export async function saveDepositRulesAction(input: { capOn: boolean; newDays: number; vipLevel: number; regularCount: number; regularDays: number }): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  const { activities } = await getSettings();
  const r = await saveDepositRules(input ?? {}, activities.levels.tiers.length, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: depositRulesMessage(g.e, r.error) };
  return done(r.changed ? g.e.admin.depositRulesSaved : g.e.admin.depositRulesUnchanged);
}

/** The daily-cap switch on its own: on, an account stops being given once its deposits today reach its cap. */
export async function setDepositCapAction(on: boolean): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  const { activities, depositRules } = await getSettings();
  const tiers = activities.levels.tiers.length;
  const current = readDepositRules(depositRules);
  // A VIP level the levels page no longer has would refuse the save: the highest there is instead.
  const r = await saveDepositRules({ ...current, vipLevel: Math.min(current.vipLevel, Math.max(0, tiers - 1)), capOn: on === true }, tiers, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: depositRulesMessage(g.e, r.error) };
  return done(on === true ? g.e.admin.depositCapOn : g.e.admin.depositCapOff);
}

/* ---------- Telegram ---------- */

const telegramMessage = (e: Dict["errors"], error: string) =>
  (
    ({
      token: e.admin.telegramToken,
      chat: e.admin.telegramChat,
      alertsChat: e.admin.telegramAlertsChat,
      noKey: e.admin.telegramNoKey,
      needToken: e.admin.telegramNeedToken,
    }) as Record<string, string>
  )[error];

const telegramInput = (raw: unknown): TelegramInput => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (k: string, max: number) => (typeof r[k] === "string" ? (r[k] as string).slice(0, max) : "");
  return { enabled: r.enabled === true, clearToken: r.clearToken === true, token: text("token", 120), matchedChat: text("matchedChat", 60), alertsChat: text("alertsChat", 60) };
};

export async function saveTelegramAction(raw: unknown): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  const r = await saveTelegram(telegramInput(raw), { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.telegramSaved) : { ok: false, error: telegramMessage(g.e, r.error) };
}

export async function testTelegramAction(raw: unknown): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  if (!limitLocal(`telegram-test:${g.viewer.id}`, 6, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const r = await testTelegram(telegramInput(raw));
  return r.ok ? { ok: true, message: g.e.admin.telegramTestOk } : { ok: false, error: telegramMessage(g.e, r.error) ?? fmt(g.e.admin.telegramTestFailed, { error: r.error }) };
}

export async function retryTelegramAction(): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  const n = await retryTelegram();
  await audit(g.viewer.id, "telegram.retry", "settings:telegram", { messages: n }, Date.now(), g.ip);
  return done(fmt(g.e.admin.telegramRetried, { n }));
}

/* ---------- phone notifications (broadcasts) ---------- */

/** Members a broadcast to `audience` ("all" or "away:14") would reach now. */
export async function pushAudienceAction(audience: unknown): Promise<ActionResult<{ members: number }>> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const a = parseAudience(audience);
  if (!a) return { ok: false, error: g.e.generic.invalid };
  return { ok: true, data: { members: await audienceSize(a) } };
}

export async function sendBroadcastAction(input: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!pushConfig()) return { ok: false, error: g.e.admin.pushNotReady };
  if (!limitLocal(`push-broadcast:${g.viewer.id}`, 3, 10 * 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const b = cleanBroadcast(typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {});
  if (!b.ok) return { ok: false, error: b.error === "text" ? g.e.admin.pushTextRequired : g.e.generic.invalid };
  await createBroadcast({ id: g.viewer.id, ip: g.ip }, b);
  return done(g.e.admin.pushQueued);
}

export async function cancelBroadcastAction(id: number): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || !(await cancelBroadcast(id, { id: g.viewer.id, ip: g.ip }))) return { ok: false, error: g.e.wallet.alreadyProcessed };
  return done(g.e.admin.pushCancelled);
}

export async function archiveBankAccountAction(id: number): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.bankNotFound };
  const r = await archiveBankAccount(id, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.bankArchived) : { ok: false, error: bankMessage(g.e, r.error) };
}

export async function adjustBankAccountAction(id: number, amountBaht: number, reason: string): Promise<ActionResult> {
  const g = await gate("banks.adjust");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.bankNotFound };
  const why = reasonOf(reason);
  if (why.length < 3) return { ok: false, error: g.e.admin.reasonRequired };
  const amount = unitsOfDollars(Number(amountBaht));
  const r = await adjustBankAccount(id, amount, why, { id: g.viewer.id, ip: g.ip });
  return r.ok
    ? done(fmt(g.e.admin.bankAdjusted, { amount: `${amount > 0 ? "+" : ""}${formatBaht(amount)}` }))
    : { ok: false, error: bankMessage(g.e, r.error) };
}

/* ---------- staff alerts ---------- */

/**
 * What the back office's alert poller asks every 15 seconds: requests waiting for staff. The poller is
 * only mounted for staff who can open the finance page.
 */
/**
 * What waits for finance staff, for the alerts' check every few seconds: the menu's counts (with the server's
 * time, as the menu's) and the items the alert cards are made of.
 */
export async function staffAlertsAction(): Promise<{ ok: true; deposits: number; withdrawals: number; at: number; items: MoneyAlert[] } | { ok: false }> {
  const g = await gate("finance.view");
  if ("refusal" in g) return { ok: false };
  const at = Date.now();
  const [counts, items] = await Promise.all([pendingCounts(), waitingAlerts(at)]);
  return { ok: true, deposits: counts.deposits, withdrawals: counts.withdrawals, at, items };
}

/* ---------- bank list ---------- */

const bankListMessage = (e: Dict["errors"], error: BankListError) => (error === "lastOne" ? e.admin.bankListLastOne : e.admin.bankListUnknown);

/** Let members pick this bank when they link their account (or stop offering it). */
export async function setBankOnAction(code: string, on: boolean): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  const r = await switchBank(String(code ?? ""), on === true, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.bankListSaved) : { ok: false, error: bankListMessage(g.e, r.error) };
}

export async function moveBankAction(code: string, dir: -1 | 1): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  const r = await moveBank(String(code ?? ""), dir === -1 ? -1 : 1, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.bankListSaved) : { ok: false, error: bankListMessage(g.e, r.error) };
}

/* ---------- home-page ticker ---------- */

export async function saveTickerAction(input: unknown): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  const r = await saveTicker(input, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(g.e.admin.tickerSaved);
  return { ok: false, error: fmt(r.error === "noteEmpty" ? g.e.admin.tickerNoteEmpty : g.e.admin.tickerNoteRange, { n: r.note }) };
}

/* ---------- payment gateways ---------- */

const gatewayMessage = (e: Dict["errors"], error: GatewaySaveError): string =>
  ({
    provider: e.admin.gatewayProvider,
    name: e.admin.gatewayName,
    mode: e.admin.gatewayMode,
    key: e.admin.gatewayKey,
    keyMode: e.admin.gatewayKeyMode,
    secret: e.admin.gatewaySecret,
    webhookSecret: e.admin.gatewayWebhookSecret,
    token: e.admin.gatewayToken,
    testers: e.admin.gatewayTesters,
    limits: e.admin.gatewayLimits,
    channels: e.admin.gatewayChannelsInvalid,
    notFound: e.admin.gatewayNotFound,
    tokenTaken: e.admin.gatewayTokenTaken,
    noSecretKey: e.admin.gatewayNoSecretKey,
  })[error];

/** The form's fields as the service expects them; anything missing or of the wrong type becomes blank. */
function gatewayInput(raw: unknown): GatewayInput {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (k: string, max: number) => (typeof r[k] === "string" ? (r[k] as string).slice(0, max) : "");
  const num = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : Number.NaN);
  return {
    provider: text("provider", 40),
    name: text("name", 100),
    mode: text("mode", 20),
    apiKey: text("apiKey", 400),
    apiSecret: text("apiSecret", 400),
    webhookSecret: text("webhookSecret", 400),
    token: text("token", 100),
    testers: text("testers", 2000),
    minBaht: num("minBaht"),
    maxBaht: num("maxBaht"),
    active: r.active === true,
    sort: num("sort"),
    // The accounts the gateway pays members' money into (abateleg: ABA, Woori), as the form read and staff set them.
    ...(Array.isArray(r.channels) ? { channels: r.channels.slice(0, 50) } : {}),
  };
}

export async function saveGatewayAction(id: number | null, input: GatewayInput): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (id !== null && !isId(id)) return { ok: false, error: g.e.admin.gatewayNotFound };
  const r = await saveGateway(id, gatewayInput(input), { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.gatewaySaved) : { ok: false, error: gatewayMessage(g.e, r.error) };
}

export async function renewGatewayTokenAction(id: number): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.gatewayNotFound };
  const r = await renewGatewayToken(id, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.gatewayTokenRenewed) : { ok: false, error: g.e.admin.gatewayNotFound };
}

export async function archiveGatewayAction(id: number): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.gatewayNotFound };
  const r = await archiveGateway(id, { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.gatewayArchived) : { ok: false, error: g.e.admin.gatewayNotFound };
}

/** Upload a logo for a gateway (null: back to the provider's own). Members see it on the deposit tab. */
export async function setGatewayLogoAction(id: number, formData: FormData | null): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.gatewayNotFound };
  let logo: string | null = null;
  if (formData) {
    const file = formData.get("logo");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: g.e.upload.empty };
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), `gateway-${id}`, { kind: "banner", ownerId: g.viewer.id, profile: "gatewayLogo" });
    if (!saved.ok) return { ok: false, error: saved.error };
    logo = saved.name;
  }
  const r = await setGatewayLogo(id, logo, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) {
    if (logo) await removeImage(logo);
    return { ok: false, error: g.e.admin.gatewayNotFound };
  }
  return done(logo ? g.e.admin.gatewayLogoSaved : g.e.admin.gatewayLogoRemoved);
}

/** The AMB agent's credit below which the team's Telegram is told (dollars typed; 0 turns the alert off). */
export async function saveAmbLowCreditAction(dollars: unknown): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const n = typeof dollars === "number" ? dollars : Number(String(dollars ?? "").replace(/[,\s$]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000 || Math.round(n * 100) !== n * 100) return { ok: false, error: g.e.games.ambLowLine };
  const amb = await getSetting("amb");
  const lowCredit = unitsOfDollars(n);
  if (amb.lowCredit !== lowCredit) {
    await setSetting("amb", { ...amb, lowCredit });
    await audit(g.viewer.id, "settings.amb", "amb", { before: { lowCredit: amb.lowCredit }, after: { lowCredit } }, Date.now(), g.ip);
  }
  return done(lowCredit > 0 ? g.e.games.ambLowSaved : g.e.games.ambLowOff);
}

/**
 * The credit guard (domain/credit-guard.ts): on or off, the line a member's credit must fall under (dollars typed),
 * which credit puts a member under a condition, and whether a promotion's or activity's turnover done frees them.
 */
export async function saveGuardAction(input: unknown): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  const v = (input ?? {}) as { enabled?: unknown; line?: unknown; sources?: unknown; turnoverFrees?: unknown };
  const n = typeof v.line === "number" ? v.line : Number(String(v.line ?? "").replace(/[,\s$]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || Math.round(n * 100) !== n * 100) return { ok: false, error: g.e.admin.guardLine };
  // At least one withdrawal step ($0.10): a member who withdraws everything keeps less, so is always freed.
  const threshold = unitsOfDollars(n);
  if (!isGuardLine(threshold, WITHDRAW_STEP)) return { ok: false, error: g.e.admin.guardLine };
  const given = (v.sources && typeof v.sources === "object" ? v.sources : {}) as Record<string, unknown>;
  const next: GuardSettings = {
    enabled: v.enabled === true,
    threshold,
    sources: Object.fromEntries(GUARD_SOURCES.map((k) => [k, given[k] === true])) as GuardSettings["sources"],
    turnoverFrees: v.turnoverFrees === true,
  };
  if (next.enabled && !GUARD_SOURCES.some((k) => next.sources[k])) return { ok: false, error: g.e.admin.guardSources };
  const current = readGuard(await getSetting("guard"));
  const diff = changes(flat({ guard: current }), flat({ guard: next }));
  if (Object.keys(diff.after).length > 0) {
    await tx(async () => {
      await setSetting("guard", next);
      await audit(g.viewer.id, "settings.guard", "guard", diff, Date.now(), g.ip);
    });
  }
  return done(g.e.admin.guardSaved);
}

/**
 * The gateway's own accounts members can pay into (abateleg: its ABA and Woori accounts), read with the keys typed
 * in the gateway form (or, while they are blank on a saved gateway, the stored ones), with staff's choices so far.
 * Nothing is saved: the form saves the choices with the gateway.
 */
export async function previewGatewayChannelsAction(input: unknown): Promise<ActionResult<GatewayChannel[]>> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!limitLocal(`gateway-check:${g.viewer.id}`, 10, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const v = (input ?? {}) as { provider?: unknown; apiKey?: unknown; apiSecret?: unknown; gatewayId?: unknown };
  const provider = providerOf(String(v.provider ?? ""));
  if (!provider?.channels) return { ok: false, error: g.e.admin.gatewayNoChannels };
  const apiKey = typeof v.apiKey === "string" ? v.apiKey.trim() : "";
  const apiSecret = typeof v.apiSecret === "string" ? v.apiSecret.trim() : "";
  const saved = isId(v.gatewayId) ? await gatewayById(v.gatewayId) : null;
  const creds = apiKey && apiSecret ? { apiKey, secret: apiSecret } : saved?.provider === String(v.provider) ? saved.creds : null;
  if (!creds) return { ok: false, error: g.e.admin.gatewayChannelsNeedKeys };
  const listed = await provider.channels(creds);
  if (!listed.ok) return { ok: false, error: fmt(g.e.admin.gatewayChannelsFailed, { message: `${listed.code}: ${listed.message}`.slice(0, 160) }) };
  const channels = mergeChannels(saved?.channels ?? [], listed.accounts);
  return { ok: true, message: fmt(g.e.admin.gatewayChannelsRead, { n: channels.length }), data: channels };
}

/** Try the stored keys against the gateway (no money moves); the page shows the answer afterwards too. */
export async function checkGatewayAction(id: number): Promise<ActionResult> {
  const g = await gate("banks.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.gatewayNotFound };
  if (!limitLocal(`gateway-check:${g.viewer.id}`, 10, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const r = await checkGateway(id);
  refresh();
  if (r.ok) return { ok: true, message: fmt(g.e.admin.gatewayCheckOk, { org: r.org || "-" }) };
  if (r.code === "notFound") return { ok: false, error: g.e.admin.gatewayNotFound };
  if (r.code === "noKeys") return { ok: false, error: g.e.admin.gatewayNoKeys };
  return { ok: false, error: fmt(g.e.admin.gatewayCheckFail, { error: r.message ? `${r.code}: ${r.message}` : r.code }) };
}

/* ---------- finance ---------- */

export async function reviewDepositAction(id: number, approve: boolean, note = ""): Promise<ActionResult> {
  const g = await gate("finance.deposit");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.itemNotFound };
  if (!approve) {
    const r = await rejectDeposit(id, g.viewer.id, String(note ?? ""), Date.now(), g.ip);
    return r.ok ? done(g.e.admin.depositRejected) : { ok: false, error: r.error };
  }
  const r = await approveDeposit(id, g.viewer.id, Date.now(), g.ip);
  if (!r.ok) return { ok: false, error: r.error };
  // Credited to the main balance, which the games play with; or held for a member under a condition (said first). A
  // promotion's bonus not paid says why (the note kept on the deposit).
  if (r.held) return done(r.why ? `${g.e.admin.depositApprovedHeld} · ${r.why}` : g.e.admin.depositApprovedHeld);
  return done(r.why ? fmt(g.e.admin.depositApprovedNoBonus, { why: r.why }) : g.e.admin.depositApproved);
}

/** Send a pending withdrawal to a payment gateway, which pays the member's account. */
export async function sendWithdrawalToGatewayAction(id: number, gatewayId: number): Promise<ActionResult> {
  const g = await gate("finance.withdraw");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || !isId(gatewayId)) return { ok: false, error: g.e.admin.itemNotFound };
  const r = await sendWithdrawalToGateway(id, gatewayId, { id: g.viewer.id, ip: g.ip });
  if (r.ok) return done(r.state === "sent" ? g.e.admin.payoutSent : g.e.admin.payoutUnknown);
  if (r.error === "rejected") return { ok: false, error: fmt(g.e.admin.payoutRejected, { error: r.message ? `${r.code}: ${r.message}` : r.code }) };
  return { ok: false, error: { notFound: g.e.admin.itemNotFound, busy: g.e.admin.payoutInFlight, noGateway: g.e.admin.payoutNoGateway }[r.error] };
}

/**
 * Staff paid a withdrawal themselves: from which website account, and the bank's reference number.
 * Recorded with who and from which address; nothing of it can be edited afterwards.
 */
export async function payWithdrawalByHandAction(id: number, formData: FormData): Promise<ActionResult> {
  const g = await gate("finance.withdraw");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.itemNotFound };
  const from = Number(formData.get("paidFrom"));
  const paidFromId = isId(from) ? from : null;
  const transferRef = String(formData.get("transferRef") ?? "").slice(0, 100);
  const r = await approveWithdrawal(id, g.viewer.id, Date.now(), g.ip, paidFromId, { transferRef });
  if (!r.ok) return { ok: false, error: r.error };
  return done(g.e.admin.withdrawPaid);
}

export async function reviewWithdrawalAction(id: number, approve: boolean, note = "", paidFromId: number | null = null): Promise<ActionResult> {
  const g = await gate("finance.withdraw");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || (paidFromId !== null && !isId(paidFromId))) return { ok: false, error: g.e.admin.itemNotFound };
  const r = approve
    ? await approveWithdrawal(id, g.viewer.id, Date.now(), g.ip, paidFromId)
    : await rejectWithdrawal(id, g.viewer.id, String(note ?? ""), Date.now(), g.ip);
  if (!r.ok) return { ok: false, error: r.error };
  return done(approve ? g.e.admin.withdrawPaid : g.e.admin.withdrawRejected);
}

/* ---------- promotions and vouchers ---------- */

const promoSchema = z.object({
  title: z.string().trim().min(2).max(80),
  summary: z.string().trim().min(2).max(200),
  details: z.string().trim().max(500),
  bonusPercent: z.number().int().min(0).max(200),
  maxBonus: z.number().min(0).max(1_000_000),
  minDeposit: z.number().min(0).max(1_000_000),
  turnoverX: z.number().int().min(0).max(50),
  /** withdrawals capped at the deposit times this while the bonus's condition lasts (domain/credit-guard isCapX); 0: no cap */
  withdrawCapX: z.number().default(0),
  /** a fixed most withdrawn under it, in dollars (0: none); the tighter of it and the multiple applies (domain/promo-bonus promoCap) */
  withdrawCapMax: z.number().min(0).max(1_000_000).default(0),
  /** the most a deposit may be to take it, in dollars (0: none); the same as the minimum: that deposit only */
  maxDeposit: z.number().min(0).max(1_000_000).default(0),
  /** only with the member's first deposit */
  firstDepositOnly: z.boolean().default(false),
  oncePerUser: z.boolean(),
  /** only for members who haven't deposited in this many days; 0 for everyone */
  awayDays: z.number().int().min(0).max(365).default(0),
  /** happy hour: "HH:MM" to "HH:MM" (Bangkok), both or neither (domain/promo-rules) */
  hoursFrom: z.string().max(5).nullable().default(null),
  hoursTo: z.string().max(5).nullable().default(null),
  /** a birthday promotion: on the day, the week from it, or the month */
  birthday: z.enum(BIRTHDAY_SCOPES).nullable().default(null),
  /** the deposit that makes this many days in a row; 0 for none */
  streakDays: z.number().int().min(0).max(STREAK_MAX).default(0),
  active: z.boolean(),
  i18n: z.unknown().optional(),
});

const contentChanged = () => invalidate("content:");

export async function savePromotionAction(id: number | null, input: unknown): Promise<ActionResult<{ id: number }>> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const p = promoSchema.safeParse(input);
  if (!p.success) return { ok: false, error: g.e.generic.invalid };
  const v = p.data;
  // Happy hour needs both ends; a streak is 2 days or more; a promotion is for a birthday or a streak, not both.
  const from = v.hoursFrom ? parseClock(v.hoursFrom) : null;
  const to = v.hoursTo ? parseClock(v.hoursTo) : null;
  if ((v.hoursFrom || v.hoursTo) && (from === null || to === null || from === to)) return { ok: false, error: g.e.admin.promoHoursInvalid };
  if (v.streakDays !== 0 && v.streakDays < STREAK_MIN) return { ok: false, error: g.e.admin.promoStreakInvalid };
  if (v.birthday && v.streakDays > 0) return { ok: false, error: g.e.admin.promoBirthdayOrStreak };
  const combo = promoComboProblem({ firstDepositOnly: v.firstDepositOnly, awayDays: v.awayDays, streakDays: v.streakDays });
  if (combo) return { ok: false, error: combo === "firstAway" ? g.e.admin.promoFirstAway : g.e.admin.promoFirstStreak };
  if (!isCapX(v.withdrawCapX)) return { ok: false, error: g.e.admin.withdrawCapX };
  if (capMaxBelowMin({ withdrawCapMax: unitsOfDollars(v.withdrawCapMax), minDeposit: unitsOfDollars(v.minDeposit) })) return { ok: false, error: g.e.admin.promoCapMaxBelowMin };
  if (maxDepositBelowMin({ maxDeposit: unitsOfDollars(v.maxDeposit), minDeposit: unitsOfDollars(v.minDeposit) })) return { ok: false, error: g.e.admin.promoMaxDepositBelowMin };
  const translations = json.str(cleanContentI18n(v.i18n, { title: 80, summary: 200, details: 500 }));
  const values = [
    v.title,
    v.summary,
    v.details,
    v.bonusPercent,
    unitsOfDollars(v.maxBonus),
    unitsOfDollars(v.minDeposit),
    v.turnoverX,
    v.oncePerUser ? 1 : 0,
    v.awayDays,
    v.active ? 1 : 0,
    translations,
  ] as const;
  let promoId = id;
  if (id === null) {
    promoId = (
      await run(
        "INSERT INTO promotions (title, summary, details, bonus_percent, max_bonus, min_deposit, turnover_x, once_per_user, away_days, active, i18n, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 99, ?)",
        ...values,
        Date.now(),
      )
    ).lastId;
  } else {
    if (!isId(id)) return { ok: false, error: g.e.admin.promoNotFound };
    await run(
      "UPDATE promotions SET title = ?, summary = ?, details = ?, bonus_percent = ?, max_bonus = ?, min_deposit = ?, turnover_x = ?, once_per_user = ?, away_days = ?, active = ?, i18n = ? WHERE id = ?",
      ...values,
      id,
    );
  }
  // The conditions migration 35 added and the withdrawal cap migration 42 did: a server still on an older schema
  // saves the rest and leaves these out
  await tolerateMissingColumn(
    () => run("UPDATE promotions SET window_from = ?, window_to = ?, birthday = ?, streak_days = ? WHERE id = ?", from, to, v.birthday, v.streakDays, promoId),
    undefined,
  );
  await tolerateMissingColumn(() => run("UPDATE promotions SET withdraw_cap_x = ? WHERE id = ?", v.withdrawCapX, promoId), undefined);
  // Migration 44's: a fixed withdrawal most and first deposit only.
  await tolerateMissingColumn(
    () => run("UPDATE promotions SET withdraw_cap_max = ?, first_deposit_only = ? WHERE id = ?", unitsOfDollars(v.withdrawCapMax), v.firstDepositOnly ? 1 : 0, promoId),
    undefined,
  );
  // Migration 45's: the most deposit.
  await tolerateMissingColumn(() => run("UPDATE promotions SET max_deposit = ? WHERE id = ?", unitsOfDollars(v.maxDeposit), promoId), undefined);
  contentChanged();
  await audit(g.viewer.id, id === null ? "promotion.create" : "promotion.update", `promotion:${promoId}`, v, Date.now(), g.ip);
  refresh();
  return { ok: true, message: g.e.admin.promoSaved, data: { id: promoId! } };
}

/** The promotion's picture (shown on the member site's promotions page), or with `formData` null none. */
export async function setPromotionImageAction(id: number, formData: FormData | null): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.promoNotFound };
  const old = await q1<{ image: string | null }>("SELECT image FROM promotions WHERE id = ?", id);
  if (!old) return { ok: false, error: g.e.admin.promoNotFound };
  let image: string | null = null;
  if (formData) {
    const file = formData.get("image");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: g.e.upload.empty };
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), `promo-${id}`, { kind: "banner", ownerId: g.viewer.id, profile: "promotion" });
    if (!saved.ok) return { ok: false, error: saved.error };
    image = saved.name;
  }
  await run("UPDATE promotions SET image = ? WHERE id = ?", image, id);
  if (old.image && old.image !== image) await removeImage(old.image);
  contentChanged();
  await audit(g.viewer.id, image ? "promotion.image" : "promotion.image.clear", `promotion:${id}`, undefined, Date.now(), g.ip);
  return done(image ? g.e.admin.promoImageSaved : g.e.admin.promoImageRemoved);
}

export async function createVoucherAction(input: { code: string; value: number; maxUses: number; days: number; note: string; withdrawCapX?: number }): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const code = String(input?.code ?? "")
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9]{4,20}$/.test(code)) return { ok: false, error: g.e.admin.voucherCode };
  if (await q1("SELECT 1 FROM vouchers WHERE code = ?", code)) return { ok: false, error: g.e.admin.voucherTaken };
  const value = unitsOfDollars(Number(input.value));
  const maxUses = Math.round(Number(input.maxUses));
  if (!(value > 0) || value > 100_000_00 || !(maxUses > 0) || maxUses > 1_000_000) return { ok: false, error: g.e.admin.voucherValue };
  const days = Math.round(Number(input.days));
  // The withdrawal cap: the coupon's credit times this while its condition lasts (0: none).
  const capX = Number(input.withdrawCapX ?? 0);
  if (!isCapX(capX)) return { ok: false, error: g.e.admin.withdrawCapX };
  const made = await run(
    "INSERT INTO vouchers (code, value, max_uses, expires_at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    code,
    value,
    maxUses,
    days > 0 ? Date.now() + Math.min(days, 3650) * 86_400_000 : null,
    String(input.note ?? "").slice(0, 80) || null,
    g.viewer.id,
    Date.now(),
  );
  // Before migration 42 there is no cap to keep.
  if (capX > 0) await tolerateMissingColumn(() => run("UPDATE vouchers SET withdraw_cap_x = ? WHERE id = ?", capX, made.lastId), undefined);
  await audit(g.viewer.id, "voucher.create", `voucher:${code}`, { value, maxUses, days, withdrawCapX: capX }, Date.now(), g.ip);
  return done(fmt(g.e.admin.voucherCreated, { code }));
}

export async function toggleVoucherAction(id: number, active: boolean): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.voucherNotFound };
  await run("UPDATE vouchers SET active = ? WHERE id = ?", active ? 1 : 0, id);
  await audit(g.viewer.id, "voucher.toggle", `voucher:${id}`, { active }, Date.now(), g.ip);
  return done(active ? g.e.admin.voucherOn : g.e.admin.voucherOff);
}

/* ---------- site settings and theme ---------- */

/** An http(s) link of at most 300 characters, or "" for anything else. */
function httpsUrl(v: unknown): string {
  const text = String(v ?? "").trim();
  if (!text || text.length > 300) return "";
  try {
    const u = new URL(text);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export async function saveSettingsAction(input: {
  site: SiteSettings;
  wallet: WalletSettings;
  rewards: RewardSettings;
  points: PointRule;
  /** the live chat as staff pasted it (the provider's <script> tag or its address); left out: unchanged */
  liveChat?: string;
}): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  const { site, wallet, rewards, points } = input ?? ({} as typeof input);
  if (!site || !wallet || !rewards || !points) return { ok: false, error: g.e.generic.incomplete };
  const nextPoints: PointRule = { enabled: !!points.enabled, every: Number(points.every), points: Number(points.points) };
  if (pointRuleProblem(nextPoints)) return { ok: false, error: g.e.admin.settingsPoints };
  const ints = [
    wallet.depositMin,
    wallet.depositMax,
    wallet.withdrawMin,
    wallet.withdrawMax,
    wallet.withdrawPerDay,
    wallet.depositWindowMin,
    wallet.adjustMin,
    wallet.adjustMax,
    rewards.cashbackBp,
    rewards.aff1Bp,
    rewards.aff2Bp,
  ];
  if (ints.some((n) => !Number.isInteger(n) || n < 0)) return { ok: false, error: g.e.admin.settingsInts };
  if (wallet.depositMin > wallet.depositMax || wallet.withdrawMin > wallet.withdrawMax) return { ok: false, error: g.e.admin.settingsMinMax };
  if (wallet.depositWindowMin < 5 || wallet.depositWindowMin > 180) return { ok: false, error: g.e.admin.settingsWindow };
  if (rewards.cashbackBp > 5000 || rewards.aff1Bp > 1000 || rewards.aff2Bp > 1000) return { ok: false, error: g.e.admin.settingsPercent };
  if (wallet.adjustMin < unitsOfCents(1) || wallet.adjustMin > wallet.adjustMax || wallet.adjustMax > ADJUST_CEILING)
    return { ok: false, error: g.e.admin.settingsAdjust };
  const telegram = cleanTelegramContact(site.telegram);
  if (telegram === null) return { ok: false, error: g.e.admin.settingsTelegram };
  const current = await getSettings();
  // Kept as the widget's https address and data-… settings only: the member site builds the tag itself.
  const liveChat = input.liveChat === undefined ? (current.site.liveChat ?? null) : cleanLiveChat(input.liveChat);
  if (liveChat === "invalid") return { ok: false, error: g.e.admin.settingsLiveChat };
  const nextSite: SiteSettings = {
    ...current.site,
    demoMode: !!site.demoMode,
    otpRequired: !!site.otpRequired,
    registrationOpen: !!site.registrationOpen,
    telegram,
    phone: String(site.phone ?? "").slice(0, 30),
    announcement: String(site.announcement ?? "").slice(0, 200),
    announcementI18n: Object.fromEntries(
      Object.entries(cleanContentI18n(Object.fromEntries(Object.entries(site.announcementI18n ?? {}).map(([l, text]) => [l, { text }])), { text: 200 })).map(
        ([l, v]) => [l, v?.text ?? ""],
      ),
    ) as SiteSettings["announcementI18n"],
    staffTotpRequired: !!site.staffTotpRequired,
    gameAndroidUrl: httpsUrl(site.gameAndroidUrl),
    gameIosUrl: httpsUrl(site.gameIosUrl),
    liveChat,
  };
  if ((site.gameAndroidUrl && !nextSite.gameAndroidUrl) || (site.gameIosUrl && !nextSite.gameIosUrl)) return { ok: false, error: g.e.admin.settingsUrl };
  if (current.install.mode === "production" && nextSite.demoMode) {
    return { ok: false, error: g.e.admin.settingsProduction };
  }
  // Requiring 2-step for everyone while lacking it yourself would shut you out of this very page.
  if (nextSite.staffTotpRequired && !current.site.staffTotpRequired && !g.viewer.totpEnabled) {
    return { ok: false, error: g.e.admin.totpSelfFirst };
  }
  const nextWallet: WalletSettings = {
    ...current.wallet,
    depositMin: wallet.depositMin,
    depositMax: wallet.depositMax,
    withdrawMin: wallet.withdrawMin,
    withdrawMax: wallet.withdrawMax,
    withdrawPerDay: wallet.withdrawPerDay,
    depositWindowMin: wallet.depositWindowMin,
    depositAutoApprove: current.install.mode === "production" ? false : !!wallet.depositAutoApprove,
    slipRequired: !!wallet.slipRequired,
    adjustMin: wallet.adjustMin,
    adjustMax: wallet.adjustMax,
  };
  // Withdrawal caps (domain/credit-guard): whole times 0 to 1,000; a page open from before them keeps what is saved.
  const cashbackCapX = rewards.cashbackCapX ?? current.rewards.cashbackCapX;
  const affiliateCapX = rewards.affiliateCapX ?? current.rewards.affiliateCapX;
  if (!isCapX(cashbackCapX) || !isCapX(affiliateCapX)) return { ok: false, error: g.e.admin.withdrawCapX };
  const nextRewards: RewardSettings = { cashbackBp: rewards.cashbackBp, aff1Bp: rewards.aff1Bp, aff2Bp: rewards.aff2Bp, cashbackCapX, affiliateCapX };
  await tx(async () => {
    await setSetting("site", nextSite);
    await setSetting("wallet", nextWallet);
    await setSetting("rewards", nextRewards);
    await setSetting("points", nextPoints);
    await audit(
      g.viewer.id,
      "settings.site",
      "site",
      changes(
        flat({ site: current.site, wallet: current.wallet, rewards: current.rewards, points: current.points }),
        flat({ site: nextSite, wallet: nextWallet, rewards: nextRewards, points: nextPoints }),
      ),
      Date.now(),
      g.ip,
    );
  });
  return done(g.e.admin.settingsSaved);
}

/** The site's main theme; the holiday dates kept with it stay as they are. A holiday theme shows by date only. */
export async function saveThemeAction(themeId: string): Promise<ActionResult> {
  const g = await gate("theme.manage");
  if ("refusal" in g) return g.refusal;
  if (!isMainThemeId(themeId)) return { ok: false, error: g.e.admin.themeNotFound };
  const current = await getSetting("theme");
  await setSetting("theme", { ...current, id: themeId });
  await audit(g.viewer.id, "settings.theme", "theme", { id: themeId }, Date.now(), g.ip);
  updateTag("theme");
  return done(g.e.admin.themeSaved);
}

/** The days each holiday theme shows instead of the main one (domain/seasons): on or off, from and to ("MM-DD"). */
export async function saveSeasonsAction(input: unknown): Promise<ActionResult> {
  const g = await gate("theme.manage");
  if ("refusal" in g) return g.refusal;
  const raw = (input ?? {}) as Partial<Record<string, Partial<Record<string, unknown>>>>;
  const seasons = {} as Seasons;
  for (const id of SEASONS) {
    const s = raw[id];
    // Each holiday: on or off, real days, and one of its own looks
    if (!s || typeof s.on !== "boolean" || !isDay(s.from) || !isDay(s.to) || !isSeasonTheme(id, s.theme)) return { ok: false, error: g.e.admin.seasonsInvalid };
    seasons[id] = { on: s.on, from: s.from, to: s.to, theme: s.theme };
  }
  const current = await getSetting("theme");
  await setSetting("theme", { ...current, seasons });
  await audit(g.viewer.id, "settings.seasons", "theme", { before: current.seasons, after: seasons }, Date.now(), g.ip);
  updateTag("theme");
  return done(g.e.admin.seasonsSaved);
}

/* ---------- campaign links ---------- */

/** The message for a campaign field staff got wrong, or for what the database said no to. */
function campaignProblem(e: Dict["errors"], problem: CampaignField | CampaignError): ActionResult {
  const message = {
    name: e.admin.campaignName,
    channel: e.admin.campaignChannel,
    code: e.admin.campaignCode,
    note: e.admin.campaignNote,
    codeTaken: e.admin.campaignCodeTaken,
    notFound: e.admin.campaignNotFound,
  }[problem];
  const field = problem === "codeTaken" ? "code" : problem === "notFound" ? null : problem;
  return { ok: false, error: message, ...(field ? { fieldErrors: { [field]: message } } : {}) };
}

/** A new campaign link: its name, channel, code (fixed from now on) and note. */
export async function createCampaignAction(input: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const read = readCampaign(input);
  if (!read.ok) return campaignProblem(g.e, read.field);
  const r = await createCampaign(read.value, g.viewer.id, Date.now(), g.ip);
  if (!r.ok) return campaignProblem(g.e, r.error);
  return done(g.e.admin.campaignCreated);
}

/** A link's name, channel and note; its code cannot change (adverts already carry it). */
export async function updateCampaignAction(id: number, input: unknown): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return campaignProblem(g.e, "notFound");
  // The code is checked like a new one's but not used: the stored code stays.
  const read = readCampaign({ ...(input as object), code: "KEEP" });
  if (!read.ok) return campaignProblem(g.e, read.field);
  const { name, channel, note } = read.value;
  const r = await updateCampaign(id, { name, channel, note }, g.viewer.id, Date.now(), g.ip);
  if (!r.ok) return campaignProblem(g.e, r.error);
  return done(g.e.admin.campaignSaved);
}

/** Put a link away (it stops counting clicks and tagging sign-ups) or bring it back. */
export async function archiveCampaignAction(id: number, archived: boolean): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || typeof archived !== "boolean") return campaignProblem(g.e, "notFound");
  const r = await archiveCampaign(id, archived, g.viewer.id, Date.now(), g.ip);
  if (!r.ok) return campaignProblem(g.e, r.error);
  return done(archived ? g.e.admin.campaignArchived : g.e.admin.campaignRestored);
}

/* ---------- site name, meta text and images ---------- */

const SLOT_PROFILE = { logo: "logo", adminLogo: "logo", icon: "icon", share: "share" } as const;

/** One audit line for a branding change; a removed text shows as null. */
async function auditBranding(actorId: number, ip: string | null, before: object, after: object) {
  const b = flat(before as Record<string, unknown>);
  const a = flat(after as Record<string, unknown>);
  for (const k of Object.keys(b)) if (!(k in a)) a[k] = null;
  const diff = changes(b, a);
  // The home page's text runs to thousands of characters: kept by its beginning.
  const short = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, auditText(v)]));
  await audit(actorId, "settings.branding", "branding", { before: short(diff.before), after: short(diff.after) }, Date.now(), ip);
}

export async function saveBrandingAction(input: BrandText): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  if (!input) return { ok: false, error: g.e.generic.incomplete };
  const { before, after } = await updateBranding(cleanBrandText(input));
  await auditBranding(g.viewer.id, g.ip, before, after);
  updateTag("branding");
  return done(g.e.admin.brandingSaved);
}

/** Upload one image, or with `formData` null go back to the built-in one. Old files are kept: cached pages still point at them. */
export async function setBrandImageAction(slot: BrandSlot, formData: FormData | null): Promise<ActionResult> {
  const g = await gate("settings.manage");
  if ("refusal" in g) return g.refusal;
  if (!isBrandSlot(slot)) return { ok: false, error: g.e.generic.invalid };
  let name: string | null = null;
  let message = g.e.admin.brandingImageReset;
  if (formData) {
    const file = formData.get("image");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: g.e.upload.empty };
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), `brand-${slot.toLowerCase()}`, {
      ownerId: g.viewer.id,
      profile: SLOT_PROFILE[slot],
    });
    if (!saved.ok) return { ok: false, error: saved.error };
    name = saved.name;
    message = fmt(g.e.admin.brandingImageSaved, { width: saved.width, height: saved.height, kb: Math.max(1, Math.round(saved.size / 1024)) });
  }
  const { before, after } = await updateBranding({ [slot]: name });
  await auditBranding(g.viewer.id, g.ip, before, after);
  updateTag("branding");
  return done(message);
}

/* ---------- home slider banners ---------- */

export async function saveBannerAction(id: number | null, formData: FormData): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (id !== null && !isId(id)) return { ok: false, error: g.e.banners.notFound };
  const text = (k: string) => String(formData.get(k) ?? "");
  const r = await saveBanner(
    id,
    {
      tag: text("tag"),
      title: text("title"),
      subtitle: text("subtitle"),
      ctaLabel: text("ctaLabel"),
      ctaHref: text("ctaHref"),
      art: text("art"),
      tone: text("tone"),
      showText: formData.get("showText") === "on",
      active: formData.get("active") === "on",
      i18n: (() => {
        try {
          return JSON.parse(text("i18n") || "{}");
        } catch {
          return {};
        }
      })(),
    },
    g.viewer.id,
  );
  if (!r.ok) return { ok: false, error: r.error };
  const file = formData.get("image");
  if (file instanceof File && file.size > 0) {
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), `banner-${r.id}`, { kind: "banner", ownerId: g.viewer.id });
    if (!saved.ok) return { ok: false, error: fmt(g.e.admin.bannerImageFailed, { error: saved.error }) };
    await setBannerImage(r.id, saved.name, g.viewer.id);
  } else if (formData.get("removeImage") === "on") {
    await setBannerImage(r.id, null, g.viewer.id);
  }
  return done(id === null ? g.e.admin.bannerAdded : g.e.admin.bannerSaved);
}

export async function moveBannerAction(id: number, dir: -1 | 1): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.banners.notFound };
  await moveBanner(id, dir === -1 ? -1 : 1, g.viewer.id);
  return done(g.e.admin.bannerMoved);
}

/* ---------- game providers (AMB SuperAPI): switches, tabs, logos, catalog sync ---------- */

/** Offer a provider to members, or take it off the lobby (games in progress still settle). */
export async function setGameProductAction(productId: string, enabled: boolean): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isProductId(productId) || typeof enabled !== "boolean") return { ok: false, error: g.e.games.notFound };
  const changed = (await run("UPDATE game_products SET enabled = ? WHERE product_id = ?", enabled ? 1 : 0, productId)).changes;
  if (!changed) return { ok: false, error: g.e.games.notFound };
  invalidate("games:");
  await audit(g.viewer.id, "games.product", `product:${productId}`, { enabled }, Date.now(), g.ip);
  return done(enabled ? g.e.games.productOn : g.e.games.productOff);
}

export async function setGameProductsAction(productIds: string[], enabled: boolean): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const valid = Array.isArray(productIds) && productIds.length > 0 && productIds.length <= MAX_BULK_PRODUCTS && productIds.every(isProductId);
  if (!valid || typeof enabled !== "boolean") return { ok: false, error: g.e.generic.invalid };
  const changed = await setProductsEnabled([...new Set(productIds)], enabled);
  if (changed.length === 0) return done(g.e.games.productsUnchanged);
  invalidate("games:");
  // One line each, so a provider's history is found the same way as a single switch.
  for (const id of changed) await audit(g.viewer.id, "games.product", `product:${id}`, { enabled }, Date.now(), g.ip);
  return done(fmt(enabled ? g.e.games.productsOn : g.e.games.productsOff, { n: changed.length }));
}

/** The lobby tab a provider shows in: one of the tabs, or "" for the default. */
export async function setGameCategoryAction(productId: string, category: string): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isProductId(productId)) return { ok: false, error: g.e.games.notFound };
  if (category !== "" && !isCategory(category)) return { ok: false, error: g.e.games.category };
  const chosen = category === "" ? null : category;
  const before = await setProductCategory(productId, chosen);
  if (before === undefined) return { ok: false, error: g.e.games.notFound };
  invalidate("games:");
  await audit(g.viewer.id, "games.category", `product:${productId}`, changes({ category: before }, { category: chosen }), Date.now(), g.ip);
  const { t } = await serverI18n();
  const names = t.admin.content.games.categories;
  if (chosen) return done(fmt(g.e.games.categorySaved, { category: names[chosen] }));
  const row = await q1<{ grp: string }>("SELECT grp FROM game_products WHERE product_id = ?", productId);
  return done(fmt(g.e.games.categoryDefault, { category: row && isCategory(row.grp) ? names[row.grp] : "-" }));
}

const betLimitSchema = z.object({
  group: z.string().max(12).optional(),
  fields: z.partialRecord(z.enum(BET_FIELDS), z.string().max(20)).optional(),
});

/**
 * The bet limit a provider's games open with (AMB logIn): a live casino's limit group, or a sports
 * product's amounts; all empty goes back to the provider's own limits. Applies from a member's next game.
 */
export async function setGameBetLimitAction(productId: string, input: BetLimitInput): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isProductId(productId)) return { ok: false, error: g.e.games.notFound };
  const parsed = betLimitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: g.e.generic.invalid };
  const r = await saveProductBetLimit(productId, parsed.data);
  if (!r.ok) {
    if (r.error === "notFound") return { ok: false, error: g.e.games.notFound };
    if (r.error === "unsupported") return { ok: false, error: g.e.games.betLimitUnsupported };
    if (r.error === "notReady") return { ok: false, error: g.e.games.betLimitNotReady };
    // The form checks the same rules first, so this is a request the form did not send.
    const error = betLimitProblemText((await serverI18n()).t.admin.content.games, productId, r);
    const at = r.error === "group" ? "group" : r.field;
    return { ok: false, error, fieldErrors: at ? { [at]: error } : undefined };
  }
  if (sameBetLimit(r.before, r.after)) return done(g.e.games.betLimitUnchanged);
  invalidate("games:");
  await audit(g.viewer.id, "games.betLimit", `product:${productId}`, { before: r.before, after: r.after }, Date.now(), g.ip);
  return done(fmt(hasBetLimit(r.after) ? g.e.games.betLimitSaved : g.e.games.betLimitCleared, { name: r.name }));
}

/** The limit groups AMB lists for a live casino, for staff to choose from. */
export async function gameBetLimitGroupsAction(productId: string): Promise<ActionResult<AmbBetLimit[]>> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isProductId(productId)) return { ok: false, error: g.e.games.notFound };
  if (!ambReady()) return { ok: false, error: g.e.games.betLimitListFailed };
  if (!limitLocal(`games-bet-limits:${g.viewer.id}`, 20, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  try {
    return { ok: true, data: await ambBetLimits(productId) };
  } catch (error) {
    // AMB answers only from the addresses on the agent's list: say which one to add.
    if (error instanceof AmbError && error.refusedIp) return { ok: false, error: fmt(g.e.games.betLimitIpRefused, { ip: error.refusedIp }) };
    console.error("[games] bet limit groups failed:", productId, error instanceof Error ? error.message : error);
    return { ok: false, error: g.e.games.betLimitListFailed };
  }
}

type Passed = Exclude<Awaited<ReturnType<typeof gate>>, { refusal: unknown }>;

/** Upload a provider's logo or icon, or with `formData` null remove it. The old picture is deleted. */
async function saveGamePicture(g: Passed, picture: GamePicture, productId: string, formData: FormData | null): Promise<ActionResult> {
  if (!isProductId(productId)) return { ok: false, error: g.e.games.notFound };
  const text = {
    logo: { notReady: g.e.games.logoNotReady, saved: g.e.games.logoSaved, removed: g.e.games.logoRemoved },
    icon: { notReady: g.e.games.iconNotReady, saved: g.e.games.iconSaved, removed: g.e.games.iconRemoved },
  }[picture];
  // Checked before saving, so a refused request leaves no file behind.
  const found = await findGamePicture(productId, picture);
  if (found.status !== "ok") return { ok: false, error: found.status === "notReady" ? text.notReady : g.e.games.notFound };
  let name: string | null = null;
  let message = text.removed;
  if (formData) {
    const file = formData.get("image");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: g.e.upload.empty };
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), `game-${picture}`, {
      kind: "banner",
      ownerId: g.viewer.id,
      profile: picture === "icon" ? "gameIcon" : "gameLogo",
    });
    if (!saved.ok) return { ok: false, error: saved.error };
    name = saved.name;
    message = fmt(text.saved, { width: saved.width, height: saved.height, kb: Math.max(1, Math.round(saved.size / 1024)) });
  }
  await writeGamePicture(productId, picture, name);
  if (found.file && found.file !== name) await removeImage(found.file);
  invalidate("games:");
  await audit(g.viewer.id, `games.${picture}`, `product:${productId}`, { [picture]: name ? "set" : "removed" }, Date.now(), g.ip);
  return done(message);
}

export async function setGameLogoAction(productId: string, formData: FormData | null): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  return saveGamePicture(g, "logo", productId, formData);
}

export async function setGameIconAction(productId: string, formData: FormData | null): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  return saveGamePicture(g, "icon", productId, formData);
}

const SYNC_NAMED = 10;

/** Pull the catalog from the aggregator now (the scheduler also does it daily). */
export async function syncGamesAction(): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!ambReady()) return { ok: false, error: g.e.games.syncFailed };
  if (!limitLocal(`games-sync:${g.viewer.id}`, 2, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  try {
    const r = await runSync();
    if (!r.ran) return { ok: false, error: g.e.games.syncBusy };
    const { products, games, failed, closed, refusedIp } = r.value;
    await audit(
      g.viewer.id,
      "games.sync",
      "games",
      { products, games, failed: failed.length, ids: failed.slice(0, SYNC_NAMED), closed: closed.slice(0, SYNC_NAMED) },
      Date.now(),
      g.ip,
    );
    if (failed.length === 0) return done(fmt(g.e.games.synced, { products, games }));
    // AMB answers only from the addresses on the agent's list: say which one to add.
    if (refusedIp) return { ok: false, error: fmt(g.e.games.ipRefused, { ip: refusedIp, products, games }) };
    const named = (ids: string[]) => {
      const rest = ids.length - SYNC_NAMED;
      return ids.slice(0, SYNC_NAMED).join(", ") + (rest > 0 ? ` ${fmt(g.e.games.syncMore, { n: rest })}` : "");
    };
    // Closed: AMB refused to list their games (they reopen once a sync reads them); the rest gave no answer.
    const waiting = failed.filter((id) => !closed.includes(id));
    if (closed.length === 0) return done(fmt(g.e.games.syncedSome, { products, games, failed: named(failed) }));
    const message = fmt(g.e.games.syncedClosed, { products, games, n: closed.length, closed: named(closed) });
    return done(waiting.length ? `${message} · ${fmt(g.e.games.syncedRetry, { failed: named(waiting) })}` : message);
  } catch (error) {
    console.error("[games] manual sync failed:", error instanceof Error ? error.message : error);
    return { ok: false, error: g.e.games.syncFailed };
  }
}

export async function deleteBannerAction(id: number): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.banners.notFound };
  await deleteBanner(id, g.viewer.id);
  return done(g.e.admin.bannerDeleted);
}

/* ---------- the popup members see when they sign in ---------- */

const isSlideId = (v: unknown): v is string => typeof v === "string" && SLIDE_ID.test(v);
const popupError = (e: Dict["errors"], error: PopupError) => fmt(e.popup[error], { max: POPUP_SLIDES_MAX });

/** The announcement form's words, link and switch as the service reads them. */
function popupForm(formData: FormData) {
  const text = (k: string) => String(formData.get(k) ?? "");
  let i18n: unknown = {};
  try {
    i18n = JSON.parse(text("i18n") || "{}");
  } catch {
    i18n = {};
  }
  return { title: text("title"), body: text("body"), cta: text("cta"), href: text("href"), on: formData.get("on") === "on", i18n };
}

/** Add an announcement (id null) or change one: words, link, switch and picture come in one form. */
export async function savePopupSlideAction(id: string | null, formData: FormData): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (id !== null && !isSlideId(id)) return { ok: false, error: g.e.popup.notFound };
  const input = popupForm(formData);
  // A form refused for its link uploads nothing.
  const form = cleanSlideFields(input);
  if (!form.ok) return { ok: false, error: popupError(g.e, form.error) };
  let image: SlideImage = formData.get("removeImage") === "on" ? "remove" : null;
  const file = formData.get("image");
  if (file instanceof File && file.size > 0) {
    const saved = await saveImage(new Uint8Array(await file.arrayBuffer()), "popup", { kind: "banner", ownerId: g.viewer.id, profile: "popup" });
    if (!saved.ok) return { ok: false, error: fmt(g.e.admin.popupImageFailed, { error: saved.error }) };
    image = { name: saved.name, width: saved.width, height: saved.height };
  }
  // A picture uploaded for an announcement that is then refused (or fails to save) is deleted again.
  const uploaded = image && image !== "remove" ? image.name : null;
  const r = await saveSlide(id, input, image, { id: g.viewer.id, ip: g.ip }).catch(async (error: unknown) => {
    if (uploaded) await removeImage(uploaded);
    throw error;
  });
  if (!r.ok) {
    if (uploaded) await removeImage(uploaded);
    return { ok: false, error: popupError(g.e, r.error) };
  }
  return done(id === null ? g.e.admin.popupAdded : g.e.admin.popupSaved);
}

export async function setPopupSlideOnAction(id: string, on: boolean): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (!isSlideId(id)) return { ok: false, error: g.e.popup.notFound };
  const r = await setSlideOn(id, on === true, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: popupError(g.e, r.error) };
  return done(on === true ? g.e.admin.popupShown : g.e.admin.popupHidden);
}

export async function movePopupSlideAction(id: string, dir: -1 | 1): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (!isSlideId(id)) return { ok: false, error: g.e.popup.notFound };
  const r = await moveSlide(id, dir === -1 ? -1 : 1, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: popupError(g.e, r.error) };
  return done(g.e.admin.popupMoved);
}

export async function deletePopupSlideAction(id: string): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  if (!isSlideId(id)) return { ok: false, error: g.e.popup.notFound };
  const r = await deleteSlide(id, { id: g.viewer.id, ip: g.ip });
  if (!r.ok) return { ok: false, error: popupError(g.e, r.error) };
  return done(g.e.admin.popupDeleted);
}

/** The switch for the whole popup. */
export async function setPopupEnabledAction(enabled: boolean): Promise<ActionResult> {
  const g = await gate("content.manage");
  if ("refusal" in g) return g.refusal;
  await setPopupEnabled(enabled === true, { id: g.viewer.id, ip: g.ip });
  return done(enabled === true ? g.e.admin.popupOn : g.e.admin.popupOff);
}

/* ---------- staff and roles ---------- */

export async function createStaffAction(input: { username: string; name: string; password: string; roleId: number; avatar?: string | null }): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  const r = await createStaff(
    { username: String(input?.username ?? ""), name: String(input?.name ?? ""), password: String(input?.password ?? ""), roleId: Number(input?.roleId), avatar: avatarOf(input?.avatar) },
    g.viewer,
  );
  return r.ok ? done(g.e.admin.staffAdded) : { ok: false, error: r.error };
}

export async function updateStaffAction(
  id: number,
  input: { name: string; roleId: number; status: "active" | "suspended"; avatar?: string | null },
): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id) || !isId(input?.roleId) || (input.status !== "active" && input.status !== "suspended")) return { ok: false, error: g.e.generic.invalid };
  const { avatar } = input;
  if (avatar !== undefined && avatar !== null && !isAvatar(avatar)) return { ok: false, error: g.e.generic.invalid };
  const r = await updateStaff(id, { name: String(input.name ?? ""), roleId: input.roleId, status: input.status, avatar }, g.viewer);
  return r.ok ? done(g.e.admin.staffSaved) : { ok: false, error: r.error };
}

export async function deleteStaffAction(id: number): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.staffNotFound };
  const r = await deleteStaff(id, g.viewer);
  return r.ok ? done(g.e.admin.staffDeleted) : { ok: false, error: r.error };
}

export async function resetStaffPasswordAction(id: number, password: string): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.staffNotFound };
  const r = await resetStaffPassword(id, String(password ?? ""), g.viewer);
  return r.ok ? done(g.e.admin.staffPasswordReset) : { ok: false, error: r.error };
}

export async function resetStaffTotpAction(id: number): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.staffNotFound };
  const r = await resetStaffTotp(id, g.viewer);
  return r.ok ? done(g.e.admin.staffTotpReset) : { ok: false, error: r.error };
}

export async function saveRoleAction(id: number | null, input: { name: string; description: string; permissions: string[] }): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (id !== null && !isId(id)) return { ok: false, error: g.e.admin.roleNotFound };
  const r = await saveRole(
    id,
    { name: String(input?.name ?? ""), description: String(input?.description ?? ""), permissions: Array.isArray(input?.permissions) ? input.permissions : [] },
    g.viewer,
  );
  return r.ok ? done(g.e.admin.roleSaved) : { ok: false, error: r.error };
}

export async function deleteRoleAction(id: number): Promise<ActionResult> {
  const g = await gate("staff.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.roleNotFound };
  const r = await deleteRole(id, g.viewer);
  return r.ok ? done(g.e.admin.roleDeleted) : { ok: false, error: r.error };
}

/* ---------- member blocklist ---------- */

function blockMessage(e: Dict["errors"], error: BlockError): string {
  const m: Record<BlockError, string> = {
    bank: e.admin.blockBank,
    phone: e.admin.blockPhone,
    name: e.admin.blockName,
    reason: e.admin.reasonRequired,
    exists: e.admin.blockExists,
    notReady: e.admin.blockNotReady,
    notFound: e.admin.blockNotFound,
    nothing: e.admin.blockPickOne,
  };
  return m[error];
}

/** Block a bank account (one bank or any), a phone, or a first name and surname. Needs members.block. */
export async function addBlockAction(
  input: { kind: string; bankCode?: string | null; value?: string; first?: string; last?: string },
  reason: string,
): Promise<ActionResult> {
  const g = await gate("members.block");
  if ("refusal" in g) return g.refusal;
  if (!isBlockKind(input?.kind)) return { ok: false, error: g.e.generic.invalid };
  const bankCode = input.bankCode ? String(input.bankCode) : null;
  if (bankCode && !BANKS.some((b) => b.code === bankCode)) return { ok: false, error: g.e.admin.bankInvalid };
  const r = await addBlock(
    {
      kind: input.kind,
      bankCode,
      value: String(input.value ?? "").slice(0, 40),
      first: String(input.first ?? "").slice(0, 80),
      last: String(input.last ?? "").slice(0, 80),
    },
    String(reason ?? ""),
    { id: g.viewer.id, ip: g.ip },
  );
  return r.ok ? done(fmt(g.e.admin.blockAdded, { n: r.members })) : { ok: false, error: blockMessage(g.e, r.error) };
}

/** Lift a block, with a reason. Needs members.block. */
export async function removeBlockAction(id: number, reason: string): Promise<ActionResult> {
  const g = await gate("members.block");
  if ("refusal" in g) return g.refusal;
  if (!isId(id)) return { ok: false, error: g.e.admin.blockNotFound };
  const r = await removeBlock(id, String(reason ?? ""), { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.blockRemoved) : { ok: false, error: blockMessage(g.e, r.error) };
}

/** Lift the blocks staff picked on a member's page, with one reason. Needs members.block. */
export async function removeBlocksAction(ids: number[], reason: string): Promise<ActionResult> {
  const g = await gate("members.block");
  if ("refusal" in g) return g.refusal;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every(isId)) return { ok: false, error: g.e.admin.blockNotFound };
  const r = await removeBlocks(ids, String(reason ?? ""), { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(g.e.admin.blockRemoved) : { ok: false, error: blockMessage(g.e, r.error) };
}

/** Block a member by their own account, phone, and/or name (from the member page). Needs members.block. */
export async function blockMemberAction(userId: number, parts: string[], reason: string): Promise<ActionResult> {
  const g = await gate("members.block");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId)) return { ok: false, error: g.e.admin.memberNotFound };
  const kinds = (Array.isArray(parts) ? parts : []).filter(isBlockKind);
  const r = await blockMember(userId, kinds, String(reason ?? ""), { id: g.viewer.id, ip: g.ip });
  return r.ok ? done(fmt(g.e.admin.memberBlocked, { n: r.created })) : { ok: false, error: blockMessage(g.e, r.error) };
}

/* ---------- point activities ---------- */

/** One activity's settings. Needs promotions.manage; every change is audited. */
export async function saveActivityAction(kind: ActivityKind, input: ActivitySettings[ActivityKind]): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const next = readActivity(kind, input);
  if (!next) return { ok: false, error: g.e.generic.incomplete };
  const a = g.e.activities;
  const messages: Record<ActivityKind, Record<string, string>> = {
    wheel: { cost: a.badCost, limit: a.badLimit, prizes: a.badPrizes, chances: a.badChances, turnover: a.badTurnover, budget: a.badBudget },
    checkin: { rewards: a.badCheckinPoints, days: a.badCheckinDays, deposit: a.badCheckinDeposit },
    shop: {
      items: a.badShopItems,
      ids: a.badShopItems,
      empty: a.badShopEmpty,
      turnover: a.badTurnover,
      budget: a.badBudget,
      limit: a.badShopLimit,
      days: a.badCheckinDays,
      deposit: a.badCheckinDeposit,
    },
    levels: {
      tiers: a.badLevelTiers,
      names: a.badLevelNames,
      order: a.badLevelOrder,
      cashback: a.badLevelCashback,
      withdraw: a.badLevelWithdraw,
      bonus: a.badLevelBonus,
      turnover: a.badTurnover,
    },
    missions: { items: a.badMissionItems, ids: a.badMissionItems, kinds: a.badMissionItems, targets: a.badMissionTarget, points: a.badMissionPoints, empty: a.badMissionEmpty },
    tournament: { prizes: a.badTournamentPrizes, order: a.badTournamentOrder, minimum: a.badTournamentMinimum, turnover: a.badTurnover },
    welcome: { reward: a.badWelcomeReward, turnover: a.badTurnover, deposit: a.badCheckinDeposit, days: a.badWelcomeDays },
  };
  const problem = activityProblem(next);
  if (problem) return { ok: false, error: messages[next.kind][problem] };
  const before = await saveActivity(next);
  await audit(
    g.viewer.id,
    "settings.activities",
    "activities",
    changes(flat({ [next.kind]: before }), flat({ [next.kind]: next.value })),
    Date.now(),
    g.ip,
  );
  return done(a.saved);
}

/* ---------- weekly tournament ---------- */

/** Write a finished week's places, ready to pay. Needs promotions.manage. */
export async function settleTournamentAction(weekKey: string): Promise<ActionResult> {
  const g = await gate("promotions.manage");
  if ("refusal" in g) return g.refusal;
  const week = String(weekKey ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return { ok: false, error: g.e.generic.incomplete };
  const tn = g.e.tournament;
  const r = await settleWeek(week, g.viewer.id);
  if (!r.ok) return { ok: false, error: tn[r.error] };
  await audit(g.viewer.id, "tournament.settle", `week:${week}`, { places: r.places }, Date.now(), g.ip);
  return done(fmt(tn.settled, { n: r.places }));
}

/** Pay one settled place into the member's wallet and on into the game. Needs members.adjust: it moves money. */
export async function payTournamentAction(id: number): Promise<ActionResult> {
  const g = await gate("members.adjust");
  if ("refusal" in g) return g.refusal;
  const r = await payPlace(Number(id), g.viewer.id);
  if (!r.ok) return { ok: false, error: g.e.tournament[r.error] };
  await audit(g.viewer.id, "tournament.pay", `user:${r.userId}`, { week: r.week, place: r.rank, prize: r.prize, ...(r.held ? { held: true } : {}) }, Date.now(), g.ip);
  return done(r.held ? g.e.tournament.paidHeld : g.e.tournament.paid);
}

/** Decide not to pay a settled place, with the reason. Needs members.adjust. */
export async function skipTournamentAction(id: number, reason: string): Promise<ActionResult> {
  const g = await gate("members.adjust");
  if ("refusal" in g) return g.refusal;
  const why = String(reason ?? "").trim();
  if (why.length < 3) return { ok: false, error: g.e.tournament.reason };
  if (!(await skipPlace(Number(id), g.viewer.id, why))) return { ok: false, error: g.e.tournament.gone };
  await audit(g.viewer.id, "tournament.skip", `result:${Number(id)}`, { reason: why }, Date.now(), g.ip);
  return done(g.e.tournament.skipped);
}

/* ---------- Pussy888 and 918Kiss (their own wallets) ---------- */

/** Why a move did not happen, for staff. */
function transferMoveMessage(e: Dict["errors"], error: MoveError, game: string): string {
  const t = e.transfer;
  const text: Record<MoveError, string> = {
    off: t.off,
    none: t.noAccount,
    disabled: t.disabled,
    member: t.memberInactive,
    amount: t.amount,
    balance: t.balance,
    busy: t.busy,
    open: t.open,
    inGame: t.inGame,
    insufficient: t.insufficient,
    agent: t.agent,
    api: t.api,
  };
  return fmt(text[error], { game, min: MIN_MOVE_BAHT });
}

/** The member and product an action is for, or why not. */
async function transferTarget(
  g: { e: Dict["errors"] },
  userId: number,
  product: unknown,
): Promise<{ userId: number; product: TransferProduct; game: string } | { refusal: { ok: false; error: string } }> {
  if (!isId(userId)) return { refusal: { ok: false, error: g.e.admin.memberNotFound } };
  if (!isTransferGameId(product)) return { refusal: { ok: false, error: g.e.generic.invalid } };
  const game = PRODUCT_NAME[product];
  if (!transferReady(product)) return { refusal: { ok: false, error: fmt(g.e.transfer.off, { game }) } };
  const member = await q1<{ role: string }>("SELECT role FROM users WHERE id = ?", userId);
  if (member?.role !== "member") return { refusal: { ok: false, error: g.e.admin.memberNotFound } };
  return { userId, product, game };
}

/** Open the member's account on Pussy888 or 918Kiss (as the member's own button does). */
export async function openTransferAccountAction(userId: number, product: string): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const to = await transferTarget(g, userId, product);
  if ("refusal" in to) return to.refusal;
  const r = await ensureAccount(to.userId, to.product);
  if (!r.ok) {
    if (r.error === "member") return { ok: false, error: g.e.transfer.memberInactive };
    if (r.error === "busy") return { ok: false, error: g.e.transfer.busy };
    if (r.error === "off") return { ok: false, error: fmt(g.e.transfer.off, { game: to.game }) };
    console.error(`[transfer] staff open ${to.product} for ${to.userId}:`, r.message ?? r.error);
    return { ok: false, error: fmt(g.e.transfer.openFailed, { game: to.game }) };
  }
  if (!r.created) return { ok: false, error: fmt(g.e.transfer.alreadyOpen, { game: to.game }) };
  await audit(g.viewer.id, "transfer.open", `user:${to.userId}`, { product: to.product, username: r.account.username }, Date.now(), g.ip);
  return done(fmt(g.e.transfer.opened, { game: to.game, username: r.account.username }));
}

/** The password the member signs in to the game's app with (each look is logged). */
export async function transferPasswordAction(userId: number, product: string): Promise<ActionResult<{ password: string }>> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const to = await transferTarget(g, userId, product);
  if ("refusal" in to) return to.refusal;
  if (!limitLocal(`transfer-pw:${g.viewer.id}`, 30, 10 * 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const password = await passwordOf(to.userId, to.product);
  if (!password) return { ok: false, error: g.e.transfer.passwordUnreadable };
  await audit(g.viewer.id, "transfer.password.view", `user:${to.userId}`, { product: to.product }, Date.now(), g.ip);
  return { ok: true, data: { password } };
}

/** A new made-up password for the member's game account (lost, or seen by someone else). */
export async function resetTransferPasswordAction(userId: number, product: string): Promise<ActionResult<{ password: string }>> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const to = await transferTarget(g, userId, product);
  if ("refusal" in to) return to.refusal;
  const r = await setPassword(to.userId, to.product);
  if (!r.ok) {
    if (r.error === "none") return { ok: false, error: fmt(g.e.transfer.noAccount, { game: to.game }) };
    console.error(`[transfer] staff password ${to.product} for ${to.userId}:`, r.message ?? r.error);
    return { ok: false, error: g.e.transfer.passwordFailed };
  }
  await audit(g.viewer.id, "transfer.password", `user:${to.userId}`, { product: to.product }, Date.now(), g.ip);
  refresh();
  return { ok: true, message: fmt(g.e.transfer.passwordSet, { game: to.game }), data: { password: r.password } };
}

/** Lock the member's game account (they cannot sign in to the app) or unlock it. */
export async function setTransferAccountAction(userId: number, product: string, enabled: boolean): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  const to = await transferTarget(g, userId, product);
  if ("refusal" in to) return to.refusal;
  const r = await setAccountEnabled(to.userId, to.product, enabled === true);
  if (!r.ok) {
    if (r.error === "none") return { ok: false, error: fmt(g.e.transfer.noAccount, { game: to.game }) };
    console.error(`[transfer] staff lock ${to.product} for ${to.userId}:`, r.message ?? r.error);
    return { ok: false, error: fmt(g.e.transfer.lockFailed, { game: to.game }) };
  }
  await audit(g.viewer.id, enabled === true ? "transfer.unlock" : "transfer.lock", `user:${to.userId}`, { product: to.product }, Date.now(), g.ip);
  return done(fmt(enabled === true ? g.e.transfer.unlocked : g.e.transfer.locked, { game: to.game }));
}

/**
 * Move a member's money between the main balance and a game for them: "in" takes it from the main balance,
 * "out" brings credit back (whole baht, or "all" of it). The same moves the member makes, under the same
 * rules, logged with the staff member and the reason.
 */
export async function transferMoveForMemberAction(input: {
  userId: number;
  product: string;
  direction: "in" | "out";
  amount: number | "all";
  note: string;
}): Promise<ActionResult> {
  const g = await gate("members.adjust");
  if ("refusal" in g) return g.refusal;
  const to = await transferTarget(g, input?.userId, input?.product);
  if ("refusal" in to) return to.refusal;
  if (input.direction !== "in" && input.direction !== "out") return { ok: false, error: g.e.generic.invalid };
  const reason = String(input.note ?? "")
    .trim()
    .slice(0, 40);
  if (reason.length < 3) return { ok: false, error: g.e.admin.adjustReason };
  const credits = Number(input.amount) * CREDITS_PER_DOLLAR;
  const amount = input.direction === "out" && input.amount === "all" ? "all" : Number.isFinite(credits) ? parseMoveBaht(String(Math.round(credits * 1e6) / 1e6)) : null;
  if (amount === null) return { ok: false, error: fmt(g.e.transfer.amount, { min: MIN_MOVE_BAHT / CREDITS_PER_DOLLAR }) };
  const opts = { reason: "staff" as const, actorId: g.viewer.id, ip: g.ip, ref: reason };
  const r = input.direction === "in" ? await moveIn(to.userId, to.product, amount as number, opts) : await moveOut(to.userId, to.product, amount, opts);
  if (!r.ok) {
    if (r.error === "api" || r.error === "agent") console.error(`[transfer] staff ${input.direction} ${to.product} for ${to.userId}:`, r.error, r.message ?? "");
    return { ok: false, error: transferMoveMessage(g.e, r.error, to.game) };
  }
  await audit(
    g.viewer.id,
    "transfer.move",
    `user:${to.userId}`,
    { product: to.product, amount: input.direction === "in" ? r.amount : -r.amount, status: r.status, order: r.orderId, note: reason },
    Date.now(),
    g.ip,
  );
  if (r.status === "unknown") return done(fmt(g.e.transfer.moveUnknown, { game: to.game }));
  return done(fmt(input.direction === "in" ? g.e.transfer.movedIn : g.e.transfer.movedOut, { game: to.game, amount: `$${formatBaht(r.amount)}` }));
}

/**
 * Settle a move the game never confirmed, after staff checked it in the game's own back office: "done" (the
 * credit moved) or "failed" (it did not: money for the game goes back to the main balance).
 */
export async function settleTransferMoveAction(moveId: number, verdict: "done" | "failed"): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isId(moveId) || (verdict !== "done" && verdict !== "failed")) return { ok: false, error: g.e.generic.invalid };
  const r = await settleByHand(moveId, verdict, g.viewer.id);
  if (!r.ok) return { ok: false, error: r.error === "notFound" ? g.e.transfer.moveNotFound : r.error === "settled" ? g.e.transfer.settled : g.e.transfer.tooSoon };
  const amount = Number(r.row.amount);
  await audit(
    g.viewer.id,
    "transfer.settle",
    `user:${r.row.user_id}`,
    { product: r.row.product, order: r.row.order_id, amount, verdict },
    Date.now(),
    g.ip,
  );
  return done(verdict === "done" ? g.e.transfer.settledDone : amount > 0 ? g.e.transfer.settledReturned : g.e.transfer.settledFailed);
}

/** Ask the games about every unconfirmed move now (the scheduler does it every minute) and read their reports. */
export async function checkTransferGamesAction(): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!limitLocal(`transfer-check:${g.viewer.id}`, 3, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  try {
    const settled = await reconcileMoves();
    const sync = await syncTransferStats();
    const players = Object.values(sync).reduce((n, p) => n + (p?.players ?? 0), 0);
    await audit(g.viewer.id, "transfer.check", "transfer", { settled, players }, Date.now(), g.ip);
    return done(fmt(g.e.transfer.checked, { n: settled, players }));
  } catch (error) {
    console.error("[transfer] manual check failed:", error instanceof Error ? error.message : error);
    return { ok: false, error: g.e.transfer.checkFailed };
  }
}

/*
 * The check window on a member's page: what the game itself recorded about the member, read live. Staff
 * who may see members may look (each action passes gate("members.view") first); the game is asked on every
 * call, so each person gets a modest number a minute.
 */
async function logTarget(g: { viewer: Employee; e: Dict["errors"] }, userId: number, product: string, from: unknown, to: unknown) {
  const target = await transferTarget(g, userId, product);
  if ("refusal" in target) return target;
  const period = logPeriod(from, to, Date.now());
  if (!period) return { refusal: { ok: false as const, error: fmt(g.e.transfer.logPeriod, { n: LOG_MAX_DAYS }) } };
  if (!limitLocal(`transfer-log:${g.viewer.id}`, 40, 60_000).ok) return { refusal: { ok: false as const, error: g.e.generic.tooFast } };
  const fail = (error: LogFailure) => ({
    ok: false as const,
    error: fmt(error === "noAccount" ? g.e.transfer.noAccount : error === "noReports" ? g.e.transfer.noReports : g.e.transfer.logFailed, { game: target.game }),
  });
  return { ...target, period, fail };
}

/** A page of the rounds the member played on the game in the period (Bangkok days or minutes, see logPeriod). */
export async function transferRoundsAction(userId: number, product: string, from: string, to: string, page: number): Promise<ActionResult<RoundsPage>> {
  const g = await gate("members.view");
  if ("refusal" in g) return g.refusal;
  if (!Number.isInteger(page) || page < 1 || page > 100_000) return { ok: false, error: g.e.generic.invalid };
  const t = await logTarget(g, userId, product, from, to);
  if ("refusal" in t) return t.refusal;
  const r = await memberRounds(t.userId, t.product, t.period, page);
  return r.ok ? { ok: true, data: r.data } : t.fail(r.error);
}

/** Every move of credit on the member's game account in the period, by the game, matched with the website's moves. */
export async function transferCreditAction(userId: number, product: string, from: string, to: string): Promise<ActionResult<CreditCheck>> {
  const g = await gate("members.view");
  if ("refusal" in g) return g.refusal;
  const t = await logTarget(g, userId, product, from, to);
  if ("refusal" in t) return t.refusal;
  const r = await memberCredit(t.userId, t.product, t.period);
  return r.ok ? { ok: true, data: r.data } : t.fail(r.error);
}

/*
 * The AMB games' check window on a member's page: what the games did to the member's balance, bet by bet, and
 * the provider's own replay of a bet, asked of AMB. Staff who may see members may look (each action passes
 * gate("members.view") first).
 */

/** A page of the member's AMB game transactions in the period (Bangkok days or minutes, see logPeriod), with the period's figures. */
export async function gamePlayAction(
  userId: number,
  input: { from: string; to: string; product: string; focus: string; search: string; page: number },
): Promise<ActionResult<PlayPage>> {
  const g = await gate("members.view");
  if ("refusal" in g) return g.refusal;
  const page = input?.page;
  const product = input?.product ?? "";
  const focus = input?.focus;
  if (!isId(userId) || !Number.isInteger(page) || page < 1 || page > 100_000 || (product !== "" && !isProductId(product)) || !isPlayFocus(focus))
    return { ok: false, error: g.e.generic.invalid };
  const period = logPeriod(input.from, input.to, Date.now());
  if (!period) return { ok: false, error: fmt(g.e.transfer.logPeriod, { n: LOG_MAX_DAYS }) };
  if (!limitLocal(`game-play:${g.viewer.id}`, 60, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const member = await q1<{ role: string }>("SELECT role FROM users WHERE id = ?", userId);
  if (member?.role !== "member") return { ok: false, error: g.e.admin.memberNotFound };
  const data = await memberPlay(userId, { ...period, product: product || null, focus, search: betSearch(input.search), page }, await serverLocale());
  return { ok: true, data };
}

/** A link to the provider's replay of one of the member's bets (our id of it), asked of AMB for staff to open. */
export async function gameReplayAction(userId: number, txnId: number): Promise<ActionResult<{ url: string }>> {
  const g = await gate("members.view");
  if ("refusal" in g) return g.refusal;
  if (!isId(userId) || !isId(txnId)) return { ok: false, error: g.e.generic.invalid };
  if (!limitLocal(`game-replay:${g.viewer.id}`, 20, 60_000).ok) return { ok: false, error: g.e.generic.tooFast };
  const r = await memberReplay(userId, txnId);
  if (r.ok) return { ok: true, data: { url: r.url } };
  const e = g.e.games;
  if (r.error === "ipRefused") return { ok: false, error: fmt(e.replayIpRefused, { ip: r.ip ?? "-" }) };
  return { ok: false, error: { notFound: e.replayNotFound, noReplay: e.replayNone, notReady: e.replayNotReady, api: e.replayFailed }[r.error] };
}

/** Show a game on the member site or take it off, where members download its app, and the agent's low-credit line (whole baht). */
export async function saveTransferGameAction(product: string, input: { shown: boolean; android: string; ios: string; web: string; lowCredit: number }): Promise<ActionResult> {
  const g = await gate("games.manage");
  if ("refusal" in g) return g.refusal;
  if (!isTransferGameId(product)) return { ok: false, error: g.e.generic.invalid };
  const game = PRODUCT_NAME[product];
  const android = String(input?.android ?? "").trim();
  const ios = String(input?.ios ?? "").trim();
  const web = String(input?.web ?? "").trim();
  const lowBaht = Number(input?.lowCredit);
  if (!Number.isSafeInteger(lowBaht) || lowBaht < 0 || unitsOfDollars(lowBaht) > LOW_CREDIT_MAX)
    return { ok: false, error: fmt(g.e.transfer.lowCredit, { max: formatBaht(LOW_CREDIT_MAX, { decimals: "auto" }) }), fieldErrors: { lowCredit: g.e.transfer.lowCredit } };
  const next: TransferGameSetting = { shown: input?.shown === true, android: cleanLink(android), ios: cleanLink(ios), web: cleanLink(web), lowCredit: unitsOfDollars(lowBaht) };
  // A link typed that is not an http(s) address is refused on its own box (an empty box is allowed).
  const bad = { ...(android && !next.android ? { android: g.e.transfer.link } : {}), ...(ios && !next.ios ? { ios: g.e.transfer.link } : {}), ...(web && !next.web ? { web: g.e.transfer.link } : {}) };
  if (Object.keys(bad).length > 0) return { ok: false, error: g.e.transfer.link, fieldErrors: bad };
  const all = readTransferGames((await getSettings()).transferGames);
  const before = all[product];
  if (before.shown === next.shown && before.android === next.android && before.ios === next.ios && before.web === next.web && before.lowCredit === next.lowCredit) return done(g.e.transfer.unchanged);
  await setSetting("transferGames", { ...all, [product]: next });
  const diff = changes({ ...before }, { ...next });
  await audit(g.viewer.id, "transfer.settings", `transfer:${product}`, diff, Date.now(), g.ip);
  if (before.shown !== next.shown) return done(fmt(next.shown ? g.e.transfer.shownOn : g.e.transfer.shownOff, { game }));
  return done(fmt(g.e.transfer.saved, { game }));
}

