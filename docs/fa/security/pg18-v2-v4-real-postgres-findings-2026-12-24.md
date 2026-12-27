# یافته‌های امنیتی Tenant/Ledger در PostgreSQL 18.7 و اثبات Candidate مربوط به V19

**شناسه سند:** LOT-SEC-PG18-V19-001 | **نسخه:** ۱.۱.۵ | **وضعیت:** اثبات Candidate مربوط به Ledger در V19 موفق؛ قابلیت‌های بین‌Tenant در Ledger/Outbox/Broker بازتولید شد؛ مسیر مشروط V14 برای Batch پرداخت نیز بازتولید شد؛ برای Production تصویب نشده است.

تاریخ ارزیابی: ۲۰۲۶-۱۲-۲۴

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

## مسیر اولیهٔ اصلاح — با اثبات Candidate مربوط به V19 در ادامه تکمیل شده است

این بخش پیشنهاد اولیه پس از یافته‌ها را ثبت می‌کند. پس از آن Candidate مربوط به V19 روی شاخهٔ ایزوله پیاده‌سازی و آزموده شد؛ اما برای Production تصویب نشده و هیچ تغییر Runtime یا Production انجام نشده است.

۱. مسیر Executor مورد اعتماد و مسیر ثبت Tenant احراز‌شده را جدا کنید. تابع SECURITY DEFINER که به GUC اعتماد می‌کند نباید برای LOGINهای Tenant قابل‌فراخوانی باشد. ورودی ثبت مختص Tenant باید Tenant و Product را از نگاشت هویت session_user استخراج کند و GUC قابل‌کنترل توسط فراخواننده را نادیده بگیرد. ورودی مبتنی بر GUC فقط برای هویت Backend مورد اعتماد باقی بماند.

۲. DML مستقیم نقش‌های Tenant روی جداول Ledger حذف شود. نقش Tenant نباید روی financial_effects، posting_requests، ledger_journals، ledger_lines یا ledger_accounts مجوز INSERT/UPDATE/DELETE داشته باشد. فقط دسترسی خواندنِ واقعاً لازم اعطا شود؛ همهٔ نوشتن‌های مالی باید از یک قابلیت محدود، کنترل‌شده و قابل ممیزی عبور کنند.

۳. ترکیب سیاست‌های مجوزدهی صریح و قابل اثبات باشد. نباید از توضیحات کامنت یا عضو نبودن در یک Role نتیجه گرفت که سیاست‌ها حتماً با AND ترکیب می‌شوند. طراحی Role و Policy باید هویت Tenant را به‌عنوان شرط اجباری در مسیر Tenant حفظ کند و ماتریس قابلیت اعمال سیاست‌ها روی PostgreSQL 18 آزموده شود.

۴. کنترل‌های مثبت حفظ شوند: ثبت معتبر Tenant، ثبت Worker مورد اعتماد، idempotency، توازن بر اساس ارز، اتمیک بودن Outbox و جداسازی Tenantها.

۵. کنترل‌های خصمانه اضافه شوند: جعل GUC از مسیر SECURITY DEFINER، UPDATE/DELETE مستقیم حساب، INSERT مستقیم به تمام جداول Ledger، عضویت Roleها، مالک تابع، حالت permissive/restrictive سیاست‌ها و شمارش مستقل وضعیت قبل و بعد.

## اثبات Candidate مربوط به V19 — اجرای ایزولهٔ PostgreSQL 18.7 در CI (۲۰۲۶-۱۲-۲۴)

**نتیجهٔ سوئیت Candidate موفق است؛ اما برای Production تصویب نشده است.**

Migration افزایشی V19 روی شاخهٔ امنیتی ایزوله اضافه شد. این Migration یک سقف هویتی از نوع restrictive روی هر شش رابطهٔ Ledger اعمال می‌کند، DML مستقیم Tenantها و مجوزهای DML قابل‌واگذاری Broker را حذف می‌کند و Provisioning نقش‌های Tenant را طوری تغییر می‌دهد که نقش‌های جدید فقط دسترسی خواندن و قابلیت اجرای تابع ثبت کنترل‌شده را دریافت کنند.

**منشأ دقیق شواهد**

- شاخه: `security/pg18-v2-v4-tenant-ledger-proof`
- Commit آزموده‌شده: `5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f`
- اجرای Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/51647423227
- نتیجه: ۱۳ موفق، صفر ناموفق، صفر Skip و صفر Cancel
- سرور PostgreSQL: نسخهٔ 18.7 (Debian 18.7-1.pgdg12+5)
- Node.js: نسخهٔ 26.13.0؛ npm: نسخهٔ 11.20.0؛ کلاینت psql: نسخهٔ 16.16
- SHA-256 فایل SQL مربوط به V19: `7bfd230f8c4b411f3e7d0bfdcbeec7852291464896f29282c43045e6166e1938`
- SHA-256 فایل منبع تست: `a6fa41562ade2c0ca8981cc187e66300eaf2ea93173c4385d8105e000ed45d62`
- Artifact: `pg18-v2-v4-tenant-ledger-security-51647423227-1` با شناسهٔ `17793123044`
- SHA-256 فایل ZIP آرتیفکت، پس از دانلود و محاسبهٔ مستقل: `301d17167d746b358122d488588c418f71c6e7be977d796733b1b9333550c7e1`

**کنترل‌هایی که موفق شدند**

۱. تست تمام فایل‌های Migration موجود در این شاخه را به ترتیب عددی اعمال کرد: V1 تا V10، سپس V12 تا V16 و V19. SHA-256 هر فایل SQL اعمال‌شده نیز ثبت شد.

۲. LOGIN مربوط به Tenant A که در نگاشت Tenant ثبت شده است، همچنان می‌تواند از مسیر `post_journal` یک Journal متوازن برای Tenant/Product خودش ایجاد کند.

۳. نقش‌های موجود Tenant A و B و نقش جدید Tenant C که پس از V19 Provision شد، مجوز SELECT و اجرای تابع معتبر `post_journal` را دارند؛ اما روی هیچ‌یک از شش رابطهٔ Ledger مجوز مستقیم INSERT/UPDATE/DELETE ندارند.

۴. نقش‌های `creds_owner` و `lottorito_app` نیز روی این روابط مجوز مستقیم DML ندارند.

۵. یک LOGIN آزمایشی و موقت Backend که صراحتاً عضو `lottorito_app` شده بود، توانست با GUCهای تراکنشی Tenant/Product ثبت مالی انجام دهد.

۶. همان مسیر Backend مورد اعتماد توانست رویدادهای Outbox را Claim و Acknowledge کند.

۷. هر شش رابطهٔ Ledger همچنان RLS فعال و FORCE دارند و سقف هویتی restrictive مربوط به V19 روی آن‌ها نصب است.

۸. Tenant A نتوانست با جعل GUC خارج از SECURITY DEFINER، ردیف‌های Tenant B را بخواند.

۹. Tenant A نتوانست صرفاً با جعل GUC محصول، داده‌های محصول دیگر را بخواند یا در آن ثبت انجام دهد.

۱۰. Tenant A نتوانست تابع SECURITY DEFINER یعنی `post_journal` را با GUCهای Tenant B اجرا کند.

۱۱. Tenant A نتوانست حساب Ledger را مستقیماً UPDATE یا DELETE کند.

۱۲. Tenant A نتوانست در هیچ‌یک از شش رابطهٔ Ledger مستقیماً INSERT انجام دهد.

**محدودیت موجودی Migrationها**

موجودی Migrationهای این شاخه شامل V11، V17 و V18 نیست. Migrationهای V17/V18 در کارهای payout جداگانه و هنوز Mergeنشده قرار دارند و در این اجرا اعمال نشدند. Harness به‌صورت خودکار تمام فایل‌های موجود با الگوی V*.sql را پیدا و اجرا می‌کند؛ بنابراین وقتی V17/V18 در شاخهٔ یکپارچه‌سازی حاضر باشند، اجرای بعدی آن‌ها را نیز در ترتیب صحیح اعمال خواهد کرد. نتیجهٔ فعلی V19 را در برابر موجودی کنونی این شاخه اثبات می‌کند، نه در برابر Stack نهایی V17/V18.

**محدودیت هویت Runtime — مانع انتشار**

آزمون مثبت Backend از یک LOGIN موقت مخصوص CI با نام `lottorito_backend_ci` استفاده کرد. این نقش با NOSUPERUSER و NOBYPASSRLS ساخته شد و عضویت `lottorito_app` به آن داده شد. این موضوع هویت واقعی اتصال دیتابیس `TenantPool` مستقر را اثبات نمی‌کند. پیش از هر Cutover در Production باید مستقلاً ثابت شود LOGIN واقعی برنامه عضو `lottorito_app` با مجوزهای موروثی لازم است، Superuser نیست، BYPASSRLS ندارد و LOGINهای Tenant نیز عضو Roleهای مورد اعتماد نیستند. کد بررسی‌شدهٔ `TenantPool` رشتهٔ اتصال و تنظیم GUC مربوط به Tenant را نشان می‌دهد، اما به‌تنهایی هویت احراز‌شدهٔ نشست مستقر یا Composition Root کامل را اثبات نمی‌کند.

بنابراین V19 مسیرهای مجوزدهی شش Relation مربوط به Ledger را در محیط اثبات ایزوله می‌بندد، اما **هنوز تأیید انتشار Production نیست**. هویت Runtime واقعی، Stack یکپارچهٔ V17/V18، فهرست کامل توابع SECURITY DEFINER و Dry-run استقرار همچنان دروازه‌های باز هستند. هیچ Merge، Migration در Production یا Deploy انجام نشده است.

## محدودیت‌ها و وضعیت انتشار

- شواهد تکمیل‌شده از دیتابیس ایزولهٔ CI هستند، نه Production.
- اعتبارنامه‌های Production، دادهٔ زندهٔ Tenant، مسیر شبکهٔ Production یا هویت واقعی Worker مستقر آزموده نشده‌اند.
- این گزارش ادعای استخراج داده یا وقوع Incident در Production نیست.
- اثبات روی SHA فایل تست 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9 نیز تکرار شد. Commitهای بعدی شاخه فقط گزارش دوزبانه، دفتر تصمیم و وضعیت پروژه را به‌روزرسانی کرده‌اند؛ Migrationها، Workflow و فایل تست آزموده‌شده تغییر نکرده‌اند. هیچ اصلاح Migration یا Runtime پیاده‌سازی نشده است.
- صرفاً بر اساس این اثبات نمونه‌ای، Merge، Deploy یا Migration در Production انجام نشود.
- مسیر مجوزدهی Tenant/Ledger در V1 تا V4 تا زمان یکپارچه‌سازی V19، اثبات هویت واقعی Backend در Production و اثبات مستقل Stack کامل Migration/Runtime، مانع انتشار (Release Blocker) باقی بماند.

 
## نتیجهٔ خصمانهٔ تکمیلی — مرز Outbox (۲۰۲۶-۱۲-۲۴)

این نتیجهٔ تکمیلی هر برداشت کلی از کنترل مثبت Outbox در V19 را محدود می‌کند: آن کنترل فقط ثابت می‌کند Backend مورد اعتماد قادر به اجرای تابع Outbox آزموده‌شده است؛ نه اینکه دسترسی آن به Tenant خودش محدود مانده باشد.

یک آزمون Characterization جدید روی PostgreSQL واقعی 18.7 با LOGIN احرازشدهٔ TCP مربوط به Tenant B، یک Journal و رویداد واقعی Outbox ایجاد کرد. سپس LOGIN مستقل lottorito_backend_ci که عضو lottorito_app است، app.tenant_id و app.product_id را برای Tenant B جعل کرد، رویداد را از طریق تابع SECURITY DEFINER به نام claim_outbox_events در V3 با موفقیت Claim کرد و آن را Acknowledge نمود. تغییر وضعیت بین Tenantها بازتولید شد.

- اجرا: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)
- آرتیفکت: [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)
- Commit آزموده‌شده: 7115f608241ddcaa3bfb6955ad8a04116ecf5072
- SHA-256 فایل ZIP آرتیفکت: 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517
- نتیجه سوئیت: ۱۷/۱۷ موفق، زیرا آزمون Characterization خصمانه عمداً انتظار این دورزدن شناخته‌شده را دارد. این نتیجه PASS امنیتی نیست.
- موجودی دقیق Migration: V1 تا V10، V12 تا V16 و V19؛ V11 موجود نیست و V17/V18 حضور ندارند.

RLS وضعیت تحویل در V3 به GUCهای قابل‌نوشتن توسط فراخواننده متکی است؛ توابع SECURITY DEFINER مربوط به Outbox با هویت outbox_executor اجرا می‌شوند و lottorito_app مجوز اجرای آن‌ها را دارد. سقف Restrictive مربوط به V19 جدول‌های outbox_delivery_state، consumer_inbox، consumer_effects یا جدول Audit مربوط به Requeue در V16 را پوشش نمی‌دهد. بنابراین نتیجهٔ V19 برای شش Relation مربوط به Ledger در محدودهٔ خودش معتبر است، اما گیت کلی امنیت Tenant/Ledger/Outbox را نمی‌بندد.

**وضعیت انتشار به‌روزشده:** اگر الزام این است که SQL Injection یا تسلط مهاجم بر LOGIN مشترک API همچنان به همان Tenant محدود بماند، مدل GUC مشترک مورد اعتماد قابل قبول نیست. هویت سرویس را از Capabilityهای آن جدا کنید؛ قرارداد Worker مربوط به Outbox را مستقل، احرازشده و محدود طراحی کنید؛ تمام مسیرهای State و Function در Outbox را سخت‌سازی کنید؛ آزمون Characterization را به Assertion رد دسترسی معکوس کنید؛ و سوئیت کامل LOGIN واقعی را دوباره اجرا کنید. هیچ سیستم Production بررسی یا تغییر داده نشده است.


آزمون Characterization سوم، شکاف باقی‌مانده در کنترل Backend مورد اعتماد V19 را نیز بست: همان LOGIN مشترک Backend، GUCهای Tenant B را جعل کرد و از مسیر post_journal یک Journal متوازن متعلق به Tenant B ثبت نمود. تابع ledger_context_ceiling در V19 عضویت در lottorito_app را صریحاً مسیر GUC مورد اعتماد تلقی می‌کند؛ بنابراین این رفتار با مدل اعتماد فعلی سازگار است و ثابت می‌کند LOGIN مشترک هم در Ledger و هم در Outbox اختیار چند-Tenant دارد. اجرای به‌روزشدهٔ ۱۷/۱۷ در بالا پیوند شده است.


آزمون Characterization سوم نیز اثبات کرد همان LOGIN مشترک Backend می‌تواند Context مربوط به Tenant B را تنظیم کند و از مسیر post_journal یک Journal متوازن برای Tenant B ثبت نماید. شاخهٔ Backend مورد اعتماد در V19، Context مبتنی بر GUC را برای نشست‌هایی که عضو lottorito_app طبقه‌بندی می‌شوند صریحاً می‌پذیرد؛ بنابراین این LOGIN مشترک هم در Ledger و هم در Outbox اختیار چند-Tenant دارد. اجرای ۱۷/۱۷ شامل این Characterization مربوط به Ledger و دو Characterization مربوط به Outbox است. سبز بودن اجرا یعنی سه مسیر مورد انتظار دسترسی بین Tenantها بازتولید شده‌اند، نه اینکه امن باشند.


آزمون خصمانهٔ چهارم اثبات کرد همان LOGIN مشترک Backend می‌تواند تابع private_creds.provision_tenant_role را برای UUID دلخواه Tenant D فراخوانی کند. تابع SECURITY DEFINER متعلق به creds_owner یک Role قطعی با ویژگی‌های NOLOGIN/NOSUPERUSER/NOBYPASSRLS ایجاد کرد و Binding مربوط به tenant_role_map را درج نمود. Role ایجادشده NOLOGIN است؛ بنابراین این نتیجه به معنی تصاحب Credential یا دسترسی احرازشده به Tenant D نیست؛ بلکه اختیار Provisioning غیرمجاز Broker و مسیر مصرف منابع/آلوده‌سازی Namespace مربوط به Role و Map است که در اختیار LOGIN مشترک API قرار گرفته. به همین دلیل مجوز EXECUTE مربوط به Broker باید از lottorito_app حذف و پشت هویت مستقل Broker همراه با کنترل مجوز فراخواننده قرار گیرد.


Characterization پنجم، یک Primitive طراحی برای تفکیک نشانگر GUC مورد اعتماد از Capabilityهای سرویس را اعتبارسنجی کرد. روی PostgreSQL 18.7، یک LOGIN که با گزینه‌های WITH INHERIT FALSE و SET FALSE عضو Role نشانگر شده بود، همچنان در pg_has_role(...,'MEMBER') برابر true داشت؛ در حالی که USAGE و SET برابر false بودند، مجوزهای اعطاشده به Role نشانگر به آن LOGIN به ارث نمی‌رسید و SET ROLE با SQLSTATE 42501 رد شد. این نتیجه فقط معنای Membership نشانگر را اعتبارسنجی می‌کند؛ اگر خود API مشترک عضو نشانگری باشد که Context بین‌Tenant مبتنی بر GUC را مجاز می‌کند، API امن نمی‌شود. برای هر مرز اعتماد از نشانگر مستقل استفاده شود و نشانگر مورد اعتماد Ledger هرگز به LOGIN مربوط به API Tenant-facing داده نشود. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


## Characterization مجوز تابع Definer مربوط به Batch پرداخت در V14 (۲۰۲۶-۱۲-۲۴)

Characterization خصمانهٔ ششم، تابع `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)` را که در V14 معرفی شده بررسی کرد. PostgreSQL 18.7 تأیید می‌کند Overload جدید SECURITY DEFINER، مجوز پیش‌فرض PUBLIC EXECUTE را حفظ کرده است. مالک تابع `ledger_owner` است؛ بدنهٔ تابع ردیف `payout_batch_runs` را فقط با `batch_id` انتخاب و به‌روزرسانی می‌کند و Tenant/Product را مستقلاً به GUCها مقید نمی‌کند. Policy مربوط به FORCE RLS جدول همچنان مبتنی بر GUC است.

محدودیت مهم در دامنهٔ نتیجه: LOGIN واقعی `lottorito_backend_ci` در پیکربندی فعلی روی Schema به نام `private` مجوز USAGE ندارد؛ بنابراین در وضعیت فعلی نمی‌تواند نام تابع را Resolve یا آن را فراخوانی کند. تست ابتدا همین Denial را اثبات می‌کند و نبود UPDATE مستقیم روی جدول را نیز تأیید می‌کند؛ سپس فقط در دیتابیس موقت CI و فقط برای مدت Probe، مجوز USAGE روی Schema را موقتاً اعطا می‌کند و نشان می‌دهد همان LOGIN مشترک می‌تواند GUCهای Tenant B را جعل کرده و Batch در حال اجرای Tenant B را با تغییر Status/Stages/Counters خاتمه دهد. مجوز موقت در بلوک `finally` پس گرفته می‌شود؛ هیچ Migration مخزن یا دیتابیس Production تغییر نکرده است. بنابراین این یک مسیر افزایش اختیار مشروط و بازتولیدشده در صورت اعطای USAGE روی Schema خصوصی به API مشترک یا هویت سرویس مشترک دیگر است، نه اثبات قابلیت فراخوانی تابع توسط Backend فعلی بدون آن مجوز Schema.

همان بررسی ACL نشان داد LOGIN مشترک API مجوز SELECT روی `public.ledger_accounts` و USAGE روی `private` ندارد؛ در حالی که `PayoutService` مستقیماً از `ledger_accounts` می‌خواند و `private.apply_payout_transition` را فراخوانی می‌کند. بنابراین قرارداد Capability بین PayoutService و دیتابیس در وضعیت فعلی اثبات نشده و اگر بدون Runner/هویت مستقل و دارای مجوزهای لازم با همین LOGIN اجرا شود، شکست خواهد خورد. خود `TenantPool` فقط GUC مربوط به Tenant را تنظیم می‌کند؛ Composition Root یا Runner متصل و قابل‌اثباتی پیدا نشد که تأمین نقش/مجوزهای مفقود را نشان دهد.

نسخهٔ اولیهٔ این تست جدید به‌دلیل تلاش برای Resolve کردن regprocedure از Schema خصوصی توسط Session محدود Backend شکست خورد. این خطای Introspection در Test Harness بود، نه شکست آزمون محصول. نسخهٔ اصلاح‌شده Metadata مجوز را از اتصال مدیریتی تست بررسی می‌کند، نبود USAGE در Backend واقعی را Assert می‌کند و سپس Probe مشروط و موقت را اجرا می‌کند. فقط اجرای اصلاح‌شده مبنای گزارش ۱۹/۱۹ است.

گزینه‌های اصلاح (هنوز پیاده‌سازی یا تصویب نشده): حذف PUBLIC EXECUTE از تمام توابع SECURITY DEFINER و اعطای آن فقط به Capabilityهای نام‌دار و محدود؛ حفظ محدودیت USAGE روی Schema `private`؛ مقیدکردن توابع Batch پرداخت به هویت احرازشدهٔ Tenant/Product به‌جای GUC قابل‌جعلِ صرف؛ و پیاده‌سازی Adapter تراکنش Payout مستقل با Capabilityهای Reader/Transition که جداگانه آزموده شده باشند. برای رفع خطای Runtime، به‌صورت گسترده USAGE روی `private`، عضویت در `ledger_executor` یا SELECT مستقیم Ledger به `lottorito_app` اعطا نشود.

Run [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549); tested commit cce7f2d8924b32546c13eff4ad7e87c79e6c6d18; artifact [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991); independently downloaded ZIP SHA-256 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419; test-file SHA-256 dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. Exact available migration inventory: V1–V10, V12–V16, V19 (V11, V17 and V18 absent). 19/19 tests passed, 0 skipped. The red-team tests intentionally prove expected-positive capability paths; this is characterization evidence, NOT a security acceptance PASS.

منابع: [PostgreSQL 18 CREATE FUNCTION — امنیت SECURITY DEFINER و PUBLIC EXECUTE پیش‌فرض](https://www.postgresql.org/docs/18/sql-createfunction.html)؛ [PostgreSQL 18 Row Security — رفتار مالک و FORCE RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).
