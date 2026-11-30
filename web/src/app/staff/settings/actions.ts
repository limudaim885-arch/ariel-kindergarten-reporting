"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAppUser, getAuthUser } from "@/lib/auth/session";
import { allow } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FormResult } from "@/lib/staff/types";
import { MSG, int, text } from "@/lib/staff/write";

async function staffCall(fn: string, args: Record<string, unknown>): Promise<FormResult | "ok"> {
  const [user, authUser] = await Promise.all([getAppUser(), getAuthUser()]);
  if (!user || !authUser || user.user_type !== "STAFF") return { message: MSG.session };
  if (!(await allow("masterData"))) return { message: MSG.tooMany };
  try {
    const { data, error } = await createAdminClient(`STAFF:${user.user_id}`)
      .schema("access")
      .rpc(fn, { p_auth_user_id: authUser.id, ...args });
    if (error) {
      console.error(`[staff] ${fn}:`, error.message);
      if (error.code === "42501") return { message: "אין לך הרשאה לבצע את הפעולה הזו." };
      if (error.code === "22023") return { message: MSG.invalid };
      return { message: MSG.failed };
    }
    const result = data as { ok: boolean; message?: string };
    return result.ok ? "ok" : { message: result.message ?? MSG.failed };
  } catch (err) {
    console.error(`[staff] ${fn}:`, err instanceof Error ? err.message : "unknown error");
    return { message: MSG.failed };
  }
}

/** Change one system setting. Only ADMIN; the database checks the key and the range. */
export async function saveSetting(fd: FormData): Promise<FormResult> {
  const key = text(fd, "key", 60);
  if (!key || !/^[A-Za-z]{2,60}$/.test(key)) return { message: MSG.invalid };
  const result = await staffCall("staff_save_setting", { p_key: key, p_value: text(fd, "value", 10) ?? "" });
  if (result !== "ok") return result;
  revalidatePath("/staff", "layout");
  redirect(`/staff/settings?saved=${encodeURIComponent(key)}`);
}

/** Release a locked phone, by the teacher or supplier contact it belongs to. */
export async function unlockPerson(fd: FormData): Promise<FormResult> {
  const userType = text(fd, "user_type", 20);
  const userId = int(fd, "user_id");
  if ((userType !== "TEACHER" && userType !== "SUPPLIER_CONTACT") || userId === null || Number.isNaN(userId)) {
    return { message: MSG.invalid };
  }
  const result = await staffCall("staff_unlock_person", { p_user_type: userType, p_user_id: userId });
  if (result !== "ok") return result;
  revalidatePath("/staff", "layout");
  redirect("/staff/settings?unlocked=1");
}
