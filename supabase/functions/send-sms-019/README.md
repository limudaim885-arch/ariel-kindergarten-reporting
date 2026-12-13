# send-sms-019: שליחת קוד הכניסה ב-SMS דרך 019

Edge Function ש-Supabase Auth קורא לה (Send SMS Hook מסוג HTTPS) בכל פעם שספק או גננת מבקשים קוד כניסה.
היא מחליפה את ה-hook הזמני `access.send_sms_hook`, שמחזיר שגיאה "עדיין לא מחובר".

## מה הפונקציה עושה
1. בודקת חתימה (Standard Webhooks), כך שרק Supabase Auth יכול לקרוא לה.
2. ממירה את הנייד לפורמט של 019 (`972501234567` ← `0501234567`). נייד שאינו ישראלי נדחה.
3. שולחת ל-019 את ההודעה: "קוד הכניסה שלך למערכת דיווח הגנים של אריאל: 123456" (50 תווים, כלומר הודעה אחת).
4. מחזירה `{}` אם 019 החזירו `status: 0`, ואחרת שגיאה כללית. ביומן לא נרשמים הקוד והנייד המלא (רק 3 ספרות אחרונות).

אם 019 לא עונים תוך 4 שניות, הפונקציה מחזירה שגיאה, כי Supabase Auth מחכה ל-hook כ-5 שניות בלבד.

## סודות (Edge Function Secrets)
מגדירים ב-Supabase: Edge Functions > Secrets. לא בריפו ולא בקוד.

| שם | מה זה |
|---|---|
| `SEND_SMS_HOOK_SECRET` | נוצר במסך Authentication > Hooks (`v1,whsec_...`) |
| `SMS_019_USERNAME` | שם המשתמש בחשבון 019 |
| `SMS_019_TOKEN` | טוקן API מאתר 019: הגדרות > ניהול טוקנים > יצירת טוקן חדש. מוצג פעם אחת בלבד |
| `SMS_019_SOURCE` | שם השולח, עד 11 אותיות באנגלית או ספרות. ברירת מחדל: `Ariel`. צריך אישור של 019 (אחרת שגיאה 515) |
| `SMS_019_TEST_MODE` | `true` = שליחה לכתובת הבדיקות של 019 (`/api/test`), שלא שולחת באמת. מוחקים כשעוברים לייצור |

## הפעלה (אחרי שהחשבון ב-019 נפתח)
1. **פריסה:** `supabase functions deploy send-sms-019 --no-verify-jwt`
   (`--no-verify-jwt` נדרש כי Supabase Auth לא שולח JWT. ההגנה היא בדיקת החתימה.)
2. **Hook:** Authentication > Hooks > Send SMS hook > HTTPS, עם הכתובת
   `https://<project-ref>.supabase.co/functions/v1/send-sms-019`. לוחצים Generate Secret ושומרים את הסוד ב-`SEND_SMS_HOOK_SECRET`.
3. **סודות 019:** מכניסים את שאר הסודות מהטבלה. מתחילים עם `SMS_019_TEST_MODE=true`.
4. **בדיקה במצב בדיקה:** מבקשים קוד עם נייד אמיתי של הצוות, ובודקים ביומן הפונקציה שמופיע `sent to ***xxx (test mode)`.
5. **ייצור:** מוחקים את `SMS_019_TEST_MODE`, מבקשים קוד שוב ובודקים שה-SMS הגיע.
6. **ניקוי:** מיגרציה חדשה שמוחקת את `access.send_sms_hook` (רק אחרי שהשליחה דרך 019 עובדת).

מספרי הבדיקה (Test Phone Numbers, 050-0000xxx) ממשיכים לעבוד עם הקוד הקבוע, ו-Supabase לא שולח להם SMS.

**מומלץ:** באתר 019, בהגדרות החשבון, להפעיל בדיקת כתובות IP מורשות. ❌ לבדוק קודם אם ל-Edge Functions של Supabase יש כתובות IP קבועות. אם אין, לא להפעיל, כי השליחה תיחסם.

## בדיקות
```bash
node --experimental-strip-types --test supabase/functions/send-sms-019/lib.test.ts
```
(או `deno test supabase/functions/send-sms-019/lib.test.ts`)

## קודי שגיאה של 019 (עיקריים)
`0` נשלח · `3`/`10`/`11` טוקן לא תקין או שפג · `4`/`12` אין יתרה · `9` נייד לא תקין · `515` שם שולח לא מאושר · `50` IP לא מורשה.
הרשימה המלאה: https://docs.019sms.co.il/sms/errors-and-status.html
