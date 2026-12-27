# V31 — روت‌های Membership روی مسیر احرازشده tenant + دسترسی membership نقش‌های tenant

**شناسه سند:** LOT-SEC-V31-MEMBERSHIP-AUTH-PATH-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256، انتها-به-انتها از سطح HTTP)
**مرتبط:** baseline و hardening و قرارداد cancel ی membership ی V17/V18/V23/V24، V25 تا V31، LOT-OPS-006

## ۱. تغییرات

| جزء | رفتار |
|---|---|
| `membershipRoutes` | گزینه‌ی جدید `makeService(request)`: سرویس membership به‌ازای هر درخواست روی pool ی احرازشده‌ی همان درخواست (`request.tenantDb`) ساخته می‌شود — هر عملیات membership زیر هویت SCRAM خودِ tenant با GUC های دوگانه و RLS اجرا می‌شود. گزینه‌ی ثابت `service` برای مسیر pool مشترک باقی است (سازگار با عقب). |
| Migration ی V31 | (الف) پالیسی‌های RLS ی per-tenant روی `tenant_member_changes` و `membership_change_audit` (پالیسی‌های executor ی V18 فقط `TO ledger_executor` بودند — نقش per-tenant با هیچ پالیسی match نمی‌شد، fail-closed)؛ (ب) `provision_tenant_role` با GRANT های membership توسعه یافت: EXECUTE روی پنج تابع دامنه‌ی SECURITY DEFINER (propose/approve/apply/reject/cancel/list/member_ctx) + SELECT روی دو جدول شواهد؛ (ج) `creds_owner` دسترسی‌ها را WITH GRANT OPTION می‌گیرد؛ (د) بک‌فیل نقش‌های موجود. |

- گاردهای V18/V23 (self-grant، نقض maker، قفل‌شدگی، قرارداد cancel) درون توابع دامنه‌اند و بازیگر را از طریق `private.member_ctx()` از هویت نشست تأیید می‌کنند — migration هیچ دورزدنی اضافه نمی‌کند: نقش tenant فقط EXECUTE دارد، هرگز مالکیت نه؛ وضعیت همچنان محافظت‌شده است.
- گارد ادمین HTTP (`requireMembership` از طریق probe ی فقط-خواندنی membership) همچنان پیش از هر دسترسی داده اجرا می‌شود — نشست بدون عضویت ادمینِ ACTIVE در همان گارد با ۴۰۳ رد می‌شود، فارغ از اینکه DB چه اجازه‌ای می‌داد.

## ۲. یافته‌های قراردادی ثبت‌شده در سوئیت e2e

۱. **ایزولاسیون دولایه است:** tenant B بدون عضویت ادمین در گارد با ۴۰۳ رد می‌شود (لایه HTTP)؛ B-ادمینِ seed شده هم هیچ تغییری از A نمی‌بیند (لایه RLS). هر دو assert شده‌اند.
۲. **قرارداد cancel ی V24:** فقط تغییرات PENDING قابل پس‌گرفتن‌اند؛ تغییر لغوشده هرگز تأیید، اعمال یا رد نمی‌شود — از HTTP assert شده.
۳. **گارد self-grant:** ادمین نمی‌تواند برای subject خودش تغییر پیشنهاد دهد — از HTTP assert شده.
۴. نقض‌های enum/schema پیش از هر دسترسی به DB رد می‌شوند.

## ۳. شواهد

- `platform/test/membership.routes.e2e.pg.test.ts` (skip-guarded، DB ی تازه به‌ازای هر اجرا): P31-01 propose → approve (maker-checker، همان tenant) → apply → PASS · P31-02 ایزولاسیون دولایه (گارد ۴۰۳ + عدم دید RLS) → PASS · P31-03 گارد self-grant → PASS · P31-04 رد schema → PASS · P31-05 قرارداد cancel → PASS (۵/۵)
- رگرسیون: unit های membership با ۹ pass / صفر fail؛ V23 pg با ۳/۳؛ V24 cancel pg با ۴/۴ (روی کلاستر SCRAM واقعی از طریق PAYOUT_TEST_DATABASE_URL)؛ payout e2e با ۵/۵؛ ledger e2e با ۴/۴؛ server e2e با ۴/۴؛ registry با ۴/۴؛ credential pool با ۵/۵؛ issuance با ۶/۶؛ PB suite با ۱۴/۱۴.
- Migration ی V31 روی کلاستر تازه روی V1 تا V30 بدون خطا اعمال شد.

## ۴. نقطه‌عطف تکمیل مهاجرت

با V31، همه‌ی خانواده‌های روتِ tenant-facing (ledger، payout، membership) اکنون روی مسیر احرازشده اجرا می‌شوند — TenantPool ی مشترک فقط برای کانتکست‌های سیستمی/داخلی باقی است (scheduler، sweeper، relay).
