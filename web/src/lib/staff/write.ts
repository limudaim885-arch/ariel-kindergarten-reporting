import "server-only";
import { getAppUser, getAuthUser } from "@/lib/auth/session";
import { allow } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

// Shared plumbing for the master-data forms (migration 18). Each form posts
// FormData to a server action; the action builds a payload and calls one
// access.staff_save_* function through runStaffWrite. The database checks the
// staff member's role and every value again, so nothing here is trusted on its own.

export const MSG = {
  session: "פג תוקף הכניסה. יש להתחבר מחדש ולנסות שוב.",
  forbidden: "אין לך הרשאה לשנות נתונים. ההרשאה שלך היא צפייה בלבד.",
  invalid: "הנתונים שנשלחו לא תקינים. יש לבדוק את השדות ולנסות שוב.",
  tooMany: "בוצעו יותר מדי פעולות. יש לנסות שוב בעוד כמה דקות.",
  failed: "השמירה נכשלה. שום דבר לא השתנה. יש לנסות שוב.",
} as const;

type Saved = { ok: true; id: number; [key: string]: unknown };
export type WriteResult = Saved | { ok: false; message: string };

function logError(where: string, err: unknown) {
  console.error(`[staff] ${where}:`, err instanceof Error ? err.message : "unknown error");
}

export async function runStaffWrite(fn: string, payload: Record<string, unknown>): Promise<WriteResult> {
  const [user, authUser] = await Promise.all([getAppUser(), getAuthUser()]);
  if (!user || !authUser || user.user_type !== "STAFF") return { ok: false, message: MSG.session };
  if (!(await allow("masterData"))) return { ok: false, message: MSG.tooMany };

  try {
    const { data, error } = await createAdminClient(`STAFF:${user.user_id}`)
      .schema("access")
      .rpc(fn, { p_auth_user_id: authUser.id, p: payload });
    if (error) {
      logError(fn, error);
      if (error.code === "42501") return { ok: false, message: MSG.forbidden };
      if (error.code === "22023") return { ok: false, message: MSG.invalid };
      return { ok: false, message: MSG.failed };
    }
    return data as WriteResult;
  } catch (err) {
    logError(fn, err);
    return { ok: false, message: MSG.failed };
  }
}

// ---- reading FormData. Empty fields become null; the database validates the rest. ----

export function text(fd: FormData, key: string, max = 300): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/** A whole number, or null when empty. NaN marks a value that is not a number. */
export function int(fd: FormData, key: string): number | null {
  const t = text(fd, key, 20);
  if (t === null) return null;
  return /^-?\d{1,9}$/.test(t) ? Number(t) : NaN;
}

export function num(fd: FormData, key: string): number | null {
  const t = text(fd, key, 20)?.replace(/,/g, "");
  if (t === undefined || t === null) return null;
  return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
}

export function checked(fd: FormData, key: string): boolean {
  return fd.get(key) === "on";
}

export function date(fd: FormData, key: string): string | null {
  const t = text(fd, key, 10);
  return t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

/** True if any parsed number came back NaN (a field that should be a number but is not). */
export function anyNaN(...values: (number | null)[]): boolean {
  return values.some((v) => typeof v === "number" && Number.isNaN(v));
}
