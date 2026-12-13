# G09 M3 — پروتکل تشخیصی تفکیک‌شده TLC

**شناسه سند:** G09-M3-DIAGNOSTIC-ISOLATION-FA-V1  
**نسخه:** ۱.۰.۰  
**وضعیت:** پروتکل تشخیصی؛ بدون ادعای اثبات یا پذیرش M3  
**مبنای والد:** PR #94، شاخه با HEAD برابر `a6b8209fb4e7883a8f4470cd1410bc14c5bb6b42`  
**شاخه اجرا:** `research/g09-m3-diagnostic-isolation`

## ۱. هدف و موارد خارج از دامنه

پیکربندی کامل فعلی TLC برای Refinement از A0 به A2، ویژگی زمانی Refinement و مجموعه گسترده‌ای از Invariantهای A0، A2 و Mapping را در یک پیمایش فضای State بررسی می‌کند. بنابراین Timeout به‌تنهایی مشخص نمی‌کند کدام بررسی بیشترین سهم را در زمان اجرا دارد.

این شاخه پیکربندی‌های تفکیک‌شده و Runner با اجرای دستی اضافه می‌کند. هیچ‌یک از دو مدل TLA+، پیکربندی کامل موجود یا PR #94 تغییر نمی‌کند. هدف، تفکیک هزینه و تشخیص قابل‌بازتولید است؛ نه کوچک‌کردن مدل تا CI سبز شود.

این پروتکل **قضیه نامحدود Refinement، پذیرش M3، مجوز A3، صحت Production یا پیاده‌سازی Runtime** را اثبات نمی‌کند.

## ۲. حالت‌های تشخیصی

هر بار اجرا دقیقاً یک حالت را بررسی می‌کند. همه حالت‌ها از ثابت‌های مدل، JAR پین‌شده TLC، Seed، تعداد Worker، Heap، GC در JVM، بازه Coverage و Timeout یکسان استفاده می‌کنند؛ مگر اینکه Manifest یک اجرا صریحاً تفاوتی را ثبت کند.

| حالت | پیکربندی | بررسی تفکیک‌شده |
|---|---|---|
| `full-refinement` | پیکربندی موجود `A0ToA2Refinement.cfg` | ویژگی زمانی و مجموعه Invariantهای ترکیبی موجود؛ حالت مرجع |
| `property-only` | `A0ToA2RefinementPropertyOnly.cfg` | فقط `PROPERTY Refinement` و بدون فهرست Invariant |
| `a0-invariants` | `G09M3A0InvariantsOnly.cfg` | مجموعه Invariantهای Concrete در A0 |
| `a2-type` | `G09M3A2TypeOnly.cfg` | فقط `A2TypeOK` |
| `a2-summary` | `G09M3A2SummaryOnly.cfg` | انسجام Summary در A2، صحت ساختار Event، منشأ Initial Claim، یکتایی Token، برابری Count و Generation و Invariant مربوط به آخرین Token |
| `a2-lifecycle-unique` | `G09M3A2LifecycleUniqueOnly.cfg` | فقط `A2LifecycleEventSequenceUnique` |
| `a2-lifecycle-complete` | `G09M3A2LifecycleCompleteOnly.cfg` | فقط `A2LifecycleEventSequenceComplete` |
| `mapping` | `A0ToA2MappingOnly.cfg` | فقط تعریف‌پذیری Mapping و هویت No-Event؛ تشخیص جزئی قدیمی |
| `mapping-obligations` | `A0ToA2MappingObligationsOnly.cfg` با ماژول اصلی `A0ToA2MappingObligations.tla` | دامنه متناهی Event، بازه Generation، یک‌به‌یک بودن، برابری تعداد و Generation، استلزام Coverage مبتنی بر مجموعه متناهی، وجود/یکتایی شاهد CHOOSE، هویت Event خالی، TypeOK در A0 و TypeOK نگاشت‌شده A2؛ بدون کاهش Symmetry |

پیکربندی کامل موجود در این آزمایش فقط خوانده می‌شود. پیکربندی‌های جدید از `SPECIFICATION Spec` و همان ثابت‌های متناهی مدل مبنا استفاده می‌کنند. کنترل منفی مستقل باقی می‌ماند و کاهش Symmetry روی آن اعمال نمی‌شود.

## ۳. پروفایل کنترل‌شده اجرا

Workflow روی `ubuntu-24.04` اجرا می‌شود و همان JAR نسخه TLA+ Tools 1.7.4 را که در Baseline موجود استفاده شده، با SHA-256 ثابت Pin می‌کند. مقادیر پیش‌فرض:

- TLC 2.19 که با Digest فایل JAR پین‌شده بررسی می‌شود؛
- ثبت نسخه Java در Manifest؛
- چهار Worker برای TLC، Seed برابر ۱، Heap یک GiB و ParallelGC؛
- نمونه‌برداری Coverage در بازه‌های پنج‌دقیقه‌ای؛
- بودجه ۹۰۰ ثانیه برای تشخیص و ۱۸۰ ثانیه برای کنترل منفی؛
- `Workers = {W0, W1}`، مقدار `LeaseDuration = 2` و `Mutation = "none"`؛
- ثبت دقیق دستور `SYMMETRY` از Config انتخاب‌شده در Manifest؛ در حالت `mapping-obligations`، Symmetry غیرفعال است و در کنترل منفی heartbeat-generation نیز Symmetry غیرفعال می‌ماند.

Runner مقدار Checkout SHA، Hash مربوط به Git Blob مدل‌ها، Config، Runner و Workflow، مقدار SHA-256 فایل JAR، نسخه Java، Image اجرا، سیستم‌عامل، مدل CPU، تعداد CPU منطقی و حافظه کل را ثبت می‌کند. پیش از شروع تشخیص انتخاب‌شده، کنترل منفی باید همچنان نقض مورد انتظار `A0ToA2MappingWellDefined` را ایجاد کند و Action با نام `ApplyProtectedTransition` در Trace واقعی Counterexample چاپ‌شده توسط TLC حضور داشته باشد.

## ۴. پروتکل اجرا

۱. در همین شاخه، مقدار یگانه فایل `formal/G09M3DiagnosticMode.txt` را روی یکی از حالت‌های مجاز قرار دهید و Commit کنید. Trigger از نوع Push روی همین شاخه، دقیقاً همان حالت را اجرا می‌کند. مقدار انتخاب‌شده فعلی `mapping-obligations` است.  
۲. در هر Invocation فقط یک حالت تشخیصی انتخاب کنید. چند حالت را هم‌زمان اجرا نکنید؛ رقابت بر سر منابع، مقایسه زمان اجرا را مخدوش می‌کند.  
۳. Artifact کامل هر اجرا را نگه دارید. اجراهایی با Hash متفاوت Source/Config/Tool یا Fingerprint سخت‌افزاری به‌طور معنادار متفاوت را با هم مقایسه نکنید.  
۴. برای تشخیص اولیه، هر حالت را یک بار اجرا کنید تا تکمیل، Timeout یا Counterexample آن مشخص شود. Counterexample یک یافته برای بررسی است و به‌تنهایی اثبات نمی‌کند که مدل Abstract معیوب است.  
۵. برای ادعای عملکردی، حداقل پنج مشاهده جفت‌شده برای هر حالت مورد مقایسه جمع‌آوری کنید؛ ترتیب اجراها را متناوب و درهم‌آمیخته کنید و Fingerprint محیط را ثبت کنید. این Workflow با Profile اجرا می‌شود؛ بنابراین زمان دیواری آن Benchmark خالص Throughput نیست. پس از شناسایی Hotspot، Benchmark جداگانه و بدون Instrumentation با همان Toolchain پین‌شده اجرا شود.  
۶. Baseline کامل Refinement و اجراهای تفکیک‌شده را در گزارش جدا نگه دارید. موفقیت یک Invariant منفرد به معنای موفقیت Refinement نیست.

## ۵. تفسیر نتایج

- `FINITE_DIAGNOSTIC_PASS`: TLC بررسی متناهی انتخاب‌شده را بدون خطای گزارش‌شده کامل کرده است؛ فقط شاهد متناهی است.
- `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`: هیچ ادعای تکمیل مجاز نیست.
- `INVARIANT_COUNTEREXAMPLE_REQUIRES_REVIEW`: Invariant دقیق، Trace، Config و Hashهای Source بررسی شوند.
- `PROPERTY_COUNTEREXAMPLE_REQUIRES_REVIEW`: Trace زمانی و Mapping مربوط به Refinement بررسی شوند.
- `NEGATIVE_CONTROL_NOT_CONFIRMED`: تشخیص شروع نمی‌شود؛ تا رفع یا توضیح کنترل منفی، آزمایش معتبر نیست.
- `INVALID_OR_INCOMPLETE`: طبقه‌بندی نتیجه یا راه‌اندازی ابزار ناموفق بوده است؛ آن را نتیجه‌ای درباره مدل تلقی نکنید.

موفقیت یک بررسی تفکیک‌شده، اجتماع بررسی‌هایی را که از آن Config حذف شده‌اند اثبات نمی‌کند. به‌ویژه، Pass در حالت Property-only، Invariantهای جداگانه حذف‌شده را اثبات نمی‌کند و Pass در حالت Invariant-only نیز ویژگی زمانی Refinement را اثبات نمی‌کند. از آنجا که Mapping برای انتخاب آخرین Claim Event از عبارت محدودشده `CHOOSE` استفاده می‌کند، نتیجه Property-only تا زمانی که تشخیص‌های مستقل Mapping نیز بدون خطا کامل نشده‌اند، نباید نتیجه معتبر Abstraction تلقی شود. حالت جدید `mapping-obligations` عمداً `SYMMETRY WorkerPermutations` را حذف می‌کند و استلزام مشتق‌سازی Coverage از مجموعه متناهی را به‌عنوان Invariant روی مدل متناهی TLC بررسی می‌کند. این فقط شاهد تشخیصی در مدل متناهی اعلام‌شده است و اثبات استنتاجی لم مجموعه‌های متناهی برای مجموعه‌ها و ثابت‌های نامحدود محسوب نمی‌شود. گزاره `POFiniteClaimEventDomain` دامنه متناهی رکورد Event را صریح می‌کند؛ استدلال ریاضی مستقل همچنان لازم است.

## ۶. مرز شواهد و پذیرش

هر Artifact باید شامل `manifest.json`، فایل `negative-control-result.json`، لاگ کنترل منفی، `final-result.json`، Config دقیق انتخاب‌شده، Sourceهای A0/A2/Wrapper و لاگ TLC باشد. Manifest هر اجرا را به Hash دقیق Git Blobها و Metadata ابزار/Runtime متصل می‌کند.

این آزمایش مجوز تغییر PR #94، شاخه main، مدل رسمی یا مسیر تعهدات اثبات را نمی‌دهد. هیچ کاهش فضای State، تغییر Symmetry، Constraint، حذف Action یا Mutation مدل صرفاً برای بهتر کردن نتیجه تشخیصی مجاز نیست. هر بهینه‌سازی آینده به استدلال مستقل حفظ معنای مدل و بازبینی نیاز دارد.

## ۷. وضعیت فعلی

شاخه و پروتکل تشخیصی از PR #94 مستقل هستند. تا زمانی که Workflow اجرا و Artifactهای آن مستقلاً بررسی نشده‌اند، این پروتکل صرفاً پیاده‌سازی است و شاهد جدید TLC محسوب نمی‌شود. M3 همچنان باز است و M4 متوقف می‌ماند.
