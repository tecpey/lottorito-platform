# زمان‌بند رلهٔ rail نسخهٔ ۱ (fan-out روی رجیستری tenantها)

**شناسه سند:** LOT-ENG-PAYOUT-022B | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (PR در انتظار merge) | **Migration:** ندارد (V39 لازم نیست — زمان‌بند فقط runtime است)

## هدف

رلهٔ inbox ی rail (`relayInboxBatch`، LOT-ENG-PAYOUT-021) در حال حاضر با `POST /payout/rail-relay` به‌صورت دستی اجرا می‌شود. زمان‌بند این حلقه را می‌بندد: یک حلقهٔ پس‌زمینه روی رجیستری tenantهای پلتفرم fan-out می‌کند و همان `relayInboxBatch` را per-tenant اجرا می‌کند؛ رویدادهای rail در انتظار بدون هیچ اقدام اپراتور اعمال می‌شوند.

## الگو (مبنای پژوهش)

- **fan-out روی tenantها** (راهنمای tenancy کوارتز، «یک job روی همهٔ tenantها»): یک حلقه در هر چرخه فهرست tenantها را می‌خواند — tenant جدید خودکار پیک می‌شود و هیچ trigger با نگهداری per-tenant لازم نیست.
- **context تازه per-tenant** (راهنمای SaaS چندمستاجری Nazar Boyko / Veira): بدنهٔ رله درون `runWithTenant(ctx, ...)` اجرا می‌شود؛ هیچ کوئری سراسری unscoped وجود ندارد.
- **حلقهٔ خود-زمان‌بند بدون overlap** (راهنمای timers نود): چرخهٔ بعدی پس از پایان چرخهٔ قبلی شروع می‌شود؛ هم‌پوشانی ساختاری ناممکن است؛ خطای هر tenant به‌صورت per-tenant گرفته می‌شود و هرگز حلقه را نمی‌کشد (زمان‌بندی fail-open، دسترسی داده fail-closed).
- **مرز تزریق:** `makeService(ctx)` توسط فراخوان تأمین می‌شود — در production همان کارخانهٔ registry-backed که HTTP استفاده می‌کند؛ poolها مشترک‌اند، credential دوباره mint نمی‌شود و revoke همچنان fail-closed است.

## سطح API

| خروجی | توضیح |
|---|---|
| `relayAllTenants` | یک چرخهٔ fan-out؛ خروجی per-(tenant, scope) برمی‌گرداند |
| `startRailRelayScheduler` | حلقه؛ `stop()` برمی‌گرداند؛ با AbortSignal قابل توقف |
| `listTenantIds` | `platform.tenants` را می‌خواند (scope مدیریت) |

گزینه‌ها: `intervalSeconds` (پیش‌فرض ۳۰، حداقل ۵)، `maxBatchesPerTenant` (پیش‌فرض ۳)، `batchSize` (پیش‌فرض ۱۰، سقف ۵۰)، `leaseSeconds` (پیش‌فرض ۱۲۰، محدود به ۳۰..۶۰۰)، `workerId` (پیش‌فرض `rail-relay-scheduler`)، `signal`، و `onError`/`onTenantCycle` برای observability.

## tenant context زمان‌بند

زمان‌بند به‌عنوان tenant با subject `scheduler:<workerId>` و فقط با دو scope مجاز payout (`affiliate_agent`, `lottery`) عمل می‌کند. هیچ دسترسی داده ممتازی ندارد: هر کوئری از pool احراز‌شدهٔ خود tenant می‌گذرد (credential broker + RLS)؛ tenant ِ revoke‌شده دقیقاً مثل HTTP بلاک می‌شود (fail-closed).

## تست‌ها (e2e روی PostgreSQL واقعی)

- **G14-01** fan-out، inbox درانتظار دو tenant را در یک چرخه اعمال می‌کند، هرکدام در context احراز‌شدهٔ خودش (lease با workerId زمان‌بند مهر می‌خورد)
- **G14-02** tenant تخلیه‌شده حلقهٔ batch را متوقف می‌کند؛ چرخهٔ دوم no-op تمیز است
- **G14-03** زمان‌بند زنده یک رویداد تازه را درون یک interval اعمال می‌کند؛ `stop()` تمیز متوقف می‌کند
- **G14-04** tenant بدون provisioning فن‌اوت را مسموم نمی‌کند (جداسازی خطای per-tenant)
- **G14-05** `listTenantIds` دقیقاً رجیستری پلتفرم را می‌خواند
