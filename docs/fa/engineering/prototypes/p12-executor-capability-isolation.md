# P-12 — جداسازی قابلیت‌های Executor

**شناسه سند:** LOT-PROT-P12-001 | **نسخه:** ۰.۲.۰ | **وضعیت:** Harness تشخیصی، فازهای A و B1 راستی‌آزمایی شدند؛ ۱۱ Exposure مربوط به PUBLIC EXECUTE و فراخوانی مستقیم Payout از Outbox بازتولید شدند (نه قبولی امنیتی) | **تاریخ بازبینی:** ۲۰۲۶-۱۲-۲۵

**آزمایش:** LOT-PROT-P12-001  
**وضعیت:** Harness تشخیصی، فازهای A و B1 راستی‌آزمایی شدند؛ پوشش باقی‌مانده فاز B باز است  
**مبنای شاخه:** `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**خط مبنای Migration:** نسخه‌های V1 تا V10 و V12 تا V16 (۱۵ فایل)، با SHA-256 منجمدشده از Artifact اجرای PostgreSQL 18.7 در P-11.  
**دیتابیس:** PostgreSQL 18.7؛ **Node.js:** 26.13.0؛ **node-postgres:** 8.23.1.

## رکورد راستی‌آزمایی — ۲۰۲۶-۱۲-۲۵

- اجرای PR در GitHub Actions: [51679188450 — موفق](https://github.com/tecpey/lottorito-platform/actions/runs/51679188450)، روی Commit دقیق `6080603570b3272c971253059c6da2af5899b584`.
- Artifact شواهد: [p12-executor-capability-isolation-51679188450-1](https://github.com/tecpey/lottorito-platform/actions/runs/51679188450/artifacts/17806161498)، با SHA-256 برابر `d7d0e6627975c9ba54ea93918b48caafe53b1099dc208ad8d6393f45f4c682b7`.
- SHA-256 منبع Runner: `9e8a7f684c2ee45846b8aa96e1dfb0c9221f83ad2edc24be802b8da704a18ff0`.
- PostgreSQL 18.7 با server_version_num برابر 180007، Node.js نسخه v26.13.0 و node-postgres نسخه 8.23.1؛ هر ۱۵ Migration با Hashهای منجمدشده مطابقت داشتند.
- هر ۱۱ تابع خصوصی Payout از نوع SECURITY DEFINER دارای PUBLIC EXECUTE هستند؛ مجوز مؤثر EXECUTE برای `outbox_executor`، `lottorito_app` و Tenantهای مصنوعی A/B تأیید شد. `outbox_executor` روی Schema با نام `private` نیز مجوز USAGE دارد.
- در P12-B1 تابع `private.start_payout_batch(date,text,text)` از یک نشست LOGIN موقت و فقط آزمایشی با هویت `outbox_executor` مستقیماً فراخوانی شد. با Contextهای GUC ساختگی Tenant A و B، هر فراخوانی یک Batch در وضعیت running ایجاد کرد؛ Replay همان Batch ID را با `existing=true` برگرداند. تلاش برای `SET ROLE ledger_executor` و SELECT مستقیم از `payout_batch_runs` با SQLSTATE برابر `42501` رد شد. تراکنش Rollback شد و Query پس از Rollback صفر ردیف ماندگار را تأیید کرد.
- این نتیجه اجرای مستقیم SQL همین یک تابع Payout را در دیتابیس موقت اثبات می‌کند؛ احراز هویت Worker عملیاتی با هویت `outbox_executor` یا اجرای ده تابع دیگر را اثبات نمی‌کند.

- اجرای PR در GitHub Actions: [51678755986 — موفق](https://github.com/tecpey/lottorito-platform/actions/runs/51678755986)، روی Commit دقیق `309eef42ab3333459518fa1f0a95882338a8ad27`.
- Artifact شواهد: [p12-executor-capability-isolation-51678755986-1](https://github.com/tecpey/lottorito-platform/actions/runs/51678755986/artifacts/17805554587)، با SHA-256 برابر `06a0e6612b6af443f113e142679fc386e28845419270dbe20ffc18584313d2da`.
- SHA-256 منبع Runner: `598122bcc654b57112c576ada440835fb71333bdb825ed4f8e0b3d6a7e16514b`.
- PostgreSQL 18.7 با server_version_num برابر 180007، Node.js نسخه v26.13.0 و node-postgres نسخه 8.23.1.
- هر ۱۵ Migration دقیقاً با مقادیر SHA-256 منجمدشده در شواهد P-11 مطابقت داشتند.
- نتیجه: هر ۱۱ تابع خصوصی Payout از نوع SECURITY DEFINER دارای ACL شامل PUBLIC EXECUTE هستند؛ مجوز مؤثر EXECUTE برای `outbox_executor`، `lottorito_app` و Roleهای مصنوعی Tenant A/B تأیید شد. همچنین `outbox_executor` روی Schema با نام `private` مجوز USAGE دارد.
- تفسیر: این نتیجه Exposure در سطح ACL دیتابیس را در خط مبنای منجمد Main تأیید می‌کند، اما احراز هویت Worker عملیاتی با هویت `outbox_executor` را ثابت نمی‌کند. در P12-B1 فقط تابع `start_payout_batch` با Contextهای ساختگی Tenant A/B اجرا شده است؛ ده تابع دیگر Payout و جریان‌های کامل تجاری هنوز آزمایش نشده‌اند. فاز B تا تکمیل این پوشش، جزئی باقی می‌ماند.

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

## فاز B — بخشی پیاده‌سازی شده است

فاز B1 اکنون برای یک عملیات معتبر Batch، نشست LOGIN واقعی در دیتابیس موقت، Replay Idempotent، کنترل‌های منفی و Rollback را آزمایش می‌کند. کار باقیمانده شامل آزمایش ده تابع دیگر Payout با Fixtureهای معتبر دامنه، ثبت انتقال وضعیت و SQLSTATE هر تابع و Rollback تمام آثار است. احراز هویت Worker عملیاتی و سیم‌کشی Runtime هنوز تأیید نشده‌اند. EXECUTE مستقیم تابع باید از SET ROLE جدا بماند؛ مجوزهای Catalog به‌تنهایی اثبات دسترسی Runtime نیستند.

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
