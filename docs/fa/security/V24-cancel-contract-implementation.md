# V24 — پیاده‌سازی قرارداد Cancel در Membership

**شناسه سند:** LOT-SEC-V24-CANCEL-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی PostgreSQL واقعی)
**پیاده‌سازی:** Issue #171 — چرخه‌ی عمر مستند در header فایل V18 را کامل می‌کند
**مرتبط:** سخت‌سازی V23، کاراکتریزیشن P-13، سند طراحی مالک #172

## ۱. قرارداد

`private.cancel_member_change(p_change_id uuid, p_actor text, p_reason text DEFAULT NULL) RETURNS jsonb`

- **فقط پیشنهاددهنده** می‌تواند تغییر خودش را لغو کند (قرینه‌ی four-eyes: مالک، withdraw را انجام می‌دهد) — هر actor دیگری با `maker violation` رد می‌شود.
- **فقط تغییرات در انتظار** (`status = 'proposed'`) قابل withdraw هستند؛ تغییر تأییدشده باید توسط admin دیگری reject شود (رفتار V18/V23 حفظ شده).
- هم‌زمانی با approve/apply/reject زیر همان قفل advisory per-(tenant, product) که در V23 معرفی شد، سری‌سازی می‌شود — cancel رقابتی با approval دقیقاً یک وضعیت پایانی تولید می‌کند.
- reason اختیاری است ولی در صورت وجود ثبت می‌شود؛ `session_user` در جزئیات audit ثبت می‌شود (الگوی V23).

## ۲. لایه‌ها

| لایه | تغییر |
|---|---|
| Migration | `V24__membership_cancel_contract.sql` — یک تابع جدید SECURITY DEFINER + ownership/grant قرینه‌ی V18/V23 |
| سرویس | `MembershipAdminService.cancel(changeId, actor, reason?)` |
| Route | `POST /membership/changes/:id/cancel` (بدنه: `reason` اختیاری ≤ ۵۱۲؛ actor از subject نشست تأییدشده) |
| نگاشت خطا | `maker violation` و `not cancellable` مانند سایر گاردهای membership به HTTP 403 نگاشت می‌شوند |

## ۳. آنچه V24 تغییر نمی‌دهد

- semantics های approve/apply/reject دست‌نخورده‌اند (فقط four-eyes در reject از V23 و قفل V23 اعمال می‌شود).
- بدون تغییر schema: مقدار وضعیت `cancelled` قبلاً توسط check constraint فایل V18 مجاز بوده است.

## ۴. شواهد

- کل استک V1–V24 روی دیتابیس تازه‌ی PostgreSQL واقعی ۱۶.۲ بدون خطا اعمال می‌شود.
- `platform/test/membership.v24.cancel.pg.test.ts` (خودکفا، skip-guarded):
  - P24-01 فقط پیشنهاددهنده می‌تواند لغو کند؛ admin دیگر رد می‌شود — PASS
  - P24-02 تغییر تأییدشده دیگر توسط پیشنهاددهنده قابل withdraw نیست — PASS
  - P24-03 cancel رقابتی با approve به‌صورت هم‌زمان: دقیقاً یک وضعیت پایانی می‌برد، وضعیت DB سازگار — PASS
  - P24-04 تغییر لغوشده قابل approve/apply/reject نیست؛ audit دارای `session_user` — PASS
- سوئیت PGlite سرویس/روت `membership.admin.test.ts` با M9 توسعه یافت (قرارداد cancel انتها-به-انتها شامل رد وضعیت‌های پایانی) — M1–M9 همگی PASS.
- رگرسیون کامل: همه‌ی گروه‌های PGlite صفر شکست؛ PB suite ۱۴/۱۴؛ lane pg ۸/۸؛ batch-lease pg ۴/۴؛ سوئیت V23 با ۳/۳.
- پاریتی مستندات PASSED (۱۳۰ جفت، ۲۲۲ لینک).

## ۵. نکات عملیاتی

- تغییرات لغوشده برای جرم‌شناسی در جدول و audit (فقط-الحاق) می‌مانند؛ پایانی هستند و قابل بازگشایی نیستند — به‌جای آن، تغییر جدید پیشنهاد دهید.
- Route نیازمند subject نشست تأییدشده است؛ فراخوانی بدون احراز هویت پیش از رسیدن به سرویس با ۴۰۳ رد می‌شود.
