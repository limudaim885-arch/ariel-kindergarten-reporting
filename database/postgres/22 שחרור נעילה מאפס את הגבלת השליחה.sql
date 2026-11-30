/* =====================================================================
   22_unlock_resets_send_limit.sql  |  PostgreSQL (Supabase)
   שחרור נעילה מאפס גם את הגבלת שליחת הקודים
   ---------------------------------------------------------------------
   הבעיה (30.11): אחרי שחרור נעילה המשתמש עדיין לא יכול להיכנס. בזמן הניסיונות
   הוא ביקש כמה קודים, ו-access.can_send_otp חוסמת שליחה אחרי OtpMaxSendsPerHour
   (5) קודים בשעה האחרונה. כך שגם אחרי השחרור הקוד לא נשלח עד שעוברת שעה.

   1. עמודה חדשה access.phone_lockouts.sends_counted_after: מספר ההודעה
      האחרונה ב-ops.notifications ברגע השחרור. נספרות רק הודעות אחריה
      (לפי מספר ולא לפי זמן, כדי ששליחה באותה שנייה של השחרור תיספר נכון).
   2. access.can_send_otp סופרת רק קודים מהשעה האחרונה שנשלחו אחרי השחרור.
   3. access.unlock_phone מעדכנת את sends_counted_after ברגע השחרור.
   4. ניידים ששוחררו לפני המיגרציה: נספרות רק הודעות שנשלחו אחרי השחרור שלהם.

   הגבלת הקצב של השרת (5 בקשות קוד ב-10 דקות מאותה כתובת IP) ושל Supabase Auth
   לא משתנות כאן.
   רק service_role. להריץ אחרי 21. אפשר להריץ שוב בלי נזק.
   ===================================================================== */

BEGIN;

-- 1. מאיזו הודעה סופרים שליחות
ALTER TABLE access.phone_lockouts ADD COLUMN IF NOT EXISTS sends_counted_after bigint NULL;

-- 4. ניידים ששוחררו לפני המיגרציה: ההודעה האחרונה שנשלחה לפני השחרור
UPDATE access.phone_lockouts l
   SET sends_counted_after = coalesce((SELECT max(n.notification_id) FROM ops.notifications n
                                        WHERE n.destination = l.mobile_phone AND n.created_at <= l.unlocked_at), 0)
 WHERE l.unlocked_at IS NOT NULL AND l.sends_counted_after IS NULL;

-- 2. הגבלת שליחה: רק קודים מהשעה האחרונה, ואחרי השחרור האחרון
CREATE OR REPLACE FUNCTION access.can_send_otp(p_phone text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT access.phone_locked_until(p_phone) IS NULL
       AND (SELECT count(*) FROM ops.notifications n
            WHERE n.purpose = 'OTP' AND n.destination = access.to_local(p_phone)
              AND n.created_at > now() - interval '1 hour'
              AND n.notification_id > coalesce((SELECT l.sends_counted_after FROM access.phone_lockouts l
                                                 WHERE l.mobile_phone = access.to_local(p_phone)), 0))
           < ref.setting_int('OtpMaxSendsPerHour', 5)
$$;

-- 3. שחרור נעילה: כמו במיגרציה 10, ועכשיו גם מאפס את ספירת השליחות
CREATE OR REPLACE FUNCTION access.unlock_phone(p_phone text, p_staff_user_id int) RETURNS boolean
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_ph   text := access.to_local(p_phone);
    v_was  boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM core.staff_users s JOIN ref.staff_roles r ON r.role_id = s.role_id
                   WHERE s.staff_user_id = p_staff_user_id AND s.is_active AND r.code IN ('ADMIN','REFERENT')) THEN
        RAISE EXCEPTION 'אין הרשאה לשחרר נעילה';
    END IF;

    UPDATE access.phone_lockouts
       SET locked_until = NULL, failed_attempts = 0, code_failed_attempts = 0, window_started_at = NULL,
           unlocked_by_staff_user_id = p_staff_user_id, unlocked_at = now(),
           sends_counted_after = coalesce((SELECT max(n.notification_id) FROM ops.notifications n), 0)
     WHERE mobile_phone = v_ph
    RETURNING true INTO v_was;

    INSERT INTO audit.action_log (actor_type, actor_id, action, entity_name, details)
    VALUES ('STAFF', p_staff_user_id, 'PHONE_UNLOCK', 'phone',
            jsonb_build_object('phone', left(v_ph,3) || '-***' || right(v_ph,4)));
    RETURN coalesce(v_was, false);
END $$;

DO $$
DECLARE
    f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['access.can_send_otp(text)', 'access.unlock_phone(text, integer)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END $$;

COMMIT;
