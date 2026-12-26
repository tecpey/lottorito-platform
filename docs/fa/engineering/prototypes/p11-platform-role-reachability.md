# P-11 — ممیزی قابلیت دسترسی نقش‌ها و امنیت PostgreSQL در پلتفرم

**شناسه سند:** LOT-PROT-P11-001 | **نسخه:** ۰.۳.۰ | **وضعیت:** مشخصه‌سازی PostgreSQL 18.7 راستی‌آزمایی شد؛ افشاها بازتولید شدند (نه قبولی امنیتی) | **تاریخ بازبینی:** ۲۰۲۶-۱۲-۲۵

## هدف و مرز تصمیم

این آزمایش موقت و صرفاً مبتنی بر داده ساختگی، قابلیت دسترسی واقعی Roleها، توابع، جداول و Policyهای RLS را روی PostgreSQL واقعی 18.7 و با Migrationهای خود پلتفرم مشخص می‌کند. این آزمایش ادامه ممیزی فقط‌خواندنی قبلی است و دقیقاً مجموعه Migration موجود در نسخه مبنای main را اجرا می‌کند.

این کار اصلاح نقص، طراحی نهایی Credential عملیاتی، قبولی کامل جداسازی Tenant، تست نفوذ بیرونی، تأیید آمادگی Production یا مجوز فعال‌سازی Tenant Login، Workerهای Outbox یا پرداخت نیست. هیچ Migration یا کد Runtime پلتفرم را تغییر نمی‌دهد.

## رکورد راستی‌آزمایی — ۲۰۲۶-۱۲-۲۵

- اجرای GitHub Actions: [51675676562](https://github.com/tecpey/lottorito-platform/actions/runs/51675676562) — با موفقیت روی Head فعلی PR و Commit دقیق 1db789ccfea0f79f79984d4d0f28ffbb9bfde05d تکمیل شد.
- Artifact شواهد تغییرناپذیر: [p11-platform-role-reachability-51675676562-1](https://github.com/tecpey/lottorito-platform/actions/runs/51675676562/artifacts/17804032895)، با اندازه ۶٬۱۱۱ بایت و نگهداری ۳۰روزه.
- PostgreSQL: نسخه 18.7 (Debian 18.7-1.pgdg12+5)، مقدار server_version_num برابر 180007؛ مقدار createrole_self_grant خالی و مطابق پیش‌فرض بود.
- Node.js: نسخه v26.13.0؛ node-postgres: نسخه 8.23.1.
- SHA-256 منبع تست: 334a456a4683d83d7ce20a627d96e34055b662e4e7ca58cf164ab5f5b12a4753.
- Migrationهای دقیق: ۱۵ فایل، V1 تا V10 و V12 تا V16؛ SHA-256 هر فایل SQL در گزارش Artifact ثبت شده است.
- خط مبنای Roleهای تعریف‌شده در Migration پیش از فعال‌سازی تست ثبت شد: lottorito_app دارای NOLOGIN؛ creds_owner دارای LOGIN + CREATEROLE + NOINHERIT؛ ledger_executor و outbox_executor دارای NOLOGIN. Tenant Roleهای ساخته‌شده توسط V4 نیز NOLOGIN بودند.
- نتیجه: ۵ مورد EXPOSURE_CONFIRMED، دو مورد NEGATIVE_CONTROL_PASS و دو Snapshot از Catalog با وضعیت OBSERVED. سبزشدن Workflow به این معناست که یافته‌های مورد انتظار با موفقیت بازتولید شدند؛ این نتیجه قبولی امنیتی نیست.

یک شاخه مستقل و از قبل موجود با نام [security/pg18-v2-v4-tenant-ledger-proof](https://github.com/tecpey/lottorito-platform/tree/security/pg18-v2-v4-tenant-ledger-proof)، Candidate مربوط به V19 و گزارش تست واقعی PostgreSQL با نتیجه ۱۹/۱۹ دارد. آن Candidate در main نیست و در اجرای P-11 وارد نشده است. شواهد اصلاح V19 را از مشخصه‌سازی خط مبنای main در این سند جدا نگه دارید.

## خط مبنای منجمد منبع

- مخزن: tecpey/lottorito-platform
- شاخه مبنا: main
- Commit مبنا: f9cc3886979385bf4adfdb7adf820a17b1fe5676
- Migrationهای اجراشده: V1 تا V10 و V12 تا V16. در این Commit از main، V11 وجود ندارد و عمداً از هیچ PR بازی وارد آزمایش نمی‌شود.
- PostgreSQL: نسخه 18.7، مطابق الگوی Image موجود postgres:18.7-bookworm در CI.
- Node.js: نسخه 26.13.0.
- node-postgres: نسخه دقیق استخراج‌شده از platform/package-lock.json.
- خط مبنای Roleها در Migration و پیش از تغییرات تست: lottorito_app دارای NOLOGIN است؛ creds_owner دارای LOGIN + CREATEROLE + NOINHERIT است؛ ledger_executor و outbox_executor دارای NOLOGIN هستند. Tenant Roleهای ساخته‌شده توسط V4 نیز NOLOGIN هستند.
- Tenant IDها، Account IDها، رمزها، رویدادهای Journal و تمام داده‌های درج‌شده ساختگی‌اند و برای دیتابیس موقت CI تولید می‌شوند.

اگر مجموعه نسخه‌های Migration با فهرست منجمدشده تفاوت داشته باشد، Harness متوقف می‌شود. خروجی JSON شامل SHA-256 هر Migration، نسخه و version_num دیتابیس، مقدار createrole_self_grant، نسخه Node.js، نسخه node-postgres و Commit دقیق منبع خواهد بود.

## محدوده پیاده‌سازی‌شده آزمایش

۱. اجرای همه Migrationهای فهرست منجمدشده روی دیتابیس PostgreSQL تازه و با اتصال مدیریتی آزمایش.
۲. ابتدا ویژگی‌های Roleها را در وضعیت تعریف‌شده توسط Migration ثبت کنید. فقط در دیتابیس موقت، برای lottorito_app رمز تست تعیین و LOGIN را فعال کنید؛ سپس Tenantهای ساختگی A و B و C را از طریق تابع واقعی Provisioning در V4 بسازید؛ فقط برای A و B، LOGIN را فعال کنید و C را NOLOGIN نگه دارید. creds_owner در V4 از ابتدا LOGIN دارد، اما فقط رمز موقت تست دریافت می‌کند. هیچ Credential عملیاتی استفاده نمی‌شود.
۳. تهیه Snapshot از pg_roles، pg_auth_members، قابلیت دسترسی MEMBER/USAGE/SET در pg_has_role، مالکیت و EXECUTE توابع SECURITY DEFINER، ACL جداول و ترکیب Policyهای pg_policies.
۴. بررسی عضویت ضمنی CREATEROLE برای creds_owner و آزمون اینکه آیا این نقش می‌تواند داخل تراکنشی که در پایان Rollback می‌شود، به خودش SET برای یک Tenant Role اعطا کند.
۵. آزمون SET ROLE از lottorito_app و Tenant A به هر دو ledger_executor و outbox_executor و از Tenant A به Tenant B؛ SQLSTATE واقعی PostgreSQL ثبت می‌شود.
۶. مقایسه SELECT مستقیم Tenant A با GUC جعلی Tenant B در برابر فراخوانی post_journal توسط Tenant A با همان GUC جعلی.
۷. آزمون INSERT مستقیم Tenant A در financial_effects و ledger_journals، سپس آزمون گیت موجودی V5، امکان UPDATE فیلد allow_negative_balance توسط Tenant Role و درج Ledger Line فقط-اعتباری.
۸. فراخوانی توابع Metrics و Requeue در V16 با lottorito_app، GUC متعلق به Tenant B و مقدار Actor ارسالی فراخواننده؛ سپس بررسی رکورد Audit.
۹. تولید گزارش JSON شامل Snapshotهای Catalog، Hashهای Migration، منشأ دقیق اجرای تست و یافته‌های مشاهده‌شده؛ ذخیره فایل‌های JSON و provenance و بارگذاری آن‌ها به‌عنوان Artifact سی‌روزه GitHub Actions.

## تفسیر امنیتی و یافته‌های تحت آزمون

آزمایش سه نوع نتیجه را از هم جدا می‌کند:

- **NEGATIVE_CONTROL_PASS:** منع یا کنترل جداسازی مورد انتظار واقعاً مشاهده شده است.
- **EXPOSURE_CONFIRMED:** SQL فعلی Migration/Runtime اجازه اقدام خصمانه مورد آزمون را داده است.
- **OBSERVED:** شواهد Catalog ثبت شده‌اند، بدون آنکه ایمن‌بودن پیکربندی ادعا شود.

سبزشدن CI یعنی رفتارهای فعلی بازتولید شده‌اند؛ به معنی قبولی امنیتی نیست.

### P11-ROLE-01 — معناشناسی عضویت CREATEROLE

PostgreSQL 18 هنگام ساخت Role توسط یک نقش غیر-Superuser دارای CREATEROLE، به‌طور خودکار عضویت ADMIN برای نقش سازنده ایجاد می‌کند. با مقدار پیش‌فرض createrole_self_grant، گزینه‌های مورد انتظار ADMIN=true، INHERIT=false و SET=false هستند. Harness این مقادیر را از Catalog می‌خواند، سپس امکان Self-grant کردن SET را داخل یک Transaction بررسی و در پایان آن را Rollback می‌کند.

این عضویت مستقیم در ledger_executor یا outbox_executor نیست. بااین‌حال، عبارت V4 که می‌گوید creds_owner عضو هیچ Tenant Roleای نمی‌شود دقیق نیست: این نقش یک عضویت ضمنی ADMIN دارد، هرچند به‌صورت پیش‌فرض نمی‌تواند Privilegeهای آن Role را به ارث ببرد یا SET ROLE کند. V4 نقش creds_owner را با LOGIN + CREATEROLE + NOINHERIT تعریف می‌کند؛ خود Migration وجود رمز قابل‌استفاده یا مسیر اتصال Production را اثبات نمی‌کند. ADMIN یک اختیار مدیریتی قدرتمند است و باید بخشی از مرز اعتماد Credential Broker تلقی شود.

### P11-BROKER-01 — Backend مشترک می‌تواند Provisioning نقش Tenant را اجرا کند

lottorito_app مجوز مستقیم EXECUTE روی تابع Provisioning در V4 دارد. اجرای واقعی PostgreSQL با LOGIN آزمایشی و موقت برای این Role که در Migration دارای NOLOGIN است، از آن برای ساخت Mapping ساختگی Tenant C و Role با وضعیت NOLOGIN استفاده کرد. بررسی Catalog تأیید کرد Role جدید SUPERUSER نیست و BYPASSRLS نیز ندارد. این قابلیت، اختیار Provisioning، کنترل Namespace نقش‌ها و مصرف منابع است؛ مدرک امکان Login نقش lottorito_app در Production، ورود آن به‌عنوان Tenant C یا صدور Credential برای Tenant C نیست. Login دیتابیس Production و مسیر Authorization در API همچنان راستی‌آزمایی نشده‌اند.

### P11-ROLE-02 — تفاوت عضویت Executor با EXECUTE مستقیم تابع

تلاش واقعی SET ROLE توسط Tenant A و lottorito_app به ledger_executor و outbox_executor با SQLSTATE برابر 42501 رد شد؛ Tenant A همچنین نتوانست به Tenant B سوئیچ کند. این نتیجه تأیید می‌کند در گراف Membership آزمایش‌شده مسیر SET ROLE وجود ندارد. اما جلوی EXECUTE مستقیم توابع SECURITY DEFINER را نمی‌گیرد: Tenant A روی post_journal مجوز EXECUTE دارد و lottorito_app روی post_journal، Provisioning برورکر، Metrics و Requeue در V16 مجوز EXECUTE دارد. EXECUTE مستقیم و SET ROLE دو مسیر اختیار مستقل‌اند و باید جداگانه ممیزی شوند.

### P11-RLS-02 — ترکیب Policyها داخل SECURITY DEFINER

کنترل منفی مورد انتظار این است که SELECT مستقیم Tenant A حتی با جعل GUC به Tenant B، همچنان فقط داده‌های Tenant A را نشان دهد. اما فراخوانی تابع متفاوت است: post_journal از نوع SECURITY DEFINER است و با current_user=ledger_executor اجرا می‌شود، درحالی‌که session_user همچنان Tenant A است. در این وضعیت Policy مربوط به GUC برای Executor و Policy عمومی مبتنی بر session_user هر دو قابل اعمال‌اند و Policyهای permissive با OR ترکیب می‌شوند. بنابراین GUC متعلق به Tenant B می‌تواند داخل تابع، شرط Policy مربوط به Executor را برآورده کند.

این اجرا ثبت یک Journal متوازن برای Tenant B توسط Tenant A آزمایشی را پس از تنظیم GUC متعلق به Tenant B بازتولید کرد. Tenant Roleهای ساخته‌شده در Migration دارای NOLOGIN هستند و Harness فقط در دیتابیس موقت LOGIN را فعال کرد. این نتیجه نشان می‌دهد اگر Tenant Login فعال شود، توضیح cross-neutralisation در V4 برای این مسیر SECURITY DEFINER صحیح نیست. این یک افشای بین‌Tenant در طراحی Migration است؛ نه اثبات دسترسی مهاجم خارجی به دیتابیس Production.

### P11-LEDGER-01 — نوشتن مستقیم مالی توسط Tenant Role

V4 به Tenant Roleها روی چند جدول Ledger مجوز SELECT، INSERT، UPDATE و DELETE می‌دهد. Harness هم Privilege واقعی PostgreSQL و هم یک توالی نوشتن مستقیم را آزمایش می‌کند که post_journal را دور می‌زند. همچنین بررسی می‌کند Tenant Role پس از آنکه Trigger در V5 اضافه‌برداشت را رد کرد، آیا می‌تواند allow_negative_balance را تغییر دهد یا خیر.

این توالی با Tenant A آزمایشی بازتولید شد (Tenant Role ایجادشده در Migration دارای NOLOGIN است). V5 درج اولیه Line فقط-اعتباری را با SQLSTATE برابر 22023 به‌درستی رد کرد. سپس Tenant A مقدار allow_negative_balance را از false به true تغییر داد و Line فقط-اعتباری را درج کرد؛ نتیجه، موجودی مشتق منفی و Journal ثبت‌شده مستقیم و نامتوازن بود. این رفتار نشان می‌دهد پیش از فعال‌سازی Tenant Login، Trigger مربوط به V5 جایگزین محدودکردن DML مستقیم مالی نیست. این نتیجه به معنی دورزدن Triggerهای تغییرناپذیری UPDATE/DELETE نیست؛ تست از INSERT مستقیم و UPDATE مجاز پیکربندی حساب استفاده می‌کند.

### P11-OUTBOX-01 — اعتماد به GUC مشترک و منشأ Actor

در V16 به lottorito_app مجوز EXECUTE برای توابع SECURITY DEFINER مربوط به Metrics و Requeue داده شده است. این توابع با app.tenant_id و app.product_id محدوده داده را تعیین می‌کنند و p_actor را به‌صورت رشته ارسالی فراخواننده می‌پذیرند. اجرا تأیید کرد lottorito_app آزمایشی با GUC تنظیم‌شده توسط فراخواننده می‌تواند Metrics مربوط به Tenant B را بخواند و رشته Actor ارسالی را عیناً در Audit مربوط به Requeue ثبت کند. lottorito_app در Migration دارای NOLOGIN است و هویت/نگاشت اتصال Production راستی‌آزمایی نشده است. این فقط مرز اعتماد SQL را مشخص می‌کند.

این آزمایش مرز اعتماد SQL را مشخص می‌کند؛ اثبات نمی‌کند که Route واقعی HTTP نیز Actor غیرمعتبر را می‌پذیرد. برای آن، تست جداگانه Authorization و سیم‌کشی API/Runtime لازم است.

## معیارهای پذیرش

| شناسه | سناریو | مشاهده مورد انتظار |
|---|---|---|
| P11-01 | اجرای مجموعه دقیق Migrationها | هر ۱۵ Migration روی PostgreSQL 18.7 اجرا شوند |
| P11-02 | منشأ Catalog | گزارش Role، Membership، Function، ACL، Policy و Hash Migration تولید شود |
| P11-03 | عضویت creds_owner | ADMIN=true، INHERIT=false، SET=false؛ Self-grant موقت SET قابل استفاده و سپس Rollback شود |
| P11-04 | کنترل منفی SET ROLE | Tenant A و lottorito_app نتوانند به ledger_executor یا outbox_executor و Tenant A نتواند به Tenant B سوئیچ کند |
| P11-10 | اختیار Provisioning برورکر | lottorito_app بتواند Mapping/Role با NOLOGIN برای Tenant C بسازد؛ هیچ Loginای اعطا نشود |
| P11-05 | SELECT مستقیم با GUC جعلی | Tenant A فقط داده Tenant A را ببیند |
| P11-06 | post_journal با GUC جعلی | افشای موجود بازتولید یا رفتار مشاهده‌شده برای بازبینی ثبت شود |
| P11-07 | DML مستقیم Ledger و V5 | SQLSTATE واقعی و وضعیت Journal/Line/Account ثبت شود |
| P11-08 | Metrics/Requeue در V16 | نتیجه اجرای واقعی و منشأ Actor در Audit ثبت شود |
| P11-09 | منشأ شواهد | Commit دقیق، نسخه دیتابیس و SHA-256 هر Migration ثبت شود |

## روش بازتولید

از ریشه مخزن، وابستگی قفل‌شده پلتفرم را نصب و آزمایش را روی یک دیتابیس موقت PostgreSQL 18.7 تازه اجرا کنید:

    cd platform
    npm ci --ignore-scripts --no-audit --no-fund
    ADMIN_DATABASE_URL='postgres://postgres:<test-password>@127.0.0.1:5432/lottorito_p11' node ../prototypes/p11-platform-role-reachability/run.mjs

Workflow گیت‌هاب دیتابیس موقت را ایجاد می‌کند، نسخه Node.js را ثابت نگه می‌دارد، دقیقاً Head مربوط به PR را Checkout می‌کند، Migrationها را اجرا، آزمایش را انجام و Artifact شامل JSON/provenance را بارگذاری می‌کند. هیچ دیتابیس Production یا سرویس خارجی فراخوانی نمی‌شود.

## محدودیت‌های صریح

- Credential عملیاتی، Secret Manager، PgBouncer، تفکیک Connection Pool یا چرخش Credential آزمایش نمی‌شود.
- آزمایش برای اجرای Migration، Seed حساب‌های ساختگی و فعال‌کردن LOGIN روی Roleهای NOLOGIN از اتصال مدیریتی استفاده می‌کند. این فقط زیرساخت تست است، نه طراحی Provisioning Production.
- هیچ Route واقعی Fastify، Session احراز‌شده، سیم‌کشی TenantPool یا چرخه عمر OutboxRelay فراخوانی نمی‌شود.
- هیچ ادعایی درباره SQL Injection، تسخیر Process، مرز شبکه، TLS، KMS، Backup، Failover، Load یا رخداد عملیاتی مطرح نمی‌شود.
- Harness مرز Privilegeهای SQL را مشخص می‌کند و آن را اصلاح نمی‌کند.
- موفقیت Workflow مجوز فعال‌سازی Tenant Login، صدور Credential، اجرای Job پرداخت یا پردازش وجه واقعی نیست.

## منابع مرجع رسمی

- [ویژگی‌های Role و عضویت خودکار CREATEROLE در PostgreSQL 18](https://www.postgresql.org/docs/18/role-attributes.html).
- [تنظیم createrole_self_grant در PostgreSQL 18](https://www.postgresql.org/docs/18/runtime-config-client.html).
- [CREATE POLICY و ترکیب Policyهای permissive/restrictive](https://www.postgresql.org/docs/18/sql-createpolicy.html).
- [راهنمای SECURITY DEFINER و search_path امن در PostgreSQL 18](https://www.postgresql.org/docs/18/sql-createfunction.html).

## پیگیری‌های الزامی پیش از فعال‌سازی

۱. مدل اعتماد دیتابیس برای Tenant Login و اجرای Backend مشترکِ مورداعتماد را تعیین و مستند کنید.
۲. مجوزهای نوشتن مستقیم Tenant Roleها روی جداول مالی را حذف کنید؛ Gate حساب V5 باید از مسیر جداگانه و کنترل‌شده مدیریت حساب حفظ شود.
۳. قرارداد هویت Tenant در SECURITY DEFINER را بازطراحی کنید تا Policyهای GUC مربوط به Executor نتوانند محدوده session_user در Tenant Login را گسترش دهند.
۴. creds_owner را هویت بسیار ممتاز Credential Broker تلقی کنید؛ در صورت امکان LOGIN را حذف، قابلیت‌های آن را محدود و عضویت‌های ضمنی ADMIN را مستند کنید.
۵. هویت Actor در Outbox را به Principal سمت سرورِ احراز‌شده متصل و مجوز Requeue را صریح کنید.
۶. پس از اصلاح، همین مجموعه تست خصمانه را روی SHA دقیق Candidate، با کنترل‌های مثبت و منفی و شواهد دوزبانه تکرار کنید.
۷. مقدار createrole_self_grant را در تابع SECURITY DEFINER سازنده Role به‌صورت صریح و ثابت تعیین کنید. دیتابیس P-11 از مقدار پیش‌فرض خالی استفاده کرد؛ V4 این تنظیم را در خود تابع تثبیت نمی‌کند، بنابراین Override در سطح استقرار می‌تواند رفتار خودکار INHERIT/SET را تغییر دهد. مستندات PostgreSQL برای توابع SECURITY DEFINER که Role می‌سازند، تعیین مقدار شناخته‌شده در سطح تابع را توصیه می‌کند.
۸. search_path توابع SECURITY DEFINER در V4 را سخت‌سازی و آزمون جداگانه Shadowing با اشیای موقت اجرا کنید. PostgreSQL قرار دادن Schemaهای مورداعتماد و سپس pg_temp در انتهای مسیر را توصیه می‌کند؛ P-11 هیچ Exploit مربوط به pg_temp را اثبات نکرد.

> **یادداشت baseline (۱۴۰۴-۱۰-۰۵):** این تشخیص روی baseline تاریخی main نوشته شده (V1–V10، V12–V16؛ بدون V11). main اکنون V1–V21 دارد (V11 lanes + runtime از طریق #138/#175، فنسینگ اتمیک V20، حفظ audit link در V21). یافته‌ی P-12 درباره‌ی bypass فنسینگ NULL-attempt در V14 **توسط V20 برطرف شده**؛ exposureهای GUC/actor همچنان ورودی معتبر طراحی سخت‌سازی V18 (#172) هستند. فالوواپ re-pin روی baseline فعلی برنامه‌ریزی شده است.
