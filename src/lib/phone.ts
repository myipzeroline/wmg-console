/**
 * Members' phone numbers in Cambodia, kept the way the site stores them: a mobile number, "0" and 8 or 9
 * digits ("012345678", "0971234567"). With +855 or 855 in front, the country code becomes the 0; spaces,
 * dashes, dots and brackets are dropped. Shared verbatim by the back office and the member site.
 */

/** Cambodian mobile numbers start 01, 03, 06, 07, 08 or 09 (02x, 04x and 05x are landlines). */
const MOBILE = /^0[136789]\d{7,8}$/;

/** The number as the site keeps it; null when it is not a Cambodian mobile number. */
export function cambodianMobile(input: unknown): string | null {
  let digits = String(input ?? "")
    .trim()
    .replace(/[\s\-.()]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  // 855 12 345 678, or 855 012 345 678 with the 0 kept
  if (digits.startsWith("855") && digits.length >= 11) digits = `0${digits.slice(3).replace(/^0/, "")}`;
  return MOBILE.test(digits) ? digits : null;
}

/** A member's number where others see it (the home page's ticker): "01x-xxx-678". */
export function maskMobile(phone: string | null | undefined): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 9 ? `${digits.slice(0, 2)}x-xxx-${digits.slice(-3)}` : "xxx-xxx-xxx";
}
