# مرز قابلیت‌های P-15B — Harness تشخیصی PostgreSQL واقعی

**شناسه سند:** LOT-SEC-P15B-001 | **نسخه:** ۰.۱.۵ | **وضعیت:** اجرای تشخیصی روی PostgreSQL واقعی انجام شده؛ پذیرش امنیتی اثبات نشده است

## هدف

P-15B مرز قابلیت‌های دیتابیس را روی یک PostgreSQL تازه و کاملاً دورریختنی مشخص می‌کند. این کار مکمل P-11/P-12/P-13 و طراحی سخت‌سازی V18 است. این تغییر نه اصلاح امنیتی است، نه تأیید آمادگی Production و نه گواهی امنیت.

Harness رفتار مشاهده‌شده را از پذیرش امنیتی جدا می‌کند. یک اجرای تشخیصی کامل ممکن است به‌درستی نتیجه FAIL بدهد. موفقیت Process تست فقط به معنی تکمیل Probeها و تولید مدرک است؛ به معنی امن بودن Schema فعلی نیست.

## محدوده

نخستین بخش اجرایی:

۱. ابتدا پوشه واقعی Migrationهای SQL با Manifest صریح Main مقایسه می‌شود؛ وجود هر فایل فهرست‌نشده اجرای آزمون را متوقف می‌کند. سپس V1 تا V10 و V12 تا V19 روی دیتابیس اختصاصی همان Run اجرا می‌شوند. V11 در Main وجود ندارد و ساخته یا شبیه‌سازی نمی‌شود.

۲. ثبت ویژگی‌های Roleهای PostgreSQL (از جمله وجود یا نبود Password Hash بدون افشای خود Hash)، عضویت Roleها، ACL مستقیم جدول و تابع، Default Privileges، سیاست‌های RLS و تنظیمات SECURITY DEFINER. دسترسی واقعی به تابع جدا از EXECUTE ACL گزارش می‌شود و برای قابل‌فراخوانی بودن، هم‌زمانی Schema USAGE و Function EXECUTE لازم است.

۳. ساخت Loginهای ساختگی Tenant A و Tenant B با تابع Credential Broker موجود و فعال‌کردن LOGIN فقط در Cluster دورریختنی آزمون.

۴. تلاش برای INSERT مستقیم Tenant در جدول‌های مالی، تغییر Flag محافظت حساب و TRUNCATE؛ همه در تراکنشی که Rollback می‌شود.

۵. ابتدا کنترل مثبت post_journal در همان Tenant اجرا می‌شود. سپس ثابت می‌شود SELECT مستقیم Tenant A حتی پس از جعل GUCهای Tenant B همچنان به A محدود می‌ماند؛ اما جداگانه بررسی می‌شود که آیا مسیر SECURITY DEFINER تابع post_journal می‌تواند با همان GUC جعلی، اثر مالی Tenant B را ثبت کند. Journal، تعداد سطرها و جمع Debit/Credit و وضعیت آن نیز ثبت می‌شود.

۶. Login ساختگی غیر Superuser ساخته می‌شود که بتواند SET ROLE outbox_executor انجام دهد؛ مسیر مجاز Claim در Outbox با کنترل مثبت اثبات می‌شود و سپس مرز توابع Payout و Membership آزمایش می‌شود.

۷. تولید گزارش JSON شواهد و فایل جداگانه SHA-256. رمزها و Connection URLها هرگز وارد گزارش نمی‌شوند.

## موارد خارج از محدوده و محدودیت‌ها

- هیچ Migration، Runtime عملیاتی، ACL، Role موجود/عملیاتی، Credential یا کد برنامه تغییر نمی‌کند. Roleهای ساختگی فقط در Cluster صریحاً دورریختنی ساخته و سپس حذف می‌شوند.
- هیچ دیتابیس Production، Credential عملیاتی، داده مشتری/بازیکن، پرداخت یا Provider خارجی استفاده نمی‌شود.
- این بخش جعل Actor در HTTP، دسترسی‌پذیری Composition Root عملیاتی، صدور Secret Manager، رفتار Pooler یا تمام معانی تجاری توابع را آزمایش نمی‌کند.
- مرحله ALTER ROLE ... LOGIN سازگارسازی صرفاً آزمایشگاهی برای Tenant Role فعلی V4 است که NOLOGIN ساخته می‌شود. این مرحله اثبات نمی‌کند Credential Broker عملیاتی قادر به صدور یا چرخش Password معتبر است.
- موفقیت فراخوانی تابع از Login ساختگی Outbox، قابلیت دسترسی دیتابیس در همین Fixture را ثابت می‌کند؛ نه اینکه Worker عملیاتی اکنون چنین Credentialای دارد.
- Roleهای PostgreSQL در سطح Cluster مشترک‌اند. بنابراین Harness به Cluster تازه و دورریختنی نیاز دارد و اگر Roleهای Migration از قبل وجود داشته باشند، از اجرا خودداری می‌کند.
- ماتریس CI باید PostgreSQL 16 و 18 را پوشش دهد. اجرای محلی نیز باید روی Cluster دورریختنی و به همان اندازه تازه انجام شود.

## قرارداد ایمنی

متغیرهای الزامی:

- P15B_ADMIN_URL: آدرس اتصال Superuser به دیتابیس postgres در یک Cluster دورریختنی.
- P15B_DISPOSABLE_CLUSTER=true: تأیید صریح اپراتور برای محیط دورریختنی.
- P15B_AUTH_METHOD: برچسب صادقانه روش احراز هویت، مانند scram-sha-256.
- P15B_ARTIFACT_DIR: مسیر اختیاری خروجی شواهد.

Harness بدون تأیید صریح، اتصال Superuser به دیتابیس postgres و نبود Roleهای Migration از اجرا خودداری می‌کند. برای کل مدت اجرا یک Advisory Lock در سطح Cluster نگه می‌دارد تا دو Harness هم‌زمان بر سر Roleهای ثابت Migration با یکدیگر رقابت نکنند. فقط یک دیتابیس با نام p15b_<run-id> و Roleهای ساختگی و یکتای Tenant/Worker ایجاد می‌کند. پاک‌سازی فقط همین منابع دقیق را هدف می‌گیرد؛ هیچ دیتابیس قدیمی را با جست‌وجوی Prefix عمومی حذف نمی‌کند.

اگر پاک‌سازی شکست بخورد، نام منابع باقی‌مانده در گزارش ثبت و اجرای تست ناموفق می‌شود. تا زمان بررسی Cluster، نباید آن را دوباره استفاده کرد.

## حالت‌های آزمون و معنای Verdict

| حالت | معنا | امکان اعلام Security PASS |
|---|---|---:|
| Baseline Characterization | ثبت رفتار Migrationهای فعلی Main و شناسایی نقض‌های مشاهده‌شده | خیر |
| Security Acceptance | مجموعهٔ آینده پس از اصلاح که همه کنترل‌های منفی را به دلیل درست رد و کنترل‌های مثبت را موفق می‌کند | فقط پس از پوشش کامل |

overall_security_verdict در صورت مشاهده هر Probe با ریسک بالا یا بحرانی FAIL خواهد بود. در غیر این صورت مقدار NOT_ESTABLISHED باقی می‌ماند؛ این نسخهٔ اولیه هرگز Security PASS صادر نمی‌کند.

نتایج DENIED_BY_PRIVILEGE، DENIED_BY_RLS، DENIED_SQLSTATE_42501_UNCLASSIFIED، ALLOWED و سایر خطاها جداگانه نگهداری می‌شوند. خطای Foreign Key، رد شدن توسط Trigger یا خطای نامرتبط نباید به‌عنوان رد ACL گزارش شود.

## قرارداد شواهد

هر گزارش موارد زیر را ثبت می‌کند:

- Commit مبنا/Base، Commit شاخه/Head، Commit اجرای Workflow، نوع Event و Branch؛
- نسخه PostgreSQL و Node.js؛
- نام دقیق Migrationهای اجراشده و SHA-256 محتوای هر فایل؛
- session_user و current_user برای نشست Tenant و Outbox؛
- ویژگی‌های Role و گزینه‌های عضویت Roleها؛
- مالک تابع، SECURITY DEFINER، تنظیمات search_path، ACL مستقیم و وضعیت PUBLIC EXECUTE؛
- مالک جدول، RLS/FORCE RLS، ACL مستقیم و دسترسی مؤثر Tenant؛
- تعریف سیاست‌های RLS و Default ACLها؛
- نتیجه Probe، SQLSTATE، متن محدودشده خطا و آثار جانبی مشاهده‌شده؛
- نتیجه پاک‌سازی و شناسه دقیق منابع باقی‌مانده.

فایل جداگانه .sha256 بایت‌های دقیق گزارش JSON را Hash می‌کند. Git Blob SHA با SHA-256 محتوای فایل دو شناسه متفاوت‌اند و نباید با هم اشتباه شوند.

## روش اجرا

از مسیر platform/:

    npm ci
    npm run build
    P15B_DISPOSABLE_CLUSTER=true \
    P15B_ADMIN_URL='postgres://postgres:<disposable-password>@localhost:5432/postgres' \
    P15B_AUTH_METHOD='scram-sha-256' \
    node --test --test-timeout=120000 test/p15b/p15b.real-pg.test.mjs

Workflow مربوط به CI آزمون تشخیصی را روی PostgreSQL نسخه‌های 16.16 و 18.7 اجرا می‌کند. ممکن است Process تست موفق خارج شود، در حالی که overall_security_verdict در Artifact برابر FAIL باشد؛ این رفتار در مرحله Characterization عمدی است و نباید به‌عنوان معیار انتشار تلقی شود.

## وضعیت فعلی پیاده‌سازی

- Harness و Workflow ماتریس CI روی شاخه پژوهشی مستقل پیاده‌سازی شده‌اند.
- PR شماره ۱۷۳ همچنان **Draft/Open** است و Merge نشده است. شاخه مستقیماً از Main با Commit برابر `96e62dc7cab08725eb49808cff8737fce0a4bb60` منشعب شده است. در زمان اجرای آزمون شواهد روی Commit دقیق، نسخه آزمایش‌شده `a5c33026ef5c0813b975b31f63e3e6f0eed6bc52` بود (۹ Commit جلو و صفر عقب)؛ تغییرات بعدی شاخه فقط گزارش دوزبانه شواهد را به‌روز کرده‌اند و Harness را تغییر نداده‌اند.
- اجرای Matrix روی Commit دقیق شاخه، Run شماره 51826809440، روی PostgreSQL نسخه‌های 16.16 و 18.7 با موفقیت کامل شد. اجرای Documentation Governance با شماره 51826809445 نیز موفق بود. سبز بودن Workflow فقط تکمیل Characterization و تولید شواهد را نشان می‌دهد؛ Verdict امنیتی هر دو اجرا FAIL است.
- Artifact نسخه PostgreSQL 16.16: شناسه 17865070521؛ SHA-256 فایل ZIP برابر `64e49eaae9561c021a6139e34467f80e64878adec13f8a32313a7f02504d3536` و SHA-256 گزارش JSON برابر `bc28d0629f88fc0151612c2128bbd8570e5ead0f5eeb6529f0436814af8f30bd`.
- Artifact نسخه PostgreSQL 18.7: شناسه 17865170064؛ SHA-256 فایل ZIP برابر `f5de20beb0e3d4b658e3e12acc19a666bd236018a7c5d7a6cfa560b3c279c6bf` و SHA-256 گزارش JSON برابر `fa27e2117f5da1c8a8a597e34d59664e73c883a0b9fc7f896379aab2e71893bb`. Sidecar هر دو JSON با بایت‌های دقیق گزارش تطبیق دارد.
- هر دو گزارش تمام ۱۸ Migration SQL موجود در Manifest صریح Main را اجرا کردند، Node.js 22.16.0 و pg 8.23.1 را ثبت کردند، از نشست‌های ساختگی Tenant و Worker با احراز هویت SCRAM استفاده کردند و پاک‌سازی را بدون هیچ منبع باقی‌مانده به پایان رساندند.
- **F-01 — بحرانی:** INSERT مستقیم Tenant Login روی جداول ledger_accounts، financial_effects، posting_requests، ledger_journals و ledger_lines مجاز بود. INSERT مستقیم در ledger_outbox و TRUNCATE رد شدند. UPDATE مستقیم allow_negative_balance و DELETE یک حساب بدون ارجاع نیز مجاز بود.
- **F-02 — بحرانی:** Tenant Login می‌تواند تنظیم محافظت حساب در برابر موجودی منفی را مستقیماً تغییر دهد.
- **F-03 — بحرانی:** SELECT مستقیم Tenant A با GUC جعلی Tenant B هیچ سطر Tenant B را برنگرداند؛ اما فراخوانی SECURITY DEFINER تابع post_journal با همان GUC جعلی، یک Effect مالی و یک Journal ثبت‌شده متعلق به Tenant B ایجاد کرد. Journal دو Line داشت: Debit برابر ۱۰۰ واحد خرد و Credit برابر ۱۰۰ واحد خرد؛ بنابراین سند متوازن بود. این یک نوشتن مالی بین‌مستاجریِ اثبات‌شده در Fixture دورریختنی Migrationهاست.
- **F-04 — بالا:** یک Worker ساختگی غیر Superuser که امکان SET ROLE outbox_executor داشت، تابع private.start_payout_batch را فراخوانی کرد. کنترل مثبت Claim در Outbox نیز موفق بود.
- **F-05 — بحرانی:** همان Outbox Executor تابع private.propose_member_change را با ارسال Subject مدیر فعال Fixture به‌عنوان Proposer فراخوانی کرد. این رفتار اعتماد لایه دیتابیس به پارامتر Actor را نشان می‌دهد؛ اما دسترسی‌پذیری Route عملیاتی HTTP یا Credential واقعی Worker را اثبات نمی‌کند.
- **F-06 — بحرانی:** تابع private.finish_payout_batch مقدار NULL را برای پارامتر fencing-attempt در برابر Batch با Attempt epoch برابر ۲ پذیرفت و وضعیت succeeded برگرداند.
- قابلیت واقعی فراخوانی توابع از ترکیب Schema USAGE و Function EXECUTE محاسبه می‌شود. برای توابع Payout و Membership بررسی‌شده، outbox_executor و ledger_executor امکان فراخوانی دارند؛ lottorito_app با وجود EXECUTE مؤثر، فاقد USAGE روی Schema خصوصی است و از این مسیر امکان فراخوانی ندارد.
- Role با نام creds_owner در Fixture دورریختنی دارای LOGIN و CREATEROLE است، اما has_password=false ثبت شد. احراز هویت Production، صدور Secret از Secret Manager، چرخش Credential و امکان اتصال واقعی هنوز آزمایش نشده‌اند.
- **اثبات‌نشده:** قابلیت بهره‌برداری در Production، دسترسی واقعی Credentialهای Worker، جعل Actor در HTTP، اتصال Composition Root عملیاتی، Default ACLهای DBA در دیتابیس مستقر و هرگونه اثر واقعی بر مشتری یا وجوه.
- **هیچ اصلاح امنیتی انجام نشده است.** هیچ Migration، Runtime، ACL، Role موجود، Credential عملیاتی یا Deployment در Main تغییر نکرده است. این نتیجه تشخیصی مجوز Merge یا Deployment نیست.
- پذیرش امنیتی: **FAIL / پذیرفته‌نشده**. پیش از فعال‌سازی Tenant Login، Worker پرداخت، Membership Executor یا هر جریان مالی واقعی، اصلاحات و یک مجموعه آزمون مستقل Security Acceptance پس از اصلاح لازم است.
