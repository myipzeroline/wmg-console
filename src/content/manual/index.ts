import { NAV_ITEMS } from "@/components/admin/nav-items";
import type { Locale } from "@/i18n/config";
import { manual as en } from "./en";
import { manual as km } from "./km";
import { manual as th } from "./th";
import type { Manual } from "./types";

/**
 * The guide is written in Thai, English and Khmer. Lao readers get the Thai one (closest to their own), Burmese
 * readers the English one, with a line in their language saying so.
 */
const FALLBACK: Record<Locale, { manual: Manual; notice: string | null }> = {
  th: { manual: th, notice: null },
  en: { manual: en, notice: null },
  lo: { manual: th, notice: "ຄູ່ມືນີ້ຍັງບໍ່ມີພາສາລາວ ຈຶ່ງສະແດງເປັນພາສາໄທ" },
  km: { manual: km, notice: null },
  my: { manual: en, notice: "ဤလမ်းညွှန်ကို မြန်မာဘာသာဖြင့် မရရှိသေးသဖြင့် အင်္ဂလိပ်ဘာသာဖြင့် ပြသထားပါသည်" },
};

export function manualFor(lang: Locale): { manual: Manual; notice: string | null } {
  return FALLBACK[lang];
}

const MENU = new Set(NAV_ITEMS.map((i) => i.href));

/** The guide's pages this staff member can't open (from the menu pages they may open); pages outside the menu, like their own profile, are open to everyone. */
export function closedPages(manual: Manual, allowed: readonly string[]): string[] {
  return manual.groups
    .flatMap((g) => g.pages)
    .filter((p) => p.href !== null && MENU.has(p.href) && !allowed.includes(p.href))
    .map((p) => p.id);
}

export type { Manual, ManualGroup, ManualPage } from "./types";
