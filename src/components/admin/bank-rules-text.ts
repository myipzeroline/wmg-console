import { clockText, type AccountRules, type DepositRules, type MemberGroup } from "@/domain/deposit-accounts";
import type { Dict } from "@/i18n/dictionaries";
import { fmt } from "@/i18n/format";
import { formatBaht } from "@/core/rules/money";

/**
 * How the deposit-account rules read on the bank accounts page, for the page (a server component) and its
 * forms alike: plain functions over the page's texts.
 */
type Banks = Dict["admin"]["content"]["banks"];

/** "All groups", or the groups ticked in the order members are checked against them. */
export const groupsText = (groups: AccountRules["groups"], b: Banks) => (groups ? groups.map((g) => b.groupNames[g]).join(", ") : b.everyone);

/** "Shown all day", or "Shown 22:00–06:00". */
export const hoursText = (hours: AccountRules["hours"], b: Banks) =>
  hours ? fmt(b.hoursRange, { from: clockText(hours.from), until: clockText(hours.until) }) : b.allDay;

/** Baht from satang, without decimals: caps are whole baht. */
export const bahtText = (satang: number) => `$${formatBaht(satang, { decimals: "auto" })}`;

/** What puts a member in `group`, with the numbers staff set. */
export function groupRuleText(group: MemberGroup, r: DepositRules, levels: { on: boolean; tiers: string[] }, b: Banks): string {
  switch (group) {
    case "new":
      return r.newDays > 0 ? fmt(b.groupRuleNew, { days: r.newDays }) : b.groupRuleNewOnly;
    case "vip":
      return levels.on && levels.tiers.length > 0
        ? fmt(b.groupRuleVip, { level: levels.tiers[Math.min(r.vipLevel, levels.tiers.length - 1)] })
        : b.groupRuleVipOff;
    case "regular":
      return fmt(b.groupRuleRegular, { count: r.regularCount, days: r.regularDays });
    default:
      return b.groupRuleGeneral;
  }
}
