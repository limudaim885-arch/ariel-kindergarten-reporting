/* =====================================================================
   18_staff_master_data.sql  |  PostgreSQL (Supabase)
   פונקציות השרת למסכי הניהול של הרפרנטית: ספקים, גנים והתקשרויות
   ---------------------------------------------------------------------
   access.staff_directory(auth_user_id)
       ספקים ואנשי הקשר שלהם, גנים והגננות המשובצות בהם, ורשימות לבחירה
       (מפקחות, צוות, תחומים, סוגי התקשרות, שנים). טלפונים מוצגים מוסתרים בלבד.
   access.staff_save_supplier(auth_user_id, p jsonb)
   access.staff_save_contact(auth_user_id, p jsonb)
   access.staff_save_kindergarten(auth_user_id, p jsonb)
   access.staff_save_teacher(auth_user_id, p jsonb)
       הוספה ועריכה. בלי מחיקה: is_active = false (ולשיבוץ גננת: valid_to).
       שינוי טלפון מנתק את חשבון הכניסה הישן (auth_user_id = NULL), כך
       שהטלפון הקודם מפסיק לעבוד מיד, והרשומה עוברת לרשימת הממתינים לפתיחת גישה.
   access.staff_engagements(auth_user_id, school_year_id)
       כל ההתקשרויות של שנה אחת, עם הניצול והאם חסר אישור מפקחת.
   access.staff_save_engagement(auth_user_id, p jsonb)
   access.staff_record_supervisor_approval(auth_user_id, p jsonb)
   access.link_pending_auth_users()
       מקשרת רשומות פעילות שעדיין לא מקושרות לחשבון כניסה שכבר קיים באותו
       טלפון או מייל. הטריגר trg_link_app_user מקשר רק כשחשבון נוצר או משתנה.

   החזרה: { ok: true, id } או { ok: false, message } עם הודעה בעברית למשתמש.
   קלט לא תקין מבחינת מבנה (מזהה חסר, ערך מחוץ לטווח) = שגיאה 22023.
   הרשאות: כל איש צוות פעיל רואה. מנהלת מערכת ורפרנטית משנות. "צפייה בלבד" רק רואה.
   רק service_role (צד השרת) יכול להריץ. להריץ אחרי 17. אפשר להריץ שוב בלי נזק.
   ===================================================================== */

BEGIN;

-- ---------------------------------------------------------------------
-- 0. עזר: טקסט מנוקה, טלפון מקומי, טלפון מוסתר, ואיש צוות שמורשה לשנות
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.j_text(p jsonb, p_key text, p_max integer)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v text;
BEGIN
    IF p IS NULL OR NOT (p ? p_key) OR jsonb_typeof(p -> p_key) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p -> p_key) NOT IN ('string', 'number') THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    v := nullif(btrim(regexp_replace(p ->> p_key, '\s+', ' ', 'g')), '');
    IF length(v) > p_max THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    RETURN v;
END $function$;

CREATE OR REPLACE FUNCTION ops.j_int(p jsonb, p_key text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
    IF p IS NULL OR NOT (p ? p_key) OR jsonb_typeof(p -> p_key) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p -> p_key) <> 'number' OR (p ->> p_key) !~ '^-?[0-9]{1,9}$' THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    RETURN (p ->> p_key)::integer;
END $function$;

CREATE OR REPLACE FUNCTION ops.j_num(p jsonb, p_key text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
    IF p IS NULL OR NOT (p ? p_key) OR jsonb_typeof(p -> p_key) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p -> p_key) <> 'number' THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    RETURN (p ->> p_key)::numeric;
END $function$;

CREATE OR REPLACE FUNCTION ops.j_bool(p jsonb, p_key text, p_default boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
    IF p IS NULL OR NOT (p ? p_key) OR jsonb_typeof(p -> p_key) = 'null' THEN
        RETURN p_default;
    END IF;
    IF jsonb_typeof(p -> p_key) <> 'boolean' THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    RETURN (p ->> p_key)::boolean;
END $function$;

CREATE OR REPLACE FUNCTION ops.j_date(p jsonb, p_key text)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v text;
BEGIN
    IF p IS NULL OR NOT (p ? p_key) OR jsonb_typeof(p -> p_key) = 'null' THEN
        RETURN NULL;
    END IF;
    v := p ->> p_key;
    IF jsonb_typeof(p -> p_key) <> 'string' OR v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    BEGIN
        RETURN v::date;
    EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END;
END $function$;

-- טלפון כפי שהוקלד (050-123 4567, +972501234567) לפורמט 0501234567, או NULL אם לא תקין
CREATE OR REPLACE FUNCTION ops.normalize_mobile(p_phone text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE WHEN d ~ '^05[0-9]{8}$' THEN d END
      FROM (SELECT regexp_replace(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^9725', '05') AS d) x;
$function$;

CREATE OR REPLACE FUNCTION ops.mask_phone(p_phone text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE WHEN p_phone IS NULL THEN NULL ELSE left(p_phone, 3) || '-***' || right(p_phone, 4) END;
$function$;

-- איש צוות שמורשה לשנות נתונים. מגדיר גם את app.actor להיסטוריית השינויים.
CREATE OR REPLACE FUNCTION ops.staff_actor(p_auth_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff record;
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL OR NOT v_staff.can_act THEN
        RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
    END IF;
    PERFORM set_config('app.actor', 'STAFF:' || v_staff.staff_user_id, true);
    RETURN v_staff.staff_user_id;
END $function$;

CREATE OR REPLACE FUNCTION ops.fail(p_message text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object('ok', false, 'message', p_message);
$function$;

-- ---------------------------------------------------------------------
-- 1. ספקים וגנים: קריאה
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_directory(p_auth_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff record;
    v_today date := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
    v_year  smallint;
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL THEN
        RAISE EXCEPTION 'not staff' USING ERRCODE = '42501';
    END IF;

    SELECT y.school_year_id INTO v_year FROM ref.school_years y WHERE y.is_current;

    RETURN jsonb_build_object(
        'staff', to_jsonb(v_staff),
        'today', v_today,
        'current_year', v_year,
        'suppliers', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'supplier_id', s.supplier_id,
                       'number', s.supplier_number,
                       'name', s.name,
                       'vat_number', s.vat_number,
                       'email', s.email,
                       'is_active', s.is_active,
                       'engagements', (SELECT count(*) FROM core.engagements e
                                        WHERE e.supplier_id = s.supplier_id AND e.is_active
                                          AND e.school_year_id = v_year),
                       'contacts', coalesce((
                           SELECT jsonb_agg(jsonb_build_object(
                                      'contact_id', c.contact_id,
                                      'full_name', c.full_name,
                                      'phone', ops.mask_phone(c.mobile_phone),
                                      'email', c.email,
                                      'is_primary', c.is_primary,
                                      'can_login', c.can_login,
                                      'is_active', c.is_active,
                                      'has_login', c.auth_user_id IS NOT NULL)
                                  ORDER BY c.is_active DESC, c.is_primary DESC, c.full_name)
                             FROM core.supplier_contacts c
                            WHERE c.supplier_id = s.supplier_id), '[]'::jsonb))
                   ORDER BY s.is_active DESC, s.name)
              FROM core.suppliers s), '[]'::jsonb),
        'kindergartens', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'kindergarten_id', k.kindergarten_id,
                       'code', k.kindergarten_code,
                       'name', k.name,
                       'address', k.address,
                       'supervisor_id', k.supervisor_id,
                       'supervisor_name', sv.full_name,
                       'referent_staff_user_id', k.referent_staff_user_id,
                       'referent_name', rf.full_name,
                       'is_mine', k.referent_staff_user_id = v_staff.staff_user_id,
                       'is_manual_track', k.is_manual_track,
                       'is_active', k.is_active,
                       'engagements', (SELECT count(*) FROM core.engagements e
                                        WHERE e.kindergarten_id = k.kindergarten_id AND e.is_active
                                          AND e.school_year_id = v_year),
                       -- שיבוצים נוכחיים ועתידיים. שיבוץ שהסתיים לא מוצג
                       'teachers', coalesce((
                           SELECT jsonb_agg(jsonb_build_object(
                                      'assignment_id', a.assignment_id,
                                      'teacher_id', t.teacher_id,
                                      'full_name', t.full_name,
                                      'phone', ops.mask_phone(t.mobile_phone),
                                      'email', t.email,
                                      'is_substitute', a.is_substitute,
                                      'valid_from', a.valid_from,
                                      'valid_to', a.valid_to,
                                      'is_active', t.is_active,
                                      'has_login', t.auth_user_id IS NOT NULL)
                                  ORDER BY a.is_substitute, a.valid_from, t.full_name)
                             FROM core.teacher_assignments a
                             JOIN core.teachers t ON t.teacher_id = a.teacher_id
                            WHERE a.kindergarten_id = k.kindergarten_id
                              AND (a.valid_to IS NULL OR a.valid_to >= v_today)), '[]'::jsonb))
                   ORDER BY k.is_active DESC, k.name)
              FROM core.kindergartens k
              LEFT JOIN core.supervisors sv ON sv.supervisor_id = k.supervisor_id
              LEFT JOIN core.staff_users rf ON rf.staff_user_id = k.referent_staff_user_id), '[]'::jsonb),
        'supervisors', coalesce((
            SELECT jsonb_agg(jsonb_build_object('supervisor_id', v.supervisor_id, 'full_name', v.full_name)
                   ORDER BY v.full_name)
              FROM core.supervisors v WHERE v.is_active), '[]'::jsonb),
        'staff_users', coalesce((
            SELECT jsonb_agg(jsonb_build_object('staff_user_id', u.staff_user_id, 'full_name', u.full_name)
                   ORDER BY u.full_name)
              FROM core.staff_users u WHERE u.is_active), '[]'::jsonb),
        'pending_logins', (SELECT count(*) FROM access.vw_pending_provisioning)
    );
END $function$;

-- ---------------------------------------------------------------------
-- 2. ספק
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_save_supplier(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_id     integer := ops.j_int(p, 'supplier_id');
    v_number text    := regexp_replace(coalesce(ops.j_text(p, 'supplier_number', 20), ''), '[^0-9]', '', 'g');
    v_name   text    := ops.j_text(p, 'name', 150);
    v_vat    text    := nullif(regexp_replace(coalesce(ops.j_text(p, 'vat_number', 20), ''), '[^0-9]', '', 'g'), '');
    v_email  text    := lower(ops.j_text(p, 'email', 254));
    v_active boolean := ops.j_bool(p, 'is_active', true);
BEGIN
    PERFORM ops.staff_actor(p_auth_user_id);

    IF v_number !~ '^[0-9]{5,10}$' THEN
        RETURN ops.fail('מספר הספק צריך להיות בין 5 ל-10 ספרות.');
    END IF;
    IF v_name IS NULL THEN
        RETURN ops.fail('יש למלא את שם הספק.');
    END IF;
    IF v_vat IS NOT NULL AND v_vat !~ '^[0-9]{9}$' THEN
        RETURN ops.fail('מספר העוסק צריך להיות 9 ספרות.');
    END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN ops.fail('כתובת המייל לא תקינה.');
    END IF;
    IF EXISTS (SELECT 1 FROM core.suppliers s
                WHERE s.supplier_number = v_number AND s.supplier_id IS DISTINCT FROM v_id) THEN
        RETURN ops.fail('מספר הספק הזה כבר רשום לספק אחר.');
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO core.suppliers (supplier_number, name, vat_number, email, is_active)
        VALUES (v_number, v_name, v_vat, v_email, v_active)
        RETURNING supplier_id INTO v_id;
    ELSE
        UPDATE core.suppliers
           SET supplier_number = v_number, name = v_name, vat_number = v_vat, email = v_email, is_active = v_active
         WHERE supplier_id = v_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'id', v_id);
END $function$;

-- ---------------------------------------------------------------------
-- 3. איש קשר של ספק (הנייד שלו משמש לכניסה)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_save_contact(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_id        integer := ops.j_int(p, 'contact_id');
    v_supplier  integer := ops.j_int(p, 'supplier_id');
    v_name      text    := ops.j_text(p, 'full_name', 100);
    v_phone_in  text    := ops.j_text(p, 'phone', 20);
    v_phone     text    := ops.normalize_mobile(v_phone_in);
    v_email     text    := lower(ops.j_text(p, 'email', 254));
    v_primary   boolean := ops.j_bool(p, 'is_primary', false);
    v_can_login boolean := ops.j_bool(p, 'can_login', true);
    v_active    boolean := ops.j_bool(p, 'is_active', true);
    v_old_phone text;
BEGIN
    PERFORM ops.staff_actor(p_auth_user_id);

    IF v_id IS NOT NULL THEN
        SELECT c.supplier_id, c.mobile_phone INTO v_supplier, v_old_phone
          FROM core.supplier_contacts c WHERE c.contact_id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
    ELSIF v_supplier IS NULL OR NOT EXISTS (SELECT 1 FROM core.suppliers s WHERE s.supplier_id = v_supplier) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;

    IF v_name IS NULL THEN
        RETURN ops.fail('יש למלא את שם איש הקשר.');
    END IF;
    -- בעריכה, שדה טלפון ריק = משאירים את הטלפון הקיים (הדפדפן לא מקבל את המספר המלא)
    IF v_phone_in IS NOT NULL AND v_phone IS NULL THEN
        RETURN ops.fail('מספר הנייד לא תקין. צריך 10 ספרות שמתחילות ב-05.');
    END IF;
    IF v_id IS NULL AND v_phone IS NULL THEN
        RETURN ops.fail('יש למלא מספר נייד. הוא משמש לכניסה עם קוד חד-פעמי.');
    END IF;
    v_phone := coalesce(v_phone, v_old_phone);
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN ops.fail('כתובת המייל לא תקינה.');
    END IF;
    IF v_active AND EXISTS (SELECT 1 FROM core.supplier_contacts c
                             WHERE c.supplier_id = v_supplier AND c.mobile_phone = v_phone AND c.is_active
                               AND c.contact_id IS DISTINCT FROM v_id) THEN
        RETURN ops.fail('הנייד הזה כבר רשום לאיש קשר פעיל אחר של אותו ספק.');
    END IF;

    IF v_primary AND v_active THEN
        UPDATE core.supplier_contacts SET is_primary = false
         WHERE supplier_id = v_supplier AND is_primary AND contact_id IS DISTINCT FROM v_id;
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO core.supplier_contacts (supplier_id, full_name, mobile_phone, email, is_primary, can_login, is_active)
        VALUES (v_supplier, v_name, v_phone, v_email, v_primary AND v_active, v_can_login, v_active)
        RETURNING contact_id INTO v_id;
    ELSE
        UPDATE core.supplier_contacts
           SET full_name = v_name, mobile_phone = v_phone, email = v_email,
               is_primary = v_primary AND v_active, can_login = v_can_login, is_active = v_active,
               -- טלפון חדש: החשבון הישן מנותק, והקוד יישלח רק לנייד החדש אחרי פתיחת גישה
               auth_user_id = CASE WHEN v_phone = v_old_phone THEN auth_user_id END
         WHERE contact_id = v_id;
    END IF;

    RETURN jsonb_build_object('ok', true, 'id', v_id, 'supplier_id', v_supplier);
END $function$;

-- ---------------------------------------------------------------------
-- 4. גן
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_save_kindergarten(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_id         integer := ops.j_int(p, 'kindergarten_id');
    v_code       text    := regexp_replace(coalesce(ops.j_text(p, 'code', 20), ''), '[^0-9]', '', 'g');
    v_name       text    := ops.j_text(p, 'name', 100);
    v_address    text    := ops.j_text(p, 'address', 200);
    v_supervisor integer := ops.j_int(p, 'supervisor_id');
    v_referent   integer := ops.j_int(p, 'referent_staff_user_id');
    v_manual     boolean := ops.j_bool(p, 'is_manual_track', false);
    v_active     boolean := ops.j_bool(p, 'is_active', true);
BEGIN
    PERFORM ops.staff_actor(p_auth_user_id);

    IF v_code !~ '^[0-9]{6}$' THEN
        RETURN ops.fail('סמל הגן צריך להיות 6 ספרות.');
    END IF;
    IF v_name IS NULL THEN
        RETURN ops.fail('יש למלא את שם הגן.');
    END IF;
    IF v_supervisor IS NOT NULL AND NOT EXISTS (SELECT 1 FROM core.supervisors s WHERE s.supervisor_id = v_supervisor) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF v_referent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM core.staff_users u WHERE u.staff_user_id = v_referent) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM core.kindergartens k
                WHERE k.kindergarten_code = v_code AND k.kindergarten_id IS DISTINCT FROM v_id) THEN
        RETURN ops.fail('סמל הגן הזה כבר רשום לגן אחר.');
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO core.kindergartens (kindergarten_code, name, address, supervisor_id, referent_staff_user_id,
                                        is_manual_track, is_active)
        VALUES (v_code, v_name, v_address, v_supervisor, v_referent, v_manual, v_active)
        RETURNING kindergarten_id INTO v_id;
    ELSE
        UPDATE core.kindergartens
           SET kindergarten_code = v_code, name = v_name, address = v_address, supervisor_id = v_supervisor,
               referent_staff_user_id = v_referent, is_manual_track = v_manual, is_active = v_active
         WHERE kindergarten_id = v_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'id', v_id);
END $function$;

-- ---------------------------------------------------------------------
-- 5. גננת ושיבוץ לגן
--    חדשה: kindergarten_id + full_name + phone. אם כבר יש גננת פעילה עם אותו
--    נייד (למשל גננת בשני גנים), משבצים אותה ולא פותחים גננת כפולה.
--    עריכה: assignment_id. אפשר לעדכן שם וטלפון, ממלאת מקום ותאריך סיום.
--    סיום שיבוץ = valid_to. הגננת נשארת ברשימות ההיסטוריה של הדיווחים.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_save_teacher(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_assignment integer := ops.j_int(p, 'assignment_id');
    v_kg         integer := ops.j_int(p, 'kindergarten_id');
    v_name       text    := ops.j_text(p, 'full_name', 100);
    v_phone_in   text    := ops.j_text(p, 'phone', 20);
    v_phone      text    := ops.normalize_mobile(v_phone_in);
    v_email      text    := lower(ops.j_text(p, 'email', 254));
    v_sub        boolean := ops.j_bool(p, 'is_substitute', false);
    v_from       date    := ops.j_date(p, 'valid_from');
    v_to         date    := ops.j_date(p, 'valid_to');
    v_today      date    := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
    v_old        record;
    v_teacher    integer;
    v_note       text;
BEGIN
    PERFORM ops.staff_actor(p_auth_user_id);

    IF v_name IS NULL THEN
        RETURN ops.fail('יש למלא את שם הגננת.');
    END IF;
    IF v_phone_in IS NOT NULL AND v_phone IS NULL THEN
        RETURN ops.fail('מספר הנייד לא תקין. צריך 10 ספרות שמתחילות ב-05.');
    END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN ops.fail('כתובת המייל לא תקינה.');
    END IF;

    IF v_assignment IS NOT NULL THEN
        SELECT a.*, t.mobile_phone INTO v_old
          FROM core.teacher_assignments a JOIN core.teachers t ON t.teacher_id = a.teacher_id
         WHERE a.assignment_id = v_assignment
           FOR UPDATE OF a, t;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
        v_from := coalesce(v_from, v_old.valid_from);
        IF v_to IS NOT NULL AND v_to < v_from THEN
            RETURN ops.fail('תאריך הסיום לא יכול להיות לפני תחילת השיבוץ.');
        END IF;
        v_phone := coalesce(v_phone, v_old.mobile_phone);
        IF v_phone <> v_old.mobile_phone
           AND EXISTS (SELECT 1 FROM core.teachers t
                        WHERE t.mobile_phone = v_phone AND t.is_active AND t.teacher_id <> v_old.teacher_id) THEN
            RETURN ops.fail('הנייד הזה כבר רשום לגננת פעילה אחרת. אפשר לשבץ אותה לגן במקום להקליד אותה מחדש.');
        END IF;

        UPDATE core.teachers
           SET full_name = v_name, mobile_phone = v_phone, email = coalesce(v_email, email),
               auth_user_id = CASE WHEN v_phone = v_old.mobile_phone THEN auth_user_id END
         WHERE teacher_id = v_old.teacher_id;
        UPDATE core.teacher_assignments
           SET is_substitute = v_sub, valid_from = v_from, valid_to = v_to
         WHERE assignment_id = v_assignment;

        RETURN jsonb_build_object('ok', true, 'id', v_assignment, 'kindergarten_id', v_old.kindergarten_id);
    END IF;

    -- שיבוץ חדש
    IF v_kg IS NULL OR NOT EXISTS (SELECT 1 FROM core.kindergartens k WHERE k.kindergarten_id = v_kg) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF v_phone IS NULL THEN
        RETURN ops.fail('יש למלא מספר נייד. הוא משמש לכניסה עם קוד חד-פעמי.');
    END IF;
    v_from := coalesce(v_from, v_today);
    IF v_to IS NOT NULL AND v_to < v_from THEN
        RETURN ops.fail('תאריך הסיום לא יכול להיות לפני תחילת השיבוץ.');
    END IF;

    SELECT t.teacher_id INTO v_teacher FROM core.teachers t WHERE t.mobile_phone = v_phone AND t.is_active;
    IF v_teacher IS NULL THEN
        INSERT INTO core.teachers (full_name, mobile_phone, email)
        VALUES (v_name, v_phone, v_email)
        RETURNING teacher_id INTO v_teacher;
    ELSE
        v_note := 'הנייד כבר היה רשום לגננת קיימת, ולכן היא שובצה לגן הזה עם הפרטים שכבר שמורים.';
    END IF;

    IF EXISTS (SELECT 1 FROM core.teacher_assignments a
                WHERE a.teacher_id = v_teacher AND a.kindergarten_id = v_kg
                  AND (a.valid_to IS NULL OR a.valid_to >= v_from)
                  AND (v_to IS NULL OR a.valid_from <= v_to)) THEN
        RETURN ops.fail('הגננת הזו כבר משובצת בגן הזה בתאריכים האלה.');
    END IF;

    INSERT INTO core.teacher_assignments (teacher_id, kindergarten_id, valid_from, valid_to, is_substitute)
    VALUES (v_teacher, v_kg, v_from, v_to, v_sub)
    RETURNING assignment_id INTO v_assignment;

    RETURN jsonb_build_object('ok', true, 'id', v_assignment, 'kindergarten_id', v_kg, 'note', v_note);
END $function$;

-- ---------------------------------------------------------------------
-- 6. התקשרויות: קריאה
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_engagements(p_auth_user_id uuid, p_school_year_id smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff record;
    v_year  smallint := p_school_year_id;
BEGIN
    SELECT * INTO v_staff FROM ops.staff_member(p_auth_user_id);
    IF v_staff.staff_user_id IS NULL THEN
        RAISE EXCEPTION 'not staff' USING ERRCODE = '42501';
    END IF;
    IF v_year IS NULL THEN
        SELECT y.school_year_id INTO v_year FROM ref.school_years y WHERE y.is_current;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM ref.school_years y WHERE y.school_year_id = v_year) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;

    RETURN jsonb_build_object(
        'staff', to_jsonb(v_staff),
        'school_year_id', v_year,
        'years', (SELECT jsonb_agg(jsonb_build_object('school_year_id', y.school_year_id, 'name', y.hebrew_name,
                                                     'is_current', y.is_current) ORDER BY y.school_year_id DESC)
                    FROM ref.school_years y),
        'domains', (SELECT jsonb_agg(jsonb_build_object('domain_id', d.domain_id, 'name', d.name_he) ORDER BY d.name_he)
                      FROM ref.activity_domains d WHERE d.is_active),
        'types', (SELECT jsonb_agg(jsonb_build_object('engagement_type_id', t.engagement_type_id, 'code', t.code,
                                                     'name', t.name_he,
                                                     'requires_supervisor_approval', t.requires_supervisor_approval)
                                   ORDER BY t.engagement_type_id)
                    FROM ref.engagement_types t),
        'supervisors', coalesce((SELECT jsonb_agg(jsonb_build_object('supervisor_id', v.supervisor_id,
                                                                     'full_name', v.full_name) ORDER BY v.full_name)
                                   FROM core.supervisors v WHERE v.is_active), '[]'::jsonb),
        'suppliers', coalesce((SELECT jsonb_agg(jsonb_build_object('supplier_id', s.supplier_id, 'number', s.supplier_number,
                                                                   'name', s.name) ORDER BY s.name)
                                 FROM core.suppliers s WHERE s.is_active), '[]'::jsonb),
        'kindergartens', coalesce((SELECT jsonb_agg(jsonb_build_object('kindergarten_id', k.kindergarten_id,
                                                                       'code', k.kindergarten_code, 'name', k.name,
                                                                       'supervisor_id', k.supervisor_id)
                                                    ORDER BY k.name)
                                     FROM core.kindergartens k WHERE k.is_active), '[]'::jsonb),
        'engagements', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'engagement_id', e.engagement_id,
                       'school_year_id', e.school_year_id,
                       'supplier', jsonb_build_object('supplier_id', s.supplier_id, 'number', s.supplier_number,
                                                      'name', s.name, 'is_active', s.is_active),
                       'kindergarten', jsonb_build_object('kindergarten_id', k.kindergarten_id, 'code', k.kindergarten_code,
                                                          'name', k.name, 'is_active', k.is_active,
                                                          'supervisor_id', k.supervisor_id,
                                                          'is_manual_track', k.is_manual_track,
                                                          'is_mine', k.referent_staff_user_id = v_staff.staff_user_id),
                       'domain_id', e.domain_id,
                       'domain', d.name_he,
                       'engagement_type_id', e.engagement_type_id,
                       'engagement_type', t.name_he,
                       'requires_supervisor_approval', t.requires_supervisor_approval,
                       'supervisor_approval', CASE WHEN sa.supervisor_approval_id IS NULL THEN NULL ELSE
                           jsonb_build_object('supervisor_name', sv.full_name, 'approved_on', sa.approved_on,
                                              'notes', sa.notes) END,
                       'needs_supervisor_approval', t.requires_supervisor_approval AND e.supervisor_approval_id IS NULL,
                       'tariff', e.tariff_per_session,
                       'max_sessions', e.max_sessions,
                       'annual_budget', e.annual_budget,
                       'source_note', e.source_note,
                       'is_active', e.is_active,
                       'session_cap', u.session_cap,
                       'amount_cap', u.amount_cap,
                       'sessions_used', u.sessions_used,
                       'amount_used', u.amount_used,
                       'is_blocked', u.is_blocked,
                       'reports', (SELECT count(*) FROM ops.reports r WHERE r.engagement_id = e.engagement_id))
                   ORDER BY e.is_active DESC, s.name, k.name, d.name_he)
              FROM core.engagements e
              JOIN core.suppliers s        ON s.supplier_id = e.supplier_id
              JOIN core.kindergartens k    ON k.kindergarten_id = e.kindergarten_id
              JOIN ref.activity_domains d  ON d.domain_id = e.domain_id
              JOIN ref.engagement_types t  ON t.engagement_type_id = e.engagement_type_id
              JOIN core.vw_engagement_usage u ON u.engagement_id = e.engagement_id
              LEFT JOIN core.supervisor_approvals sa ON sa.supervisor_approval_id = e.supervisor_approval_id
              LEFT JOIN core.supervisors sv ON sv.supervisor_id = sa.supervisor_id
             WHERE e.school_year_id = v_year), '[]'::jsonb)
    );
END $function$;

-- ---------------------------------------------------------------------
-- 7. התקשרות: הוספה ועריכה
--    ספק, גן ושנה נקבעים בהוספה בלבד. שינוי תעריף לא משנה דיווחים שכבר נשלחו
--    (כל שורת דיווח שומרת את התעריף שלה ב-tariff_applied).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_save_engagement(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_id       integer := ops.j_int(p, 'engagement_id');
    v_year     integer := ops.j_int(p, 'school_year_id');
    v_supplier integer := ops.j_int(p, 'supplier_id');
    v_kg       integer := ops.j_int(p, 'kindergarten_id');
    v_domain   integer := ops.j_int(p, 'domain_id');
    v_type     integer := ops.j_int(p, 'engagement_type_id');
    v_tariff   numeric := ops.j_num(p, 'tariff');
    v_max      integer := ops.j_int(p, 'max_sessions');
    v_budget   numeric := ops.j_num(p, 'annual_budget');
    v_note     text    := ops.j_text(p, 'source_note', 300);
    v_active   boolean := ops.j_bool(p, 'is_active', true);
    v_old      record;
    v_used     record;
BEGIN
    PERFORM ops.staff_actor(p_auth_user_id);

    IF v_id IS NOT NULL THEN
        SELECT * INTO v_old FROM core.engagements e WHERE e.engagement_id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
        v_year := v_old.school_year_id;
        v_supplier := v_old.supplier_id;
        v_kg := v_old.kindergarten_id;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM ref.school_years y WHERE y.school_year_id = v_year) THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM core.suppliers s WHERE s.supplier_id = v_supplier AND s.is_active) THEN
            RETURN ops.fail('יש לבחור ספק פעיל.');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM core.kindergartens k WHERE k.kindergarten_id = v_kg AND k.is_active) THEN
            RETURN ops.fail('יש לבחור גן פעיל.');
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM ref.activity_domains d WHERE d.domain_id = v_domain)
       OR NOT EXISTS (SELECT 1 FROM ref.engagement_types t WHERE t.engagement_type_id = v_type) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF v_tariff IS NULL OR v_tariff <= 0 OR v_tariff > 5000 OR v_tariff <> round(v_tariff, 2) THEN
        RETURN ops.fail('התעריף למפגש צריך להיות בין 1 ל-5,000 ₪.');
    END IF;
    IF v_max IS NULL OR v_max NOT BETWEEN 1 AND 500 THEN
        RETURN ops.fail('תקרת המפגשים צריכה להיות מספר שלם בין 1 ל-500.');
    END IF;
    IF v_budget IS NULL OR v_budget <= 0 OR v_budget > 1000000 OR v_budget <> round(v_budget, 2) THEN
        RETURN ops.fail('התקרה הכספית צריכה להיות בין 1 ל-1,000,000 ₪.');
    END IF;

    IF v_active AND EXISTS (SELECT 1 FROM core.engagements e
                             WHERE e.school_year_id = v_year AND e.supplier_id = v_supplier
                               AND e.kindergarten_id = v_kg AND e.domain_id = v_domain
                               AND e.engagement_type_id = v_type AND e.is_active
                               AND e.engagement_id IS DISTINCT FROM v_id) THEN
        RETURN ops.fail('כבר יש התקשרות פעילה לאותו ספק, גן, תחום וסוג בשנה הזו. אפשר לערוך אותה במקום להוסיף חדשה.');
    END IF;

    IF v_id IS NOT NULL THEN
        -- תקרה שיורדת מתחת למה שכבר דווח: מותר, אבל ההתקשרות תיחסם לדיווחים חדשים
        SELECT u.sessions_used, u.amount_used INTO v_used FROM core.vw_engagement_usage u WHERE u.engagement_id = v_id;
        UPDATE core.engagements
           SET domain_id = v_domain, engagement_type_id = v_type, tariff_per_session = v_tariff,
               max_sessions = v_max, annual_budget = v_budget, source_note = v_note, is_active = v_active
         WHERE engagement_id = v_id;
        RETURN jsonb_build_object('ok', true, 'id', v_id,
                                  'below_usage', v_max < v_used.sessions_used OR v_budget < v_used.amount_used);
    END IF;

    INSERT INTO core.engagements (school_year_id, supplier_id, kindergarten_id, domain_id, engagement_type_id,
                                  tariff_per_session, max_sessions, annual_budget, source_note, is_active)
    VALUES (v_year, v_supplier, v_kg, v_domain, v_type, v_tariff, v_max, v_budget, v_note, v_active)
    RETURNING engagement_id INTO v_id;

    RETURN jsonb_build_object('ok', true, 'id', v_id, 'below_usage', false);
END $function$;

-- ---------------------------------------------------------------------
-- 8. תיעוד אישור מפקחת להתקשרות חד פעמית / תוספת מיתרה
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.staff_record_supervisor_approval(p_auth_user_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff_id   integer;
    v_engagement integer := ops.j_int(p, 'engagement_id');
    v_supervisor integer := ops.j_int(p, 'supervisor_id');
    v_on         date    := ops.j_date(p, 'approved_on');
    v_notes      text    := ops.j_text(p, 'notes', 450);
    v_today      date    := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
    v_id         integer;
BEGIN
    v_staff_id := ops.staff_actor(p_auth_user_id);

    IF NOT EXISTS (SELECT 1 FROM core.engagements e WHERE e.engagement_id = v_engagement) THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;
    IF v_supervisor IS NULL OR NOT EXISTS (SELECT 1 FROM core.supervisors s WHERE s.supervisor_id = v_supervisor) THEN
        RETURN ops.fail('יש לבחור את המפקחת שאישרה.');
    END IF;
    IF v_on IS NULL OR v_on > v_today OR v_on < v_today - 730 THEN
        RETURN ops.fail('יש לבחור את תאריך האישור. הוא לא יכול להיות בעתיד.');
    END IF;

    INSERT INTO core.supervisor_approvals (supervisor_id, approved_on, recorded_by_staff_user_id, notes)
    VALUES (v_supervisor, v_on, v_staff_id, v_notes)
    RETURNING supervisor_approval_id INTO v_id;

    UPDATE core.engagements SET supervisor_approval_id = v_id WHERE engagement_id = v_engagement;

    RETURN jsonb_build_object('ok', true, 'id', v_engagement);
END $function$;

-- ---------------------------------------------------------------------
-- 9. קישור לחשבונות כניסה שכבר קיימים
--    SECURITY DEFINER כי היא קוראת את auth.users. לא מקבלת קלט ולא מחזירה פרטים.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION access.link_pending_auth_users()
 RETURNS integer
 LANGUAGE plpgsql
 VOLATILE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_n integer := 0;
    v_c integer;
BEGIN
    PERFORM set_config('app.actor', 'SYSTEM:auth-link', true);
    UPDATE core.teachers t SET auth_user_id = u.id
      FROM auth.users u
     WHERE t.is_active AND t.auth_user_id IS NULL AND u.phone IS NOT NULL
       AND access.to_e164(t.mobile_phone) = u.phone
       AND NOT EXISTS (SELECT 1 FROM core.teachers t2 WHERE t2.auth_user_id = u.id);
    GET DIAGNOSTICS v_c = ROW_COUNT; v_n := v_n + v_c;

    UPDATE core.supplier_contacts c SET auth_user_id = u.id
      FROM auth.users u
     WHERE c.is_active AND c.auth_user_id IS NULL AND u.phone IS NOT NULL
       AND access.to_e164(c.mobile_phone) = u.phone;
    GET DIAGNOSTICS v_c = ROW_COUNT; v_n := v_n + v_c;

    UPDATE core.staff_users s SET auth_user_id = u.id
      FROM auth.users u
     WHERE s.is_active AND s.auth_user_id IS NULL AND u.email IS NOT NULL
       AND lower(s.email) = lower(u.email)
       AND NOT EXISTS (SELECT 1 FROM core.staff_users s2 WHERE s2.auth_user_id = u.id);
    GET DIAGNOSTICS v_c = ROW_COUNT; v_n := v_n + v_c;

    RETURN v_n;
END $function$;

-- ---------------------------------------------------------------------
-- 10. הרשאות: רק צד השרת
-- ---------------------------------------------------------------------
DO $$
DECLARE
    f text;
    fns text[] := ARRAY[
        'ops.j_text(jsonb, text, integer)',
        'ops.j_int(jsonb, text)',
        'ops.j_num(jsonb, text)',
        'ops.j_bool(jsonb, text, boolean)',
        'ops.j_date(jsonb, text)',
        'ops.normalize_mobile(text)',
        'ops.mask_phone(text)',
        'ops.staff_actor(uuid)',
        'ops.fail(text)',
        'access.staff_directory(uuid)',
        'access.staff_save_supplier(uuid, jsonb)',
        'access.staff_save_contact(uuid, jsonb)',
        'access.staff_save_kindergarten(uuid, jsonb)',
        'access.staff_save_teacher(uuid, jsonb)',
        'access.staff_engagements(uuid, smallint)',
        'access.staff_save_engagement(uuid, jsonb)',
        'access.staff_record_supervisor_approval(uuid, jsonb)',
        'access.link_pending_auth_users()'];
BEGIN
    FOREACH f IN ARRAY fns LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
