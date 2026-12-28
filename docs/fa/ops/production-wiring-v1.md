# سیم‌کشی مرجع Production نسخهٔ ۱ (تک‌نقطهٔ فراخوانی برای کل چرخهٔ حیات)

**شناسه سند:** LOT-OPS-009 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (PR ی در ی انتظار merge) | **Migration:** ندارد (از سطوح V39/V40 استفاده می‌کند)

## هدف

یک ی فایل ی مرجع — `platform/src/production.ts` — که همهٔ مؤلفه‌های ی چرخهٔ ی حیات را در ی ترتیب ی اثبات‌شده سیم‌کشی ی می‌کند، تا هیچ ی entrypoint ی استقرارپذیری ی مجبور ی به ی بازتولید ی قرارداد ی wiring نباشد (اثبات ی LDR-133: بین ی `buildServer()` و ی اولین ی درخواست — Fastify ی hook ها ی را ی هنگام ی اولین ی درخواست ی منجمد ی می‌کند؛ wiring ی بعد ی از ی `inject()`/`listen()` ی خطای ی `FST_ERR_INSTANCE_ALREADY_LISTENING` ی می‌دهد):

1. **`resolveIdentity`** — الزام ی هویت ی سراسری ی fail-closed (LOT-PROD-USERS-002، LDR-134)؛ resolver همان ی V39 ی `private.resolve_user_subject` ی روی ی اتصال ی MANAGEMENT ی کوتاه‌عمر ی است (فقط ی به ی `lottorito_app` ی grant ی شده؛ ی subject ی ناشناخته/غیرفعال/بدون ی پیوند ی یا ی outage → همان ی 401 ی opaque).
2. **`wireRailRelayScheduler`** — fan-out ی rail ی inbox (LDR-130/133).
3. **`wireOutboxRelayScheduler`** — fan-out ی outbox (LOT-ENG-OB-001، LDR-135).

هر ی دو ی زمان‌بند ی روی ی کارخانه‌های ی TenantPoolRegistry-backed ی اجرا ی می‌شوند — همان ی مسیر ی credential ی HTTP (استخر ی مشترک، ی بدون re-mint ی اعتبارنامه، revoke ی fail-closed ی می‌ماند).

## تصمیمات ی معماری

- **acquire ی رجیستری ی برای ی رله ی outbox:** `TenantCredentialPool.acquire()` + `TenantPoolRegistry.acquireTenantClient()` ی کلاینت ی pooled ی احراز-شده ی AS ی role ی tenant ی بدون ی تراکنش ی می‌دهند. claim/ack/nack ی hardened ی V40 و ی policy های ی resolve-based ی `_tenant_login` ی هویت ی SESSION ی را ی راستی‌آزمایی ی می‌کنند — ی بدون ی نیاز ی به ی GUC ی stamping، و ی GUC ی جعلی ی به‌هرحال ی نمی‌تواند ی از ی tenant ی عبور ی کند. هر ی claim ی یک ی اتصال ی pooled ی را ی برای ی کل ی batch ی نگه ی می‌دارد (قرارداد ی btravstack).
- **fan-out ی outbox ی هر ی دو ی scope ی payout ی را ی پوشش ی می‌دهد** (`affiliate_agent`، ی `lottery`): `outbox_delivery_state` ی با ی کلید ی (tenant_id, product_id) ی است و ی مسیر ی credential ی رجیستری ی per-product ی است. این ی یک ی باگ ی fan-out ی در ی زمان‌بند ی v1 ی را ی می‌بندد (ی fan-out ی فقط ی per-tenant ی بود — ایونت‌های ی scope ی دوم ی هرگز ی تحویل ی نمی‌شدند).
- **publisher ی fail-closed:** ی publisher ی outbox ی deployment-specific ی است (وبهوک/صف)؛ `buildProductionServer` ی وقتی ی زمان‌بند ی فعال ی است و ی publisher ی داده ی نشده ی throw ی می‌کند — ی رله ی هرگز ی با ی تحویل ی no-op ی بی‌صدا ی شروع ی نمی‌شود.
- **قرارداد ی اپراتوری ی بدون ی تغییر:** ی کلیدهای ی قطع ی `RAIL_RELAY_DISABLED=1` / `OUTBOX_RELAY_DISABLED=1`؛ ی interval ها ی `RAIL_RELAY_INTERVAL_SECONDS` / `OUTBOX_RELAY_INTERVAL_SECONDS`؛ ی `shutdown()` ی استخرهای ی رجیستری ی را ی تخلیه ی و ی app ی را ی می‌بندد (onClose ی هر ی دو ی حلقه ی را ی abort ی می‌کند؛ ی batch های ی in-flight ی زیر ی lease ی محدود ی خودشان ی کامل ی می‌شوند).
- **Multi-replica:** یک ی فرایند ی scheduler-فعال ی per ی cell (LDR-133)؛ ی replica های ی API ی هر ی دو ی کلید ی قطع ی را ی ست ی و ی افقی ی scale ی می‌شوند.

## تست‌ها (e2e ی روی ی PostgreSQL ی واقعی — G19-01..۰۲، ی ۲/۲)

- **G19-01** `buildProductionServer` ی هویت + rail + outbox ی را ی سیم‌کشی ی می‌کند؛ ی الزام ی از ی طریق ی resolver ی سیم‌کشی‌شده ی زنده ی است (ی subject ی شناخته‌شده ی عبور، ی ناشناخته → 401 ی fail-closed)؛ ی هر ی دو ی گزینه ی disabled ی رعایت ی می‌شوند.
- **G19-02** ی کلیدهای ی قطع ی env ی رعایت ی می‌شوند؛ ی اجرای ی فعال ی هر ی دو ی زمان‌بند ی را ی شروع ی می‌کند؛ `shutdown()` ی بدون ی خطا ی تخلیه ی می‌کند.

رگرسیون (DB ی تازه ی per ی سوئیت): outbox-scheduler ی ۴/۴ (G18-02 ی برای ی fan-out ی (tenant, scope) ی به‌روز ی شد — ی tenant ی خراب ی اکنون ی per ی scope ی fail ی می‌شود، ی همچنان ی فقط ی به ی همان ی tenant ی منتسب)، ی rail-scheduler ی ۵/۵، ی rail-relay ی ۵/۵، ی rail-wiring ی ۲/۲، ی identity-baseline ی ۵/۵، ی identity-enforcement ی ۶/۶، ی outbox ی PGlite ی ۱۰/۱۰.
