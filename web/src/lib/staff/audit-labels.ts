// Hebrew names for the database columns that appear in the audit log.
// A column that is not here is shown by its database name.
const FIELD_LABELS: Record<string, string> = {
  name: "שם",
  full_name: "שם",
  supplier_number: "מספר ספק",
  vat_number: "מספר עוסק",
  email: "מייל",
  is_active: "פעיל",
  mobile_phone: "נייד",
  is_primary: "איש קשר ראשי",
  can_login: "רשאי לדווח",
  auth_user_id: "חשבון כניסה",
  kindergarten_code: "סמל גן",
  address: "כתובת",
  supervisor_id: "מפקחת",
  referent_staff_user_id: "רפרנטית",
  is_manual_track: "מסלול טופס ידני",
  is_substitute: "ממלאת מקום",
  valid_from: "תחילת השיבוץ",
  valid_to: "סיום השיבוץ",
  teacher_id: "גננת",
  kindergarten_id: "גן",
  supplier_id: "ספק",
  school_year_id: "שנת לימודים",
  domain_id: "תחום",
  engagement_type_id: "סוג התקשרות",
  tariff_per_session: "תעריף למפגש",
  max_sessions: "תקרת מפגשים",
  annual_budget: "תקרה כספית",
  supervisor_approval_id: "אישור מפקחת",
  source_note: "הערה",
  source_row_number: "שורה בקובץ הייבוא",
  procy_supplier_id: "מזהה בפרוסי",
  order_seq: "מספר הזמנה",
  amount: "סכום",
  order_date: "תאריך הזמנה",
  procy_order_number: "מספר הזמנה בפרוסי",
  notes: "הערות",
  setting_value: "ערך",
  description_he: "תיאור",
  status: "סטטוס",
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export const ACTION_LABELS = {
  create: "נוסף",
  update: "שונה",
  delete: "נמחק",
  report: "דיווח",
  other: "פעולה",
} as const;

export const ACTOR_TYPE_LABELS = {
  STAFF: "צוות",
  TEACHER: "גננות",
  SUPPLIER_CONTACT: "ספקים",
  SYSTEM: "המערכת",
  DATABASE: "שינוי ישיר במסד",
} as const;
