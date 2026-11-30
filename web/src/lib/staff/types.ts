// Shapes of the staff functions in migration 16 (access.staff_*).
import type { ReportLine, ReportStatus } from "@/lib/report-types";

export type StaffMember = {
  staff_user_id: number;
  full_name: string;
  role_code: "ADMIN" | "REFERENT" | "VIEWER";
  /** ADMIN and REFERENT approve, lock and add cap exceptions. VIEWER only reads. */
  can_act: boolean;
};

type Kindergarten = { kindergarten_id: number; code: string; name: string; is_mine: boolean };
type Supplier = { supplier_id: number; number: string; name: string };

export type StaffReportRow = {
  report_id: number;
  year: number;
  month: number;
  status: ReportStatus;
  status_name: string;
  is_manual: boolean;
  submitted_at: string | null;
  updated_at: string;
  kindergarten: Kindergarten & { is_manual_track: boolean };
  supplier: Supplier;
  domain: string;
  sessions: number;
  amount: number;
  teacher_decision: { decision: "APPROVED" | "REJECTED"; decided_at: string; teacher_name: string } | null;
};

export type StaffReportsData = { staff: StaffMember; today: string; reports: StaffReportRow[] };

export type StaffReportDetail = {
  report_id: number;
  year: number;
  month: number;
  status: ReportStatus;
  status_name: string;
  is_manual: boolean;
  submitted_at: string | null;
  final_approved_at: string | null;
  final_approved_by: string | null;
  locked_at: string | null;
  kindergarten: Kindergarten & { is_manual_track: boolean };
  supplier: Supplier;
  submitted_by: string | null;
  domain: string;
  engagement_type: string;
  engagement_id: number;
  tariff: number;
  usage: {
    session_cap: number;
    sessions_used: number;
    amount_cap: number;
    amount_used: number;
    is_warning: boolean;
    is_blocked: boolean;
  };
  sessions: number;
  amount: number;
  lines: ReportLine[];
  approvals: {
    decision: "APPROVED" | "REJECTED";
    decided_at: string;
    teacher_name: string;
    reason: string | null;
    comment: string | null;
    /** The report lines still hash to what the teacher saw when she decided. */
    content_matches: boolean;
  }[];
  history: {
    at: string;
    from: string | null;
    to: string;
    actor_type: "SUPPLIER_CONTACT" | "TEACHER" | "STAFF" | "SYSTEM";
    actor_name: string | null;
    reason: string | null;
    comment: string | null;
  }[];
};

export type StaffReportData = {
  staff: StaffMember;
  reasons: { id: number; name: string }[];
  report: StaffReportDetail;
};

export type CapEngagement = {
  engagement_id: number;
  supplier: Supplier;
  kindergarten: Kindergarten;
  domain: string;
  engagement_type: string;
  tariff: number;
  session_cap: number;
  sessions_used: number;
  amount_cap: number;
  amount_used: number;
  is_warning: boolean;
  is_blocked: boolean;
  overrides: {
    extra_sessions: number | null;
    extra_amount: number | null;
    reason: string;
    approved_at: string;
    approved_by: string | null;
  }[];
};

export type StaffCapsData = { staff: StaffMember; engagements: CapEngagement[] };

/** Where a report is and who holds it. Each status belongs to exactly one stage. */
export const STAGES = [
  {
    key: "teacher",
    label: "ממתינים לחתימת גננת",
    holder: "אצל הגננת",
    statuses: ["SENT_TO_TEACHER"] as ReportStatus[],
  },
  {
    key: "queue",
    label: "ממתינים לאישור סופי",
    holder: "אצל הצוות, בתור האישורים",
    statuses: ["TEACHER_APPROVED"] as ReportStatus[],
  },
  {
    key: "returned",
    label: "הוחזרו לספק לתיקון",
    holder: "אצל הספק",
    statuses: ["TEACHER_REJECTED", "RETURNED"] as ReportStatus[],
  },
  {
    key: "final",
    label: "אושרו ונעלו",
    holder: "סגור, מוכן לתשלום",
    statuses: ["STAFF_APPROVED", "LOCKED"] as ReportStatus[],
  },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];

export type DecideInput = {
  reportId: number;
  decision: "APPROVE" | "RETURN";
  reasonId: number | null;
  comment: string;
  /** The "בדקתי ואני מאשרת" checkbox; must be true to approve and lock. */
  confirmed: boolean;
};

export type CapOverrideInput = {
  engagementId: number;
  extraSessions: number;
  extraAmount: number;
  reason: string;
};

export type MonthlyReport = {
  report_id: number;
  status: ReportStatus;
  status_name: string;
  /** Approved by staff or locked: counted for payment. */
  is_final: boolean;
  supplier: Supplier;
  kindergarten: Kindergarten;
  domain: string;
  tariff: number;
  days: number;
  doubles: number;
  sessions: number;
  amount: number;
  locked_at: string | null;
  final_approved_by: string | null;
};

export type StaffMonthlyData = {
  staff: StaffMember;
  year: number;
  month: number;
  months: { year: number; month: number; reports: number }[];
  reports: MonthlyReport[];
};

export type MetricsMonth = {
  year: number;
  month: number;
  reports: number;
  final: number;
  avg_days_to_final: number | null;
  max_days_to_final: number | null;
  teacher_approved: number;
  avg_days_to_teacher: number | null;
  teacher_within_5_days: number;
  approved: number;
  digital: number;
  bounced: number;
};

export type StaffMetricsData = {
  staff: StaffMember;
  today: string;
  months: MetricsMonth[];
  suppliers: { supplier_id: number; number: string; name: string; reports: number; bounced: number }[];
};

// ---------------------------------------------------------------------
// Master data (migration 18): suppliers, kindergartens, engagements.
// Phones arrive masked (050-***1234). The full number never reaches the browser.
// ---------------------------------------------------------------------

export type DirectoryContact = {
  contact_id: number;
  full_name: string;
  phone: string;
  email: string | null;
  is_primary: boolean;
  can_login: boolean;
  is_active: boolean;
  has_login: boolean;
};

export type DirectorySupplier = {
  supplier_id: number;
  number: string;
  name: string;
  vat_number: string | null;
  email: string | null;
  is_active: boolean;
  /** Active engagements in the current school year. */
  engagements: number;
  contacts: DirectoryContact[];
};

export type DirectoryTeacher = {
  assignment_id: number;
  teacher_id: number;
  full_name: string;
  phone: string;
  email: string | null;
  is_substitute: boolean;
  valid_from: string;
  valid_to: string | null;
  is_active: boolean;
  has_login: boolean;
};

export type DirectoryKindergarten = {
  kindergarten_id: number;
  code: string;
  name: string;
  address: string | null;
  supervisor_id: number | null;
  supervisor_name: string | null;
  referent_staff_user_id: number | null;
  referent_name: string | null;
  is_mine: boolean;
  is_manual_track: boolean;
  is_active: boolean;
  engagements: number;
  teachers: DirectoryTeacher[];
};

export type StaffDirectoryData = {
  staff: StaffMember;
  today: string;
  current_year: number | null;
  suppliers: DirectorySupplier[];
  kindergartens: DirectoryKindergarten[];
  supervisors: { supervisor_id: number; full_name: string }[];
  staff_users: { staff_user_id: number; full_name: string }[];
  /** Active people without a sign-in account yet (access.vw_pending_provisioning). */
  pending_logins: number;
};

export type EngagementRow = {
  engagement_id: number;
  school_year_id: number;
  supplier: { supplier_id: number; number: string; name: string; is_active: boolean };
  kindergarten: Kindergarten & { is_active: boolean; supervisor_id: number | null; is_manual_track: boolean };
  domain_id: number;
  domain: string;
  engagement_type_id: number;
  engagement_type: string;
  requires_supervisor_approval: boolean;
  supervisor_approval: { supervisor_name: string; approved_on: string; notes: string | null } | null;
  needs_supervisor_approval: boolean;
  tariff: number;
  max_sessions: number;
  annual_budget: number;
  source_note: string | null;
  is_active: boolean;
  session_cap: number;
  amount_cap: number;
  sessions_used: number;
  amount_used: number;
  is_blocked: boolean;
  reports: number;
};

export type StaffEngagementsData = {
  staff: StaffMember;
  school_year_id: number;
  years: { school_year_id: number; name: string; is_current: boolean }[];
  domains: { domain_id: number; name: string }[];
  types: { engagement_type_id: number; code: string; name: string; requires_supervisor_approval: boolean }[];
  supervisors: { supervisor_id: number; full_name: string }[];
  suppliers: Supplier[];
  kindergartens: { kindergarten_id: number; code: string; name: string; supervisor_id: number | null }[];
  engagements: EngagementRow[];
};

/** What a master-data form action returns when it does not redirect. */
export type FormResult = { message: string } | undefined;

// ---------------------------------------------------------------------
// Audit log and settings (migration 20).
// ---------------------------------------------------------------------

export type AuditActorType = "STAFF" | "TEACHER" | "SUPPLIER_CONTACT" | "SYSTEM" | "DATABASE";
export type AuditAction = "create" | "update" | "delete" | "report" | "other";

export type AuditEvent = {
  at: string;
  actor_type: AuditActorType;
  actor: string;
  action: AuditAction;
  entity: string;
  entity_label: string;
  /** Field names as in the database; values already masked and readable. */
  changes: { field: string; from: string; to: string }[];
  report_id?: number;
  comment?: string;
};

export type StaffAuditData = { staff: StaffMember; from: string; to: string; total: number; events: AuditEvent[] };

export type SystemSetting = {
  key: string;
  value: string | null;
  type: "INT" | "DECIMAL" | "TEXT" | "BOOL";
  /** How the value is edited: a whole number in [min, max], or a phone number. */
  kind: "number" | "phone";
  description: string;
  editable: boolean;
  min: number | null;
  max: number | null;
  nullable: boolean;
  used: string;
  updated_at: string;
  updated_by: string | null;
};

export type PhoneLockout = {
  user_type: "TEACHER" | "SUPPLIER_CONTACT" | null;
  user_id: number | null;
  full_name: string | null;
  phone: string;
  is_locked: boolean;
  /** Locked until staff release it (no end time). */
  until_released: boolean;
  locked_until: string | null;
  lock_count: number;
  last_failed_at: string | null;
};

export type StaffSettingsData = {
  staff: StaffMember;
  /** Only ADMIN changes system settings. */
  can_edit: boolean;
  settings: SystemSetting[];
  lockouts: PhoneLockout[];
};
