# V30 — روت‌های Payout روی مسیر احرازشده tenant + دسترسی payout نقش‌های tenant

**شناسه سند:** LOT-SEC-V30-PAYOUT-AUTH-PATH-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256، انتها-به-انتها از سطح HTTP)
**مرتبط:** V4 credential broker، baseline دامنه payout ی V6، V25 تا V28، LOT-PAYOUT-001-API

## ۱. تغییرات

| جزء | رفتار |
|---|---|
| `payoutRoutes` | گزینه‌ی جدید `makeService(request)`: سرویس payout به‌ازای هر درخواست روی pool ی احرازشده‌ی همان درخواست (`request.tenantDb`) ساخته می‌شود — هر عملیات payout زیر هویت SCRAM خودِ tenant با GUC های دوگانه و RLS اجرا می‌شود. گزینه‌ی ثابت `service` برای مسیر pool مشترک باقی است (سازگار با عقب). |
| Migration ی V30 | (الف) پالیسی‌های RLS ی per-tenant روی جداول payout (پالیسی‌های executor ی V6 فقط `TO ledger_executor` هستند — نقش per-tenant با هیچ پالیسی match نمی‌شود و FORCE RLS دسترسی را رد می‌کند، fail-closed)؛ (ب) `provision_tenant_role` با GRANT های payout توسعه یافت (جداول + دو تابع گذار SECURITY DEFINER)؛ (ج) بک‌فیل نقش‌های موجود؛ (د) `creds_owner` دسترسی‌های payout را WITH GRANT OPTION می‌گیرد تا provisioning بتواند دوباره GRANT کند. |

- شکل دسترسی‌ها آینه‌ی آن چیزی است که V6 به `ledger_executor` می‌دهد: SELECT/INSERT/UPDATE روی destinations و instructions، SELECT روی جداول شواهد (transitions، approvals). گذارهای وضعیت فقط از طریق `private.apply_*_transition` قابل‌دسترس می‌مانند (SECURITY DEFINER، مالک `ledger_owner`) — نقش tenant فقط EXECUTE دارد، هرگز مالکیت نه. تریگرهای immutable-state ی V6 همچنان نوشتن مستقیم را می‌بندند.
- هیچ چیز به PUBLIC داده نشده؛ هیچ GRANT یا پالیسی موجودی حذف یا تضعیف نشده. ایزولاسیون tenant با RLS و کلیدِ هویت نشست می‌ماند (`resolve_tenant_id`/`resolve_product_id` از `session_user`)، هرگز نه با GUC ی ارسالی کلاینت.

## ۲. اثبات‌های امنیتی (پروب روی کلاستر SCRAM واقعی، سپس تست‌های e2e)

۱. `session_user == current_user == lot_<tenant>_<product>` — عملیات زیر هویت خودِ tenant اجرا می‌شود.
۲. Tenant A مقصدی با هویت خودش می‌سازد؛ tenant B نمی‌تواند آن را بخواند (۴۰۴) در حالی که A هنوز می‌تواند (۲۰۰) — ایزولاسیون RLS از طریق مسیر احرازشده.
۳. نشست بدون GUC صفر ردیف payout می‌بیند (fail-closed).
۴. نقش tenant بدون credential ی صادرشده اصلاً نمی‌تواند لاگین کند (SCRAM ۲۸P01).
۵. چرخه‌ی کامل maker-checker (verify → approve → payout → submit → ack → settle) از سطح HTTP زیر هویت tenant اجرا می‌شود و گارد کفایتی برای submit های بی‌بودجه ۴۲۲ می‌دهد.

## ۳. شواهد

- `platform/test/payout.routes.e2e.pg.test.ts` (skip-guarded، DB ی تازه به‌ازای هر اجرا): P30-01 ایجاد + duplicate + تفاوت شبکه → PASS · P30-02 ایزولاسیون بین‌tenant از HTTP → PASS · P30-03 چرخه‌ی کامل با maker-checker و settle → PASS · P30-04 گارد کفایتی ۴۲۲ → PASS · P30-05 خطای schema ی ۴۰۰ پیش از DB → PASS (۵/۵)
- Migration ی V30 روی کلاستر تازه روی V1 تا V25 بدون خطا اعمال شد؛ اثبات‌های ۱ تا ۵ بالا روی همان کلاستر ثبت شدند.
- رگرسیون: unit های payout با ۳۱/۳۱؛ ledger e2e با ۴/۴؛ server e2e با ۴/۴؛ pool registry با ۴/۴؛ credential pool با ۵/۵؛ issuance با ۶/۶؛ PB suite صفر شکست.

## ۴. نکته‌ی طراحی — maker-checker بین tenant ها

گارد maker-checker بازیگرها (subject های نشست) را درون یک tenant مقایسه می‌کند: دو نشست از یک tenant نقش maker و checker را بازی می‌کنند. نشست tenant دوم هرگز نباید بتواند شیء tenant دیگری را تأیید کند — حتی دیدنش هم نمی‌تواند (P30-02).
