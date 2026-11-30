/* =====================================================================
   19_staff_import.sql  |  PostgreSQL (Supabase)
   ייבוא התקשרויות מקובץ אקסל במסך הרפרנטית
   ---------------------------------------------------------------------
   access.staff_import_engagements(auth_user_id, school_year_id, rows, apply, file_name)
       rows: מערך שורות מהקובץ (כל הערכים כטקסט), כפי שהשרת קרא אותן.
       apply = false: בדיקה בלבד. שום דבר לא נשמר.
       apply = true : אותה בדיקה, ואז שמירה של השורות התקינות ושל השורות עם
                      אזהרה, ברישום אחד ב-stg.import_batches, ושורות שנדחו
                      ב-stg.rejected_rows. הכול בטרנזקציה אחת.

   העיקרון, כמו בסקריפט ה-Python: כפילות או ערך לא בטוח לא נכנסים.
   סטטוס לכל שורה:
       ok   : תיכנס כמו שהיא.
       warn : תיכנס, עם הערה (למשל נייד גננת חסר, או שדרוש אישור מפקחת).
       skip : ההתקשרות כבר קיימת. לא משנים אותה (עורכים במסך ההתקשרות).
       bad  : נדחית, עם הסיבה.
   מה נוצר: ספק וגן חדשים, איש קשר ראשון לספק בלי איש קשר, גננת ושיבוץ לגן
   בלי גננת, וההתקשרות. ספק או גן קיימים לא משתנים.

   הרשאות: מנהלת מערכת ורפרנטית. רק service_role. להריץ אחרי 18. אפשר להריץ שוב.
   ===================================================================== */

BEGIN;

-- מספר מטקסט: "1,200", "₪ 200", "200.5". NULL אם ריק, -1 אם לא מספר.
CREATE OR REPLACE FUNCTION ops.import_number(p text)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE
               WHEN v = '' THEN NULL
               WHEN v ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' THEN v::numeric
               WHEN v ~ '^[0-9]{1,9}\.0+$' THEN round(v::numeric)
               ELSE -1 END
      FROM (SELECT regexp_replace(coalesce(p, ''), '[\s,₪]', '', 'g') AS v) x;
$function$;

CREATE OR REPLACE FUNCTION access.staff_import_engagements(
    p_auth_user_id   uuid,
    p_school_year_id smallint,
    p_rows           jsonb,
    p_apply          boolean,
    p_file_name      text)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO ''
AS $function$
DECLARE
    v_staff_id  integer;
    v_today     date := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
    v_file      text := left(coalesce(nullif(btrim(p_file_name), ''), 'ייבוא'), 200);
    r           jsonb;
    v_line      integer;
    -- ערכי השורה
    v_sup_no    text;  v_sup_name text;  v_contact text;  v_contact_phone_in text;  v_contact_phone text;
    v_code      text;  v_kg_name  text;  v_teacher text;  v_teacher_phone_in text;  v_teacher_phone text;
    v_domain_in text;  v_type_in  text;
    v_tariff    numeric; v_max numeric; v_budget numeric;
    -- תוצאה
    v_status    text;  v_reason text;  v_notes text[];
    v_sup_id    integer; v_kg_id integer; v_domain_id smallint; v_type record; v_teacher_id integer;
    v_existing_name text;
    v_is_new_sup boolean; v_is_new_kg boolean;
    v_key       text;
    v_seen      jsonb := '{}'::jsonb;   -- מפתח התקשרות -> שורה ראשונה בקובץ
    v_new_sup   jsonb := '{}'::jsonb;   -- ספק חדש בקובץ: מספר -> שם
    v_new_kg    jsonb := '{}'::jsonb;   -- גן חדש בקובץ: סמל -> שם
    v_out       jsonb := '[]'::jsonb;
    v_counts    jsonb := jsonb_build_object('ok', 0, 'warn', 0, 'skip', 0, 'bad', 0);
    v_batch     integer;
    v_rejected  jsonb := '[]'::jsonb;
BEGIN
    v_staff_id := ops.staff_actor(p_auth_user_id);

    IF NOT EXISTS (SELECT 1 FROM ref.school_years y WHERE y.school_year_id = p_school_year_id)
       OR p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array'
       OR jsonb_array_length(p_rows) > 2000 THEN
        RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
    END IF;

    FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
        IF jsonb_typeof(r) <> 'object' THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        END IF;
        v_line          := ops.j_int(r, 'line');
        v_sup_no        := regexp_replace(coalesce(ops.j_text(r, 'supplier_number', 40), ''), '(\.0+)?$|[^0-9]', '', 'g');
        v_sup_name      := ops.j_text(r, 'supplier_name', 150);
        v_contact       := ops.j_text(r, 'contact_name', 100);
        v_contact_phone_in := ops.j_text(r, 'contact_phone', 40);
        v_contact_phone := ops.normalize_mobile(regexp_replace(coalesce(v_contact_phone_in, ''), '^5', '05'));
        v_code          := regexp_replace(coalesce(ops.j_text(r, 'kindergarten_code', 40), ''), '(\.0+)?$|[^0-9]', '', 'g');
        v_kg_name       := ops.j_text(r, 'kindergarten_name', 100);
        v_teacher       := ops.j_text(r, 'teacher_name', 100);
        v_teacher_phone_in := ops.j_text(r, 'teacher_phone', 40);
        v_teacher_phone := ops.normalize_mobile(regexp_replace(coalesce(v_teacher_phone_in, ''), '^5', '05'));
        v_domain_in     := ops.j_text(r, 'domain', 60);
        v_type_in       := ops.j_text(r, 'engagement_type', 60);
        v_tariff        := ops.import_number(ops.j_text(r, 'tariff', 40));
        v_max           := ops.import_number(ops.j_text(r, 'max_sessions', 40));
        v_budget        := ops.import_number(ops.j_text(r, 'annual_budget', 40));

        v_status := 'ok'; v_reason := NULL; v_notes := ARRAY[]::text[];
        v_sup_id := NULL; v_kg_id := NULL; v_domain_id := NULL; v_teacher_id := NULL;

        SELECT d.domain_id INTO v_domain_id FROM ref.activity_domains d
         WHERE d.is_active AND d.name_he = v_domain_in;
        SELECT t.* INTO v_type FROM ref.engagement_types t
         WHERE (v_type_in IS NULL AND t.code = 'ANNUAL') OR t.name_he = v_type_in OR t.code = upper(v_type_in);

        -- ---- דחייה: ערך חסר או לא בטוח ----
        IF v_line IS NULL THEN
            RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
        ELSIF v_sup_no !~ '^[0-9]{5,10}$' THEN
            v_reason := 'מספר ספק חסר או לא תקין (5 עד 10 ספרות)';
        ELSIF v_sup_name IS NULL THEN
            v_reason := 'שם ספק חסר';
        ELSIF v_code !~ '^[0-9]{6}$' THEN
            v_reason := 'סמל גן חסר או לא בן 6 ספרות';
        ELSIF v_kg_name IS NULL THEN
            v_reason := 'שם גן חסר';
        ELSIF v_domain_id IS NULL THEN
            v_reason := 'תחום לא מוכר. צריך להיות אחד מהתחומים ברשימה שבקובץ הדוגמה';
        ELSIF v_type.engagement_type_id IS NULL THEN
            v_reason := 'סוג התקשרות לא מוכר';
        ELSIF v_tariff IS NULL OR v_tariff <= 0 OR v_tariff > 5000 THEN
            v_reason := 'תעריף חסר או לא תקין (1 עד 5,000 ₪)';
        ELSIF v_max IS NULL OR v_max <> round(v_max) OR v_max NOT BETWEEN 1 AND 500 THEN
            v_reason := 'תקרת מפגשים חסרה או לא תקינה (מספר שלם, 1 עד 500)';
        ELSIF v_budget IS NOT NULL AND (v_budget <= 0 OR v_budget > 1000000) THEN
            v_reason := 'תקרה כספית לא תקינה (1 עד 1,000,000 ₪)';
        END IF;
        -- כמה שמות באותו תא ("רחל ושרה", "רחל / שרה"): ההתקשרות נכנסת, הגננת לא משובצת.
        -- " ו" יכול להיות גם תחילת שם משפחה (וייס), ולכן זו הערה ולא דחייה.
        IF v_teacher ~ '[/,;+&]| ו[א-ת]' THEN
            v_teacher_phone := NULL;
            v_notes := v_notes || 'ייתכן שיש כמה גננות באותו תא, ולכן אף אחת לא שובצה. משבצים במסך הגן'::text;
        END IF;

        -- ---- ספק: קיים במסד, חדש בקובץ, או חדש ----
        IF v_reason IS NULL THEN
            SELECT s.supplier_id, s.name INTO v_sup_id, v_existing_name FROM core.suppliers s WHERE s.supplier_number = v_sup_no;
            IF v_new_sup ? v_sup_no AND v_new_sup ->> v_sup_no <> v_sup_name THEN
                v_reason := format('אותו מספר ספק מופיע בקובץ עם שם אחר (%s)', v_new_sup ->> v_sup_no);
            ELSIF v_sup_id IS NOT NULL AND NOT (v_new_sup ? v_sup_no) AND v_existing_name <> v_sup_name THEN
                v_reason := format('מספר הספק רשום במערכת לספק אחר (%s)', v_existing_name);
            END IF;
        END IF;

        -- ---- גן ----
        IF v_reason IS NULL THEN
            SELECT k.kindergarten_id, k.name INTO v_kg_id, v_existing_name FROM core.kindergartens k WHERE k.kindergarten_code = v_code;
            IF v_new_kg ? v_code AND v_new_kg ->> v_code <> v_kg_name THEN
                v_reason := format('אותו סמל גן מופיע בקובץ עם שם אחר (%s)', v_new_kg ->> v_code);
            ELSIF v_kg_id IS NOT NULL AND NOT (v_new_kg ? v_code) AND v_existing_name <> v_kg_name THEN
                v_notes := v_notes || format('שם הגן במערכת הוא "%s". נשאר השם הקיים', v_existing_name);
            END IF;
        END IF;

        -- ---- כפילות בקובץ, והתקשרות שכבר קיימת ----
        IF v_reason IS NULL THEN
            v_key := concat_ws('|', v_sup_no, v_code, v_domain_id, v_type.engagement_type_id);
            IF v_seen ? v_key THEN
                v_reason := format('כפילות: אותה התקשרות כבר מופיעה בשורה %s', v_seen ->> v_key);
            ELSE
                v_seen := v_seen || jsonb_build_object(v_key, v_line);
                IF v_sup_id IS NOT NULL AND v_kg_id IS NOT NULL AND EXISTS (
                       SELECT 1 FROM core.engagements e
                        WHERE e.school_year_id = p_school_year_id AND e.supplier_id = v_sup_id
                          AND e.kindergarten_id = v_kg_id AND e.domain_id = v_domain_id
                          AND e.engagement_type_id = v_type.engagement_type_id AND e.is_active) THEN
                    v_status := 'skip';
                    v_notes := ARRAY['ההתקשרות כבר קיימת במערכת ולא שונתה. שינוי תעריף או תקרה עושים במסך ההתקשרות'];
                END IF;
            END IF;
        END IF;

        IF v_reason IS NOT NULL THEN
            v_status := 'bad';
            v_notes := ARRAY[]::text[];
            v_rejected := v_rejected || jsonb_build_object('line', v_line, 'reason', v_reason, 'raw', r);
        ELSIF v_status <> 'skip' THEN
            -- ---- הערות: מה ייווצר ומה חסר ----
            v_is_new_sup := v_sup_id IS NULL AND NOT (v_new_sup ? v_sup_no);
            v_is_new_kg  := v_kg_id IS NULL AND NOT (v_new_kg ? v_code);
            IF v_is_new_sup THEN
                v_notes := v_notes || 'ספק חדש ייווצר'::text;
            END IF;
            IF v_is_new_kg THEN
                v_notes := v_notes || 'גן חדש ייווצר'::text;
            END IF;
            IF v_type.requires_supervisor_approval THEN
                v_notes := v_notes || 'ממתינה לאישור מפקחת לפני שאפשר לדווח'::text;
            END IF;
            IF v_contact_phone_in IS NOT NULL AND v_contact_phone IS NULL THEN
                v_notes := v_notes || 'נייד איש הקשר לא תקין, ולכן לא נוסף'::text;
            END IF;
            IF v_teacher IS NOT NULL AND v_teacher_phone IS NULL AND v_teacher !~ '[/,;+&]| ו[א-ת]' THEN
                v_notes := v_notes || 'אין נייד תקין לגננת, ולכן היא לא שובצה'::text;
            ELSIF v_teacher_phone IS NOT NULL AND v_kg_id IS NOT NULL AND NOT (v_new_kg ? v_code)
                  AND EXISTS (SELECT 1 FROM core.teacher_assignments a
                               WHERE a.kindergarten_id = v_kg_id AND (a.valid_to IS NULL OR a.valid_to >= v_today))
                  AND NOT EXISTS (SELECT 1 FROM core.teacher_assignments a
                                   JOIN core.teachers t ON t.teacher_id = a.teacher_id
                                  WHERE a.kindergarten_id = v_kg_id AND t.mobile_phone = v_teacher_phone
                                    AND (a.valid_to IS NULL OR a.valid_to >= v_today)) THEN
                v_notes := v_notes || 'בגן כבר משובצת גננת אחרת, ולכן הגננת מהקובץ לא נוספה. משבצים במסך הגן'::text;
            END IF;
            -- warn רק כשיש הערה שדורשת תשומת לב. "ייווצר" לבד היא מידע
            IF EXISTS (SELECT 1 FROM unnest(v_notes) n WHERE n NOT IN ('ספק חדש ייווצר', 'גן חדש ייווצר')) THEN
                v_status := 'warn';
            END IF;

            -- ---- שמירה ----
            IF p_apply THEN
                IF v_sup_id IS NULL THEN
                    INSERT INTO core.suppliers (supplier_number, name) VALUES (v_sup_no, v_sup_name)
                    RETURNING supplier_id INTO v_sup_id;
                END IF;
                IF v_contact_phone IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM core.supplier_contacts c WHERE c.supplier_id = v_sup_id AND c.is_active) THEN
                    INSERT INTO core.supplier_contacts (supplier_id, full_name, mobile_phone, is_primary)
                    VALUES (v_sup_id, coalesce(v_contact, v_sup_name), v_contact_phone, true);
                END IF;
                IF v_kg_id IS NULL THEN
                    INSERT INTO core.kindergartens (kindergarten_code, name) VALUES (v_code, v_kg_name)
                    RETURNING kindergarten_id INTO v_kg_id;
                END IF;
                IF v_teacher IS NOT NULL AND v_teacher_phone IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM core.teacher_assignments a
                                    WHERE a.kindergarten_id = v_kg_id
                                      AND (a.valid_to IS NULL OR a.valid_to >= v_today)) THEN
                    SELECT t.teacher_id INTO v_teacher_id FROM core.teachers t
                     WHERE t.mobile_phone = v_teacher_phone AND t.is_active;
                    IF v_teacher_id IS NULL THEN
                        INSERT INTO core.teachers (full_name, mobile_phone) VALUES (v_teacher, v_teacher_phone)
                        RETURNING teacher_id INTO v_teacher_id;
                    END IF;
                    INSERT INTO core.teacher_assignments (teacher_id, kindergarten_id, valid_from)
                    VALUES (v_teacher_id, v_kg_id, v_today);
                END IF;
                INSERT INTO core.engagements (school_year_id, supplier_id, kindergarten_id, domain_id, engagement_type_id,
                                              tariff_per_session, max_sessions, annual_budget, source_note, source_row_number)
                VALUES (p_school_year_id, v_sup_id, v_kg_id, v_domain_id, v_type.engagement_type_id,
                        round(v_tariff, 2), v_max::smallint, round(coalesce(v_budget, v_tariff * v_max), 2),
                        left('ייבוא: ' || v_file, 300), v_line);
            END IF;

            IF v_is_new_sup THEN
                v_new_sup := v_new_sup || jsonb_build_object(v_sup_no, v_sup_name);
            END IF;
            IF v_is_new_kg THEN
                v_new_kg := v_new_kg || jsonb_build_object(v_code, v_kg_name);
            END IF;
        END IF;

        v_counts := jsonb_set(v_counts, ARRAY[v_status], to_jsonb((v_counts ->> v_status)::int + 1));
        v_out := v_out || jsonb_build_object('line', v_line, 'status', v_status, 'reason', v_reason,
                                             'notes', to_jsonb(v_notes),
                                             'supplier', concat_ws(' ', v_sup_name, nullif(v_sup_no, '')),
                                             'kindergarten', concat_ws(' ', v_kg_name, nullif(v_code, '')),
                                             'domain', v_domain_in, 'tariff', v_tariff);
    END LOOP;

    IF p_apply THEN
        INSERT INTO stg.import_batches (source_files, imported_by, rows_read, rows_accepted, rows_rejected)
        VALUES (v_file, 'STAFF:' || v_staff_id, jsonb_array_length(p_rows),
                (v_counts ->> 'ok')::int + (v_counts ->> 'warn')::int, (v_counts ->> 'bad')::int)
        RETURNING import_batch_id INTO v_batch;
        INSERT INTO stg.rejected_rows (import_batch_id, source_file, source_row_number, entity, reason, raw_values)
        SELECT v_batch, v_file, (x ->> 'line')::int, 'התקשרות', left(x ->> 'reason', 300), x -> 'raw'
          FROM jsonb_array_elements(v_rejected) x;
    END IF;

    RETURN jsonb_build_object('ok', true, 'applied', p_apply, 'batch_id', v_batch,
                              'counts', v_counts, 'rows', v_out);
END $function$;

DO $$
DECLARE
    f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['ops.import_number(text)',
                             'access.staff_import_engagements(uuid, smallint, jsonb, boolean, text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
