# V23 — پیاده‌سازی سخت‌سازی Membership

**شناسه سند:** LOT-SEC-V23-HARDENING-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی PostgreSQL واقعی)
**پیاده‌سازی:** LOT-SEC-V18-HARDENING-001 (سند طراحی مالک، PR #172) — دامنه‌ی جزئی، see below
**مرتبط:** کاراکتریزیشن P-13، PR #169، Issueهای #170/#171/#144

## ۱. آنچه V23 می‌بندد

| یافته | شکاف | اصلاح در V23 |
|---|---|---|
| P13-01 | پیشنهاددهنده می‌توانست تغییر در انتظار خودش را reject کند (`reject_member_change` هرگز `proposed_by` را با actor مقایسه نمی‌کرد) | Four-eyes در reject: rejector باید از proposer متفاوت باشد — قرینه‌ی approve |
| P13-03 | گارد lockout شمارش adminهای فعال را بدون قفل مشترک انجام می‌داد؛ دو apply هم‌زمان می‌توانستند همه‌ی adminها را لغو کنند | قفل advisory تراکنشی قطعی به‌ازای هر (tenant, product) (`private.membership_lock_key`) در `propose_member_change` و `apply_member_change` پیش از گارد + اثر؛ بازبینی گارد زیر قفل |
| P13-02 | actor پارامتر متنی است؛ LOGIN دارای capability می‌تواند admin دیگری را به‌عنوان actor ادعا کند | **کشف، نه پیشگیری:** هر فراخوانی تغییردهنده `session_user` را در کنار actor ادعاشده در `membership_change_audit` ثبت می‌کند |

## ۲. آنچه V23 ادعا نمی‌کند

- Bind کامل Actor→Principal (بند §2.3 سند طراحی) نیازمند کار هویت نشست در credential-broker است — همچنان باز.
- قرارداد Cancel (#171) در اینجا پیاده‌سازی نشده است.
- `reject_member_change` همچنان reject تغییر `approved` را می‌پذیرد (رفتار V18 حفظ شده).

## ۳. نکات پیاده‌سازی

- فقط additive: `CREATE OR REPLACE` روی تابع‌های V18 + یک helper جدید immutable؛ امضاها بدون تغییر؛ schema بدون تغییر؛ grantها دقیقاً حفظ شده‌اند.
- کلید قفل: `abs(hashtextextended(...))::numeric % 2^61-1` — مثبت، متمایز به‌ازای هر (tenant, product)، در محدوده‌ی bigint (نسخه‌ی اولیه‌ی ماسک کلیدها را به‌هم می‌ریخت؛ اصلاح و تمایز راستی‌آزمایی شد).
- جزئیات audit اکنون `session_user` را هم دارد (در تست‌ها `postgres`) تا جرم‌شناسی actor جعلی ممکن شود.

## ۴. شواهد

- کل استک V1–V21 + V23 روی دیتابیس تازه‌ی PostgreSQL واقعی ۱۶.۲ بدون خطا اعمال می‌شود.
- `platform/test/membership.v23.pg.test.ts` (خودکفا؛ خودش استک را اعمال می‌کند؛ بدون `PAYOUT_TEST_DATABASE_URL` skip می‌شود):
  - P23-01 رد self-reject توسط proposer، موفقیت reject توسط admin دیگر — PASS
  - P23-02 دو apply هم‌زمان از دو revoke تأییدشده: دقیقاً یکی موفق، دقیقاً یکی به گارد lockout می‌خورد، دقیقاً یک admin فعال باقی می‌ماند — PASS
  - P23-03 ثبت `session_user` در جزئیات audit؛ رد reject بدون reason — PASS
- رگرسیون کامل PGlite: صفر شکست در همه‌ی گروه‌ها؛ PB suite ۱۴/۱۴؛ lane pg ۸/۸؛ batch-lease pg ۴/۴.

## ۵. نکات عملیاتی

- قفل advisory تغییرات membership را به‌ازای هر tenant/product سری‌سازی می‌کند — اثر توان عملیاتی برای عملیات admin ناچیز است.
- کوئری جرم‌شناسی برای بازبینی actor جعلی:
  `SELECT change_id, event, actor, detail->>'session_user' FROM membership_change_audit WHERE actor <> (detail->>'session_user');` (قرینه، نه اثبات — actorها رشته‌ی subject مبهم هستند، نه نقش دیتابیس.)
