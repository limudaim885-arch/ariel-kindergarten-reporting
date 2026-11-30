import Link from "next/link";
import { connection } from "next/server";
import { fieldClass } from "@/components/fields";
import {
  Callout,
  PageHead,
  secondaryButtonClass,
  stackedBody,
  stackedCell,
  stackedHead,
  stackedRow,
  stackedTable,
} from "@/components/ui";
import { formatDate, formatDateTime, plural } from "@/lib/format";
import { ACTION_LABELS, ACTOR_TYPE_LABELS, fieldLabel } from "@/lib/staff/audit-labels";
import { getStaffAudit } from "@/lib/staff/data";
import type { AuditAction, AuditActorType } from "@/lib/staff/types";

export const metadata = { title: "יומן פעולות - דיווח הגנים" };

const MAX_DAYS = 92;
const SHOWN = 300;

function isDay(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const ACTION_PILL: Record<AuditAction, string> = {
  create: "bg-success-soft text-success",
  update: "bg-info-soft text-info",
  delete: "bg-critical-soft text-critical",
  report: "bg-surface-2 text-ink",
  other: "bg-warning-soft text-warning",
};

export default async function StaffAudit({ searchParams }: PageProps<"/staff/audit">) {
  await connection();
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());

  // Filters come from the URL (a plain GET form). Default: the last 7 days.
  let to = isDay(sp.to) ? sp.to : today;
  let from = isDay(sp.from) ? sp.from : shiftDay(to, -6);
  if (from > to) [from, to] = [to, from];
  const tooLong = daysBetween(from, to) > MAX_DAYS;
  if (tooLong) from = shiftDay(to, -MAX_DAYS);
  const action = typeof sp.action === "string" && sp.action in ACTION_LABELS ? (sp.action as AuditAction) : null;
  const actor = typeof sp.actor === "string" && sp.actor in ACTOR_TYPE_LABELS ? (sp.actor as AuditActorType) : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";

  const data = await getStaffAudit(from, to);
  const events = (data?.events ?? []).filter(
    (e) =>
      (!action || e.action === action) &&
      (!actor || e.actor_type === actor) &&
      (!q || [e.actor, e.entity, e.entity_label].some((v) => v.toLowerCase().includes(q.toLowerCase()))),
  );
  const shown = events.slice(0, SHOWN);

  return (
    <>
      <PageHead
        title="יומן פעולות"
        intro="מי הוסיף, שינה או אישר מה, ומתי. טלפונים מוצגים מוסתרים. מעבר לטווח של 3 חודשים בכל פעם."
      />

      {tooLong ? (
        <Callout kind="info" role="status">
          <p>אפשר להציג עד {MAX_DAYS} ימים בכל פעם, ולכן הטווח קוצר.</p>
        </Callout>
      ) : null}

      <form method="get" className="mb-5 rounded-[18px] border border-line bg-surface p-4 shadow-card" aria-label="סינון היומן">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="a-from" className="mb-1 block text-sm font-medium text-ink">
              מתאריך
            </label>
            <input id="a-from" name="from" type="date" defaultValue={from} max={today} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="a-to" className="mb-1 block text-sm font-medium text-ink">
              עד תאריך
            </label>
            <input id="a-to" name="to" type="date" defaultValue={to} max={today} className={fieldClass} />
          </div>
          <div>
            <label htmlFor="a-action" className="mb-1 block text-sm font-medium text-ink">
              סוג פעולה
            </label>
            <select id="a-action" name="action" defaultValue={action ?? ""} className={fieldClass}>
              <option value="">הכול</option>
              {(Object.keys(ACTION_LABELS) as AuditAction[]).map((k) => (
                <option key={k} value={k}>
                  {ACTION_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="a-actor" className="mb-1 block text-sm font-medium text-ink">
              מי ביצע
            </label>
            <select id="a-actor" name="actor" defaultValue={actor ?? ""} className={fieldClass}>
              <option value="">כולם</option>
              {(Object.keys(ACTOR_TYPE_LABELS) as AuditActorType[]).map((k) => (
                <option key={k} value={k}>
                  {ACTOR_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="a-q" className="mb-1 block text-sm font-medium text-ink">
              חיפוש
            </label>
            <input
              id="a-q"
              name="q"
              type="search"
              defaultValue={q}
              maxLength={60}
              placeholder="שם, ספק, גן"
              className={fieldClass}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button type="submit" className={secondaryButtonClass}>
            הצגה
          </button>
          <Link href="/staff/audit" className="text-accent underline-offset-2 hover:underline">
            ניקוי
          </Link>
        </div>
      </form>

      <p className="mb-2 text-sm text-ink-muted" role="status">
        {formatDate(from)} עד {formatDate(to)}: {plural(events.length, "פעולה אחת", "פעולות")}
        {events.length > SHOWN ? `. מוצגות ${SHOWN} האחרונות. אפשר לצמצם את הטווח או לסנן.` : ""}
        {data && data.total >= 1000 ? " ייתכן שיש עוד פעולות בטווח הזה. כדאי לצמצם אותו." : ""}
      </p>

      {shown.length === 0 ? (
        <div className="rounded-[18px] border border-line bg-surface p-6 text-center text-ink-muted shadow-card">
          אין פעולות בטווח הזה.
        </div>
      ) : (
        <section aria-label="פעולות" className="rounded-[18px] border border-line bg-surface p-3 shadow-card sm:p-5">
          <table className={stackedTable}>
            <thead className={stackedHead}>
              <tr className="border-b border-line text-sm text-ink-muted">
                <th className="px-3 py-2 font-medium">מתי</th>
                <th className="px-3 py-2 font-medium">מי</th>
                <th className="px-3 py-2 font-medium">פעולה</th>
                <th className="px-3 py-2 font-medium">על מה</th>
                <th className="px-3 py-2 font-medium">פרטים</th>
              </tr>
            </thead>
            <tbody className={stackedBody}>
              {shown.map((e, i) => (
                <tr key={`${e.at}-${i}`} className={stackedRow}>
                  <td className={`${stackedCell} whitespace-nowrap tabular-nums`} data-label="מתי">
                    {formatDateTime(e.at)}
                  </td>
                  <td className={stackedCell} data-label="מי">
                    {e.actor}
                  </td>
                  <td className={stackedCell} data-label="פעולה">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-medium ${ACTION_PILL[e.action]}`}>
                      {e.action === "report" || e.action === "other" ? e.entity : `${e.entity} ${ACTION_LABELS[e.action]}`}
                    </span>
                  </td>
                  <td className={stackedCell} data-label="על מה">
                    {e.report_id ? (
                      <Link href={`/staff/reports/${e.report_id}`} className="text-accent underline-offset-2 hover:underline">
                        {e.entity_label}
                      </Link>
                    ) : (
                      e.entity_label
                    )}
                  </td>
                  <td className={stackedCell} data-label="פרטים">
                    {e.changes.length === 0 && !e.comment ? (
                      <span className="text-ink-muted">אין</span>
                    ) : (
                      <ul className="space-y-0.5 text-sm">
                        {e.changes.map((c) => (
                          <li key={c.field}>
                            <span className="text-ink-muted">{fieldLabel(c.field)}:</span> {c.from} ← {c.to}
                          </li>
                        ))}
                        {e.comment ? <li className="text-ink-muted">{e.comment}</li> : null}
                      </ul>
                    )}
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
