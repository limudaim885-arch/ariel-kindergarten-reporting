/* =====================================================================
   20_audit_and_settings.sql  |  PostgreSQL (Supabase)
   יומן פעולות והגדרות מערכת במסך הרפרנטית
   ---------------------------------------------------------------------
   1. רישום יצירה: עד עכשיו טבלאות ההיסטוריה (02) שמרו רק עדכון ומחיקה.
      טריגר חדש רושם ב-audit.action_log כל שורה חדשה בטבלאות שבמעקב
      (CREATED), עם המבצע מ-app.actor. טלפונים נשמרים מוסתרים בלבד.
   2. access.staff_audit(auth_user_id, from, to)
       פעולות בטווח תאריכים (עד 92 ימים), החדשות קודם, עד 1,000:
       * שינוי ומחיקה מטבלאות ההיסטוריה, עם השדות שהשתנו (מה היה ומה נהיה).
       * יצירה, ושאר הפעולות שנרשמו ב-audit.action_log (למשל שחרור נעילה).
       * מעברי סטטוס של דיווחים (ops.report_status_history).
       טלפון מוצג מוסתר, וחשבון כניסה מוצג כ"מחובר / לא מחובר" בלבד.
   3. access.staff_settings(auth_user_id)
       הגדרות המערכת, מה כל אחת עושה והאם אפשר לשנות אותה כאן, השינויים
       האחרונים, וניידים נעולים.
   4. access.staff_save_setting(auth_user_id, key, value)
       רק מנהלת מערכת, ורק הגדרות שמסומנות כניתנות לשינוי, בטווח שלהן.
   5. access.staff_unlock_person(auth_user_id, user_type, user_id)
       שחרור נעילת נייד לפי הגננת או איש הקשר (הדפדפן לא מקבל את המספר).
       משתמשת ב-access.unlock_phone מ-10, שגם רושמת ביומן.
   6. תיקון ערך: StaffLoginMethod הוא כבר חשבון Microsoft ולא קוד במייל.

   רק service_role (צד השרת) יכול להריץ. להריץ אחרי 19. אפשר להריץ שוב.
   ===================================================================== */

BEGIN;

-- ---------------------------------------------------------------------
-- עזר: מבצע לפי app.actor, ותוויות לתצוגה
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.audit_actor_label(p_actor text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_type text := split_part(coalesce(p_actor, ''), ':', 1);
    v_id   text := split_part(coalesce(p_actor, ''), ':', 2);
    v      text;
BEGIN
    IF v_id ~ '^[0-9]{1,9}$' THEN
        IF v_type = 'STAFF' THEN
            SELECT s.full_name INTO v FROM core.staff_users s WHERE s.staff_user_id = v_id::int;
        ELSIF v_type = 'TEACHER' THEN
            SELECT 'גננת: ' || t.full_name INTO v FROM core.teachers t WHERE t.teacher_id = v_id::int;
        ELSIF v_type = 'SUPPLIER_CONTACT' THEN
            SELECT 'ספק: ' || c.full_name INTO v FROM core.supplier_contacts c WHERE c.contact_id = v_id::int;
        END IF;
    END IF;
    RETURN coalesce(v, CASE
        WHEN v_type = 'SYSTEM' AND v_id = 'auth-link' THEN 'המערכת (קישור חשבון כניסה)'
        WHEN v_type = 'SYSTEM' THEN 'המערכת'
        WHEN v_type IN ('STAFF', 'TEACHER', 'SUPPLIER_CONTACT') THEN 'משתמש שנמחק'
        WHEN p_actor IS NULL OR p_actor = '' THEN 'לא ידוע'
        ELSE 'שינוי ישיר במסד הנתונים' END);
END $function$;

CREATE OR REPLACE FUNCTION ops.audit_actor_type(p_actor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE WHEN split_part(coalesce(p_actor, ''), ':', 1) IN ('STAFF', 'TEACHER', 'SUPPLIER_CONTACT', 'SYSTEM')
                THEN split_part(p_actor, ':', 1) ELSE 'DATABASE' END;
$function$;

-- שם ידידותי לרשומה, לפי הטבלה והערכים שלה
CREATE OR REPLACE FUNCTION ops.audit_entity_label(p_table text, r jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v text;
BEGIN
    CASE p_table
        WHEN 'core.suppliers' THEN
            v := concat_ws(' ', r ->> 'name', '(' || (r ->> 'supplier_number') || ')');
        WHEN 'core.supplier_contacts' THEN
            SELECT concat_ws(' · ', r ->> 'full_name', s.name) INTO v
              FROM core.suppliers s WHERE s.supplier_id = (r ->> 'supplier_id')::int;
            v := coalesce(v, r ->> 'full_name');
        WHEN 'core.kindergartens' THEN
            v := concat_ws(' ', r ->> 'name', '(' || (r ->> 'kindergarten_code') || ')');
        WHEN 'core.teachers' THEN
            v := r ->> 'full_name';
        WHEN 'core.teacher_assignments' THEN
            SELECT concat_ws(' · ', t.full_name, k.name) INTO v
              FROM core.teachers t, core.kindergartens k
             WHERE t.teacher_id = (r ->> 'teacher_id')::int AND k.kindergarten_id = (r ->> 'kindergarten_id')::int;
        WHEN 'core.engagements' THEN
            SELECT concat_ws(' · ', s.name, k.name, d.name_he) INTO v
              FROM core.suppliers s, core.kindergartens k, ref.activity_domains d
             WHERE s.supplier_id = (r ->> 'supplier_id')::int AND k.kindergarten_id = (r ->> 'kindergarten_id')::int
               AND d.domain_id = (r ->> 'domain_id')::int;
        WHEN 'core.work_orders' THEN
            v := 'הזמנה ' || (r ->> 'order_seq');
        WHEN 'ref.settings' THEN
            v := coalesce(r ->> 'description_he', r ->> 'setting_key');
        ELSE
            v := NULL;
    END CASE;
    RETURN coalesce(v, 'רשומה ' || coalesce(r ->> 'id', ''));
END $function$;

-- ערך לתצוגה: טלפון מוסתר, חשבון כניסה כמצב, ומזהים כשמות
CREATE OR REPLACE FUNCTION ops.audit_value(p_key text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v  text := CASE WHEN p_value IS NULL OR jsonb_typeof(p_value) = 'null' THEN NULL ELSE p_value #>> '{}' END;
    r  text;
BEGIN
    IF v IS NULL THEN
        RETURN CASE WHEN p_key = 'auth_user_id' THEN 'לא מחובר' ELSE 'ריק' END;
    END IF;
    IF p_key = 'auth_user_id' THEN RETURN 'מחובר'; END IF;
    IF p_key = 'mobile_phone' THEN RETURN ops.mask_phone(v); END IF;
    IF jsonb_typeof(p_value) = 'boolean' THEN RETURN CASE WHEN v = 'true' THEN 'כן' ELSE 'לא' END; END IF;
    IF v ~ '^[0-9]{1,9}$' THEN
        CASE p_key
            WHEN 'domain_id' THEN SELECT d.name_he INTO r FROM ref.activity_domains d WHERE d.domain_id = v::int;
            WHEN 'engagement_type_id' THEN SELECT t.name_he INTO r FROM ref.engagement_types t WHERE t.engagement_type_id = v::int;
            WHEN 'supervisor_id' THEN SELECT s.full_name INTO r FROM core.supervisors s WHERE s.supervisor_id = v::int;
            WHEN 'referent_staff_user_id' THEN SELECT s.full_name INTO r FROM core.staff_users s WHERE s.staff_user_id = v::int;
            WHEN 'supplier_id' THEN SELECT s.name INTO r FROM core.suppliers s WHERE s.supplier_id = v::int;
            WHEN 'kindergarten_id' THEN SELECT k.name INTO r FROM core.kindergartens k WHERE k.kindergarten_id = v::int;
            WHEN 'teacher_id' THEN SELECT t.full_name INTO r FROM core.teachers t WHERE t.teacher_id = v::int;
            WHEN 'supervisor_approval_id' THEN
                SELECT 'אושר ב-' || to_char(a.approved_on, 'DD.MM.YYYY') INTO r
                  FROM core.supervisor_approvals a WHERE a.supervisor_approval_id = v::int;
            ELSE r := NULL;
        END CASE;
    END IF;
    RETURN left(coalesce(r, v), 200);
END $function$;

-- ---------------------------------------------------------------------
-- 1. רישום יצירה
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION audit.tg_log_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_actor text := nullif(current_setting('app.actor', true), '');
    v_row   jsonb := to_jsonb(NEW) - 'auth_user_id' - 'valid_from_utc' - 'row_version';
    v_id    bigint;
BEGIN
    IF v_row ? 'mobile_phone' THEN
        v_row := jsonb_set(v_row, '{mobile_phone}', to_jsonb(ops.mask_phone(NEW.mobile_phone::text)));
    END IF;
    v_id := CASE TG_TABLE_NAME
                WHEN 'suppliers'           THEN (v_row ->> 'supplier_id')::bigint
                WHEN 'supplier_contacts'   THEN (v_row ->> 'contact_id')::bigint
                WHEN 'kindergartens'       THEN (v_row ->> 'kindergarten_id')::bigint
                WHEN 'teachers'            THEN (v_row ->> 'teacher_id')::bigint
                WHEN 'teacher_assignments' THEN (v_row ->> 'assignment_id')::bigint
                WHEN 'engagements'         THEN (v_row ->> 'engagement_id')::bigint
                WHEN 'work_orders'         THEN (v_row ->> 'work_order_id')::bigint
                ELSE NULL END;
    INSERT INTO audit.action_log (actor_type, actor_id, action, entity_name, entity_id, details)
    VALUES (ops.audit_actor_type(v_actor),
            CASE WHEN split_part(coalesce(v_actor, ''), ':', 2) ~ '^[0-9]{1,9}$'
                 THEN split_part(v_actor, ':', 2)::int END,
            'CREATED', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, v_id,
            jsonb_build_object('actor', coalesce(v_actor, session_user::text), 'row', v_row));
    RETURN NULL;
END $function$;

DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT * FROM (VALUES ('core', 'suppliers'), ('core', 'supplier_contacts'), ('core', 'kindergartens'),
                                   ('core', 'teachers'), ('core', 'teacher_assignments'), ('core', 'engagements'),
                                   ('core', 'work_orders')) AS v (sch, tbl)
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_insert ON %I.%I', t.sch, t.tbl);
        EXECUTE format('CREATE TRIGGER trg_audit_insert AFTER INSERT ON %I.%I
                            FOR EACH ROW EXECUTE FUNCTION audit.tg_log_insert()', t.sch, t.tbl);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 2. יומן הפעולות
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_audit(p_auth_user_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff  record;
    v_from   timestamptz;
    v_to     timestamptz;
    v_events jsonb := '[]'::jsonb;
    v_part   jsonb;
    t        record;
    -- עמודות טכניות שלא מוצגות כשינוי
    c_skip   text[] := ARRAY['valid_from_utc', 'valid_to_utc', 'operation', 'changed_by', 'row_version',
                             'updated_at', 'updated_by', 'created_at'];
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL THEN
        RAISE EXCEPTION 'not staff' USING ERRCODE = '42501';
    END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 92 THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    v_from := p_from::timestamp AT TIME ZONE 'Asia/Jerusalem';
    v_to   := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem';

    -- שינוי ומחיקה: גרסה ישנה מול הגרסה שבאה אחריה (בהיסטוריה, או השורה הנוכחית)
    FOR t IN SELECT * FROM (VALUES
                 ('core', 'suppliers',           'supplier_id',     'ספק'),
                 ('core', 'supplier_contacts',   'contact_id',      'איש קשר'),
                 ('core', 'kindergartens',       'kindergarten_id', 'גן'),
                 ('core', 'teachers',            'teacher_id',      'גננת'),
                 ('core', 'teacher_assignments', 'assignment_id',   'שיבוץ גננת'),
                 ('core', 'engagements',         'engagement_id',   'התקשרות'),
                 ('core', 'work_orders',         'work_order_id',   'הזמנת עבודה'),
                 ('ref',  'settings',            'setting_key',     'הגדרה')) AS v (sch, tbl, pk, label)
    LOOP
        EXECUTE format($q$
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                       'at', x.at,
                       'actor_type', ops.audit_actor_type(x.changed_by),
                       'actor', ops.audit_actor_label(x.changed_by),
                       'action', CASE WHEN x.operation = 'D' THEN 'delete' ELSE 'update' END,
                       'entity', %5$L,
                       'entity_label', ops.audit_entity_label(%6$L, coalesce(x.n, x.o)),
                       'changes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                              'field', k,
                                              'from', ops.audit_value(k, x.o -> k),
                                              'to', CASE WHEN k = 'auth_user_id' AND jsonb_typeof(x.o -> k) = 'string'
                                                              AND jsonb_typeof(x.n -> k) = 'string'
                                                         THEN 'מחובר לחשבון אחר'
                                                         ELSE ops.audit_value(k, x.n -> k) END) ORDER BY k), '[]'::jsonb)
                                     FROM jsonb_object_keys(x.o) k
                                    WHERE k <> ALL ($3) AND x.n IS NOT NULL
                                      AND (x.o -> k) IS DISTINCT FROM (x.n -> k)))), '[]'::jsonb)
              FROM (SELECT h.valid_to_utc AS at, h.changed_by, h.operation, to_jsonb(h) AS o,
                           coalesce((SELECT to_jsonb(h2) FROM history.%1$I h2
                                      WHERE h2.%4$I = h.%4$I AND h2.valid_from_utc = h.valid_to_utc
                                        -- כמה שינויים באותה שנייה: הגרסה הבאה נשמרה אחרי הנוכחית
                                        AND h2.ctid <> h.ctid
                                        AND (h2.valid_to_utc > h.valid_to_utc OR h2.ctid > h.ctid)
                                      ORDER BY h2.valid_to_utc, h2.ctid LIMIT 1),
                                    (SELECT to_jsonb(c) FROM %2$I.%3$I c WHERE c.%4$I = h.%4$I)) AS n
                      FROM history.%1$I h
                     WHERE h.valid_to_utc >= $1 AND h.valid_to_utc < $2) x
             WHERE x.operation = 'D' OR EXISTS (
                       SELECT 1 FROM jsonb_object_keys(x.o) k
                        WHERE k <> ALL ($3) AND (x.o -> k) IS DISTINCT FROM (x.n -> k))
            $q$, t.sch || '_' || t.tbl, t.sch, t.tbl, t.pk, t.label, t.sch || '.' || t.tbl)
        INTO v_part USING v_from, v_to, c_skip;
        v_events := v_events || v_part;
    END LOOP;

    -- יצירה ושאר הפעולות מ-audit.action_log
    v_events := v_events || coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'at', a.occurred_at,
                   'actor_type', a.actor_type,
                   'actor', ops.audit_actor_label(CASE WHEN a.actor_id IS NOT NULL THEN a.actor_type || ':' || a.actor_id
                                                       ELSE a.details ->> 'actor' END),
                   'action', CASE WHEN a.action = 'CREATED' THEN 'create' ELSE 'other' END,
                   'entity', CASE a.entity_name
                                 WHEN 'core.suppliers' THEN 'ספק'
                                 WHEN 'core.supplier_contacts' THEN 'איש קשר'
                                 WHEN 'core.kindergartens' THEN 'גן'
                                 WHEN 'core.teachers' THEN 'גננת'
                                 WHEN 'core.teacher_assignments' THEN 'שיבוץ גננת'
                                 WHEN 'core.engagements' THEN 'התקשרות'
                                 WHEN 'core.work_orders' THEN 'הזמנת עבודה'
                                 WHEN 'phone' THEN 'נעילת נייד'
                                 ELSE coalesce(a.entity_name, 'מערכת') END,
                   'entity_label', CASE
                                 WHEN a.action = 'CREATED' THEN ops.audit_entity_label(a.entity_name, a.details -> 'row')
                                 WHEN a.action = 'PHONE_UNLOCK' THEN 'שחרור נעילה של ' || coalesce(a.details ->> 'phone', 'נייד')
                                 ELSE a.action END,
                   'changes', '[]'::jsonb))
          FROM audit.action_log a
         WHERE a.occurred_at >= v_from AND a.occurred_at < v_to), '[]'::jsonb);

    -- מעברי סטטוס של דיווחים
    v_events := v_events || coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                   'at', h.changed_at,
                   'actor_type', h.actor_type,
                   'actor', ops.audit_actor_label(h.actor_type || ':' || coalesce(h.actor_id::text, '')),
                   'action', 'report',
                   'entity', 'דיווח',
                   'entity_label', concat_ws(' · ', s.name, k.name, r.report_month || '/' || r.report_year),
                   'report_id', r.report_id,
                   'changes', jsonb_build_array(jsonb_build_object(
                                  'field', 'status',
                                  'from', coalesce(fs.name_he, 'חדש'),
                                  'to', ts.name_he)),
                   'comment', concat_ws(' · ', rr.name_he, h.comment)))
          FROM ops.report_status_history h
          JOIN ops.reports r            ON r.report_id = h.report_id
          JOIN core.engagements e       ON e.engagement_id = r.engagement_id
          JOIN core.suppliers s         ON s.supplier_id = e.supplier_id
          JOIN core.kindergartens k     ON k.kindergarten_id = e.kindergarten_id
          JOIN ref.report_statuses ts   ON ts.status_id = h.to_status_id
          LEFT JOIN ref.report_statuses fs ON fs.status_id = h.from_status_id
          LEFT JOIN ref.rejection_reasons rr ON rr.rejection_reason_id = h.rejection_reason_id
         WHERE h.changed_at >= v_from AND h.changed_at < v_to), '[]'::jsonb);

    RETURN jsonb_build_object(
        'staff', to_jsonb(v_staff),
        'from', p_from,
        'to', p_to,
        'total', jsonb_array_length(v_events),
        'events', coalesce((SELECT jsonb_agg(e ORDER BY (e ->> 'at')::timestamptz DESC)
                              FROM (SELECT e FROM jsonb_array_elements(v_events) e
                                     ORDER BY (e ->> 'at')::timestamptz DESC LIMIT 1000) x), '[]'::jsonb));
END $function$;

-- ---------------------------------------------------------------------
-- 3. הגדרות: מה אפשר לשנות, ובאיזה טווח
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.setting_rules()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object(
        'CapWarnRemainingSessions',  jsonb_build_object('editable', true, 'min', 0, 'max', 20, 'nullable', false,
                                         'used', 'בשימוש: התראת "מתקרב לתקרה" לספק ולרפרנטית'),
        'OtpMaxAttempts',            jsonb_build_object('editable', true, 'min', 3, 'max', 10, 'nullable', false,
                                         'used', 'בשימוש: כניסה עם קוד חד-פעמי'),
        'OtpLockMinutes',            jsonb_build_object('editable', true, 'min', 5, 'max', 120, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד'),
        'OtpPhoneLockThreshold',     jsonb_build_object('editable', true, 'min', 5, 'max', 50, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד'),
        'OtpPhoneLockWindowMinutes', jsonb_build_object('editable', true, 'min', 15, 'max', 1440, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד'),
        'OtpMaxSendsPerHour',        jsonb_build_object('editable', true, 'min', 3, 'max', 20, 'nullable', false,
                                         'used', 'בשימוש: הגבלת שליחת קודים'),
        'SubmissionDayOfMonth',      jsonb_build_object('editable', true, 'min', 1, 'max', 28, 'nullable', false,
                                         'used', 'עוד לא בשימוש. ישמש לתזכורות'),
        'TeacherReminderDays',       jsonb_build_object('editable', true, 'min', 1, 'max', 30, 'nullable', true,
                                         'used', 'עוד לא בשימוש. ישמש לתזכורות'),
        'StaffEscalationDays',       jsonb_build_object('editable', true, 'min', 1, 'max', 30, 'nullable', true,
                                         'used', 'עוד לא בשימוש. ישמש לתזכורות'),
        'OtpLength',                 jsonb_build_object('editable', false, 'used', 'נקבע בהגדרות Supabase Auth'),
        'OtpTtlMinutes',             jsonb_build_object('editable', false, 'used', 'נקבע בהגדרות Supabase Auth'),
        'SmsProvider',               jsonb_build_object('editable', false, 'used', 'נקבע בחיבור לספק ההודעות'),
        'SmsSenderName',             jsonb_build_object('editable', false, 'used', 'נקבע בחיבור לספק ההודעות'),
        'SystemTimeZone',            jsonb_build_object('editable', false, 'used', 'קבוע'),
        'StaffLoginMethod',          jsonb_build_object('editable', false, 'used', 'נקבע בהגדרות Supabase Auth'));
$function$;

CREATE OR REPLACE FUNCTION access.staff_settings(p_auth_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff record;
    v_rules jsonb := ops.setting_rules();
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL THEN
        RAISE EXCEPTION 'not staff' USING ERRCODE = '42501';
    END IF;

    RETURN jsonb_build_object(
        'staff', to_jsonb(v_staff),
        'can_edit', v_staff.role_code = 'ADMIN',
        'settings', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'key', s.setting_key,
                       'value', s.setting_value,
                       'type', s.value_type,
                       'description', s.description_he,
                       'editable', coalesce((v_rules -> s.setting_key ->> 'editable')::boolean, false),
                       'min', (v_rules -> s.setting_key ->> 'min')::int,
                       'max', (v_rules -> s.setting_key ->> 'max')::int,
                       'nullable', coalesce((v_rules -> s.setting_key ->> 'nullable')::boolean, false),
                       'used', coalesce(v_rules -> s.setting_key ->> 'used', 'לא בשימוש'),
                       'updated_at', s.updated_at,
                       'updated_by', CASE WHEN s.updated_by IS NULL THEN NULL ELSE ops.audit_actor_label(s.updated_by) END)
                   ORDER BY coalesce((v_rules -> s.setting_key ->> 'editable')::boolean, false) DESC, s.setting_key)
              FROM ref.settings s), '[]'::jsonb),
        'lockouts', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'user_type', CASE WHEN t.teacher_id IS NOT NULL THEN 'TEACHER'
                                         WHEN c.contact_id IS NOT NULL THEN 'SUPPLIER_CONTACT' END,
                       'user_id', coalesce(t.teacher_id, c.contact_id),
                       'full_name', coalesce(t.full_name, c.full_name),
                       'phone', ops.mask_phone(p.mobile_phone),
                       'is_locked', coalesce(p.locked_until > now(), false),
                       'locked_until', p.locked_until,
                       'lock_count', p.lock_count,
                       'last_failed_at', p.last_failed_at)
                   ORDER BY p.locked_until DESC NULLS LAST)
              FROM access.phone_lockouts p
              LEFT JOIN LATERAL (SELECT x.teacher_id, x.full_name FROM core.teachers x
                                  WHERE x.mobile_phone = p.mobile_phone AND x.is_active LIMIT 1) t ON true
              LEFT JOIN LATERAL (SELECT x.contact_id, x.full_name FROM core.supplier_contacts x
                                  WHERE x.mobile_phone = p.mobile_phone AND x.is_active LIMIT 1) c ON true
             WHERE p.locked_until > now() OR p.lock_count > 1), '[]'::jsonb)
    );
END $function$;

CREATE OR REPLACE FUNCTION access.staff_save_setting(p_auth_user_id uuid, p_key text, p_value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff record;
    v_rule  jsonb := ops.setting_rules() -> p_key;
    v_value text  := nullif(btrim(coalesce(p_value, '')), '');
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL OR v_staff.role_code <> 'ADMIN' THEN
        RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
    END IF;
    PERFORM set_config('app.actor', 'STAFF:' || v_staff.staff_user_id, true);

    IF v_rule IS NULL OR NOT (v_rule ->> 'editable')::boolean
       OR NOT EXISTS (SELECT 1 FROM ref.settings s WHERE s.setting_key = p_key) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF v_value IS NULL THEN
        IF NOT (v_rule ->> 'nullable')::boolean THEN
            RETURN ops.fail('יש למלא ערך.');
        END IF;
    ELSIF v_value !~ '^[0-9]{1,5}$'
          OR v_value::int NOT BETWEEN (v_rule ->> 'min')::int AND (v_rule ->> 'max')::int THEN
        RETURN ops.fail(format('הערך צריך להיות מספר שלם בין %s ל-%s.', v_rule ->> 'min', v_rule ->> 'max'));
    END IF;

    UPDATE ref.settings
       SET setting_value = CASE WHEN v_value IS NULL THEN NULL ELSE v_value::int::text END,
           updated_by = 'STAFF:' || v_staff.staff_user_id
     WHERE setting_key = p_key;

    RETURN jsonb_build_object('ok', true, 'id', 0);
END $function$;

-- ---------------------------------------------------------------------
-- 5. שחרור נעילה לפי אדם
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_unlock_person(p_auth_user_id uuid, p_user_type text, p_user_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff_id integer := ops.staff_actor(p_auth_user_id);
    v_phone    text;
BEGIN
    IF p_user_type = 'TEACHER' THEN
        SELECT t.mobile_phone INTO v_phone FROM core.teachers t WHERE t.teacher_id = p_user_id AND t.is_active;
    ELSIF p_user_type = 'SUPPLIER_CONTACT' THEN
        SELECT c.mobile_phone INTO v_phone FROM core.supplier_contacts c WHERE c.contact_id = p_user_id AND c.is_active;
    END IF;
    IF v_phone IS NULL THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    PERFORM access.unlock_phone(v_phone, v_staff_id);
    RETURN jsonb_build_object('ok', true, 'id', p_user_id);
END $function$;

-- ---------------------------------------------------------------------
-- 6. תיקון ערך שהתיישן
-- ---------------------------------------------------------------------
SELECT set_config('app.actor', 'SYSTEM:migration-20', true);
UPDATE ref.settings
   SET setting_value = 'MICROSOFT', description_he = 'צוות אריאל נכנס עם חשבון העבודה של אריאל (Microsoft)',
       updated_by = 'SYSTEM:migration-20'
 WHERE setting_key = 'StaffLoginMethod' AND setting_value = 'EMAIL_OTP';

-- ---------------------------------------------------------------------
-- הרשאות: רק צד השרת
-- ---------------------------------------------------------------------
DO $$
DECLARE
    f text;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'ops.audit_actor_label(text)',
        'ops.audit_actor_type(text)',
        'ops.audit_entity_label(text, jsonb)',
        'ops.audit_value(text, jsonb)',
        'audit.tg_log_insert()',
        'ops.setting_rules()',
        'access.staff_audit(uuid, date, date)',
        'access.staff_settings(uuid)',
        'access.staff_save_setting(uuid, text, text)',
        'access.staff_unlock_person(uuid, text, integer)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
