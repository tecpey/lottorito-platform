# زمان‌بند رله Outbox نسخهٔ ۱ (fan-out ی per-tenant ی روی ی رجیستری ی tenant ها)

**شناسه سند:** LOT-ENG-OB-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (PR ی در ی انتظار ی merge) | **Migration:** V40 — دسترسی ی outbox ی به ی هویت ی tenant

## هدف

بستن ی آخرین ی حلقه ی دستی (یافته ی ممیزی ی مرحله ی ۴۶): قرارداد ی رله ی outbox (`claim → publish ی بیرون ی تراکنش → fenced ack/nack`، at-least-once + idempotency ی consumer-inbox، OB-3/LDR-100) اکنون با ی حلقه ی خود-زمان‌بند ی fan-out ی رانده ی می‌شود — هر ی tick ی رجیستری ی tenant ها ی پلتفرم ی را ی می‌خواند و ی بدنه ی رله را ی per-tenant ی داخل ی context ی تازه ی AsyncLocalStorage ی اجرا ی می‌کند. بدون ی نیاز ی به ی فراخوانی ی route.

## مبنای ی پژوهش (دیپ‌سرچ ی دسامبر ی ۲۰۲۶)

- **go-bricks Relay:** fan-out ی per-tenant ی با ی جداسازی ی خطای ی per-tenant — «یک ی tenant ی ناسالم ی بقیه ی را ی مسدود ی نمی‌کند».
- **btravstack:** هر ی claim ی یک ی اتصال ی pooled ی را ی برای ی کل ی batch ی نگه ی می‌دارد؛ replica ها ی به ی نوبت ی می‌گیرند ی نه ی مسابقه.
- **ASI ی outbox ی governance:** claim-leasing ی قبل ی از ی emission؛ «یک ی worker ی فعال ی per ی partition» ی به‌عنوان ی پیش‌فرض ی امن.
- **babushkai:** claim ی قبل ی از ی I/O ی شبکه ی commit ی می‌شود؛ تکمیل ی مشروط ی به ی نسل ی جاری ی (fenced ی finalize).

## قرارداد ی زمان‌بند

- **حلقه ی خود-زمان‌بند** (آینه ی rail-scheduler، LDR-130): انتظار ی بعدی ی فقط ی بعد از ی END ی چرخه ی قبلی ی شروع ی می‌شود — بدون ی overlap؛ هر ی بدنه ی per-tenant ی try/catch ی می‌شود تا ی شکست ی یک ی tenant ی هرگز ی حلقه ی را ی نکشد.
- **مرز ی تزریق:** فراخوان ی `makeRelay(ctx)` + `makePublisher(ctx)` ی را ی تأمین ی می‌کند — production همان ی کارخانه‌های ی HTTP ی را ی استفاده ی می‌کند (استخر ی مشترک، ی بدون ی re-mint ی اعتبارنامه).
- **سیم‌کشی ی lifecycle** (`wireOutboxRelayScheduler`، آینه ی LDR-133): ی فراخوانی ی بین ی `buildServer()` و ی اولین ی درخواست؛ `onClose` ی signal ی را ی abort ی می‌کند؛ کلید ی قطع ی `OUTBOX_RELAY_DISABLED=1`؛ ی interval ی env `OUTBOX_RELAY_INTERVAL_SECONDS` (پیش‌فرض ی ۱۵، ی محدوده ی ۵..۳۶۰۰).
- **میان‌بر ی tenant ی تخلیه‌شده:** tenant ی بدون ی ایونت ی pending ی یک ی batch ی no-op ی اجرا ی می‌کند و ی متوقف ی می‌شود (G18-03).

## V40 — دسترسی ی outbox ی به ی هویت ی tenant (بستن ی سه ی شکاف ی P1)

هر ی سه ی توسط ی e2e ی G18 ی یافت ی شدند:

1. **EXECUTE ی claim/ack/nack ی** فقط ی به ی `lottorito_app`/`outbox_executor` ی grant ی شده ی بود (V3/V16) — tenant role ها ی به ی «permission ی denied» ی می‌خوردند. V40 ی EXECUTE ی را ی به ی tenant role ها ی می‌دهد (حلقه ی retroactive + provisioned ی برای ی role های ی آینده).
2. **outbox_delivery_state ی هیچ ی policy ی tenant-login ی نداشت** — `ledger_outbox` ی دارد (V4) ولی ی delivery_state ی فقط ی policy های ی role-specific ی executor ی داشت؛ tenant role ی روی ی جدول ی FORCE RLS ی بدون ی policy ی منطبق ی هیچ ی ردیفی ی نمی‌بیند (fail-closed). V40 ی policy های ی `_tenant_login` ی SELECT+UPDATE ی با ی `resolve_tenant_id()/resolve_product_id()` ی می‌افزاید — ی session_user-verified ی و ی ضد-جعل.
3. **hardening ی هویت ی claim/ack/nack:** ی توابع ی اکنون ی هویت ی session ی را ی راستی‌آزمایی ی می‌کنند — ی session ی SCRAM ی tenant ی tenant/product ی را ی از ی role map ی می‌گیرد (قرارداد ی V4)، ی GUC ی جعلی ی `app.tenant_id` ی نادیده ی گرفته ی می‌شود؛ ی session های ی management-scope ی مسیر ی GUC ی قبلی ی را ی حفظ ی می‌کنند.

همچنین: **provision_tenant_role ی باید ی از ی آخرین ی بدنه ی (V37) ی بازسازی ی شود** — ی draft ی مبتنی ی بر ی V30 ی بی‌صدا ی grant های ی `payout_rail_events` ی را ی حذف ی و ی تست‌های ی rail ی را ی شکست؛ با ی رگرسیون ی گرفته ی شد و ی قبل ی از ی PR ی تعمیر ی شد.

## تست‌ها (e2e ی روی ی PostgreSQL ی واقعی — G18-01..۰۴، ی ۴/۴)

- **G18-01** fan-out ی ایونت‌های ی هر ی tenant ی را ی تحویل ی می‌دهد؛ delivery_state ی به ی `published` ی می‌رسد با ی ≥۱ ی attempt (fenced ی finalize ی lease_owner ی را ی در ی حالت ی سکون ی پاک ی می‌کند)
- **G18-02** جداسازی ی خطای ی per-tenant — ی رله ی خراب ی tenant A ی مانع ی tenant B ی نمی‌شود؛ خطا ی فقط ی به ی A ی منتسب ی می‌شود
- **G18-03** tenant ی تخلیه‌شده ی یک ی batch ی no-op ی تمیز ی اجرا ی می‌کند؛ publisher ی هرگز ی فراخوانی ی نمی‌شود
- **G18-04** سیم‌کشی ی lifecycle — ی زمان‌بند ی بعد ی از ی wiring ی زنده؛ `stop()` ی تمیز ی abort ی می‌کند؛ ی کلید ی قطع ی scheduler ی null ی برمی‌گرداند

رگرسیون (DB ی تازه ی per ی سوئیت): relay ۵/۵، rail-relay ۵/۵، wiring ۲/۲، rail-scheduler ۵/۵×۲ (یک ی flake ی timing ی در ی اجرای ی اول، ی تمیز ی در ی دو ی اجرای ی متوالی)، identity-baseline ۵/۵، identity-enforcement ۶/۶، outbox ی PGlite ی ۱۰/۱۰.

## نکات

- زمان‌بند ی هیچ ی دسترسی ی privileged ی خودش ی ندارد؛ claim ها ی زیر ی هویت ی DB ی هر ی tenant ی اجرا ی می‌شوند (credential ی broker + RLS).
- Multi-replica: ایونت‌های ی outbox ی هر ی tenant ی زیر ی هویت ی tenant ی با ی SKIP ی LOCKED + lease ی fencing ی claim ی می‌شوند — replica ها ی به ی نوبت ی می‌گیرند؛ consumer ها ی با ی inbox ی dedup ی می‌کنند. یک ی فرایند ی scheduler-فعال ی per ی cell ی همچنان ی توصیه ی می‌شود (LDR-133).
