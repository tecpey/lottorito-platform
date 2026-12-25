# مرز قابلیت‌های P-15B — Harness تشخیصی PostgreSQL واقعی

**شناسه سند:** LOT-SEC-P15B-001 | **نسخه:** ۰.۱.۲ | **وضعیت:** اجرای تشخیصی روی PostgreSQL واقعی انجام شده؛ پذیرش امنیتی اثبات نشده است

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

- منبع Harness: به Branch پژوهشی P-15B افزوده شده است.
- ماتریس CI: به‌عنوان Workflow تشخیصی افزوده شده است.
- اجرای PostgreSQL واقعی: در اجرای CI شماره 51820083293 روی PostgreSQL 16.16 و 18.7 تکمیل شد؛ هر دو گزارش مقدار overall_security_verdict=FAIL و cleanup=COMPLETED ثبت کردند.
- Artifact نسخه 16.16: شناسه 17861069553؛ SHA-256 فایل ZIP برابر `55d7c38635623237aeb2c1743b4005e7502595fdc49e145c25a739e03342549b` و SHA-256 گزارش JSON برابر `21a87433cca52ff8d7087af6084b81eb74f8ed8d95d2b348c6a0c17cbd20411b`.
- Artifact نسخه 18.7: شناسه 17862295516؛ SHA-256 فایل ZIP برابر `a593ff21011d74ca747db52a870e1d312f37e365e754b0267cbfa1271d30c6d4` و SHA-256 گزارش JSON برابر `b6e2f76148ca5a429d0db4ada6b6a20b4f2150762bef987c91f8ecf998315244`.
- هر دو گزارش دقیقاً ۱۸ Migration فهرست Main را اجرا کردند، Node.js 22.16.0 و pg 8.23.1 را ثبت کردند و پاک‌سازی را بدون منبع باقی‌مانده به پایان رساندند. Commit مبنا `96e62dc7cab08725eb49808cff8737fce0a4bb60` و Commit شاخه آزمایش‌شده `0879e100abe4ee69a41370204afe405b3c149127` بود.
- یافته‌های مشاهده‌شده: DML مستقیم Tenant روی جداول مالی؛ تغییر مستقیم `allow_negative_balance`؛ ثبت اثر مالی Tenant B از نشست Tenant A با GUC جعلی در مسیر post_journal؛ دسترسی Outbox Executor به توابع SECURITY DEFINER مربوط به Payout و Membership؛ و پذیرش fencing token برابر NULL در برابر Attempt epoch 2.
- کنترل SELECT مستقیم با GUC جعلی هیچ سطر Tenant B را نمایش نداد؛ اما مسیر SECURITY DEFINER یک Effect مالی و Journal متعلق به Tenant B را ثبت کرد. آخرین نسخه Harness تعداد Lineها، جمع Debit/Credit و وضعیت Journal را نیز ثبت می‌کند؛ همچنین قابل‌فراخوانی بودن تابع را با ترکیب Schema USAGE و Function EXECUTE می‌سنجد و فقط وجود Password Hash را بدون افشای آن گزارش می‌کند. اعتبارسنجی CI دقیق همین نسخه هنوز در انتظار است.
- در Fixture دورریختنی، Role با نام `creds_owner` دارای ویژگی‌های LOGIN و CREATEROLE ثبت شد. Harness فقط وجود یا نبود Password Hash را گزارش می‌کند و خود Hash را افشا نمی‌کند. دسترسی واقعی به Credentialهای Production و صدور Secret Manager آزمایش نشده‌اند؛ از این Fixture نمی‌توان وجود مسیر Login عملیاتی را نتیجه گرفت.
- اصلاح امنیتی: صریحاً خارج از محدوده این تغییر است.
- وضعیت پذیرش: اثبات نشده است.
