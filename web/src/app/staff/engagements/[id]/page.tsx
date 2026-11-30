import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { CheckField, SelectField, TextField } from "@/components/fields";
import { CapBar, Callout, PageHead, Panel } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { getStaffEngagements } from "@/lib/staff/data";
import type { EngagementRow, StaffEngagementsData } from "@/lib/staff/types";
import { recordSupervisorApproval, saveEngagement } from "../actions";

export const metadata = { title: "התקשרות - דיווח הגנים" };

const SAVED: Record<string, { kind: "success" | "warning"; text: string }> = {
  new: { kind: "success", text: "ההתקשרות נוספה. הספק יכול לדווח עליה מהכניסה הבאה שלו." },
  "1": { kind: "success", text: "ההתקשרות נשמרה. דיווחים שכבר נשלחו שומרים את התעריף שהיה בהם." },
  below: {
    kind: "warning",
    text: "ההתקשרות נשמרה, אבל התקרה החדשה נמוכה ממה שכבר דווח. הספק לא יוכל לדווח עליה עד שמגדילים את התקרה או מאשרים חריגה.",
  },
  approval: { kind: "success", text: "אישור המפקחת תועד. הספק יכול לדווח על ההתקשרות." },
};

function idParam(v: string | string[] | undefined): number | null {
  return typeof v === "string" && /^\d{1,9}$/.test(v) ? Number(v) : null;
}

/** The engagement and its year's lists. Looks in the current year first, then in the other years. */
async function findEngagement(id: number): Promise<{ data: StaffEngagementsData; e: EngagementRow } | null> {
  const current = await getStaffEngagements(null);
  if (!current) return null;
  const hit = current.engagements.find((e) => e.engagement_id === id);
  if (hit) return { data: current, e: hit };
  for (const y of current.years) {
    if (y.school_year_id === current.school_year_id) continue;
    const other = await getStaffEngagements(y.school_year_id);
    const found = other?.engagements.find((e) => e.engagement_id === id);
    if (other && found) return { data: other, e: found };
  }
  return null;
}

export default async function EngagementPage({ params, searchParams }: PageProps<"/staff/engagements/[id]">) {
  await connection();
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  if (!isNew && !/^\d{1,9}$/.test(id)) notFound();

  let data: StaffEngagementsData | null;
  let e: EngagementRow | undefined;
  if (isNew) {
    data = await getStaffEngagements(idParam(sp.year));
  } else {
    const found = await findEngagement(Number(id));
    data = found?.data ?? null;
    e = found?.e;
  }
  if (!data || (!isNew && !e)) notFound();
  const canAct = data.staff.can_act;
  if (isNew && !canAct) notFound();

  const yearName = data.years.find((y) => y.school_year_id === data.school_year_id)?.name ?? "";
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
  const defaultSupervisor =
    e?.kindergarten.supervisor_id ??
    (data.supervisors.length === 1 ? data.supervisors[0].supervisor_id : null);
  const title = e ? `${e.supplier.name} · ${e.kindergarten.name}` : "התקשרות חדשה";

  return (
    <>
      <p className="mb-3">
        <Link href={`/staff/engagements?year=${data.school_year_id}`} className="text-accent underline-offset-2 hover:underline">
          חזרה להתקשרויות
        </Link>
      </p>
      <PageHead
        title={title}
        intro={
          e
            ? `${e.domain} · ${e.engagement_type} · שנת הלימודים ${yearName}`
            : `שנת הלימודים ${yearName}. לספק יכולות להיות כמה התקשרויות באותו גן, בתחומים או בסוגים שונים.`
        }
      />

      {saved ? (
        <Callout kind={saved.kind} role="status">
          <p>
            <strong>{saved.text}</strong>
          </p>
        </Callout>
      ) : null}

      {e && e.is_active && e.needs_supervisor_approval ? (
        <Callout kind="warning">
          <p>
            <strong>ההתקשרות ממתינה לאישור מפקחת.</strong> סוג ההתקשרות &quot;{e.engagement_type}&quot; דורש אישור
            מתועד, ועד אז הספק לא יכול לדווח עליה.
          </p>
        </Callout>
      ) : null}

      {e ? (
        <Panel title="ניצול">
          <CapBar label="מפגשים" used={e.sessions_used} cap={e.session_cap} text={`${e.sessions_used} מתוך ${e.session_cap}`} />
          <CapBar
            label="סכום"
            used={e.amount_used}
            cap={e.amount_cap}
            text={`${formatMoney(e.amount_used)} מתוך ${formatMoney(e.amount_cap)}`}
          />
          <p className="text-sm text-ink-muted">
            {e.reports} דיווחים. התקרה כוללת חריגות שאושרו במסך התקרות.
            {e.supervisor_approval
              ? ` אישור מפקחת: ${e.supervisor_approval.supervisor_name}, ${formatDate(e.supervisor_approval.approved_on)}${
                  e.supervisor_approval.notes ? ` (${e.supervisor_approval.notes})` : ""
                }.`
              : ""}
          </p>
        </Panel>
      ) : null}

      <Panel title="פרטי ההתקשרות">
        {canAct ? (
          <ActionForm action={saveEngagement} submitLabel={e ? "שמירת השינויים" : "הוספת ההתקשרות"} label="פרטי ההתקשרות">
            {e ? (
              <input type="hidden" name="engagement_id" value={e.engagement_id} />
            ) : (
              <input type="hidden" name="school_year_id" value={data.school_year_id} />
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {e ? null : (
                <>
                  <SelectField
                    id="g-supplier"
                    name="supplier_id"
                    label="ספק"
                    required
                    defaultValue={idParam(sp.supplier)}
                    emptyLabel="בחירת ספק"
                    options={data.suppliers.map((s) => ({ value: s.supplier_id, label: `${s.name} (${s.number})` }))}
                  />
                  <SelectField
                    id="g-garden"
                    name="kindergarten_id"
                    label="גן"
                    required
                    defaultValue={idParam(sp.garden)}
                    emptyLabel="בחירת גן"
                    options={data.kindergartens.map((k) => ({ value: k.kindergarten_id, label: `${k.name} (${k.code})` }))}
                  />
                </>
              )}
              <SelectField
                id="g-domain"
                name="domain_id"
                label="תחום פעילות"
                required
                defaultValue={e?.domain_id}
                emptyLabel={e ? undefined : "בחירת תחום"}
                options={data.domains.map((d) => ({ value: d.domain_id, label: d.name }))}
              />
              <SelectField
                id="g-type"
                name="engagement_type_id"
                label="סוג התקשרות"
                required
                defaultValue={e?.engagement_type_id ?? data.types[0]?.engagement_type_id}
                options={data.types.map((t) => ({
                  value: t.engagement_type_id,
                  label: t.requires_supervisor_approval ? `${t.name} (דורש אישור מפקחת)` : t.name,
                }))}
              />
              <TextField
                id="g-tariff"
                name="tariff"
                label="תעריף למפגש (₪)"
                type="number"
                inputMode="decimal"
                min={1}
                max={5000}
                step="0.01"
                required
                defaultValue={e?.tariff}
                hint="מפגש כפול מחויב פי שניים. דיווחים שכבר נשלחו שומרים את התעריף שהיה בהם."
              />
              <TextField
                id="g-max"
                name="max_sessions"
                label="תקרת מפגשים"
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                step={1}
                required
                defaultValue={e?.max_sessions}
                hint="מפגש כפול נספר כמפגש אחד בתקרה."
              />
              <TextField
                id="g-budget"
                name="annual_budget"
                label="תקרה כספית (₪)"
                type="number"
                inputMode="decimal"
                min={1}
                max={1000000}
                step="0.01"
                defaultValue={e?.annual_budget}
                hint="ריק = תקרת המפגשים כפול התעריף."
              />
              <TextField
                id="g-note"
                name="source_note"
                label="הערה"
                defaultValue={e?.source_note}
                maxLength={300}
                hint="למשל הטקסט המקורי מהטבלה המרכזת. לא חובה."
              />
            </div>
            {e ? (
              <CheckField
                id="g-active"
                name="is_active"
                label="התקשרות פעילה"
                defaultChecked={e.is_active}
                hint="על התקשרות לא פעילה אי אפשר לדווח. הדיווחים שכבר נשלחו נשמרים."
              />
            ) : null}
          </ActionForm>
        ) : e ? (
          <dl className="grid gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-ink-muted">תעריף למפגש</dt>
              <dd className="tabular-nums">{formatMoney(e.tariff)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">תקרת מפגשים</dt>
              <dd className="tabular-nums">{e.max_sessions}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">תקרה כספית</dt>
              <dd className="tabular-nums">{formatMoney(e.annual_budget)}</dd>
            </div>
          </dl>
        ) : null}
      </Panel>

      {e && canAct && e.requires_supervisor_approval ? (
        <Panel title={e.supervisor_approval ? "עדכון אישור המפקחת" : "תיעוד אישור מפקחת"}>
          <ActionForm action={recordSupervisorApproval} submitLabel="שמירת האישור" label="תיעוד אישור מפקחת">
            <input type="hidden" name="engagement_id" value={e.engagement_id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                id="a-supervisor"
                name="supervisor_id"
                label="המפקחת שאישרה"
                required
                defaultValue={defaultSupervisor}
                emptyLabel="בחירת מפקחת"
                options={data.supervisors.map((s) => ({ value: s.supervisor_id, label: s.full_name }))}
              />
              <TextField id="a-date" name="approved_on" label="תאריך האישור" type="date" required max={today} defaultValue={today} />
            </div>
            <TextField
              id="a-notes"
              name="notes"
              label="איך התקבל האישור"
              maxLength={450}
              hint="למשל: מייל מהמפקחת מ-3.11, שמור בתיק הספק."
            />
          </ActionForm>
        </Panel>
      ) : null}
    </>
  );
}
