"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormResult } from "@/lib/staff/types";
import { MSG, anyNaN, checked, date, int, num, runStaffWrite, text } from "@/lib/staff/write";

export async function saveEngagement(fd: FormData): Promise<FormResult> {
  const id = int(fd, "engagement_id");
  const year = int(fd, "school_year_id");
  const supplier = int(fd, "supplier_id");
  const kindergarten = int(fd, "kindergarten_id");
  const domain = int(fd, "domain_id");
  const type = int(fd, "engagement_type_id");
  const maxSessions = int(fd, "max_sessions");
  const tariff = num(fd, "tariff");
  const budget = num(fd, "annual_budget");
  if (anyNaN(id, year, supplier, kindergarten, domain, type, maxSessions, tariff, budget)) {
    return { message: "אחד המספרים לא תקין. התעריף והתקרה הכספית הם בשקלים, עם עד שתי ספרות אחרי הנקודה." };
  }
  if (id === null && (supplier === null || kindergarten === null)) return { message: "יש לבחור ספק וגן." };
  if (domain === null || type === null) return { message: "יש לבחור תחום וסוג התקשרות." };

  const result = await runStaffWrite("staff_save_engagement", {
    engagement_id: id,
    school_year_id: year,
    supplier_id: supplier,
    kindergarten_id: kindergarten,
    domain_id: domain,
    engagement_type_id: type,
    tariff,
    max_sessions: maxSessions,
    // Empty budget = sessions × tariff, as in the demo
    annual_budget: budget ?? (tariff !== null && maxSessions !== null ? Math.round(tariff * maxSessions * 100) / 100 : null),
    source_note: text(fd, "source_note", 300),
    is_active: id === null ? true : checked(fd, "is_active"),
  });
  if (!result.ok) return { message: result.message };
  revalidatePath("/staff", "layout");
  redirect(`/staff/engagements/${result.id}?saved=${id === null ? "new" : result.below_usage ? "below" : "1"}`);
}

export async function recordSupervisorApproval(fd: FormData): Promise<FormResult> {
  const engagement = int(fd, "engagement_id");
  const supervisor = int(fd, "supervisor_id");
  if (anyNaN(engagement, supervisor) || engagement === null) return { message: MSG.invalid };
  const result = await runStaffWrite("staff_record_supervisor_approval", {
    engagement_id: engagement,
    supervisor_id: supervisor,
    approved_on: date(fd, "approved_on"),
    notes: text(fd, "notes", 450),
  });
  if (!result.ok) return { message: result.message };
  revalidatePath("/staff", "layout");
  redirect(`/staff/engagements/${engagement}?saved=approval`);
}
