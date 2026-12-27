# V27 — پیاده‌سازی Tenant Pool Registry (سیم‌کشی سرور)

**شناسه سند:** LOT-SEC-V27-REGISTRY-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256)
**تکمیل‌کننده:** سیم‌کشی سمت سرورِ مسیر احرازشده tenant (نشست → registry → pool ی V26 → RLS)
**مرتبط:** provisioning ی V4، صدور V25، TenantCredentialPool ی V26، LOT-OPS-006

## ۱. قرارداد

`TenantPoolRegistry` (`platform/src/tenants/pool-registry.ts`) — یک registry به‌ازای هر پروسه‌ی سرور؛ به‌صورت lazy برای هر (tenant, product) حل می‌کند → صادر می‌کند → متصل می‌شود → کش می‌کند.

- `withTenantTransaction(fn)` — کانتکست tenant را از AsyncLocalStorage می‌خواند؛ در اولین استفاده pool ی tenant را باز می‌کند (حل قطعی role از V4 + صدور credential از V25 + pool ی دوگارد V26) و پس از آن از همان استفاده مجدد می‌کند.
- `invalidate(tenantId, productId, { reissue })` — pool را می‌بندد و credential را دور می‌ریزد. **پیش‌فرض: tenant پس از آن مسدود است** (fail-closed — tenant ی لغوشده بی‌صدا دسترسی را بازنمی‌گیرد). `reissue: true` به checkout بعدی اجازه‌ی mint ی credential تازه می‌دهد (چرخش).
- `closeAll()` — تخلیه برای shutdown ی آرام.
- `size` — تعداد pool های زنده (قابلیت مشاهده).

## ۲. خواص امنیتی

- صدور دقیقاً-یک-بار در طول عمر registry برای هر (tenant, product): checkout ها از pool ی کش‌شده استفاده می‌کنند؛ audit ی صدور، mint ی بی‌صدا را اثبات‌پذیر می‌کند.
- لغو → `invalidate()` → مسدودسازی پیش‌فرض؛ ورود مجدد نیازمند `reissue: true` ی صریح و مدیریتی است.
- هر تراکنش همچنان درون pool ی دوگارد V26 اجرا می‌شود — registry فقط مدیریت lifecycle اضافه می‌کند و هرگز گاردها را دور نمی‌زند.
- اتصالات مدیریتی فقط برای فراخوانی‌های broker اند و همیشه بسته/آزاد می‌شوند.

## ۳. آنچه V27 تغییر نمی‌دهد

- هنوز هیچ تغییری در route یا server.ts: registry یکی از primitive های سیم‌کشی است؛ سوار کردن آن در `authenticatedPlugins` اسلایس یکپارچه‌سازی بعدی است (مسیرها فعلاً مسیر مشترک `TenantPool` را دارند).

## ۴. شواهد (کلاستر واقعی SCRAM)

- `platform/test/pool.registry.pg.test.ts` (skip-guarded با `TENANT_CRED_TEST_DATABASE_URL`):
  - P27-01 باز شدن lazy ی pool برای هر tenant + استفاده مجدد (size بعد از checkout های مکرر روی ۲ می‌ماند)؛ هم‌زمانی A/B ایزوله با session_user ی درست هر tenant — PASS
  - P27-02 صدور دقیقاً-یک-بار؛ پیش‌فرض `invalidate()` tenant را مسدود می‌کند (ورود مجدد بدون `reissue: true` رد می‌شود) — PASS
  - P27-03 — `invalidate(reissue: true)` با credential ی جدید دوباره باز می‌کند؛ همان role، pool قبلی بسته — PASS
  - P27-04 tenant ی بدون provision ی binding ی fail-closed (`no credential binding`) — PASS
- رگرسیون: سوئیت‌های tenant.credential.pool + broker + pool صفر شکست؛ PB suite صفر شکست.
