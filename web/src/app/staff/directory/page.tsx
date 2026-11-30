import Link from "next/link";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import {
  Callout,
  PageHead,
  buttonClass,
  secondaryButtonClass,
  stackedBody,
  stackedCell,
  stackedHead,
  stackedRow,
  stackedTable,
} from "@/components/ui";
import { fieldClass } from "@/components/fields";
import { plural } from "@/lib/format";
import { getStaffDirectory } from "@/lib/staff/data";
import { openPendingLogins } from "./actions";

export const metadata = { title: "ספקים וגנים - דיווח הגנים" };

/** Case-insensitive match on any of the values (names, numbers, codes). */
function matches(q: string, ...values: (string | null | undefined)[]): boolean {
  const needle = q.toLowerCase();
  return values.some((v) => v?.toLowerCase().includes(needle));
}

function ActiveText({ active }: { active: boolean }) {
  return active ? <span>פעיל</span> : <strong className="text-critical">לא פעיל</strong>;
}

export default async function StaffDirectory({ searchParams }: PageProps<"/staff/directory">) {
  await connection();
  const data = await getStaffDirectory();
  const sp = await searchParams;
  const tab = sp.tab === "gardens" ? "gardens" : "suppliers";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const logins = typeof sp.logins === "string" ? Number(sp.logins) : null;
  const failed = typeof sp.failed === "string" ? Number(sp.failed) : 0;
  const canAct = data.staff.can_act;

  const suppliers = q
    ? data.suppliers.filter((s) =>
        matches(q, s.name, s.number, s.vat_number, ...s.contacts.map((c) => c.full_name)),
      )
    : data.suppliers;
  const gardens = q
    ? data.kindergartens.filter((k) =>
        matches(q, k.name, k.code, k.address, k.supervisor_name, ...k.teachers.map((t) => t.full_name)),
      )
    : data.kindergartens;

  const tabClass = (active: boolean) =>
    `rounded-[10px] px-4 py-2 text-base font-medium ${
      active ? "bg-accent text-on-fill" : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
    }`;

  return (
    <>
      <PageHead
        title="ספקים וגנים"
        intro="מספר הספק וסמל הגן משמשים גם לכניסה. אין מחיקה: ספק או גן שהפסיקו לעבוד מסמנים כלא פעילים."
        action={
          canAct ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/staff/directory/suppliers/new" className={buttonClass}>
                הוספת ספק
              </Link>
              <Link href="/staff/directory/gardens/new" className={secondaryButtonClass}>
                הוספת גן
              </Link>
            </div>
          ) : null
        }
      />

      {logins !== null && Number.isFinite(logins) ? (
        <Callout kind={failed > 0 ? "warning" : "success"} role="status">
          <p>
            <strong>
              {logins > 0 ? `נפתחה גישה ל${plural(logins, "אדם אחד", "אנשים")}.` : "לא נפתחה גישה חדשה."}
            </strong>{" "}
            {failed > 0
              ? `${plural(failed, "פתיחה אחת נכשלה", "פתיחות נכשלו")}. אפשר לנסות שוב, ואם זה חוזר צריך לבדוק את הטלפון או המייל.`
              : null}
          </p>
        </Callout>
      ) : null}

      {!canAct ? (
        <Callout kind="info">
          <p>ההרשאה שלך היא צפייה בלבד, ולכן אין כאן אפשרות לשנות נתונים.</p>
        </Callout>
      ) : null}

      {data.pending_logins > 0 ? (
        <Callout kind="warning">
          <p className="mb-2">
            <strong>
              {plural(data.pending_logins, "אדם אחד עדיין לא יכול", "אנשים עדיין לא יכולים")} להיכנס למערכת.
            </strong>{" "}
            אלה גננות, אנשי קשר או אנשי צוות שנוספו או שהטלפון שלהם השתנה, ועוד לא נפתח להם חשבון כניסה.
          </p>
          {canAct ? (
            <ActionForm action={openPendingLogins} submitLabel="פתיחת גישה לכולם" pendingLabel="פותח גישה…" className="">
              {null}
            </ActionForm>
          ) : null}
        </Callout>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <nav aria-label="בחירת רשימה" className="flex gap-2">
          <Link
            href={`/staff/directory${q ? `?q=${encodeURIComponent(q)}` : ""}`}
            aria-current={tab === "suppliers" ? "page" : undefined}
            className={tabClass(tab === "suppliers")}
          >
            ספקים ({data.suppliers.length})
          </Link>
          <Link
            href={`/staff/directory?tab=gardens${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            aria-current={tab === "gardens" ? "page" : undefined}
            className={tabClass(tab === "gardens")}
          >
            גנים ({data.kindergartens.length})
          </Link>
        </nav>
        <form method="get" className="flex items-end gap-2" role="search">
          {tab === "gardens" ? <input type="hidden" name="tab" value="gardens" /> : null}
          <div>
            <label htmlFor="dir-q" className="mb-1 block text-sm font-medium text-ink">
              חיפוש
            </label>
            <input
              id="dir-q"
              name="q"
              type="search"
              defaultValue={q}
              maxLength={60}
              placeholder={tab === "gardens" ? "שם גן, סמל או גננת" : "שם, מספר ספק או איש קשר"}
              className={fieldClass}
            />
          </div>
          <button type="submit" className={secondaryButtonClass}>
            חיפוש
          </button>
        </form>
      </div>

      {tab === "suppliers" ? (
        <section aria-label="ספקים" className="rounded-[18px] border border-line bg-surface p-3 shadow-card sm:p-5">
          {suppliers.length === 0 ? (
            <p className="p-3 text-center text-ink-muted">לא נמצאו ספקים.</p>
          ) : (
            <table className={stackedTable}>
              <thead className={stackedHead}>
                <tr className="border-b border-line text-sm text-ink-muted">
                  <th className="px-3 py-2 font-medium">ספק</th>
                  <th className="px-3 py-2 font-medium">מספר ספק</th>
                  <th className="px-3 py-2 font-medium">אנשי קשר</th>
                  <th className="px-3 py-2 font-medium">התקשרויות השנה</th>
                  <th className="px-3 py-2 font-medium">סטטוס</th>
                  <th className="px-3 py-2 font-medium">
                    <span className="sr-only">פעולות</span>
                  </th>
                </tr>
              </thead>
              <tbody className={stackedBody}>
                {suppliers.map((s) => {
                  const active = s.contacts.filter((c) => c.is_active);
                  const noLogin = active.filter((c) => c.can_login && !c.has_login).length;
                  return (
                    <tr key={s.supplier_id} className={stackedRow}>
                      <td className={`${stackedCell} font-medium text-ink`} data-label="ספק">
                        {s.name}
                      </td>
                      <td className={`${stackedCell} tabular-nums`} data-label="מספר ספק">
                        {s.number}
                      </td>
                      <td className={stackedCell} data-label="אנשי קשר">
                        <span>
                          {active.length === 0 ? (
                            <span className="text-critical">אין איש קשר פעיל</span>
                          ) : (
                            active.map((c) => c.full_name).join(", ")
                          )}
                          {noLogin > 0 ? (
                            <span className="block text-sm text-warning">
                              {plural(noLogin, "אחד בלי גישה", "בלי גישה")}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className={`${stackedCell} tabular-nums`} data-label="התקשרויות השנה">
                        {s.engagements}
                      </td>
                      <td className={stackedCell} data-label="סטטוס">
                        <ActiveText active={s.is_active} />
                      </td>
                      <td className={stackedCell} data-label="">
                        <Link
                          href={`/staff/directory/suppliers/${s.supplier_id}`}
                          className={secondaryButtonClass}
                          aria-label={`${canAct ? "עריכה" : "פרטים"}: ${s.name}`}
                        >
                          {canAct ? "עריכה" : "פרטים"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      ) : (
        <section aria-label="גנים" className="rounded-[18px] border border-line bg-surface p-3 shadow-card sm:p-5">
          {gardens.length === 0 ? (
            <p className="p-3 text-center text-ink-muted">לא נמצאו גנים.</p>
          ) : (
            <table className={stackedTable}>
              <thead className={stackedHead}>
                <tr className="border-b border-line text-sm text-ink-muted">
                  <th className="px-3 py-2 font-medium">גן</th>
                  <th className="px-3 py-2 font-medium">סמל גן</th>
                  <th className="px-3 py-2 font-medium">גננות</th>
                  <th className="px-3 py-2 font-medium">מסלול אישור</th>
                  <th className="px-3 py-2 font-medium">סטטוס</th>
                  <th className="px-3 py-2 font-medium">
                    <span className="sr-only">פעולות</span>
                  </th>
                </tr>
              </thead>
              <tbody className={stackedBody}>
                {gardens.map((k) => {
                  const current = k.teachers.filter((t) => t.valid_from <= data.today);
                  return (
                    <tr key={k.kindergarten_id} className={stackedRow}>
                      <td className={`${stackedCell} font-medium text-ink`} data-label="גן">
                        <span>
                          {k.name}
                          {k.is_mine ? <span className="block text-sm text-ink-muted">הגן שלך</span> : null}
                        </span>
                      </td>
                      <td className={`${stackedCell} tabular-nums`} data-label="סמל גן">
                        {k.code}
                      </td>
                      <td className={stackedCell} data-label="גננות">
                        {current.length === 0 ? (
                          <span className="text-critical">אין גננת משובצת</span>
                        ) : (
                          current
                            .map((t) => (t.is_substitute ? `${t.full_name} (ממלאת מקום)` : t.full_name))
                            .join(", ")
                        )}
                      </td>
                      <td className={stackedCell} data-label="מסלול אישור">
                        {k.is_manual_track ? "טופס ידני" : "דיגיטלי"}
                      </td>
                      <td className={stackedCell} data-label="סטטוס">
                        <ActiveText active={k.is_active} />
                      </td>
                      <td className={stackedCell} data-label="">
                        <Link
                          href={`/staff/directory/gardens/${k.kindergarten_id}`}
                          className={secondaryButtonClass}
                          aria-label={`${canAct ? "עריכה" : "פרטים"}: ${k.name}`}
                        >
                          {canAct ? "עריכה" : "פרטים"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
