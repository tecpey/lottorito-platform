# یافته‌های امنیتی Tenant و Ledger در PostgreSQL 18.7 — زنجیرهٔ V1 تا V4

تاریخ ارزیابی: ۲۰۲۶-۱۲-۲۴  
وضعیت: یافته‌های امنیتی در دیتابیس ایزولهٔ CI بازتولید شده‌اند؛ اصلاح هنوز پیاده‌سازی یا تصویب نشده است.

## تصمیم اجرایی

اولین اجرای کامل روی PostgreSQL واقعی نشان داد طراحی مجوزدهی فعلی V1 تا V4 مرزهای مورد انتظار بین Tenantها و نوشتن Ledger را به‌درستی اعمال نمی‌کند. سه آزمون منفی شکست خوردند، زیرا عملیات مورد آزمون موفق شدند:

۱. Tenant A با GUC جعلی متعلق به Tenant B تابع public.post_journal را فراخوانی کرد و تابع بدون خطا بازگشت داد.

۲. Tenant A توانست مقدار account_type حساب Ledger متعلق به خودش را مستقیماً تغییر دهد؛ PostgreSQL تعداد یک ردیف تغییرکرده گزارش کرد.

۳. Tenant A توانست بدون استفاده از post_journal، رکوردهای financial_effects، ledger_journals و یک ردیف بدهکار در ledger_lines را مستقیماً درج کند؛ هر سه دستور در تراکنش آزمایشی موفق شدند.

کنترل مثبت ثبت سند متوازن برای Tenant A و کنترل A1 (خواندن مستقیم با GUC جعلی خارج از SECURITY DEFINER) موفق بودند. این تفاوت نشان می‌دهد نقص عبور از مرز Tenant در مسیر اجرای SECURITY DEFINER آشکار شده، نه در SELECT مستقیم معمولی.

تمام آزمایش‌های مخرب در دیتابیس موقت CI اجرا شدند. تغییرات آزمایشی B1 و B2 بازگردانده شدند. در آزمون A2، چون تابع با موفقیت بازگشت داد، تراکنش فقط در دیتابیس موقت CI Commit شد؛ آن دیتابیس پس از پایان Runner از بین رفت. هیچ دیتابیس، داده، Migration یا استقرار Production تغییر نکرده است.

## منشأ و زنجیرهٔ شواهد

- مخزن: tecpey/lottorito-platform
- شاخه: security/pg18-v2-v4-tenant-ledger-proof
- Commit آزموده‌شده: 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9
- اجرای Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/51645003340
- Artifact: pg18-v2-v4-tenant-ledger-security-51645003340-1
- SHA-256 فایل ZIP: 16ca7a01a4f9c38c73bb5d694288fdcb4621438ae20985a739c6be45ea2cbcfe
- سرور PostgreSQL: 18.7 (Debian 18.7-1.pgdg12+5)
- Node.js: v26.13.0
- npm: 11.20.0
- کلاینت PostgreSQL: 16.16؛ نسخهٔ سرور جداگانه و به‌صورت 18.7 ثبت شد.
- SHA-256 فایل تست: 4e2d3961ddf1bbde7877c35d84ec2815c97008fcea51cb55d7671c778435c928

مقادیر SHA-256 Migrationها:

| Migration | SHA-256 |
|---|---|
| V1 | 251dd71d8853e99db059c6d7a6e52e82a146695fcdab3279fe034865b59acc59 |
| V2 | 780e0f4711d54cd6faf78f4752412f069b6d8b09f92dded1a7206c301aa58bfc |
| V3 | d1e849966504dc5ab7d7d2b8c9482390fefacc635c78e3653de19bdcb076e93f |
| V4 | d291c263093d1eacaa992fea4bb3a61090a8ab04e8834c685b9b5b49f00ddf35 |

نتیجهٔ اجرا: ۴ آزمون موفق و ۳ آزمون ناموفق. سه شکست، شکست مورد انتظار آزمون‌های امنیتی بودند؛ این اجرا را نباید نتیجهٔ امنیتی PASS تلقی کرد.

## یافته‌ها

### F-01 — عبور از مرز Tenant در SECURITY DEFINER

مشاهده: یک اتصال واقعی Tenant A، مقادیر app.tenant_id و app.product_id را به Tenant B تغییر داد و public.post_journal را با شناسهٔ حساب‌های B فراخوانی کرد. تابع بدون خطا بازگشت داد، درحالی‌که باید درخواست را رد می‌کرد.

توضیح ایستا: سیاست RLS مربوط به Executor در V2 از نوع permissive و مبتنی بر GUC تراکنش است. V4 یک سیاست permissive دیگر اضافه می‌کند که بر اساس session_user هویت Tenant را تعیین می‌کند. PostgreSQL سیاست‌های permissive قابل‌اعمال را با OR ترکیب می‌کند. درون تابع post_journal، current_user به ledger_executor تغییر می‌کند، اما session_user همچنان Tenant A است. بنابراین سیاست Executor مبتنی بر GUC می‌تواند ردیف‌های Tenant B را مجاز کند، حتی اگر سیاست هویت Tenant فقط Tenant A را مجاز بداند.

اثر اثبات‌شده: نشست Tenant A توانست تابع ثبت را با زمینهٔ Tenant B با موفقیت فراخوانی کند. اجرای اصلاح‌شده اختلاف دقیق وضعیت Tenant B را اندازه گرفت: financial_effects از ۰ به ۱، ledger_journals از ۰ به ۱، ledger_lines از ۰ به ۲ و ledger_outbox از ۰ به ۱ رسید. بنابراین تابع ثبت، از نشست احراز‌شدهٔ Tenant A یک Journal کامل و رویداد Outbox برای Tenant B Commit کرد.

### F-02 — مجوز مستقیم DML برای حساب‌های Ledger

مشاهده: دستور UPDATE مستقیم از نشست احراز‌شدهٔ Tenant A روی account_type حساب متعلق به همان Tenant اجرا شد و یک ردیف را تغییر داد.

توضیح ایستا: V4 هنگام Provisioning به نقش Tenant مجوز UPDATE و DELETE روی ledger_accounts می‌دهد. V2، RLS را فعال و FORCE می‌کند، اما برای ledger_accounts تریگر جلوگیری از تغییرات ندارد. سیاست هویت Tenant فقط تغییر را به داده‌های همان Tenant محدود می‌کند؛ این سیاست، تعریف حساب را immutable نمی‌کند.

محدوده: اجرای اصلاح‌شده DELETE را نیز اثبات کرد: یک حساب بدون ارجاع با rowCount=1 حذف شد. هر دو عملیات UPDATE و DELETE در تراکنش‌های فقط-rollback اجرا شدند و دیتابیس آزمایشی پس از هر پروب به وضعیت قبلی بازگشت.

### F-03 — امکان ساخت مستقیم رکوردهای Ledger توسط Tenant

مشاهده: نشست Tenant A توانست مستقیماً در financial_effects، ledger_journals و ledger_lines رکورد درج کند و یک Journal یک‌طرفه بسازد، بدون آنکه از post_journal عبور کند. تراکنش آزمایشی پس از آن Rollback شد.

توضیح ایستا: V4 به نقش‌های Tenant مجوز INSERT روی این جداول مالی می‌دهد. تریگرهای immutability در V2 فقط UPDATE و DELETE را پوشش می‌دهند، نه INSERT را. سیاست‌های RLS مبتنی بر هویت Tenant اجازهٔ درج ردیف متعلق به همان Tenant را می‌دهند؛ اما تضمین نمی‌کنند رکوردها فقط از مسیر تابع ثبت متوازن ساخته شوند.

اثر اثبات‌شده: مجوزهای مستقیم دیتابیس امکان دور زدن مسیر کنترل‌شدهٔ ثبت و ساخت Journal نامتوازن را در تراکنش آزمایشی فراهم می‌کنند.

## کنترل‌هایی که موفق شدند

- هویت واقعی LOGIN هر Tenant به‌عنوان session_user و current_user مشاهده شد.
- ثبت معتبر و متوازن Tenant A از طریق post_journal موفق بود.
- SELECT مستقیم Tenant A با GUC جعلی، حساب‌های Tenant B را افشا نکرد.
- زنجیرهٔ Migrationهای V1 تا V4 روی PostgreSQL 18.7 با موفقیت اعمال شد.

### مراجع اصلی

- PostgreSQL 18، [سیاست‌های Row Security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)
- PostgreSQL 18، [دستور CREATE POLICY](https://www.postgresql.org/docs/18/sql-createpolicy.html)
- PostgreSQL 18، [دستور SET SESSION AUTHORIZATION](https://www.postgresql.org/docs/18/sql-set-session-authorization.html)
- راهنمای OWASP، [دسترسی امن به پایگاه داده](https://devguide.owasp.org/en/04-design/02-web-app-checklist/03-secure-database-access/)
- AWS Security Blog، [روش‌های امنیتی در SaaS چندمستاجری](https://aws.amazon.com/blogs/security/security-practices-in-aws-multi-tenant-saas-environments/)
- AWS Prescriptive Guidance، [PostgreSQL مدیریت‌شده برای SaaS چندمستاجری](https://docs.aws.amazon.com/prescriptive-guidance/latest/saas-multitenant-managed-postgresql/)

## مبنای استانداردها و الگوهای صنعتی

- مستندات PostgreSQL 18 تصریح می‌کند سیاست‌های permissive قابل‌اعمال با OR ترکیب می‌شوند، سیاست‌های restrictive با AND، و سیاست restrictive بدون حداقل یک سیاست permissive قابل‌اعمال به‌تنهایی دسترسی ایجاد نمی‌کند. این معناشناسی دقیقاً مبنای فنی F-01 است.
- مستندات PostgreSQL توضیح می‌دهد SECURITY DEFINER با مجوز مؤثر مالک تابع اجرا می‌شود؛ current_user برای بررسی مجوز تغییر می‌کند، درحالی‌که session_user هویت احراز‌شدهٔ نشست را حفظ می‌کند.
- راهنمای امنیت پایگاه دادهٔ OWASP بر کمترین سطح مجوز، اعتبارنامه‌های جدا برای مرزهای اعتماد متفاوت و استفاده از Stored Procedure برای حذف دسترسی مستقیم به جداول پایه تأکید دارد.
- راهنمای SaaS آمازون سه الگوی Pool، Bridge و Silo را می‌شناسد. مدل Pool همراه RLS می‌تواند از نظر عملیاتی کارآمد باشد، اما جداسازی Tenant باید به‌صورت متمرکز و صحیح اعمال شود؛ هیچ مدلی نیاز به تعریف دقیق مرز اعتماد را حذف نمی‌کند.

## گزینهٔ معماری پیشنهادی — هنوز تصویب نشده

نقص فعلی با تغییر یک کامنت یا حذف یک GRANT به‌تنهایی به‌طور ایمن حل نمی‌شود. سیستم دو مدل اعتماد را مخلوط کرده است: هویت دیتابیسی احراز‌شدهٔ Tenant و Executor مورد اعتمادی که سیاست RLS آن به GUC قابل‌تنظیم توسط فراخواننده متکی است. این دو نباید یک هویت اجرای SECURITY DEFINER مشترک داشته باشند.

**گزینهٔ ترجیحی در صورتی که مدل LOGIN مستقل برای هر Tenant حفظ شود:**

۱. ورودی Executor مبتنی بر GUC جدا بماند و فقط هویت دیتابیسی Backend مورد اعتماد بتواند آن را اجرا کند. نقش‌های LOGIN مربوط به Tenant نباید مجوز اجرای آن را داشته باشند.

۲. یک ورودی ثبت مختص Tenant ایجاد شود که مالک SECURITY DEFINER آن نقش اختصاصی NOLOGIN، NOINHERIT و NOBYPASSRLS باشد؛ این نقش نباید مالک جدول باشد یا عضو ledger_executor شود.

۳. ورودی Tenant باید tenant_id و product_id را از نگاشت خصوصی session_user استخراج کند. هویت Tenant نباید از آرگومان تابع یا GUCهای app.tenant_id/app.product_id پذیرفته شود.

۴. منطق مشترک ثبت در یک Helper محدود با SECURITY INVOKER فاکتور شود یا طراحی معادل آن به‌طور رسمی اثبات گردد. در اجرای Wrapper مربوط به Tenant، کاربر مؤثر باید همان مالک اختصاصی tenant-poster باقی بماند تا سیاست‌های GUC مختص Executor قابل‌اعمال نشوند؛ سیاست هویت Tenant برای PUBLIC باید تمام خواندن‌ها و نوشتن‌ها را محدود کند.

۵. مجوز INSERT/UPDATE/DELETE نقش‌های Tenant روی ledger_accounts، financial_effects، posting_requests، ledger_journals و ledger_lines لغو شود. فقط قابلیت اجرای تابع Tenant و حداقل سطح خواندن واقعاً لازم اعطا شود. تغییر تعریف حساب باید پشت Workflow جداگانهٔ پلتفرمی، مجاز و قابل ممیزی قرار گیرد.

۶. تمام توابع SECURITY DEFINER، مالک آن‌ها، مجوزهای EXECUTE، search_path، مجوز جداول و سیاست‌های RLS قابل‌اعمال ممیزی شوند. اصلاح post_journal به‌تنهایی اثبات مرز امنیتی کل دیتابیس نیست.

**تصمیم معماری بلندمدت هنوز باز است:** SaaS می‌تواند از (الف) اتصال‌های pooled مورد اعتماد برنامه با زمینهٔ GUC یا (ب) LOGIN دیتابیسی مستقل برای هر Tenant استفاده کند. راهنمای AWS مزایا و هزینه‌های Pool، Silo و Bridge را می‌پذیرد. گزینهٔ B هویت احراز‌شدهٔ Tenant را در خود دیتابیس فراهم می‌کند، اما هزینهٔ مدیریت اعتبارنامه، چرخش Secret، اندازهٔ Pool و چرخهٔ اتصال دارد. گزینهٔ A فقط زمانی قابل اتکاست که برنامه مرز اعتماد باشد، کلاینت‌ها نتوانند SQL دلخواه اجرا کنند، زمینهٔ Tenant از وضعیت احراز‌شدهٔ سمت سرور استخراج شود و زمینهٔ transaction-local بین درخواست‌ها نشت نکند. مدل ترکیبی فعلی — LOGINهای Tenant که توابع GUC متعلق به Executor را اجرا می‌کنند و هم‌زمان DML مستقیم Ledger دارند — قابل قبول نیست.

**دروازهٔ اعتبارسنجی پیش از پیاده‌سازی:** ماتریس قابلیت اعمال Policyها مدل شود؛ مسیر مثبت Tenant و Worker مورد اعتماد اثبات شود؛ جعل GUC در هر دو جهت رد شود؛ تمام DML مالی مستقیم Tenant رد شود؛ زنجیرهٔ کامل Migrationها به ترتیب واقعی آزموده شود، نه فقط V1 تا V4؛ و ترکیب هویت Runtime/Pool نیز اثبات گردد. این گزارش هیچ تغییر Migration یا Runtime را تصویب نمی‌کند.

## مسیر پیشنهادی اصلاح — صرفاً پیشنهاد، نه تغییر مصوب

این گزارش هیچ Migration یا تغییر Runtime را تصویب یا پیاده‌سازی نمی‌کند.

۱. مسیر Executor مورد اعتماد و مسیر ثبت Tenant احراز‌شده را جدا کنید. تابع SECURITY DEFINER که به GUC اعتماد می‌کند نباید برای LOGINهای Tenant قابل‌فراخوانی باشد. ورودی ثبت مختص Tenant باید Tenant و Product را از نگاشت هویت session_user استخراج کند و GUC قابل‌کنترل توسط فراخواننده را نادیده بگیرد. ورودی مبتنی بر GUC فقط برای هویت Backend مورد اعتماد باقی بماند.

۲. DML مستقیم نقش‌های Tenant روی جداول Ledger حذف شود. نقش Tenant نباید روی financial_effects، posting_requests، ledger_journals، ledger_lines یا ledger_accounts مجوز INSERT/UPDATE/DELETE داشته باشد. فقط دسترسی خواندنِ واقعاً لازم اعطا شود؛ همهٔ نوشتن‌های مالی باید از یک قابلیت محدود، کنترل‌شده و قابل ممیزی عبور کنند.

۳. ترکیب سیاست‌های مجوزدهی صریح و قابل اثبات باشد. نباید از توضیحات کامنت یا عضو نبودن در یک Role نتیجه گرفت که سیاست‌ها حتماً با AND ترکیب می‌شوند. طراحی Role و Policy باید هویت Tenant را به‌عنوان شرط اجباری در مسیر Tenant حفظ کند و ماتریس قابلیت اعمال سیاست‌ها روی PostgreSQL 18 آزموده شود.

۴. کنترل‌های مثبت حفظ شوند: ثبت معتبر Tenant، ثبت Worker مورد اعتماد، idempotency، توازن بر اساس ارز، اتمیک بودن Outbox و جداسازی Tenantها.

۵. کنترل‌های خصمانه اضافه شوند: جعل GUC از مسیر SECURITY DEFINER، UPDATE/DELETE مستقیم حساب، INSERT مستقیم به تمام جداول Ledger، عضویت Roleها، مالک تابع، حالت permissive/restrictive سیاست‌ها و شمارش مستقل وضعیت قبل و بعد.

## محدودیت‌ها و وضعیت انتشار

- شواهد تکمیل‌شده از دیتابیس ایزولهٔ CI هستند، نه Production.
- اعتبارنامه‌های Production، دادهٔ زندهٔ Tenant، مسیر شبکهٔ Production یا هویت واقعی Worker مستقر آزموده نشده‌اند.
- این گزارش ادعای استخراج داده یا وقوع Incident در Production نیست.
- اثبات روی SHA فایل تست 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9 نیز تکرار شد. Commitهای بعدی شاخه فقط گزارش دوزبانه، دفتر تصمیم و وضعیت پروژه را به‌روزرسانی کرده‌اند؛ Migrationها، Workflow و فایل تست آزموده‌شده تغییر نکرده‌اند. هیچ اصلاح Migration یا Runtime پیاده‌سازی نشده است.
- صرفاً بر اساس این اثبات نمونه‌ای، Merge، Deploy یا Migration در Production انجام نشود.
- مسیر مجوزدهی Tenant/Ledger در V1 تا V4 تا زمان اصلاح و اثبات مستقل مجدد، مانع انتشار (Release Blocker) تلقی شود.
