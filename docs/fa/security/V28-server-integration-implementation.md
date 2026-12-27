# V28 — یکپارچه‌سازی سرورِ مسیر احرازشده tenant

**شناسه سند:** LOT-SEC-V28-SERVER-WIRE-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256، انتها-به-انتها از سطح HTTP)
**تکمیل‌کننده:** درخواست HTTP → نشست تأییدشده → pool احرازشده مبتنی بر registry → نوشتن زیر RLS
**مرتبط:** V4، V25، V26، V27، LOT-OPS-006

## ۱. قرارداد

`tenantDbPlugin` (`platform/src/tenants/tenant-db-plugin.ts`) — درون scope احرازشده سوار می‌شود و هر درخواست را با `request.tenantDb(fn)` تزئین می‌کند؛ اجراکننده‌ی تراکنش احرازشده‌ی مبتنی بر registry برای tenant ی کانتکست.

- هندلرها هرگز pool نمی‌سازند و هرگز نمی‌توانند به اتصال tenant دیگری هدف‌گیری کنند: registry خودش کانتکست AsyncLocalStorage را می‌خواند.
- `makeTenantDbPlugin(opts)` — نسخه‌ی دارای گزینه برای استفاده‌ی مستقیم در `authenticatedPlugins`.
- **قاعده‌ی ثبت (تست‌شده):** افزونه (یا factory آن) باید مستقیماً در آرایه‌ی `authenticatedPlugins` ثبت شود — پیچیدن آن در یک async plugin دیگر، skip-encapsulation ی fastify-plugin را از دست می‌دهد و افزونه‌های روتِ sibling هستند که `request.tenantDb === undefined` می‌بینند.
- `closeTenantDbs(app)` — تخلیه‌ی registry ی سرور (shutdown ی آرام).
- وابستگی جدید: `fastify-plugin` (روش متعارف Fastify برای اشتراک تزئین درخواست بین افزونه‌های sibling).

## ۲. خواص امنیتی

- ابتدا نشست تأیید می‌شود؛ درخواست‌های احرازنشده پیش از وجود هر pool با ۴۰۱ رد می‌شوند (P28-04).
- ایزولاسیون per-tenant در سطح HTTP برقرار است: A می‌نویسد، B هیچ نمی‌بیند (P28-01) — RLS ی keyed روی session_user ی احرازشده.
- دقیقاً یک mint ی credential در طول عمر هر app برای هر tenant؛ درخواست‌های تکراری از pool ی کش‌شده استفاده می‌کنند (P28-02، اثبات‌شده با شمارنده‌ی audit ی صدور).
- ورودی بدشکل پیش از هر تماس دیتابیس رد می‌شود (P28-03).

## ۳. آنچه V28 تغییر نمی‌دهد

- مسیر اجرایی مشترک `TenantPool` ی موجود و اسکلت `server.ts` دست‌نخورده می‌مانند؛ افزونه‌های روت موجود بی‌اثرند. مهاجرت خانواده‌های روتِ مشخص به `tenantDb` یک ادامه‌ی per-service است و بخشی از این اسلایس نیست.

## ۴. شواهد (کلاستر واقعی SCRAM، سطح HTTP)

- `platform/test/server.tenant.db.e2e.pg.test.ts` (skip-guarded با `TENANT_CRED_TEST_DATABASE_URL`):
  - P28-01 — HTTP → pool احرازشده → نوشتن زیر RLS؛ tenant A می‌نویسد `A-CASH`، فهرست B خالی است، A می‌بیند `["A-CASH"]`؛ `session_user` همان role ی tenant است — PASS
  - P28-02 — شش درخواست تکراری پس از اولی: دلتای audit ی صدور = ۰ (pool استفاده مجدد، بدون mint ی هر-درخواست) — PASS
  - P28-03 — ورودی نامعتبر → ۴۰۰ پیش از هر دسترسی دیتابیس — PASS
  - P28-04 — bearer ی گم‌شده/نامعتبر → ۴۰۱ بدون لمس pool — PASS
- رگرسیون: سوئیت‌های pool.registry + tenant.credential.pool + broker + pool صفر شکست؛ PB suite با ۱۴/۱۴.
