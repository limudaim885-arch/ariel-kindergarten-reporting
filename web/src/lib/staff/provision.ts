import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// The same job as scripts/provision-users.ts, run from the staff screens:
// open a Supabase Auth user for every person in access.vw_pending_provisioning,
// then link records to accounts that already existed (migration 18,
// access.link_pending_auth_users). Never logs phones, emails or names.

type Pending = { user_type: "TEACHER" | "SUPPLIER_CONTACT" | "STAFF"; phone: string | null; email: string | null };

const ALREADY_EXISTS = new Set(["phone_exists", "email_exists", "user_already_exists"]);
/** One click handles at most this many people, to stay well inside the request time limit. */
const MAX_PER_RUN = 200;

export type ProvisionResult =
  | { ok: true; linked: number; failed: number }
  | { ok: false; message: string };

export async function provisionPendingLogins(actor: string): Promise<ProvisionResult> {
  const admin = createAdminClient(actor);

  const { data, error, count: total } = await admin
    .schema("access")
    .from("vw_pending_provisioning")
    .select("user_type, phone, email", { count: "exact" })
    .limit(MAX_PER_RUN * 2);
  if (error) {
    console.error("[staff] provision: reading pending failed:", error.message);
    return { ok: false, message: "לא הצלחנו לקרוא את רשימת הממתינים. יש לנסות שוב." };
  }

  const before = total ?? (data as Pending[]).length;
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const p of data as Pending[]) {
    if (p.phone && /^\+9725\d{8}$/.test(p.phone)) phones.add(p.phone);
    else if (p.email) emails.add(p.email.toLowerCase());
  }

  let failed = 0;
  const todo = [
    ...[...phones].map((phone) => ({ phone, phone_confirm: true })),
    ...[...emails].map((email) => ({ email, email_confirm: true })),
  ].slice(0, MAX_PER_RUN);

  // No password: sign-in is by one-time code (or Microsoft for staff) only.
  for (const attributes of todo) {
    const { error: createError } = await admin.auth.admin.createUser(attributes);
    if (createError && !(createError.code && ALREADY_EXISTS.has(createError.code))) {
      failed++;
      console.error("[staff] provision: createUser failed:", createError.code ?? createError.status ?? "unknown");
    }
  }

  // Accounts that already existed are not linked by the trigger. Link them now.
  const { error: linkError } = await admin.schema("access").rpc("link_pending_auth_users");
  if (linkError) console.error("[staff] provision: link failed:", linkError.message);

  const { count, error: countError } = await admin
    .schema("access")
    .from("vw_pending_provisioning")
    .select("user_type", { count: "exact", head: true });
  const after = countError || count === null ? before : count;

  return { ok: true, linked: Math.max(0, before - after), failed };
}
