"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAppUser, getAuthUser } from "@/lib/auth/session";
import { allow } from "@/lib/rate-limit";
import { provisionPendingLogins } from "@/lib/staff/provision";
import type { FormResult } from "@/lib/staff/types";
import { MSG, anyNaN, checked, date, int, runStaffWrite, text } from "@/lib/staff/write";

/** "YYYY-MM-DD" in Israel. Ending an assignment today keeps it valid until the end of the day. */
function todayInIsrael(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

function done(path: string): never {
  revalidatePath("/staff", "layout");
  redirect(path);
}

export async function saveSupplier(fd: FormData): Promise<FormResult> {
  const id = int(fd, "supplier_id");
  if (anyNaN(id)) return { message: MSG.invalid };
  const result = await runStaffWrite("staff_save_supplier", {
    supplier_id: id,
    supplier_number: text(fd, "supplier_number", 20),
    name: text(fd, "name", 150),
    vat_number: text(fd, "vat_number", 20),
    email: text(fd, "email", 254),
    is_active: id === null ? true : checked(fd, "is_active"),
  });
  if (!result.ok) return { message: result.message };
  done(`/staff/directory/suppliers/${result.id}?saved=${id === null ? "new" : "1"}`);
}

export async function saveContact(fd: FormData): Promise<FormResult> {
  const id = int(fd, "contact_id");
  const supplierId = int(fd, "supplier_id");
  if (anyNaN(id, supplierId)) return { message: MSG.invalid };
  const result = await runStaffWrite("staff_save_contact", {
    contact_id: id,
    supplier_id: supplierId,
    full_name: text(fd, "full_name", 100),
    phone: text(fd, "phone", 20),
    email: text(fd, "email", 254),
    is_primary: checked(fd, "is_primary"),
    can_login: checked(fd, "can_login"),
    is_active: id === null ? true : checked(fd, "is_active"),
  });
  if (!result.ok) return { message: result.message };
  done(`/staff/directory/suppliers/${result.supplier_id}?saved=contact`);
}

export async function saveKindergarten(fd: FormData): Promise<FormResult> {
  const id = int(fd, "kindergarten_id");
  const supervisor = int(fd, "supervisor_id");
  const referent = int(fd, "referent_staff_user_id");
  if (anyNaN(id, supervisor, referent)) return { message: MSG.invalid };
  const result = await runStaffWrite("staff_save_kindergarten", {
    kindergarten_id: id,
    code: text(fd, "code", 20),
    name: text(fd, "name", 100),
    address: text(fd, "address", 200),
    supervisor_id: supervisor,
    referent_staff_user_id: referent,
    is_manual_track: checked(fd, "is_manual_track"),
    is_active: id === null ? true : checked(fd, "is_active"),
  });
  if (!result.ok) return { message: result.message };
  done(`/staff/directory/gardens/${result.id}?saved=${id === null ? "new" : "1"}`);
}

export async function saveTeacher(fd: FormData): Promise<FormResult> {
  const assignment = int(fd, "assignment_id");
  const kindergarten = int(fd, "kindergarten_id");
  if (anyNaN(assignment, kindergarten)) return { message: MSG.invalid };
  const ending = checked(fd, "end_now");
  const result = await runStaffWrite("staff_save_teacher", {
    assignment_id: assignment,
    kindergarten_id: kindergarten,
    full_name: text(fd, "full_name", 100),
    phone: text(fd, "phone", 20),
    email: text(fd, "email", 254),
    is_substitute: checked(fd, "is_substitute"),
    valid_from: date(fd, "valid_from"),
    // "end the assignment today" wins over a typed end date
    valid_to: ending ? todayInIsrael() : date(fd, "valid_to"),
  });
  if (!result.ok) return { message: result.message };
  const note = typeof result.note === "string" && result.note ? "&note=existing" : "";
  done(`/staff/directory/gardens/${result.kindergarten_id}?saved=teacher${note}`);
}

/** Opens Supabase Auth accounts for everyone still waiting for one, then links them. */
export async function openPendingLogins(): Promise<FormResult> {
  const [user, authUser] = await Promise.all([getAppUser(), getAuthUser()]);
  if (!user || !authUser || user.user_type !== "STAFF") return { message: MSG.session };
  if (user.role_code !== "ADMIN" && user.role_code !== "REFERENT") return { message: MSG.forbidden };
  if (!(await allow("provisionLogins"))) return { message: MSG.tooMany };

  const result = await provisionPendingLogins(`STAFF:${user.user_id}`);
  if (!result.ok) return { message: result.message };
  done(`/staff/directory?logins=${result.linked}&failed=${result.failed}`);
}
