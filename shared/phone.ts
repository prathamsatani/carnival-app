const MOBILE_MAX_LENGTH = 32;

/** A mobile has a match key (`mobileKey`): US without "+", or any "+" country code. */
export function isValidMobile(mobile: unknown): boolean {
  return typeof mobile === "string" && mobile.length <= MOBILE_MAX_LENGTH && !!mobileKey(mobile);
}

/**
 * Country-code-aware E.164 match key (#96). "+" input keeps its country code; legacy input
 * without "+" is assumed US like PhoneInput. Returns "" when no key applies.
 * The DynamoDB store keys people (`MOB#`) and invites (`INVM#`) by it, so a change needs a reshape of those keys.
 */
export function mobileKey(mobile: string | null | undefined): string {
  if (!mobile) return "";
  const digits = mobile.replace(/\D/g, "");
  if (/^\s*\+/.test(mobile)) {
    // Country code 1 (#165): exactly ten digits after it, so an incomplete US number gets no key.
    if (digits.startsWith("1")) return digits.length === 11 ? "+" + digits : "";
    return digits.length >= 8 && digits.length <= 15 ? "+" + digits : "";
  }
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return "";
}

/** A WhatsApp chat link: wa.me takes the number as digits with its country code. */
export function whatsappHref(mobile: string): string {
  return `https://wa.me/${(mobileKey(mobile) || mobile).replace(/\D/g, "")}`;
}

/** A US number in its usual written form, (617) 555-0142; any other number as stored. */
export function mobileLabel(mobile: string): string {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(mobileKey(mobile));
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : mobile;
}

/** A tap-to-call link in E.164 form where the number allows it, otherwise its digits. */
export function telHref(mobile: string): string {
  return `tel:${mobileKey(mobile) || mobile.replace(/[^\d+]/g, "")}`;
}
