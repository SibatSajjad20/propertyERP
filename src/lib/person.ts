const PERSON_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]*$/;
const TWO_LETTERS_REGEX = /[A-Za-z].*[A-Za-z]/;
const PAK_MOBILE_REGEX = /^(?:\+92|0092|0)3\d{9}$/;
const PAK_LANDLINE_REGEX = /^0[1-9]\d{7,9}$/;
const INTL_PHONE_REGEX = /^\+[1-9]\d{9,14}$/;
const LOCAL_MOBILE_10_REGEX = /^3\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PERSON_NAME_MESSAGE =
  "Use letters only (spaces, dots, hyphens, or apostrophes are allowed)";
export const MOBILE_PHONE_MESSAGE =
  "Enter a valid mobile number (e.g. 0300-1234567 or +92 300 1234567)";
export const LANDLINE_PHONE_MESSAGE =
  "Enter a valid phone number (e.g. 051-1234567 or 0300-1234567)";
export const EMAIL_MESSAGE = "Enter a valid email address (e.g. name@example.com)";

export function stripPhoneSeparators(value: string): string {
  return value.replace(/[\s().-]/g, "");
}

export function isValidPersonName(value: string): boolean {
  const trimmed = value.trim();
  return PERSON_NAME_REGEX.test(trimmed) && TWO_LETTERS_REGEX.test(trimmed);
}

export function isValidMobilePhone(value: string): boolean {
  const cleaned = stripPhoneSeparators(value.trim());
  return (
    PAK_MOBILE_REGEX.test(cleaned) ||
    INTL_PHONE_REGEX.test(cleaned) ||
    LOCAL_MOBILE_10_REGEX.test(cleaned)
  );
}

export function isValidLandlineOrMobile(value: string): boolean {
  const cleaned = stripPhoneSeparators(value.trim());
  return isValidMobilePhone(value) || PAK_LANDLINE_REGEX.test(cleaned);
}

export function isValidOptionalEmail(value: string | null | undefined): boolean {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return true;
  return EMAIL_REGEX.test(trimmed);
}
