// Pure helpers for the 019 Send SMS hook. No Deno or network code here,
// so the logic can be unit-tested on its own (see lib.test.ts).

export const API_URL = "https://019sms.co.il/api";
export const API_TEST_URL = "https://019sms.co.il/api/test";

// One SMS in Hebrew (Unicode) is up to 70 characters. Longer text is billed as more than one message.
export const MAX_SINGLE_SMS_CHARS = 70;

// 019 sender name: up to 11 characters, English letters and digits only.
const SOURCE_RE = /^[A-Za-z0-9]{1,11}$/;

export function buildMessage(otp: string): string {
  return `קוד הכניסה שלך למערכת דיווח הגנים של אריאל: ${otp}`;
}

/**
 * Supabase Auth keeps phones as E.164 without "+" (for example 972501234567),
 * and our app sends them as +972501234567. 019 expects a local Israeli number (05XXXXXXXX).
 * Returns null for anything that is not an Israeli mobile number.
 */
export function toLocalIsraeliMobile(phone: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  let local: string;
  if (digits.startsWith("972")) local = "0" + digits.slice(3);
  else if (digits.startsWith("05")) local = digits;
  else return null;
  return /^05\d{8}$/.test(local) ? local : null;
}

/** For logs only: never write a full phone number or the code to the logs. */
export function maskPhone(phone: string): string {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 3 ? `***${d.slice(-3)}` : "***";
}

export function isValidSource(source: string): boolean {
  return SOURCE_RE.test(source);
}

export function buildRequestBody(username: string, source: string, localPhone: string, message: string) {
  return {
    sms: {
      user: { username },
      source,
      destinations: { phone: [{ _: localPhone }] },
      message,
    },
  };
}

export type HookError = { error: { http_code: number; message: string } };

/**
 * Maps a 019 response status to the hook result. Status 0 = accepted for sending.
 * The message goes back to Supabase Auth, so it stays general and carries no personal data.
 * Codes from https://docs.019sms.co.il/sms/errors-and-status.html
 */
export function mapStatus(status: unknown): { ok: true } | { ok: false; reason: string; httpCode: number } {
  const code = Number(status);
  if (code === 0) return { ok: true };
  if ([3, 10, 11, 503, 504, 50, 5, 511, 514].includes(code)) {
    return { ok: false, reason: `019 auth/permission error (status ${code})`, httpCode: 500 };
  }
  if ([4, 12].includes(code)) {
    return { ok: false, reason: `019 account has no credit (status ${code})`, httpCode: 503 };
  }
  if ([515, 992].includes(code)) {
    return { ok: false, reason: `019 sender name not approved (status ${code})`, httpCode: 500 };
  }
  if ([8, 9, 715].includes(code)) {
    return { ok: false, reason: `019 rejected the phone number (status ${code})`, httpCode: 400 };
  }
  return { ok: false, reason: `019 send failed (status ${Number.isNaN(code) ? "unknown" : code})`, httpCode: 502 };
}

export function hookError(httpCode: number, message: string): HookError {
  return { error: { http_code: httpCode, message } };
}
