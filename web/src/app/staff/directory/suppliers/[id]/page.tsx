import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { CheckField, TextField } from "@/components/fields";
import { Callout, PageHead, Panel, secondaryButtonClass } from "@/components/ui";
import { getStaffDirectory } from "@/lib/staff/data";
import type { DirectoryContact } from "@/lib/staff/types";
import { saveContact, saveSupplier } from "../../actions";

export const metadata = { title: "ספק - דיווח הגנים" };

const SAVED: Record<string, string> = {
  new: "הספק נוסף. עכשיו מוסיפים איש קשר עם נייד, כדי שהספק יוכל להיכנס ולדווח.",
  "1": "פרטי הספק נשמרו.",
  contact: "איש הקשר נשמר.",
};

function ContactFields({ c, supplierId, first = false }: { c?: DirectoryContact; supplierId: number; first?: boolean }) {
  const p = c ? `c${c.contact_id}` : "cnew";
  return (
    <>
      <input type="hidden" name="supplier_id" value={supplierId} />
      {c ? <input type="hidden" name="contact_id" value={c.contact_id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id={`${p}-name`} name="full_name" label="שם מלא" defaultValue={c?.full_name} required maxLength={100} />
        <TextField
          id={`${p}-phone`}
          name="phone"
          label={c ? "נייד חדש" : "נייד"}
          type="tel"
          inputMode="tel"
          dir="ltr"
          required={!c}
          maxLength={20}
          placeholder={c ? c.phone : "050-0000000"}
          hint={
            c
              ? "משאירים ריק כדי לא לשנות. נייד חדש מבטל את הגישה מהנייד הקודם, ואז צריך לפתוח גישה מחדש."
              : "הקוד החד-פעמי לכניסה נשלח לנייד הזה."
          }
        />
        <TextField id={`${p}-email`} name="email" label="מייל" type="email" dir="ltr" defaultValue={c?.email} maxLength={254} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <CheckField id={`${p}-primary`} name="is_primary" label="איש קשר ראשי" defaultChecked={c ? c.is_primary : first} />
        <CheckField id={`${p}-login`} name="can_login" label="רשאי לדווח" defaultChecked={c ? c.can_login : true} />
        {c ? <CheckField id={`${p}-active`} name="is_active" label="פעיל" defaultChecked={c.is_active} /> : null}
      </div>
    </>
  );
}

export default async function SupplierPage({ params, searchParams }: PageProps<"/staff/directory/suppliers/[id]">) {
  await connection();
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  if (!isNew && !/^\d{1,9}$/.test(id)) notFound();

  const data = await getStaffDirectory();
  const supplier = isNew ? undefined : data.suppliers.find((s) => s.supplier_id === Number(id));
  if (!isNew && !supplier) notFound();
  const canAct = data.staff.can_act;
  if (isNew && !canAct) notFound();
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  return (
    <>
      <p className="mb-3">
        <Link href="/staff/directory" className="text-accent underline-offset-2 hover:underline">
          חזרה לספקים וגנים
        </Link>
      </p>
      <PageHead
        title={supplier ? supplier.name : "ספק חדש"}
        intro={supplier ? `מספר ספק ${supplier.number}` : "מספר הספק משמש לכניסה, ולכן הוא חייב להיות ייחודי."}
        action={
          supplier ? (
            <Link href={`/staff/engagements?supplier=${supplier.supplier_id}`} className={secondaryButtonClass}>
              ההתקשרויות של הספק ({supplier.engagements})
            </Link>
          ) : null
        }
      />

      {saved ? (
        <Callout kind="success" role="status">
          <p>
            <strong>{saved}</strong>
          </p>
        </Callout>
      ) : null}

      <Panel title="פרטי הספק">
        {canAct ? (
          <ActionForm action={saveSupplier} submitLabel={supplier ? "שמירת השינויים" : "הוספת הספק"} label="פרטי הספק">
            {supplier ? <input type="hidden" name="supplier_id" value={supplier.supplier_id} /> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField id="s-name" name="name" label="שם הספק" defaultValue={supplier?.name} required maxLength={150} />
              <TextField
                id="s-number"
                name="supplier_number"
                label="מספר ספק"
                defaultValue={supplier?.number}
                required
                inputMode="numeric"
                dir="ltr"
                maxLength={20}
                hint="5 עד 10 ספרות, כמו בטבלה המרכזת. הספק מקליד אותו בכניסה."
              />
              <TextField
                id="s-vat"
                name="vat_number"
                label="מספר עוסק"
                defaultValue={supplier?.vat_number}
                inputMode="numeric"
                dir="ltr"
                maxLength={20}
                hint="9 ספרות. לא חובה."
              />
              <TextField id="s-email" name="email" label="מייל" type="email" dir="ltr" defaultValue={supplier?.email} maxLength={254} />
            </div>
            {supplier ? (
              <CheckField
                id="s-active"
                name="is_active"
                label="ספק פעיל"
                defaultChecked={supplier.is_active}
                hint="ספק לא פעיל לא יכול להיכנס ולדווח. הדיווחים וההתקשרויות שלו נשמרים."
              />
            ) : null}
          </ActionForm>
        ) : supplier ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-ink-muted">מספר עוסק</dt>
              <dd>{supplier.vat_number ?? "לא הוזן"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">מייל</dt>
              <dd dir="ltr" className="text-right">{supplier.email ?? "לא הוזן"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">סטטוס</dt>
              <dd>{supplier.is_active ? "פעיל" : "לא פעיל"}</dd>
            </div>
          </dl>
        ) : null}
      </Panel>

      {supplier ? (
        <Panel title={`אנשי קשר (${supplier.contacts.length})`}>
          <p className="mb-3 text-sm text-ink-muted">
            כל איש קשר שרשאי לדווח נכנס עם מספר הספק והנייד שלו. הטלפונים מוצגים מוסתרים.
          </p>
          {supplier.contacts.length === 0 ? (
            <p className="mb-3 text-critical">אין עדיין אנשי קשר, ולכן אף אחד לא יכול לדווח בשם הספק.</p>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {supplier.contacts.map((c) => (
                <li key={c.contact_id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="font-medium text-ink">{c.full_name}</span>{" "}
                      <span dir="ltr" className="tabular-nums text-ink-muted">
                        {c.phone}
                      </span>
                      <span className="block text-sm text-ink-muted">
                        {[
                          c.is_primary ? "ראשי" : null,
                          c.can_login ? null : "לא רשאי לדווח",
                          c.is_active ? null : "לא פעיל",
                          c.is_active && c.can_login ? (c.has_login ? "יש גישה" : "עוד אין גישה") : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </div>
                  {canAct ? (
                    <details className="mt-2">
                      <summary className={`${secondaryButtonClass} cursor-pointer list-none`} aria-label={`עריכת איש קשר: ${c.full_name}`}>
                        עריכה
                      </summary>
                      <div className="mt-3 rounded-[14px] border border-line p-3">
                        <ActionForm action={saveContact} submitLabel="שמירת איש הקשר" label={`עריכת איש קשר: ${c.full_name}`}>
                          <ContactFields c={c} supplierId={supplier.supplier_id} />
                        </ActionForm>
                      </div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canAct ? (
            <details open={supplier.contacts.length === 0}>
              <summary className={`${secondaryButtonClass} cursor-pointer list-none`}>הוספת איש קשר</summary>
              <div className="mt-3 rounded-[14px] border border-line p-3">
                <ActionForm action={saveContact} submitLabel="הוספת איש הקשר" label="הוספת איש קשר">
                  <ContactFields
                    supplierId={supplier.supplier_id}
                    first={!supplier.contacts.some((c) => c.is_active)}
                  />
                </ActionForm>
              </div>
            </details>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
