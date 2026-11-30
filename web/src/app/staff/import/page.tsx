import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Callout, PageHead, Panel, secondaryButtonClass } from "@/components/ui";
import { getStaffEngagements } from "@/lib/staff/data";
import { COLUMNS } from "@/lib/staff/import";
import { ImportForm } from "./import-form";

export const metadata = { title: "ייבוא וייצוא מאקסל - דיווח הגנים" };

export default async function StaffImport() {
  await connection();
  const data = await getStaffEngagements(null);
  if (!data) notFound();
  const canAct = data.staff.can_act;

  return (
    <>
      <p className="mb-3">
        <Link href="/staff/engagements" className="text-accent underline-offset-2 hover:underline">
          חזרה להתקשרויות
        </Link>
      </p>
      <PageHead
        title="ייבוא וייצוא מאקסל"
        intro="הוספת התקשרויות, ספקים וגנים חדשים מקובץ, בפורמט של הטבלה המרכזת. הכלל: כפילות או ערך לא בטוח לא נכנסים, ומקבלים קובץ של השורות שנדחו לתיקון."
      />

      <Panel title="1. מכינים קובץ">
        <p className="mb-2">
          כל שורה היא התקשרות אחת. עמודות חובה:{" "}
          {COLUMNS.filter((c) => c.required)
            .map((c) => c.names[0])
            .join(", ")}
          . עמודות רשות:{" "}
          {COLUMNS.filter((c) => !c.required)
            .map((c) => c.names[0])
            .join(", ")}
          .
        </p>
        <ul className="mb-3 list-disc space-y-1 ps-5 text-sm text-ink-muted">
          <li>התחום וסוג ההתקשרות צריכים להיות בדיוק כמו בגיליון &quot;רשימות&quot; שבקובץ הדוגמה. סוג ריק = שנתי רגיל.</li>
          <li>תקרה כספית ריקה = תקרת המפגשים כפול התעריף.</li>
          <li>ספק או גן שכבר קיימים לא משתנים. התקשרות שכבר קיימת מדולגת, ואת התעריף שלה משנים במסך ההתקשרות.</li>
          <li>איש קשר נוסף רק לספק שאין לו איש קשר, וגננת נוספת רק לגן שאין בו גננת.</li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <a href="/staff/import/template" className={secondaryButtonClass} download>
            הורדת קובץ דוגמה
          </a>
        </div>
      </Panel>

      {canAct ? (
        <Panel title="2. בודקים ומייבאים">
          <ImportForm years={data.years} currentYear={data.school_year_id} />
        </Panel>
      ) : (
        <Callout kind="info">
          <p>ההרשאה שלך היא צפייה בלבד, ולכן אין כאן אפשרות לייבא.</p>
        </Callout>
      )}

      <Panel title="ייצוא">
        <p className="mb-3">כל ההתקשרויות הפעילות של שנת לימודים, באותן עמודות של קובץ הייבוא. בלי מספרי טלפון.</p>
        <div className="flex flex-wrap gap-2">
          {data.years.map((y) => (
            <a key={y.school_year_id} href={`/staff/import/export?year=${y.school_year_id}`} className={secondaryButtonClass} download>
              התקשרויות {y.name}
            </a>
          ))}
        </div>
      </Panel>
    </>
  );
}
