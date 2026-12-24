# P-12 — جداسازی قابلیت‌های Executor

**شناسه سند:** LOT-PROT-P12-001 | **نسخه:** ۰.۱.۰ | **وضعیت:** Harness تشخیصی، فقط فاز A؛ راستی‌آزمایی CI در انتظار اجرا | **تاریخ بازبینی:** ۲۰۲۶-۱۲-۲۵

**آزمایش:** LOT-PROT-P12-001  
**وضعیت:** Harness تشخیصی، فقط فاز A  
**مبنای شاخه:** `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**خط مبنای Migration:** نسخه‌های V1 تا V10 و V12 تا V16 (۱۵ فایل)، با SHA-256 منجمدشده از Artifact اجرای PostgreSQL 18.7 در P-11.  
**دیتابیس:** PostgreSQL 18.7؛ **Node.js:** 26.13.0؛ **node-postgres:** 8.23.1.

## هدف

P-12 منشأ واقعی قابلیت‌های مؤثر PostgreSQL را مشخص می‌کند و موارد زیر را از هم جدا نگه می‌دارد:

- ACL توابع، از جمله مجوزهای اعطاشده به `PUBLIC`؛
- مجوز مؤثر `EXECUTE` برای نقش‌های برنامه، Executor و Tenantهای مصنوعی؛
- مجوز `USAGE` روی Schema؛
- ویژگی‌های Role و یال‌های عضویت؛
- مالکیت توابع و تنظیمات SECURITY DEFINER؛
- مجوزهای پیش‌فرض توابع.

این آزمایش Migrationهای پلتفرم را تغییر نمی‌دهد و اقدام اصلاحی انجام نمی‌دهد.

## فاز A پیاده‌سازی‌شده

Workflow یک دیتابیس کاملاً موقت PostgreSQL 18.7 می‌سازد، فقط ۱۵ Migration منجمدشده در شواهد P-11 را اجرا می‌کند و پیش از اجرا SHA-256 هر فایل را کنترل می‌کند. سپس Catalogهای PostgreSQL با استفاده از `pg_proc.proacl`، `aclexplode`، `acldefault`، `pg_default_acl`، `pg_roles`، `pg_auth_members`، `has_function_privilege`، `has_schema_privilege` و `pg_has_role` ثبت می‌شوند.

Harness بررسی می‌کند که ۱۱ تابع خصوصی Payout از نوع SECURITY DEFINER دارای مجوز PUBLIC EXECUTE باشند؛ این مجوز برای `outbox_executor`، `lottorito_app` و نقش‌های مصنوعی Tenant A/B، قابلیت مؤثر EXECUTE ایجاد کند؛ و `outbox_executor` روی Schema خصوصی `private` مجوز USAGE داشته باشد. این Assertions انتظار تشخیصی از خط مبنای منجمد Main هستند، نه معیار پذیرش امنیتی.

## نتیجه تشخیصی مورد انتظار

موفقیت CI به معنی بازتولید Exposure مربوط به ACL در Main منجمدشده و ثبت منشأ Grantها است. این نتیجه به معنی امن‌بودن پلتفرم، احراز هویت موفق Worker عملیاتی با هویت `outbox_executor` یا اجرای تابع Payout روی داده تجاری نیست.

## فاز B — هنوز پیاده‌سازی نشده است

فاز اجرای خصمانه باید در دیتابیس موقت، نشست‌های واقعی LOGIN، ورود به بدنه تابع و SQLSTATE، Fixtureهای معتبر مصنوعی، Rollback تراکنش/Savepoint و کنترل‌های منفی را آزمایش کند. باید EXECUTE مستقیم تابع را از SET ROLE جدا کند و صرفاً از روی مجوز Catalog درباره دسترسی Runtime نتیجه‌گیری نکند.

## بازتولید

```bash
cd platform
npm ci --ignore-scripts --no-audit --no-fund
ADMIN_DATABASE_URL='postgres://postgres:<رمز-آزمایشی-موقت>@127.0.0.1:5432/lottorito_p12' \
  node ../prototypes/p12-executor-capability-isolation/run.mjs
```

دیتابیس هدف باید PostgreSQL 18.7 تازه باشد. کنترل Checksum عمداً در صورت تفاوت هر فایل منجمدشده متوقف می‌شود.

## مرز ایمنی

- فقط Roleهای مصنوعی؛ بدون Credential یا دیتابیس Production.
- هیچ Migration، Runtime، داده مالی، Deployment یا تنظیمات عملیاتی پلتفرم تغییر نمی‌کند.
- هیچ درخواست Merge مطرح نیست.
- موفقیت CI فقط شواهد بازتولیدپذیری است، نه تأیید اصلاح امنیتی.
