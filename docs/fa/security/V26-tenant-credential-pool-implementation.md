# V26 — پیاده‌سازی Tenant Credential Pool

**شناسه سند:** LOT-SEC-V26-TENANT-POOL-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256)
**تکمیل‌کننده:** حلقه‌ی هویت — نشست احرازشده → role دیتابیسی tenant → RLS، انتها-به-انتها
**مرتبط:** provisioning ی V4، صدور V25، LOT-OPS-006

## ۱. قرارداد

`TenantCredentialPool` (`platform/src/tenants/tenant-credential-pool.ts`) — یک pg Pool اختصاصی برای هر tenant که با credential ی صادرشده از V25 **به‌عنوان role خودِ tenant** وارد می‌شود.

- `withTenantTransaction(fn)` — BEGIN با READ COMMITTED و سپس **دو گارد هویتی** پیش از هر پرس‌وجوی فراخواننده:
  ۱. `session_user` و `current_user` باید برابر role ی pool باشند (اتصال مسیرکافی‌شده یا در معرض خطر fail closed می‌شود)؛
  ۲. `private_creds.resolve_tenant_id()` باید به tenant ی pool حل شود (گارد binding ی credential).
- سپس `app.tenant_id` با `SET LOCAL` تنظیم می‌شود (با تراکنش می‌میرد) برای مسیرهای GUC-keyed ی دفاع-در-عمق.
- بررسی کانتکست: tenant ی AsyncLocalStorage باید پیش از checkout برابر tenant ی pool باشد — کانتکست tenant B روی pool A خطا می‌دهد.
- `close()` — همه‌ی اتصالات pool شده را می‌بندد؛ راه‌حل الزامی پس از `revokeTenantCredential` (NOLOGIN احراز هویت جدید را متوقف می‌کند؛ نشست‌های باز طبیعی پایان می‌یابند).
- `healthy()` — پروب سلامت که هنوز credential احراز می‌شود را بررسی می‌کند.

## ۲. خواص امنیتی

- `session_user` یک هویت احرازشده‌ی دیتابیس است: RLS ی keyed روی آن با SET ROLE یا GUC جعلی قابل عبور نیست (با تست اثبات شده، نه فقط ادعا).
- رمز فقط در پیکربندی pool نگه داشته می‌شود — هرگز لاگ یا پس از ساخت بازگشت نمی‌شود.
- pool در زمان ساخت به tenant متصل می‌شود؛ هیچ pool مشترکی به دو tenant خدمت نمی‌دهد.

## ۳. آنچه V26 تغییر نمی‌دهد

- `TenantPool` ی موجود (مسیر اجرایی مشترک) و تست‌هایش دست‌نخورده‌اند — V26 مسیر احرازشده‌ی per-tenant را در کنار آن اضافه می‌کند.

## ۴. شواهد (کلاستر واقعی SCRAM)

- `platform/test/tenant.credential.pool.pg.test.ts` (skip-guarded با `TENANT_CRED_TEST_DATABASE_URL`):
  - P26-01 pool های اختصاصی با role ی tenant وارد می‌شوند؛ تراکنش‌های هم‌زمان tenant A/B فقط ردیف‌های خودشان را برمی‌گردانند — PASS
  - P26-02 عدم تطابق متقاطع کانتکست (کانتکست tenant B روی pool A) fail closed می‌شود — PASS
  - P26-03 نوشتن‌ها زیر RLS با هویت واقعی نشست اجرا می‌شوند؛ درج متقاطع توسط WITH CHECK رد می‌شود — PASS
  - P26-04 revoke → checkout های جدید با رمز لغوشده شکست می‌خورند (`healthy() === false`)؛ close() راه‌حل مستند است — PASS
  - P26-05 — ۱۲ checkout ی متوالی `session_user` را پایدار نگه می‌دارد — بدون نشت کانتکست — PASS
- رگرسیون: سوئیت‌های credential.broker + tenant.pool + issuance صفر شکست؛ PB suite صفر شکست (روی کلاستر واقعی مشترک).
