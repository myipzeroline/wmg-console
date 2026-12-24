/**
 * The neutral built-in name, the same as the member site's. Staff change the name on the branding page;
 * this shows only where they have not (names on screen: i18n common.brand).
 */
export const BRAND = {
  name: "WinMega",
  nameLatin: "WinMega",
  shortName: "WinMega",
  tagline: "หลังบ้าน WinMega",
  description: "จัดการสมาชิก ฝาก-ถอน โปรโมชั่น และกิจกรรมของเว็บ WinMega",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:5300",
} as const;
