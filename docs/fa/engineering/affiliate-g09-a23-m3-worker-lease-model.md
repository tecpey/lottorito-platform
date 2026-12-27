# G09-A23 M3 — مدل Lease و نسل Claim در Worker

**شناسه سند:** LOT-AFFILIATE-G09-A23-M3  
**نسخه:** ۰.۱.۱۱  
**وضعیت:** پیش‌نویس مدل — اصلاح Stage 1 بر مبنای Option A؛ اعتبارسنجی TLC روی SHA دقیق و بازبینی مستقل در انتظار  
**سند مادر:** [راهبرد مدل رسمی و آزمون A23](affiliate-g09-a23-formal-protocol-model-test-strategy.md)  
**پیشنهاد هنجاری:** [ADR-001 — پروتکل Claim، Lease و Fencing برای WorkItem](adr-001-workitem-claim-lease-fencing.md)  
**دامنه:** فقط چرخه عمر Synthetic Affiliate Ingress WorkItem؛ بدون اثر جانبی خارجی یا مالی.

## ۱. هدف و مرز اثبات

این مدل متناهی TLA+ قرارداد ایمنی یک WorkItem پایدار و دو Process مربوط به Worker را بررسی می‌کند. مالکیت Claim، Generation Fencing، انقضای Lease، Serialization، Transitionهای محافظت‌شده و Negative Controlهای منتخب در مدل حضور دارند.

نتیجه TLC فقط درباره همین مدل، ثابت‌ها، Bounds، فرض‌ها و خواص بررسی‌شده معتبر است. این نتیجه صحت Runtime در Production، Isolation دیتابیس، Entropy رمزنگاری Token، Fencing منابع خارجی، Disaster Recovery یا ایمنی مالی را اثبات نمی‌کند.

## ۲. دامنه State — Option A

تنها Stateهای مجاز WorkItem در M3:

| State | معنا |
|---|---|
| READY | آماده دریافت Claim اولیه |
| CLAIMED | تنها State دارای مالکیت Claim و Lease |
| COMPLETED | WorkItem تکمیل شده |
| QUARANTINED | خارج‌شده از چرخه عادی Worker |

PROCESSING و FAILED جزو Stateهای M3 نیستند. StartProcessing نیز Operation یا Transition این مدل نیست. هیچ مسیر Reclaim از Stateای غیر از CLAIMED منقضی‌شده وجود ندارد.

## ۳. قرارداد عملیات

| عملیات | State مبدأ لازم | مقصد | Generation |
|---|---|---|---|
| Initial Claim | READY | CLAIMED | یک واحد افزایش |
| Reclaim | CLAIMED منقضی‌شده | CLAIMED | یک واحد افزایش |
| Heartbeat | CLAIMED معتبر | CLAIMED | بدون تغییر |
| Complete | CLAIMED معتبر | COMPLETED | بدون تغییر |
| Schedule Retry | CLAIMED معتبر | READY | بدون تغییر |
| Worker Park | CLAIMED معتبر | QUARANTINED | بدون تغییر |

Initial Claim و Reclaim دو Action مستقل با Guardهای جداگانه‌اند. هر دو عملیات موفق باید Owner، Token تازه، Generation، LeaseExpiry و State را به‌صورت اتمیک تغییر دهند. Retry هرگز Generation را صفر، بازنشانی یا قابل‌استفاده مجدد نمی‌کند.

## ۴. تفکیک Admission، Authorization و Transition Guard

پذیرش اولیه درخواست از اعتبار State جاری مستقل است. درخواست محافظت‌شده باید حتی در صورت نامعتبر بودن State جاری به Guard اختصاصی عملیات برسد. requestExpectedState از قرارداد عملیات ثبت می‌شود: برای Initial Claim برابر READY و برای Reclaim و عملیات محافظت‌شده Worker برابر CLAIMED است. این مقدار از State فعلی WorkItem کپی نمی‌شود.

مدل برای Initial Claim، Reclaim، Heartbeat، Complete، Schedule Retry و Worker Park Guardهای مجزا دارد. Guardهای عملیات محافظت‌شده به‌صورت مستقل State مورد انتظار، Principal احراز‌شده، Generation، Token، Lifecycle Version، Tenant، Installation و اعتبار Lease را بررسی می‌کنند.

Quarantine مدیریتی توسط Operator و Cancel/Revoke خارج از دامنه اثبات فعلی M3 هستند و نباید بدون مدل مستقل در Worker Park ادغام شوند.

## ۵. معنای Lease و Serialization

اعتبار Lease به‌صورت سخت‌گیرانه تعریف شده است: persistenceTime < leaseExpiry. انقضا برابر است با persistenceTime >= leaseExpiry.

Guard زمان Persistence را پس از دستیابی به نقطه Serialization مدل‌شده بررسی می‌کند. Heartbeat نمی‌تواند Lease منقضی‌شده را احیا کند. Reclaim رقابتی فقط از CLAIMED منقضی‌شده مجاز است و Generation، Owner، Token و Lease را به‌صورت اتمیک جایگزین می‌کند.

Context اسکالر درخواست، یک درخواست در انتظار برای این WorkItem را نمایش می‌دهد. Action جداگانه Competing Reclaim سناریوی برنده‌شدن Claimant دیگر هنگام انتظار درخواست قبلی را بررسی می‌کند.

## ۶. Invariantهای مدل

| Invariant | خاصیت موردنظر |
|---|---|
| TypeOK | متغیرها در دامنه‌های متناهی تعریف‌شده باقی بمانند |
| RequestLockCoherence | وضعیت درخواست و مالکیت Serialization سازگار باشند |
| SingleClaimOwner | فقط CLAIMED دارای Owner، Token و Lease فعال باشد |
| InitialClaimOnlyFromReady | State قبلی تمام رویدادهای Initial Claim برابر READY باشد |
| GenerationHighWaterNeverRegresses | Generation جاری با High-water mark یکنواخت برابر باشد |
| ClaimAdvancesExactlyOnce | هر رویداد Claim دقیقاً یک واحد Generation را افزایش دهد |
| ClaimEventWellFormed | تاریخچه Claim، Owner، Token و Lease معتبر را ثبت کند |
| ClaimTokenNeverReused | هیچ دو Generation موفق در این مدل متناهی Token یکسان نگیرند |
| ClaimEventCountMatchesGeneration | تعداد رویدادهای Claim با Generation محدودشده برابر باشد |
| ClaimTokenIsLatest | Token فعال متعلق به Generation جاری باشد |
| HeartbeatDoesNotAdvanceGeneration | Heartbeat مقدار Generation را حفظ کند |
| EveryAcceptedMutationWasAuthorized | Mutation محافظت‌شده پذیرفته‌شده تمام Predicateهای ثبت‌شده مجوز و زمان را رعایت کند |
| GuardFailureHasZeroMutation | فقط Diagnostic مبتنی بر شمارنده Metadata؛ نه اثبات Protected Tuple |
| LeaseNeverRenewedAfterExpiry | Heartbeat پذیرفته‌شده Lease منقضی‌شده را تمدید نکند |
| LifecycleEventSequenceUnique | Recordهای Claim و Mutation پذیرفته‌شده Sequence مشترک یکتا داشته باشند |
| LifecycleEventSequenceComplete | Sequence ترکیبی رویدادها پیوسته باشد |

GuardFailureHasZeroMutation فعلاً فقط Metadata مربوط به Mutation را بررسی می‌کند و اثبات نمی‌کند که تمام فیلدهای محافظت‌شده بدون تغییر مانده‌اند. در Stage 2 باید Snapshot واقعی Protected Tuple ثبت و پس از رد درخواست با وضعیت نهایی مقایسه شود.

## ۷. Negative Controlها

| Mutant | نقص تزریق‌شده | Oracle مورد انتظار |
|---|---|---|
| prelock_time | استفاده از مشاهده Lease پیش از Lock | EveryAcceptedMutationWasAuthorized |
| worker_clock | استفاده از ساعت محلی Worker به‌عنوان مرجع | EveryAcceptedMutationWasAuthorized |
| stale_generation | حذف Binding مربوط به Generation | EveryAcceptedMutationWasAuthorized |
| wrong_token | حذف Binding Token با Token غیرمنطبق از دامنه معتبر | EveryAcceptedMutationWasAuthorized |
| wrong_tenant | حذف Binding مربوط به Tenant | EveryAcceptedMutationWasAuthorized |
| wrong_installation | حذف Binding مربوط به Installation | EveryAcceptedMutationWasAuthorized |
| stale_lifecycle | حذف Guard مربوط به Lifecycle Version | EveryAcceptedMutationWasAuthorized |
| stale_state | حذف Guard وضعیت مبدأ Initial Claim | InitialClaimOnlyFromReady |
| expired_heartbeat | اجازه Heartbeat پس از انقضای Lease | EveryAcceptedMutationWasAuthorized |
| heartbeat_generation | افزایش Generation هنگام Heartbeat | HeartbeatDoesNotAdvanceGeneration |
| guard_mutates | تغییر Metadata شمارنده در زمان رد Guard | GuardFailureHasZeroMutation |

Mutant فقط وقتی معتبر است که مسیر دارای نقص واقعاً اجرا شود و Counterexample دقیق Oracle مورد انتظار را تولید کند. Timeout، Cancel، نبود Trace یا شکست Invariant نامرتبط، Counterexample مورد انتظار محسوب نمی‌شود.

## ۸. فرض‌ها و Bounds

- دقیقاً دو Worker Process؛ هر دو دارای Principal انتزاعی یکسان هستند.
- Lease Duration برابر ۲ واحد زمان مدل.
- دامنه Generation برابر ۰ تا ۲.
- زمان Persistence در بازه ۰ تا ۲.
- Clock Offset هر Worker در بازه ۱- تا ۱+.
- سه Token نمادین برای حداکثر دو Claim موفق.
- یک Context اسکالر برای درخواست در انتظار هر WorkItem مدل‌شده.
- بودجه متناهی برای Mutation و History.

این اعداد Bounds مدل هستند، نه توصیه Production، محدودیت عملیاتی یا ادعای رمزنگاری. Symmetry Reduction فقط برای انتزاع دو Worker استفاده می‌شود و Soundness فرض آن نیازمند بازبینی مستقل است.

## ۹. موارد خارج از دامنه و محدودیت‌ها

این مدل Locking، Isolation یا Time Source دیتابیس Production؛ Entropy رمزنگاری، محرمانگی یا امنیت انتقال Token؛ Fencing سرویس‌های خارجی؛ ایمنی Recovery Incarnation پس از Restore یا Rollback؛ سیاست Operator Quarantine یا Cancel؛ یا صحت Runtime، Queue، IAM، Payment، Wallet، Ledger و Settlement را اثبات نمی‌کند.

هیچ قابلیت اثر جانبی مالی یا خارجی در مدل وجود ندارد.

## ۱۰. وضعیت شواهد و پذیرش

مدل تا زمانی NOT ACCEPTED باقی می‌ماند که روی SHA دقیق موارد زیر انجام شوند:

۱. اعتبارسنجی Static Syntax و تمام Configurationها؛  
۲. Exhaustion کامل Baseline در TLC بدون نقض Invariant؛  
۳. اجرای هر یازده Mutant و تولید Counterexample مورد انتظار با بررسی مستقل؛  
۴. حفظ Log، Trace، Hash و Metadata محیط و Toolchain؛  
۵. بازبینی مستقل مدل، فرض‌ها، Bounds و Traceها؛  
۶. تطبیق معنایی مستندات فارسی و انگلیسی.

اجرای Cancelled، Timeout، خطای زیرساخت یا اجرا‌نشده هرگز PASS محسوب نمی‌شود.

## ۱۱. تاریخچه تغییرات

- ۰.۱.۱۱ — اصلاح Stage 1 بر مبنای Option A: حذف PROCESSING، FAILED و StartProcessing؛ جداسازی Initial Claim و Reclaim؛ افزودن Guardهای اختصاصی عملیات؛ تفکیک Admission از اعتبار State جاری؛ افزودن InitialClaimOnlyFromReady؛ انتقال Mutant وضعیت کهنه به Guard وضعیت مبدأ Initial Claim.
- ۰.۱.۱۰ — انتخاب غیرقطعی Token نمادین تازه و Sequence مشترک میان تاریخچه Claim و Mutationهای پذیرفته‌شده.
