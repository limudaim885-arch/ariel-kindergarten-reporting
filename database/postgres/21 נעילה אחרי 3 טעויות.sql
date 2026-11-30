/* =====================================================================
   21_lock_after_3_attempts.sql  |  PostgreSQL (Supabase)
   נעילת נייד אחרי 3 קודים שגויים, עד שרפרנטית משחררת
   ---------------------------------------------------------------------
   בקשת הלקוח (30.11): ספק או גננת שהקלידו 3 קודים שגויים ננעלים, ורואים
   הודעה שיש לפנות לחברה העירונית אריאל. עד עכשיו (מיגרציה 10) הקוד נפסל
   אחרי 3 טעויות, והנייד ננעל רק אחרי 10 טעויות בשעה, ל-15 דקות.

   1. שני ערכים חדשים להגדרות הקיימות:
      OtpPhoneLockWindowMinutes = 0 : הטעויות נספרות עד כניסה מוצלחת או שחרור,
                                      בלי איפוס לפי זמן.
      OtpLockMinutes = 0            : הנעילה נמשכת עד שרפרנטית משחררת
                                      (locked_until = 'infinity').
      והערכים עצמם: 3 טעויות, בלי חלון זמן, עד שחרור.
   2. הגדרה חדשה SupportPhone: טלפון לפניות שמוצג בהודעת הנעילה.
   3. access.register_failed_attempt תומכת בשני הערכים החדשים.
   4. access.support_phone(): הטלפון לפניות, להודעה במסך הכניסה.
   5. מסך ההגדרות: נעילה עד שחרור מוצגת ככזו, והטווחים של ההגדרות עודכנו.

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
INSERT INTO ref.settings (setting_key, setting_value, value_type, description_he, updated_by)
VALUES ('SupportPhone', NULL, 'TEXT', 'טלפון לפניות שמוצג למשתמש שננעל', 'SYSTEM:migration-21')
ON CONFLICT (setting_key) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. קוד שגוי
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
-- 4. טלפון לפניות
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.support_phone() RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT nullif(btrim(setting_value), '') FROM ref.settings WHERE setting_key = 'SupportPhone'
$$;

-- ---------------------------------------------------------------------
-- 5. מסך ההגדרות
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
        'SupportPhone',              jsonb_build_object('editable', true, 'kind', 'phone', 'nullable', true,
                                         'used', 'בשימוש: הודעת הנעילה במסך הכניסה'),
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
                       'kind', coalesce(v_rules -> s.setting_key ->> 'kind', 'number'),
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
    v_digits text;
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
    ELSIF v_rule ->> 'kind' = 'phone' THEN
        -- טלפון של משרד או נייד: 9 או 10 ספרות שמתחילות ב-0, עם מקפים או רווחים
        v_digits := regexp_replace(v_value, '[\s-]', '', 'g');
        IF v_digits !~ '^0[0-9]{8,9}$' OR v_value !~ '^[0-9\s-]{9,15}$' THEN
            RETURN ops.fail('מספר הטלפון לא תקין. למשל 03-9061234 או 050-1234567.');
        END IF;
        v_value := CASE WHEN length(v_digits) = 10 THEN left(v_digits, 3) || '-' || right(v_digits, 7)
                        WHEN v_digits ~ '^0[2-489]' THEN left(v_digits, 2) || '-' || right(v_digits, 7)
                        ELSE left(v_digits, 3) || '-' || right(v_digits, 6) END;
    ELSIF v_value !~ '^[0-9]{1,5}$'
          OR v_value::int NOT BETWEEN (v_rule ->> 'min')::int AND (v_rule ->> 'max')::int THEN
        RETURN ops.fail(format('הערך צריך להיות מספר שלם בין %s ל-%s.', v_rule ->> 'min', v_rule ->> 'max'));
    ELSE
        v_value := v_value::int::text;
    END IF;

    UPDATE ref.settings
       SET setting_value = v_value,
           updated_by = 'STAFF:' || v_staff.staff_user_id
     WHERE setting_key = p_key;

    RETURN jsonb_build_object('ok', true, 'id', 0);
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
        'access.support_phone()',
        'ops.setting_rules()',
        'access.staff_settings(uuid)',
        'access.staff_save_setting(uuid, text, text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
