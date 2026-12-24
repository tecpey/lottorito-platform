# P-12 — جداسازی قابلیت‌های Executor

**شناسه سند:** LOT-PROT-P12-001 | **نسخه:** ۰.۳.۰ | **وضعیت:** Harness تشخیصی، فازهای A و B1 راستی‌آزمایی شدند؛ تفکیک EXECUTE تابع از USAGE Schema و کنترل منفی resolve نیز اضافه شد (نه قبولی امنیتی) | **تاریخ بازبینی:** ۲۰۲۶-۱۲-۲۵

**آزمایش:** LOT-PROT-P12-001  
**وضعیت:** Harness تشخیصی، فازهای A و B1 راستی‌آزمایی شدند؛ پوشش باقی‌مانده فاز B باز است  
**مبنای شاخه:** `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**خط مبنای Migration:** نسخه‌های V1 تا V10 و V12 تا V16 (۱۵ فایل)، با SHA-256 منجمدشده از Artifact اجرای PostgreSQL 18.7 در P-11.  
**دیتابیس:** PostgreSQL 18.7؛ **Node.js:** 26.13.0؛ **node-postgres:** 8.23.1.

## رکورد راستی‌آزمایی — ۲۰۲۶-۱۲-۲۵

### تکمیل تفکیک قابلیت فراخوانی — ۲۰۲۶-۱۲-۲۵

- اجرای PR: [51679883329 — موفق](https://github.com/tecpey/lottorito-platform/actions/runs/51679883329)، روی Commit دقیق `b13fdb0cf44f33dd52c5a63a4c67165401cee83a`.
- Artifact: [p12-executor-capability-isolation-51679883329-1](https://github.com/tecpey/lottorito-platform/actions/runs/51679883329/artifacts/17806184127)، SHA-256 فایل ZIP برابر `1da4996d09b80a8f8437d848a5f37b38d1513f7d192ab3008b731c125669c0ac`.
- SHA-256 منبع Runner: `35d2ab7c38b484511bbb2fac5d3394f2a241c15d0f76c5155020ffed1088807b`؛ PostgreSQL 18.7، Node.js v26.13.0 و node-postgres 8.23.1.
- هر ۱۵ Migration با Hashهای P-11 مطابقت داشتند. هر ۱۱ تابع خصوصی Payout دارای PUBLIC EXECUTE و Function-level EXECUTE برای نقش‌های بررسی‌شده بودند؛ اما private.USAGE فقط برای ledger_executor و outbox_executor برقرار بود.
- کنترل منفی با نشست‌های مستقل و LOGIN آزمایشی برای lottorito_app و p12_tenant_a، فراخوانی private.start_payout_batch را با SQLSTATE برابر 42501 رد کرد. بنابراین Function EXECUTE به‌تنهایی به معنی callability نیست.
- فراخوانی مستقیم B1 توسط outbox_executor همچنان موفق شد؛ دو Context ساختگی Tenant A/B هرکدام Batch ساختند، Replay همان شناسه را برگرداند و Rollback هیچ Batch ماندگاری باقی نگذاشت.

- اجرای PR در GitHub Actions: [51679357612 — موفق](https://github.com/tecpey/lottorito-platform/actions/runs/51679357612)، روی Commit دقیق `84a66fa2e19c9d36630da2a0d6abea33ff2ece87`.
- Artifact شواهد: [p12-executor-capability-isolation-51679357612-1](https://github.com/tecpey/lottorito-platform/actions/runs/51679357612/artifacts/17805984075)، با SHA-256 برابر `692e90d10a70ce83bb593e09f69d1895c5de27bde9f1eac1937eab4986461d5a`.
- SHA-256 منبع Runner: `d292e221ad88aa06468d9b82098b198461c4be96938ac434989b13b0658474ce`.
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

## تمایز حیاتی: EXECUTE تابع در برابر امکان فراخوانی مستقیم

در PostgreSQL داشتن مجوز EXECUTE روی یک تابع به‌تنهایی برای فراخوانی آن کافی نیست؛ نقش فراخواننده باید روی Schema حاوی تابع نیز USAGE داشته باشد. Artifact اجرای P-12 این دو شرط را جداگانه ثبت می‌کند:

- هر ۱۱ تابع خصوصی Payout دارای ACL شامل PUBLIC EXECUTE هستند.
- outbox_executor و ledger_executor روی Schema با نام private مجوز USAGE دارند؛ بنابراین ترکیب مجوز تابع و Schema برای این دو نقش امکان resolve و فراخوانی مستقیم ایجاد می‌کند.
- lottorito_app و نقش‌های مصنوعی Tenant A/B در این خط مبنا روی Schema خصوصی private مجوز USAGE ندارند. پس هرچند has_function_privilege برای آن‌ها EXECUTE=true گزارش می‌کند، این به‌تنهایی مسیر فراخوانی مستقیم را فراهم نمی‌کند.
- کنترل منفی با نشست‌های LOGIN صرفاً آزمایشی برای lottorito_app و نقش مصنوعی p12_tenant_a تلاش مستقیم برای فراخوانی private.start_payout_batch را با SQLSTATE برابر 42501 رد می‌کند.

بنابراین عبارت دقیق این است: **PUBLIC EXECUTE روی ۱۱ تابع وجود دارد؛ امکان فراخوانی مستقیم با مجوز Schema نیز برای outbox_executor و ledger_executor برقرار است.** این یافته را نباید به‌صورت «همه Tenantها یا Backend مشترک می‌توانند این توابع خصوصی را مستقیماً فراخوانی کنند» تعمیم داد. اجرای موفق B1 فقط برای outbox_executor و یک تابع مشخص اثبات شده.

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

Harness بررسی می‌کند که ۱۱ تابع خصوصی Payout دارای PUBLIC EXECUTE هستند و مجوز تابع را از USAGE روی Schema جدا می‌کند. نتیجه ترکیبی نشان می‌دهد outbox_executor و ledger_executor امکان resolve مستقیم توابع خصوصی را دارند؛ lottorito_app و نقش‌های مصنوعی Tenant A/B به دلیل نداشتن USAGE روی private چنین مسیری ندارند. این Assertions انتظار تشخیصی از خط مبنای منجمد Main هستند، نه معیار پذیرش امنیتی.

## نتیجه تشخیصی مورد انتظار

موفقیت CI به معنی بازتولید ACLهای Main منجمدشده، ثبت منشأ Grantها و تأیید تمایز EXECUTE تابع از USAGE Schema است. این نتیجه به معنی امن‌بودن پلتفرم، احراز هویت موفق Worker عملیاتی با هویت `outbox_executor` یا اجرای تابع Payout روی داده تجاری نیست.

## فاز B — بخشی پیاده‌سازی شده است

فاز B1 اکنون برای یک عملیات معتبر Batch، نشست LOGIN واقعی در دیتابیس موقت با هویت outbox_executor، Replay Idempotent، کنترل‌های منفی و Rollback را آزمایش می‌کند. کنترل‌های منفی تازه همچنین نشان می‌دهند lottorito_app و نقش مصنوعی Tenant بدون Schema USAGE، با وجود EXECUTE تابع، در مرحله resolve با SQLSTATE 42501 متوقف می‌شوند. کار باقیمانده شامل آزمایش ده تابع دیگر Payout با Fixtureهای معتبر دامنه، ثبت انتقال وضعیت و SQLSTATE هر تابع و Rollback تمام آثار است. احراز هویت Worker عملیاتی و سیم‌کشی Runtime هنوز تأیید نشده‌اند. EXECUTE مستقیم تابع باید از SET ROLE جدا بماند؛ مجوزهای Catalog به‌تنهایی اثبات دسترسی Runtime نیستند.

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
