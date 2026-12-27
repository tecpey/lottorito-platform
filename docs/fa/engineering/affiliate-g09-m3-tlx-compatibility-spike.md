# G09 M3 — آزمایش سازگاری TLX

**وضعیت:** شاخه تشخیصی و آزمایشی. این آزمایش Gate اجباری CI، اثبات رسمی یا مجوز بستن M3 نیست.

## هدف

اجرای مدل فعلی Refinement از A0 به A2 با TLX نسخه 0.2.1 و حالت سازگاری مستندشده با TLC یعنی -tlc، بدون تغییر PR #94 یا Runner اصلی TLC.

مدل فعلی یک Fixture یکپارچه مناسب است، زیرا موارد زیر را در بر می‌گیرد:

- ASSUME و Cardinality در ماژول‌های A0 و A2؛
- CHOOSE در Wrapper مربوط به Refinement؛
- جایگزینی‌های INSTANCE ... WITH در Abstraction مربوط به A2؛
- پیکربندی اعلام‌شده SYMMETRY WorkerPermutations؛
- کنترل منفی heartbeat_generation.

## منشأ ابزار و مرز سازگاری

- نسخه TLX: v0.2.1؛ نصب از طریق Composite Action دارای بررسی Checksum و Pin‌شده روی Commit برابر 1a3635dc4134187f7f41c325c29901d5074e0eb1.
- Installer، Archive انتشار را با SHA256SUMS منتشرشده بررسی می‌کند؛ بااین‌حال Tag انتشار امضای دیجیتال ندارد. این موضوع باید به‌عنوان محدودیت زنجیره تأمین ثبت و Digest خود Binary نیز نگهداری شود.
- سند سازگاری TLX، نسخه جدیدتری از TLC را به‌عنوان Baseline معرفی می‌کند؛ درحالی‌که نسخه Pin‌شده در Repository ما TLC 2.19 با Revision برابر 5a47802 است. بنابراین -tlc یک حالت سازگاری است، نه اثبات سازگاری دقیق با Checker فعلی ما.
- طبق مستندات TLX، در حالت -tlc، دستور SYMMETRY اعلام‌شده در فایل CFG عیناً استفاده می‌شود. این موضوع صحت فرض تقارن در Specification ما را اثبات نمی‌کند؛ PO-SYM-01 همچنان باز است.

## اجرای آزمایش

Workflow، فایل‌های واقعی A0/A2/Wrapper/CFG را از همان Checkout اجرا و موارد زیر را ثبت می‌کند:

- Commit SHA و Git Blob Hash مربوط به مدل، Wrapper، CFG، Runner و Workflow؛
- نسخه TLX و SHA-256 فایل اجرایی؛
- اجرای Baseline متناهی با -tlc، چهار Worker، Seed تصادفی ثابت، Coverage پنج‌دقیقه‌ای و آمار JSON؛
- کنترل منفی heartbeat-generation که برای تأیید آن، هم نقض Invariant مورد انتظار و هم وجود ApplyProtectedTransition در Trace واقعی Counterexample الزامی است؛
- Log خام، طبقه‌بندی نتیجه، Manifest و آمار در Artifact نگهداری‌شده.

PASS کنترل منفی فقط یعنی Checker موردنظر Mutant طراحی‌شده را رد کرده و Action علّی در Trace دیده شده است. این نتیجه به‌معنای PASS بودن Baseline نیست.

## پروتکل مقایسه

دو اجرا را فقط زمانی مقایسه می‌کنیم که Hash فایل‌های مدل/Wrapper/CFG، ثابت‌های Baseline یعنی Mutation = "none"، ورودی ابزارها و تعداد Workerها یکسان باشند.

برای اجرای کامل:

۱. Verdict و نام Propertyهای نقض‌شده مقایسه شوند.

۲. تعداد Stateهای Generated/Distinct و عمق جست‌وجو فقط در محدوده شرایط Worker تعریف‌شده در قرارداد سازگاری مقایسه شوند. برای مقایسه بازتولیدپذیر و سخت‌گیرانه، اجرای جفت‌شده تک‌Worker ترجیح دارد؛ Run 22 مربوط به TLC با چهار Worker اجرا شده است.

۳. Counterexampleها از نظر اعتبار رفتاری بررسی شوند؛ در اجرای چند Worker، یکسان‌بودن بایت‌به‌بایت Trace الزام درستی نیست، زیرا ممکن است چند Trace معتبر وجود داشته باشد.

۴. هر اختلاف باید بررسی شود. سریع‌تر بودن یا اکثریت نتایج، معیار انتخاب مرجع معنایی نیست.

اگر TLX کامل شود ولی TLC به Timeout برسد، نتیجه برای تشخیص مستقل مفید است، اما Baseline مربوط به TLC را PASS نمی‌کند. PASS متناهی TLX نیز اثبات Refinement نامحدود نیست.

## موارد خارج از دامنه

این آزمایش PR #94، مدل اصلی، نسخه TLC، تعریف Symmetry یا تنظیمات Deployment را تغییر نمی‌دهد. این کار اثبات TLAPS، Refinement نامحدود، بسته‌شدن M3، مجوز A3، Merge یا Deployment را ایجاد نمی‌کند.
