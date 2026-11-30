"use server";

import { revalidatePath } from "next/cache";
import { getAppUser, getAuthUser } from "@/lib/auth/session";
import { COLUMNS, parseUpload, type ImportRow } from "@/lib/staff/import";
import { allow } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { MSG } from "@/lib/staff/write";

export type ImportLine = {
  line: number;
  status: "ok" | "warn" | "skip" | "bad";
  reason: string | null;
  notes: string[];
  supplier: string;
  kindergarten: string;
  domain: string | null;
  tariff: number | null;
  /** The row as it was in the file, only for rejected rows (for the "rejected rows" download). */
  raw?: string[];
};

export type ImportCounts = { ok: number; warn: number; skip: number; bad: number };

export type ImportResult =
  | { ok: false; message: string }
  | {
      ok: true;
      applied: boolean;
      fileName: string;
      counts: ImportCounts;
      rows: ImportLine[];
    };

/** Checks the uploaded file (mode "check"), or checks it again and imports it (mode "apply"). */
export async function runImport(fd: FormData): Promise<ImportResult> {
  const [user, authUser] = await Promise.all([getAppUser(), getAuthUser()]);
  if (!user || !authUser || user.user_type !== "STAFF") return { ok: false, message: MSG.session };

  const file = fd.get("file");
  const year = Number(fd.get("year"));
  const apply = fd.get("mode") === "apply";
  if (!(file instanceof File) || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return { ok: false, message: "יש לבחור קובץ ושנת לימודים." };
  }
  if (!(await allow("masterData"))) return { ok: false, message: MSG.tooMany };

  const parsed = await parseUpload(file);
  if (!parsed.ok) return parsed;
  const fileName = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 120) || "ייבוא";

  try {
    const { data, error } = await createAdminClient(`STAFF:${user.user_id}`)
      .schema("access")
      .rpc("staff_import_engagements", {
        p_auth_user_id: authUser.id,
        p_school_year_id: year,
        p_rows: parsed.rows,
        p_apply: apply,
        p_file_name: fileName,
      });
    if (error) {
      console.error("[staff] staff_import_engagements:", error.message);
      if (error.code === "42501") return { ok: false, message: MSG.forbidden };
      if (error.code === "22023") return { ok: false, message: "הקובץ או שנת הלימודים לא תקינים." };
      return { ok: false, message: apply ? "הייבוא נכשל ושום דבר לא נשמר. יש לנסות שוב." : MSG.failed };
    }
    const result = data as { counts: ImportCounts; rows: ImportLine[] };
    const byLine = new Map<number, ImportRow>(parsed.rows.map((r) => [r.line, r]));
    const rows = result.rows.map((r) =>
      r.status === "bad" ? { ...r, raw: COLUMNS.map((c) => byLine.get(r.line)?.[c.field] ?? "") } : r,
    );
    if (apply) revalidatePath("/staff", "layout");
    return { ok: true, applied: apply, fileName, counts: result.counts, rows };
  } catch (err) {
    console.error("[staff] runImport:", err instanceof Error ? err.message : "unknown error");
    return { ok: false, message: MSG.failed };
  }
}
