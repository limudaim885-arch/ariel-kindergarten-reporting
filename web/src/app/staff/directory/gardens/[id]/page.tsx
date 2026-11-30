import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { CheckField, SelectField, TextField } from "@/components/fields";
import { Callout, PageHead, Panel, secondaryButtonClass } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getStaffDirectory } from "@/lib/staff/data";
import type { DirectoryTeacher } from "@/lib/staff/types";
import { saveKindergarten, saveTeacher } from "../../actions";

export const metadata = { title: "גן - דיווח הגנים" };

const SAVED: Record<string, string> = {
  new: "הגן נוסף. עכשיו משבצים גננת עם נייד, כדי שתוכל לאשר דיווחים.",
  "1": "פרטי הגן נשמרו.",
  teacher: "פרטי הגננת נשמרו.",
};

function TeacherFields({ t, kindergartenId }: { t?: DirectoryTeacher; kindergartenId: number }) {
  const p = t ? `t${t.assignment_id}` : "tnew";
  return (
    <>
      <input type="hidden" name="kindergarten_id" value={kindergartenId} />
      {t ? <input type="hidden" name="assignment_id" value={t.assignment_id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id={`${p}-name`} name="full_name" label="שם מלא" defaultValue={t?.full_name} required maxLength={100} />
        <TextField
          id={`${p}-phone`}
          name="phone"
          label={t ? "נייד חדש" : "נייד"}
          type="tel"
          inputMode="tel"
          dir="ltr"
          required={!t}
          maxLength={20}
          placeholder={t ? t.phone : "050-0000000"}
          hint={
            t
              ? "משאירים ריק כדי לא לשנות. נייד חדש מבטל את הגישה מהנייד הקודם, ואז צריך לפתוח גישה מחדש."
              : "קוד האישור נשלח לנייד הזה. אם הגננת כבר רשומה בגן אחר עם אותו נייד, היא תשובץ גם כאן."
          }
        />
        <TextField id={`${p}-from`} name="valid_from" label="תחילת השיבוץ" type="date" defaultValue={t?.valid_from} hint={t ? undefined : "ריק = היום."} />
        <TextField
          id={`${p}-to`}
          name="valid_to"
          label="סיום השיבוץ"
          type="date"
          defaultValue={t?.valid_to}
          hint="ריק = בלי תאריך סיום. לממלאת מקום כדאי למלא."
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <CheckField id={`${p}-sub`} name="is_substitute" label="ממלאת מקום" defaultChecked={t?.is_substitute} />
        {t ? (
          <CheckField
            id={`${p}-end`}
            name="end_now"
            label="סיום השיבוץ היום"
            hint="הגננת תוכל לאשר עד סוף היום, ואז הגישה שלה לגן הזה נסגרת."
          />
        ) : null}
      </div>
    </>
  );
}

export default async function GardenPage({ params, searchParams }: PageProps<"/staff/directory/gardens/[id]">) {
  await connection();
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  if (!isNew && !/^\d{1,9}$/.test(id)) notFound();

  const data = await getStaffDirectory();
  const garden = isNew ? undefined : data.kindergartens.find((k) => k.kindergarten_id === Number(id));
  if (!isNew && !garden) notFound();
  const canAct = data.staff.can_act;
  if (isNew && !canAct) notFound();
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;
  const existingNote = sp.note === "existing";

  return (
    <>
      <p className="mb-3">
        <Link href="/staff/directory?tab=gardens" className="text-accent underline-offset-2 hover:underline">
          חזרה לרשימת הגנים
        </Link>
      </p>
      <PageHead
        title={garden ? garden.name : "גן חדש"}
        intro={garden ? `סמל גן ${garden.code}` : "סמל הגן משמש את הגננת לכניסה, ולכן הוא חייב להיות ייחודי."}
        action={
          garden ? (
            <Link href={`/staff/engagements?garden=${garden.kindergarten_id}`} className={secondaryButtonClass}>
              ההתקשרויות בגן ({garden.engagements})
            </Link>
          ) : null
        }
      />

      {saved ? (
        <Callout kind="success" role="status">
          <p>
            <strong>{saved}</strong>
            {existingNote ? " הנייד כבר היה רשום לגננת קיימת, ולכן היא שובצה לגן הזה עם הפרטים שכבר שמורים." : null}
          </p>
        </Callout>
      ) : null}

      <Panel title="פרטי הגן">
        {canAct ? (
          <ActionForm action={saveKindergarten} submitLabel={garden ? "שמירת השינויים" : "הוספת הגן"} label="פרטי הגן">
            {garden ? <input type="hidden" name="kindergarten_id" value={garden.kindergarten_id} /> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField id="k-name" name="name" label="שם הגן" defaultValue={garden?.name} required maxLength={100} />
              <TextField
                id="k-code"
                name="code"
                label="סמל גן"
                defaultValue={garden?.code}
                required
                inputMode="numeric"
                dir="ltr"
                maxLength={20}
                hint="6 ספרות. הגננת מקלידה אותו בכניסה."
              />
              <TextField id="k-address" name="address" label="כתובת" defaultValue={garden?.address} maxLength={200} />
              <SelectField
                id="k-supervisor"
                name="supervisor_id"
                label="מפקחת"
                defaultValue={garden?.supervisor_id}
                emptyLabel="לא נבחרה"
                options={data.supervisors.map((s) => ({ value: s.supervisor_id, label: s.full_name }))}
              />
              <SelectField
                id="k-referent"
                name="referent_staff_user_id"
                label="רפרנטית אחראית"
                defaultValue={garden?.referent_staff_user_id}
                emptyLabel="לא נבחרה"
                options={data.staff_users.map((s) => ({ value: s.staff_user_id, label: s.full_name }))}
                hint="הגנים של כל רפרנטית מסומנים אצלה כ'הגן שלך'."
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <CheckField
                id="k-manual"
                name="is_manual_track"
                label="מסלול טופס ידני"
                defaultChecked={garden?.is_manual_track}
                hint="לגן שבו הגננת לא מאשרת בנייד. הדיווחים שלו מגיעים בטופס נייר."
              />
              {garden ? (
                <CheckField
                  id="k-active"
                  name="is_active"
                  label="גן פעיל"
                  defaultChecked={garden.is_active}
                  hint="בגן לא פעיל הגננות לא נכנסות ואי אפשר לדווח. ההיסטוריה נשמרת."
                />
              ) : null}
            </div>
          </ActionForm>
        ) : garden ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-ink-muted">כתובת</dt>
              <dd>{garden.address ?? "לא הוזנה"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">מפקחת</dt>
              <dd>{garden.supervisor_name ?? "לא נבחרה"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">רפרנטית</dt>
              <dd>{garden.referent_name ?? "לא נבחרה"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">מסלול אישור</dt>
              <dd>{garden.is_manual_track ? "טופס ידני" : "דיגיטלי"}</dd>
            </div>
          </dl>
        ) : null}
      </Panel>

      {garden ? (
        <Panel title={`גננות (${garden.teachers.length})`}>
          <p className="mb-3 text-sm text-ink-muted">
            גננות משובצות עכשיו או בעתיד. שיבוץ שהסתיים יורד מהרשימה, והאישורים שהגננת נתנה נשמרים.
          </p>
          {garden.teachers.length === 0 ? (
            <p className="mb-3 text-critical">אין גננת משובצת, ולכן אף אחד לא יכול לאשר דיווחים בגן הזה.</p>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {garden.teachers.map((t) => (
                <li key={t.assignment_id} className="py-3">
                  <div>
                    <span className="font-medium text-ink">{t.full_name}</span>{" "}
                    <span dir="ltr" className="tabular-nums text-ink-muted">
                      {t.phone}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {[
                        t.is_substitute ? "ממלאת מקום" : null,
                        t.valid_from > data.today ? `מתחילה ב-${formatDate(t.valid_from)}` : null,
                        t.valid_to ? `עד ${formatDate(t.valid_to)}` : null,
                        t.has_login ? "יש גישה" : "עוד אין גישה",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  {canAct ? (
                    <details className="mt-2">
                      <summary className={`${secondaryButtonClass} cursor-pointer list-none`} aria-label={`עריכת גננת: ${t.full_name}`}>
                        עריכה
                      </summary>
                      <div className="mt-3 rounded-[14px] border border-line p-3">
                        <ActionForm action={saveTeacher} submitLabel="שמירת הגננת" label={`עריכת גננת: ${t.full_name}`}>
                          <TeacherFields t={t} kindergartenId={garden.kindergarten_id} />
                        </ActionForm>
                      </div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canAct ? (
            <details open={garden.teachers.length === 0}>
              <summary className={`${secondaryButtonClass} cursor-pointer list-none`}>שיבוץ גננת</summary>
              <div className="mt-3 rounded-[14px] border border-line p-3">
                <ActionForm action={saveTeacher} submitLabel="שיבוץ הגננת" label="שיבוץ גננת">
                  <TeacherFields kindergartenId={garden.kindergarten_id} />
                </ActionForm>
              </div>
            </details>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
