/* =====================================================================
   21_lock_after_3_attempts.sql  |  PostgreSQL (Supabase)
   נעילת נייד אחרי 3 קודים שגויים, עד שרפרנטית משחררת
   ---------------------------------------------------------------------
   בקשת הלקוח (30.11): ספק או גננת שהקלידו 3 קודים שגויים ננעלים, ורואים
   הודעה שלשחרור הנעילה יש ליצור קשר עם צוות אריאל. עד עכשיו (מיגרציה 10) הקוד נפסל
   אחרי 3 טעויות, והנייד ננעל רק אחרי 10 טעויות בשעה, ל-15 דקות.

   1. שני ערכים חדשים להגדרות הקיימות:
      OtpPhoneLockWindowMinutes = 0 : הטעויות נספרות עד כניסה מוצלחת או שחרור,
                                      בלי איפוס לפי זמן.
      OtpLockMinutes = 0            : הנעילה נמשכת עד שרפרנטית משחררת
                                      (locked_until = 'infinity').
      והערכים עצמם: 3 טעויות, בלי חלון זמן, עד שחרור.
   2. access.register_failed_attempt תומכת בשני הערכים החדשים.
   3. מסך ההגדרות: נעילה עד שחרור מוצגת ככזו, והטווחים של ההגדרות עודכנו.

   חשוב: מי שיודע מספר ספק או סמל גן יכול לבקש קוד ולהקליד 3 קודים שגויים,
   וכך לנעול משתמש אמיתי עד שהרפרנטית משחררת. זו החלטת הלקוח. אפשר לחזור
   לנעילה לפי זמן במסך ההגדרות (משך נעילה גדול מ-0).

   רק service_role. להריץ אחרי 20. אפשר להריץ שוב בלי נזק.
   ===================================================================== */

BEGIN;

SELECT set_config('app.actor', 'SYSTEM:migration-21', true);

-- ---------------------------------------------------------------------
-- 1. ההגדרות
-- ---------------------------------------------------------------------
UPDATE ref.settings SET setting_value = '3', updated_by = 'SYSTEM:migration-21',
       description_he = 'קודים שגויים עד נעילת הנייד'
 WHERE setting_key = 'OtpPhoneLockThreshold';
UPDATE ref.settings SET setting_value = '0', updated_by = 'SYSTEM:migration-21',
       description_he = 'חלון הזמן לספירת קודים שגויים, בדקות. 0 = נספרים עד כניסה מוצלחת'
 WHERE setting_key = 'OtpPhoneLockWindowMinutes';
UPDATE ref.settings SET setting_value = '0', updated_by = 'SYSTEM:migration-21',
       description_he = 'משך נעילת נייד בדקות. 0 = עד שרפרנטית משחררת'
 WHERE setting_key = 'OtpLockMinutes';

-- ---------------------------------------------------------------------
-- 2. קוד שגוי
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.register_failed_attempt(p_phone text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_ph        text := access.to_local(p_phone);
    v_code_max  int  := ref.setting_int('OtpMaxAttempts', 3);
    v_threshold int  := ref.setting_int('OtpPhoneLockThreshold', 3);
    v_window    int  := ref.setting_int('OtpPhoneLockWindowMinutes', 0);
    v_lock      int  := ref.setting_int('OtpLockMinutes', 0);
    v_row       access.phone_lockouts;
BEGIN
    IF v_ph IS NULL THEN
        RAISE EXCEPTION 'מספר טלפון לא תקין';
    END IF;

    INSERT INTO access.phone_lockouts AS p (mobile_phone, failed_attempts, code_failed_attempts, window_started_at, last_failed_at)
    VALUES (v_ph, 1, 1, now(), now())
    ON CONFLICT (mobile_phone) DO UPDATE SET
        -- חלון חדש אם הקודם פג. חלון 0 = לא מתאפס לפי זמן
        failed_attempts      = CASE WHEN v_window > 0 AND (p.window_started_at IS NULL
                                      OR p.window_started_at <= now() - make_interval(mins => v_window))
                                    THEN 1 ELSE p.failed_attempts + 1 END,
        window_started_at    = CASE WHEN p.window_started_at IS NULL OR (v_window > 0
                                      AND p.window_started_at <= now() - make_interval(mins => v_window))
                                    THEN now() ELSE p.window_started_at END,
        code_failed_attempts = p.code_failed_attempts + 1,
        last_failed_at       = now()
    RETURNING * INTO v_row;

    IF v_row.failed_attempts >= v_threshold
       AND (v_row.locked_until IS NULL OR v_row.locked_until <= now()) THEN
        UPDATE access.phone_lockouts
           SET locked_until      = CASE WHEN v_lock > 0 THEN now() + make_interval(mins => v_lock)
                                        ELSE 'infinity'::timestamptz END,
               lock_count        = lock_count + 1,
               failed_attempts   = 0,
               window_started_at = NULL
         WHERE mobile_phone = v_ph
        RETURNING * INTO v_row;
    END IF;

    RETURN jsonb_build_object(
        'code_exhausted', v_row.code_failed_attempts >= v_code_max,
        'locked_until',   CASE WHEN v_row.locked_until > now() THEN v_row.locked_until END);
END $$;

-- ---------------------------------------------------------------------
-- 3. מסך ההגדרות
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
        'OtpPhoneLockThreshold',     jsonb_build_object('editable', true, 'min', 3, 'max', 50, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד'),
        'OtpLockMinutes',            jsonb_build_object('editable', true, 'min', 0, 'max', 1440, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד. 0 = עד שחרור במסך הזה'),
        'OtpPhoneLockWindowMinutes', jsonb_build_object('editable', true, 'min', 0, 'max', 1440, 'nullable', false,
                                         'used', 'בשימוש: נעילת נייד. 0 = נספרים עד כניסה מוצלחת'),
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
                       'until_released', coalesce(p.locked_until = 'infinity'::timestamptz, false),
                       'locked_until', CASE WHEN p.locked_until = 'infinity'::timestamptz THEN NULL ELSE p.locked_until END,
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

-- ---------------------------------------------------------------------
-- הרשאות: רק צד השרת
-- ---------------------------------------------------------------------
DO $$
DECLARE
    f text;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'access.register_failed_attempt(text)',
        'ops.setting_rules()',
        'access.staff_settings(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
