# P-11 — ممیزی قابلیت دسترسی نقش‌ها و امنیت PostgreSQL در پلتفرم

**شناسه سند:** LOT-PROT-P11-001 | **نسخه:** ۰.۱.۰ | **وضعیت:** Harness تشخیصی پیاده‌سازی‌شده؛ CI واقعی PostgreSQL در انتظار اجرا | **تاریخ بازبینی:** ۲۰۲۶-۱۲-۲۵

## هدف و مرز تصمیم

این آزمایش موقت و صرفاً مبتنی بر داده ساختگی، قابلیت دسترسی واقعی Roleها، توابع، جداول و Policyهای RLS را روی PostgreSQL واقعی 18.7 و با Migrationهای خود پلتفرم مشخص می‌کند. این آزمایش ادامه ممیزی فقط‌خواندنی قبلی است و دقیقاً مجموعه Migration موجود در نسخه مبنای main را اجرا می‌کند.

این کار اصلاح نقص، طراحی نهایی Credential عملیاتی، قبولی کامل جداسازی Tenant، تست نفوذ بیرونی، تأیید آمادگی Production یا مجوز فعال‌سازی Tenant Login، Workerهای Outbox یا پرداخت نیست. هیچ Migration یا کد Runtime پلتفرم را تغییر نمی‌دهد.

## خط مبنای منجمد منبع

- مخزن: tecpey/lottorito-platform
- شاخه مبنا: main
- Commit مبنا: f9cc3886979385bf4adfdb7adf820a17b1fe5676
- Migrationهای اجراشده: V1 تا V10 و V12 تا V16. در این Commit از main، V11 وجود ندارد و عمداً از هیچ PR بازی وارد آزمایش نمی‌شود.
- PostgreSQL: نسخه 18.7، مطابق الگوی Image موجود postgres:18.7-bookworm در CI.
- Node.js: نسخه 26.13.0.
- node-postgres: نسخه دقیق استخراج‌شده از platform/package-lock.json.
- Tenant IDها، Account IDها، رمزها، رویدادهای Journal و تمام داده‌های درج‌شده ساختگی‌اند و برای دیتابیس موقت CI تولید می‌شوند.

اگر مجموعه نسخه‌های Migration با فهرست منجمدشده تفاوت داشته باشد، Harness متوقف می‌شود. خروجی JSON شامل SHA-256 هر Migration، نسخه و version_num دیتابیس، مقدار createrole_self_grant، نسخه Node.js، نسخه node-postgres و Commit دقیق منبع خواهد بود.

## محدوده پیاده‌سازی‌شده آزمایش

۱. اجرای همه Migrationهای فهرست منجمدشده روی دیتابیس PostgreSQL تازه و با اتصال مدیریتی آزمایش.
۲. فعال‌کردن LOGIN فقط برای نقش‌های موجود lottorito_app و creds_owner در دیتابیس موقت؛ ساخت دو Tenant Role ساختگی از طریق تابع واقعی Provisioning در V4 از نوع SECURITY DEFINER و سپس فعال‌کردن LOGIN برای همان Roleهای آزمایشی. هیچ Credential عملیاتی استفاده نمی‌شود.
۳. تهیه Snapshot از pg_roles، pg_auth_members، قابلیت دسترسی MEMBER/USAGE/SET در pg_has_role، مالکیت و EXECUTE توابع SECURITY DEFINER، ACL جداول و ترکیب Policyهای pg_policies.
۴. بررسی عضویت ضمنی CREATEROLE برای creds_owner و آزمون اینکه آیا این نقش می‌تواند داخل تراکنشی که در پایان Rollback می‌شود، به خودش SET برای یک Tenant Role اعطا کند.
۵. آزمون SET ROLE از lottorito_app و Tenant A به ledger_executor و از Tenant A به Tenant B؛ SQLSTATE واقعی PostgreSQL ثبت می‌شود.
۶. مقایسه SELECT مستقیم Tenant A با GUC جعلی Tenant B در برابر فراخوانی post_journal توسط Tenant A با همان GUC جعلی.
۷. آزمون INSERT مستقیم Tenant A در financial_effects و ledger_journals، سپس آزمون گیت موجودی V5، امکان UPDATE فیلد allow_negative_balance توسط Tenant Role و درج Ledger Line فقط-اعتباری.
۸. فراخوانی توابع Metrics و Requeue در V16 با lottorito_app، GUC متعلق به Tenant B و مقدار Actor ارسالی فراخواننده؛ سپس بررسی رکورد Audit.
۹. تولید گزارش JSON شامل Snapshotهای Catalog، Hashهای Migration، منشأ دقیق اجرای تست و یافته‌های مشاهده‌شده. CI همین گزارش را در Job Summary نیز ثبت می‌کند.

## تفسیر امنیتی و یافته‌های تحت آزمون

آزمایش سه نوع نتیجه را از هم جدا می‌کند:

- **NEGATIVE_CONTROL_PASS:** منع یا کنترل جداسازی مورد انتظار واقعاً مشاهده شده است.
- **EXPOSURE_CONFIRMED:** SQL فعلی Migration/Runtime اجازه اقدام خصمانه مورد آزمون را داده است.
- **OBSERVED:** شواهد Catalog ثبت شده‌اند، بدون آنکه ایمن‌بودن پیکربندی ادعا شود.

سبزشدن CI یعنی رفتارهای فعلی بازتولید شده‌اند؛ به معنی قبولی امنیتی نیست.

### P11-ROLE-01 — معناشناسی عضویت CREATEROLE

PostgreSQL 18 هنگام ساخت Role توسط یک نقش غیر-Superuser دارای CREATEROLE، به‌طور خودکار عضویت ADMIN برای نقش سازنده ایجاد می‌کند. با مقدار پیش‌فرض createrole_self_grant، گزینه‌های مورد انتظار ADMIN=true، INHERIT=false و SET=false هستند. Harness این مقادیر را از Catalog می‌خواند، سپس امکان Self-grant کردن SET را داخل یک Transaction بررسی و در پایان آن را Rollback می‌کند.

این عضویت مستقیم در ledger_executor یا outbox_executor نیست. بااین‌حال، عبارت V4 که می‌گوید creds_owner عضو هیچ Tenant Roleای نمی‌شود دقیق نیست: این نقش یک عضویت ضمنی ADMIN دارد، هرچند به‌صورت پیش‌فرض نمی‌تواند Privilegeهای آن Role را به ارث ببرد یا SET ROLE کند. ADMIN یک اختیار مدیریتی قدرتمند است و باید بخشی از مرز اعتماد Credential Broker تلقی شود.

### P11-RLS-02 — ترکیب Policyها داخل SECURITY DEFINER

کنترل منفی مورد انتظار این است که SELECT مستقیم Tenant A حتی با جعل GUC به Tenant B، همچنان فقط داده‌های Tenant A را نشان دهد. اما فراخوانی تابع متفاوت است: post_journal از نوع SECURITY DEFINER است و با current_user=ledger_executor اجرا می‌شود، درحالی‌که session_user همچنان Tenant A است. در این وضعیت Policy مربوط به GUC برای Executor و Policy عمومی مبتنی بر session_user هر دو قابل اعمال‌اند و Policyهای permissive با OR ترکیب می‌شوند. بنابراین GUC متعلق به Tenant B می‌تواند داخل تابع، شرط Policy مربوط به Executor را برآورده کند.

اگر این رفتار بازتولید شود، ثبت یک Journal متوازن برای Tenant B نشان می‌دهد توضیح cross-neutralisation در V4 برای این مسیر SECURITY DEFINER صحیح نیست. این یک افشای بین‌Tenant در طراحی Migration است؛ نه اثبات دسترسی مهاجم خارجی به دیتابیس Production.

### P11-LEDGER-01 — نوشتن مستقیم مالی توسط Tenant Role

V4 به Tenant Roleها روی چند جدول Ledger مجوز SELECT، INSERT، UPDATE و DELETE می‌دهد. Harness هم Privilege واقعی PostgreSQL و هم یک توالی نوشتن مستقیم را آزمایش می‌کند که post_journal را دور می‌زند. همچنین بررسی می‌کند Tenant Role پس از آنکه Trigger در V5 اضافه‌برداشت را رد کرد، آیا می‌تواند allow_negative_balance را تغییر دهد یا خیر.

اگر بازتولید شود، این توالی نشان می‌دهد Trigger مربوط به V5 جایگزین محدودکردن DML مستقیم مالی نیست: نقشی که می‌تواند Gate حساب را تغییر دهد و Ledger Line درج کند، قادر است هم مرز ثبت مالی مورد انتظار و هم سیاست کفایت موجودی حساب را دور بزند. این نتیجه به معنی دورزدن Triggerهای تغییرناپذیری UPDATE/DELETE نیست؛ تست از INSERT مستقیم و UPDATE مجاز پیکربندی حساب استفاده می‌کند.

### P11-OUTBOX-01 — اعتماد به GUC مشترک و منشأ Actor

در V16 به lottorito_app مجوز EXECUTE برای توابع SECURITY DEFINER مربوط به Metrics و Requeue داده شده است. این توابع با app.tenant_id و app.product_id محدوده داده را تعیین می‌کنند و p_actor را به‌صورت رشته ارسالی فراخواننده می‌پذیرند. Harness بررسی می‌کند آیا Login مشترک برنامه می‌تواند Metrics مربوط به Tenant B را بخواند و Actor دلخواه خود را در Audit ثبت کند.

این آزمایش مرز اعتماد SQL را مشخص می‌کند؛ اثبات نمی‌کند که Route واقعی HTTP نیز Actor غیرمعتبر را می‌پذیرد. برای آن، تست جداگانه Authorization و سیم‌کشی API/Runtime لازم است.

## معیارهای پذیرش

| شناسه | سناریو | مشاهده مورد انتظار |
|---|---|---|
| P11-01 | اجرای مجموعه دقیق Migrationها | هر ۱۵ Migration روی PostgreSQL 18.7 اجرا شوند |
| P11-02 | منشأ Catalog | گزارش Role، Membership، Function، ACL، Policy و Hash Migration تولید شود |
| P11-03 | عضویت creds_owner | ADMIN=true، INHERIT=false، SET=false؛ Self-grant موقت SET قابل استفاده و سپس Rollback شود |
| P11-04 | کنترل منفی SET ROLE | Tenant A و lottorito_app نتوانند به ledger_executor و Tenant A نتواند به Tenant B سوئیچ کند |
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

Workflow گیت‌هاب دیتابیس موقت را ایجاد می‌کند، نسخه Node.js را ثابت نگه می‌دارد، دقیقاً Head مربوط به PR را Checkout می‌کند، Migrationها را اجرا و آزمایش را انجام می‌دهد. هیچ دیتابیس Production یا سرویس خارجی فراخوانی نمی‌شود.

## محدودیت‌های صریح

- Credential عملیاتی، Secret Manager، PgBouncer، تفکیک Connection Pool یا چرخش Credential آزمایش نمی‌شود.
- آزمایش برای اجرای Migration، Seed حساب‌های ساختگی و فعال‌کردن LOGIN روی Roleهای NOLOGIN از اتصال مدیریتی استفاده می‌کند. این فقط زیرساخت تست است، نه طراحی Provisioning Production.
- هیچ Route واقعی Fastify، Session احراز‌شده، سیم‌کشی TenantPool یا چرخه عمر OutboxRelay فراخوانی نمی‌شود.
- هیچ ادعایی درباره SQL Injection، تسخیر Process، مرز شبکه، TLS، KMS، Backup، Failover، Load یا رخداد عملیاتی مطرح نمی‌شود.
- Harness مرز Privilegeهای SQL را مشخص می‌کند و آن را اصلاح نمی‌کند.
- موفقیت Workflow مجوز فعال‌سازی Tenant Login، صدور Credential، اجرای Job پرداخت یا پردازش وجه واقعی نیست.

## پیگیری‌های الزامی پیش از فعال‌سازی

۱. مدل اعتماد دیتابیس برای Tenant Login و اجرای Backend مشترکِ مورداعتماد را تعیین و مستند کنید.
۲. مجوزهای نوشتن مستقیم Tenant Roleها روی جداول مالی را حذف کنید؛ Gate حساب V5 باید از مسیر جداگانه و کنترل‌شده مدیریت حساب حفظ شود.
۳. قرارداد هویت Tenant در SECURITY DEFINER را بازطراحی کنید تا Policyهای GUC مربوط به Executor نتوانند محدوده session_user در Tenant Login را گسترش دهند.
۴. creds_owner را هویت بسیار ممتاز Credential Broker تلقی کنید؛ در صورت امکان LOGIN را حذف، قابلیت‌های آن را محدود و عضویت‌های ضمنی ADMIN را مستند کنید.
۵. هویت Actor در Outbox را به Principal سمت سرورِ احراز‌شده متصل و مجوز Requeue را صریح کنید.
۶. پس از اصلاح، همین مجموعه تست خصمانه را روی SHA دقیق Candidate، با کنترل‌های مثبت و منفی و شواهد دوزبانه تکرار کنید.
