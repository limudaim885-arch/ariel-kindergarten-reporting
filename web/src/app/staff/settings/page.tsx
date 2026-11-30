import Link from "next/link";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { fieldClass } from "@/components/fields";
import { Callout, PageHead, Panel } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { getStaffSettings } from "@/lib/staff/data";
import { saveSetting, unlockPerson } from "./actions";

export const metadata = { title: "הגדרות - דיווח הגנים" };

export default async function StaffSettings({ searchParams }: PageProps<"/staff/settings">) {
  await connection();
  const data = await getStaffSettings();
  const sp = await searchParams;
  const saved = typeof sp.saved === "string" ? data.settings.find((s) => s.key === sp.saved) : undefined;
  const unlocked = sp.unlocked === "1";
  const editable = data.settings.filter((s) => s.editable);
  const fixed = data.settings.filter((s) => !s.editable);

  return (
    <>
      <PageHead
        title="הגדרות"
        intro="הגדרות המערכת וניידים נעולים. כל שינוי נרשם ביומן הפעולות."
        action={
          <Link href="/staff/audit" className="text-accent underline-offset-2 hover:underline">
            ליומן הפעולות
          </Link>
        }
      />

      {saved ? (
        <Callout kind="success" role="status">
          <p>
            <strong>ההגדרה נשמרה:</strong> {saved.description}
          </p>
        </Callout>
      ) : null}
      {unlocked ? (
        <Callout kind="success" role="status">
          <p>
            <strong>הנעילה שוחררה.</strong> אפשר להיכנס שוב עם קוד חדש.
          </p>
        </Callout>
      ) : null}

      <Panel title={`ניידים נעולים (${data.lockouts.filter((l) => l.is_locked).length})`}>
        <p className="mb-3 text-sm text-ink-muted">
          נייד ננעל אחרי ניסיונות כניסה שגויים רבים, ומשתחרר לבד כשהזמן עובר. כאן רואים גם ניידים שננעלו יותר מפעם אחת,
          שזה סימן לבדוק מה קרה.
        </p>
        {data.lockouts.length === 0 ? (
          <p className="text-ink-muted">אין ניידים נעולים.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.lockouts.map((l, i) => (
              <li key={`${l.phone}-${i}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <span className="font-medium text-ink">{l.full_name ?? "נייד שלא רשום במערכת"}</span>{" "}
                  <span dir="ltr" className="tabular-nums text-ink-muted">
                    {l.phone}
                  </span>
                  <span className="block text-sm text-ink-muted">
                    {[
                      l.user_type === "TEACHER" ? "גננת" : l.user_type === "SUPPLIER_CONTACT" ? "איש קשר של ספק" : null,
                      l.is_locked
                        ? l.until_released || !l.locked_until
                          ? "נעול עד שחרור"
                          : `נעול עד ${formatDateTime(l.locked_until)}`
                        : "לא נעול עכשיו",
                      l.lock_count > 1 ? `ננעל ${l.lock_count} פעמים` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                {data.staff.can_act && l.is_locked && l.user_type && l.user_id ? (
                  <ActionForm
                    action={unlockPerson}
                    submitLabel="שחרור הנעילה"
                    pendingLabel="משחרר…"
                    className="flex flex-wrap items-center gap-2"
                    label={`שחרור נעילה: ${l.full_name ?? l.phone}`}
                  >
                    <input type="hidden" name="user_type" value={l.user_type} />
                    <input type="hidden" name="user_id" value={l.user_id} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="הגדרות מערכת">
        {!data.can_edit ? (
          <p className="mb-3 text-sm text-ink-muted">רק מנהלת מערכת יכולה לשנות את ההגדרות.</p>
        ) : (
          <p className="mb-3 text-sm text-ink-muted">שינוי חל מיד על פעולות חדשות. דיווחים שכבר נשלחו לא משתנים.</p>
        )}
        <ul className="divide-y divide-line">
          {editable.map((s) => (
            <li key={s.key} className="py-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{s.description}</p>
                  <p className="text-sm text-ink-muted">
                    {s.used}
                    {s.updated_by ? ` · עודכן על ידי ${s.updated_by}, ${formatDateTime(s.updated_at)}` : ""}
                  </p>
                </div>
                {data.can_edit ? (
                  <ActionForm
                    action={saveSetting}
                    submitLabel="שמירה"
                    className="flex items-end gap-2"
                    label={`עריכת הגדרה: ${s.description}`}
                  >
                    <input type="hidden" name="key" value={s.key} />
                    <div>
                      <label htmlFor={`set-${s.key}`} className="mb-1 block text-xs text-ink-muted">
                        {s.kind === "phone"
                          ? "טלפון, או ריק"
                          : s.min !== null && s.max !== null
                            ? `${s.min} עד ${s.max}${s.nullable ? ", או ריק" : ""}`
                            : "ערך"}
                      </label>
                      {s.kind === "phone" ? (
                        <input
                          id={`set-${s.key}`}
                          name="value"
                          type="tel"
                          inputMode="tel"
                          dir="ltr"
                          maxLength={15}
                          defaultValue={s.value ?? ""}
                          placeholder="03-0000000"
                          className={`${fieldClass} w-40`}
                        />
                      ) : (
                        <input
                          id={`set-${s.key}`}
                          name="value"
                          type="number"
                          inputMode="numeric"
                          min={s.min ?? undefined}
                          max={s.max ?? undefined}
                          step={1}
                          required={!s.nullable}
                          defaultValue={s.value ?? ""}
                          className={`${fieldClass} w-28`}
                        />
                      )}
                    </div>
                  </ActionForm>
                ) : (
                  <span className="tabular-nums text-ink">{s.value ?? "לא נקבע"}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="הגדרות שנקבעות מחוץ למסך הזה">
        <dl className="divide-y divide-line">
          {fixed.map((s) => (
            <div key={s.key} className="flex flex-wrap justify-between gap-3 py-2">
              <dt className="min-w-0 flex-1">
                <span className="text-ink">{s.description}</span>
                <span className="block text-sm text-ink-muted">{s.used}</span>
              </dt>
              <dd className="tabular-nums text-ink">{s.value ?? "לא נקבע"}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </>
  );
}
