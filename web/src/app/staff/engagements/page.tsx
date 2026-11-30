import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { fieldClass } from "@/components/fields";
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
import { formatMoney, plural } from "@/lib/format";
import { getStaffEngagements } from "@/lib/staff/data";

export const metadata = { title: "התקשרויות ותעריפים - דיווח הגנים" };

function param(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" && v.length <= 60 ? v : undefined;
}

function idParam(v: string | string[] | undefined): number | null {
  const s = param(v);
  return s && /^\d{1,9}$/.test(s) ? Number(s) : null;
}

export default async function StaffEngagements({ searchParams }: PageProps<"/staff/engagements">) {
  await connection();
  const sp = await searchParams;
  const year = idParam(sp.year);
  const data = await getStaffEngagements(year);
  if (!data) notFound();

  const supplierId = idParam(sp.supplier);
  const gardenId = idParam(sp.garden);
  const q = (param(sp.q) ?? "").trim();
  const onlyPending = sp.pending === "1";
  const showInactive = sp.inactive === "1";

  const pending = data.engagements.filter((e) => e.is_active && e.needs_supervisor_approval);
  const list = data.engagements.filter(
    (e) =>
      (showInactive || e.is_active) &&
      (!onlyPending || e.needs_supervisor_approval) &&
      (supplierId === null || e.supplier.supplier_id === supplierId) &&
      (gardenId === null || e.kindergarten.kindergarten_id === gardenId) &&
      (!q ||
        [e.supplier.name, e.supplier.number, e.kindergarten.name, e.kindergarten.code, e.domain].some((v) =>
          v.toLowerCase().includes(q.toLowerCase()),
        )),
  );
  const yearName = data.years.find((y) => y.school_year_id === data.school_year_id)?.name ?? String(data.school_year_id);
  const canAct = data.staff.can_act;

  return (
    <>
      <PageHead
        title="התקשרויות ותעריפים"
        intro={`כל התקשרות היא שורה בטבלה המרכזת: ספק, גן, תחום, סוג, תעריף ותקרות. שנת הלימודים ${yearName}.`}
        action={
          <div className="flex flex-wrap gap-2">
            {canAct ? (
              <Link href={`/staff/engagements/new?year=${data.school_year_id}`} className={buttonClass}>
                הוספת התקשרות
              </Link>
            ) : null}
            <Link href="/staff/import" className={secondaryButtonClass}>
              ייבוא וייצוא מאקסל
            </Link>
          </div>
        }
      />

      {pending.length > 0 ? (
        <Callout kind="warning">
          <p>
            <strong>
              {plural(pending.length, "התקשרות אחת ממתינה", "התקשרויות ממתינות")} לתיעוד אישור מפקחת.
            </strong>{" "}
            הספק לא יכול לדווח עליהן עד שהאישור מתועד.{" "}
            {!onlyPending ? (
              <Link href={`/staff/engagements?year=${data.school_year_id}&pending=1`} className="underline">
                הצגת הממתינות בלבד
              </Link>
            ) : null}
          </p>
        </Callout>
      ) : null}

      <form method="get" className="mb-5 rounded-[18px] border border-line bg-surface p-4 shadow-card" aria-label="סינון ההתקשרויות">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="e-year" className="mb-1 block text-sm font-medium text-ink">
              שנת לימודים
            </label>
            <select id="e-year" name="year" defaultValue={String(data.school_year_id)} className={fieldClass}>
              {data.years.map((y) => (
                <option key={y.school_year_id} value={y.school_year_id}>
                  {y.name}
                  {y.is_current ? " (השנה)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="e-supplier" className="mb-1 block text-sm font-medium text-ink">
              ספק
            </label>
            <select id="e-supplier" name="supplier" defaultValue={supplierId ?? ""} className={fieldClass}>
              <option value="">כל הספקים</option>
              {data.suppliers.map((s) => (
                <option key={s.supplier_id} value={s.supplier_id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="e-garden" className="mb-1 block text-sm font-medium text-ink">
              גן
            </label>
            <select id="e-garden" name="garden" defaultValue={gardenId ?? ""} className={fieldClass}>
              <option value="">כל הגנים</option>
              {data.kindergartens.map((k) => (
                <option key={k.kindergarten_id} value={k.kindergarten_id}>
                  {k.name} ({k.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="e-q" className="mb-1 block text-sm font-medium text-ink">
              חיפוש חופשי
            </label>
            <input id="e-q" name="q" type="search" defaultValue={q} maxLength={60} className={fieldClass} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-ink">
            <input type="checkbox" name="pending" value="1" defaultChecked={onlyPending} className="size-5 accent-accent" />
            רק ממתינות לאישור מפקחת
          </label>
          <label className="flex items-center gap-2 text-ink">
            <input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} className="size-5 accent-accent" />
            כולל לא פעילות
          </label>
          <button type="submit" className={secondaryButtonClass}>
            סינון
          </button>
          <Link href="/staff/engagements" className="text-accent underline-offset-2 hover:underline">
            ניקוי
          </Link>
        </div>
      </form>

      <p className="mb-2 text-sm text-ink-muted" role="status">
        {plural(list.length, "התקשרות אחת", "התקשרויות")}
      </p>

      {list.length === 0 ? (
        <div className="rounded-[18px] border border-line bg-surface p-6 text-center text-ink-muted shadow-card">
          לא נמצאו התקשרויות.
        </div>
      ) : (
        <section aria-label="התקשרויות" className="rounded-[18px] border border-line bg-surface p-3 shadow-card sm:p-5">
          <table className={stackedTable}>
            <thead className={stackedHead}>
              <tr className="border-b border-line text-sm text-ink-muted">
                <th className="px-3 py-2 font-medium">ספק</th>
                <th className="px-3 py-2 font-medium">גן</th>
                <th className="px-3 py-2 font-medium">תחום וסוג</th>
                <th className="px-3 py-2 font-medium">תעריף</th>
                <th className="px-3 py-2 font-medium">ניצול</th>
                <th className="px-3 py-2 font-medium">מצב</th>
                <th className="px-3 py-2 font-medium">
                  <span className="sr-only">פעולות</span>
                </th>
              </tr>
            </thead>
            <tbody className={stackedBody}>
              {list.map((e) => (
                <tr key={e.engagement_id} className={stackedRow}>
                  <td className={`${stackedCell} font-medium text-ink`} data-label="ספק">
                    {e.supplier.name}
                  </td>
                  <td className={stackedCell} data-label="גן">
                    {e.kindergarten.name}
                  </td>
                  <td className={stackedCell} data-label="תחום וסוג">
                    <span>
                      {e.domain}
                      <span className="block text-sm text-ink-muted">{e.engagement_type}</span>
                    </span>
                  </td>
                  <td className={`${stackedCell} tabular-nums`} data-label="תעריף">
                    {formatMoney(e.tariff)}
                  </td>
                  <td className={`${stackedCell} tabular-nums`} data-label="ניצול">
                    <span>
                      {e.sessions_used} / {e.session_cap} מפגשים
                      <span className="block text-sm text-ink-muted">
                        {formatMoney(e.amount_used)} / {formatMoney(e.amount_cap)}
                      </span>
                    </span>
                  </td>
                  <td className={stackedCell} data-label="מצב">
                    {!e.is_active ? (
                      <strong className="text-critical">לא פעילה</strong>
                    ) : e.needs_supervisor_approval ? (
                      <span className="text-warning">ממתינה לאישור מפקחת</span>
                    ) : e.is_blocked ? (
                      <span className="text-critical">הגיעה לתקרה</span>
                    ) : (
                      <span>פעילה</span>
                    )}
                  </td>
                  <td className={stackedCell} data-label="">
                    <Link
                      href={`/staff/engagements/${e.engagement_id}`}
                      className={secondaryButtonClass}
                      aria-label={`${canAct ? "עריכה" : "פרטים"}: ${e.supplier.name}, ${e.kindergarten.name}, ${e.domain}`}
                    >
                      {canAct ? "עריכה" : "פרטים"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
