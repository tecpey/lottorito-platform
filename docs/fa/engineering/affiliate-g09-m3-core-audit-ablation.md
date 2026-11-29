# جداسازی Core/Audit و آزمایش کنترل‌شده فضای حالت G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-CORE-AUDIT-ABLATION-001  
**نسخه:** ۰.۱.۲  
**وضعیت:** مشخصات پژوهشی تشخیصی؛ نه تغییر معیار پذیرش
- خط مبنا: Head شاخه PR #81 با SHA برابر با `a0e89d11012aeef6bd25959bdf38dc92eae29654`
- شاخه تشخیصی: `research/g09-m3-core-audit-ablation`

## ۱. هدف و موارد خارج از هدف

هدف، اجرای بررسی بازتولیدپذیر و تک‌متغیره برای اندازه‌گیری هزینه فضای حالت TLC در مدل M3 و سپس ارزیابی جداسازی استدلال ایمنی عملیاتی از استدلال تاریخچه ممیزی، بدون تضعیف قرارداد پذیرفته‌شده M3 است.

این سند **مدل PR #81 را تغییر نمی‌دهد**، معنای جدیدی برای M3 تصویب نمی‌کند و هیچ نتیجه TLC را PASS اعلام نمی‌کند. ادغام یا استقرار نیز مجاز نمی‌شود. مدل فعلی PR #81 تا زمان تصویب و بازبینی مستقل نسخه‌ای دیگر، مرجع پذیرش باقی می‌ماند.

## ۲. واقعیت‌های تأییدشده خط مبنا

مدل فعلی چهار وضعیت کاری `ready`، `claimed`، `completed` و `quarantined` دارد؛ دو Worker، مدت Lease برابر ۲، دامنه سه Token نمادین، کران Generation برابر ۲ و کران زمان پایگاه‌داده برابر ۲. بردار حالت علاوه بر متغیرهای عملیاتی، درخواست و قفل، دو مجموعه تاریخچه دارد:

- `acceptedHistory`: رکوردهای چندفیلدی تغییرات محافظت‌شده پذیرفته‌شده شامل Worker، Owner، Generation/Token، زمان‌ها، Lifecycle، مقادیر درخواست، نوع عملیات، شمارنده Mutation و Sequence.
- `claimEvents`: رکوردهای چندفیلدی رویداد Claim/Reclaim و Sequence.

پیکربندی پایه، Type/Lock/Ownership/Lease/Generation و نیز خواص وابسته به تاریخچه را بررسی می‌کند؛ از جمله عدم استفاده مجدد از Token، تطبیق تعداد Claim Event با Generation، صحت ساختار رویداد، یکتایی و پیوستگی Sequence مشترک، و سازگاری Token جاری با آخرین Claim.

Runner فعلی TLC را با یک Worker و Heap یک گیگابایتی اجرا و خروجی `-metadir` را نگهداری می‌کند؛ اما `-recover` را فراخوانی نمی‌کند. اجرای Run #102 روی SHA خط مبنا Cancelled شده و اثبات تکمیل‌شده محسوب نمی‌شود. وجود Artifact نیز به‌تنهایی بازیابی‌پذیری Checkpoint را اثبات نمی‌کند.

## ۳. ناورداهای معنایی غیرقابل‌مذاکره

هیچ Variant تشخیصی حق ندارد این موارد را بی‌صدا تغییر دهد:

۱. دامنه چهارحالته و ماتریس عملیات مصوب.  
۲. Initial Claim: از READY به CLAIMED و افزایش Generation به میزان یک.  
۳. Reclaim: از CLAIMED منقضی‌شده به CLAIMED و افزایش Generation به میزان یک؛ جایگزینی اتمیک Owner/Token/Generation/Lease.  
۴. Heartbeat: از CLAIMED به CLAIMED و بدون افزایش Generation؛ با اعتبار Owner/Token/Generation/Lifecycle/Tenant/Installation و Lease معتبر بر مبنای زمان مرجع.  
۵. Complete: از CLAIMED به COMPLETED و بدون تغییر Generation.  
۶. Schedule Retry: از CLAIMED به READY و بدون تغییر Generation.  
۷. Worker Park: از CLAIMED به QUARANTINED و بدون تغییر Generation.  
۸. رفتار Serialization و رقابت Workerها، Fencing درخواست کهنه و Guard اختصاصی وضعیت مبدأ هر عملیات.  
۹. پس از ورود Stage 2، Tuple محافظت‌شده دقیق و الزام Zero Mutation.

کاهش تعداد Workerها، Tokenها، حالت‌های زمان/ساعت، Interleaving درخواست‌ها، Mutantها یا کران Generation تغییر کران معنایی مستقل است؛ نباید به‌عنوان بهینه‌سازی صرف عملکرد معرفی شود.

## ۴. ماتریس آزمایش کنترل‌شده

تمام آزمایش‌ها باید از SHA خط مبنای تغییرناپذیر و Toolchain یکسان مشتق شوند. نسخه Java/TLC، Heap، تعداد Worker، Seed، تنظیمات Symmetry، کلاس ماشین و بازه زمانی یکسان باشد. روی Runner محدود، Variantها هم‌زمان اجرا نشوند.

| شناسه | Variant | تنها عامل تغییر | هدف |
|---|---|---|---|
| A0 | خط مبنا | بدون تغییر | مرجع اندازه‌گیری؛ Baseline ناقص همچنان ناقص است |
| A1 | حذف تاریخچه Accepted | حذف Payload کامل `acceptedHistory` و نگهداری فقط خلاصه حداقلی که صریحاً برای Core تعریف شده است | سنجش هزینه تاریخچه تغییرات پذیرفته‌شده |
| A2 | حذف تاریخچه Claim | حذف Payload کامل `claimEvents` و نگهداری شمارنده فشرده Claim و خلاصه Tokenهای مصرف‌شده | سنجش هزینه تاریخچه Claim |
| A3 | Core فشرده ترکیبی | اعمال A1 و A2 فقط پس از ثبت مستقل نتایج هرکدام | تخمین هزینه Core فشرده |
| A4 | Audit مستقل | حفظ معنا و ساختار Eventها و حذف State عملیاتی نامرتبط فقط در صورت تعریف مرز ورودی Trace معتبر | سنجش مستقل Checker ممیزی؛ جایگزین اثبات یکپارچه نیست |

A1/A2/A3 تا پیش از انجام تعهدات Refinement و Trace Equivalence صرفاً مدل تشخیصی‌اند. PASS آنها جایگزین A0 نیست و قرارداد کامل اصلی را اثبات نمی‌کند.

## ۵. State فشرده پیشنهادی Core (مشروط به بازبینی)

مدل Core می‌تواند از خلاصه‌های فشرده‌ای مانند موارد زیر استفاده کند:

- `claimEventCount`: باید در معنای کراندار مصوب با Generation جاری برابر بماند.
- `consumedClaimTokens`: باید تمام Tokenهای Commit‌شده در Initial Claim/Reclaim را نگه دارد تا استفاده مجدد را ممنوع کند.
- `lastAcceptedMutation`: رکورد محدود آخرین عملیات پذیرفته‌شده برای بررسی مجوز و اثر Generation همان عملیات.
- `eventSequence`: شمارنده یکنواخت در صورتی که Core به ترتیب Event نیاز داشته باشد.

این متغیرها خودبه‌خود معادل تاریخچه کامل نیستند. برای هر Predicate حذف‌شده باید دقیقاً مشخص شود کدام State فشرده و کدام Transition Invariant جایگزین آن می‌شود، یا آن Predicate صریحاً Audit-only طبقه‌بندی شود. Snapshot آخرین Event هرگز اثبات‌کننده یک خاصیت کلی درباره تمام Eventهای گذشته نیست.

## ۶. مسئولیت‌های Core و Audit

### مدل ایمنی Core
تمام رفتار و عدم‌قطعیت عملیاتی مؤثر بر ایمنی را حفظ می‌کند:
- ماشین چهارحالته و Guard اختصاصی هر عملیات؛
- State مربوط به Worker/Request/Serialization و رقابت Reclaim؛
- Fencing مربوط به Owner، Token، Generation، Lease، Lifecycle، Tenant و Installation؛
- زمان پایگاه‌داده و Clock Skew مربوط به Worker؛
- عملیات موفق و ردشده؛
- فقط خلاصه‌های فشرده‌ای که استدلال حفظ آنها مستند شده باشد.

### مدل Audit
معنای Eventهایی را نگه می‌دارد که به شواهد تاریخی نیاز دارند:
- ساختار Claim/Reclaim و صحت وضعیت مبدأ؛
- شواهد مجوز عملیات پذیرفته‌شده؛
- یکتایی و پیوستگی Sequence رویدادها؛
- رابطه تعداد Claim و Generation؛
- عدم استفاده مجدد از Token و بازسازی آخرین Token؛
- قیود ترتیب و Lifecycle بین Eventها.

Audit باید همان معنای Transitionها یا یک Event Alphabet دقیقاً تعریف‌شده را مصرف کند. ساخت یک Event Producer مستقل با معنای متفاوت پذیرفته نیست.


## ۶-الف. نگاشت اولیه Invariantها (نقشه کاری)

این جدول صرفاً تخصیص مسئولیت است؛ به معنی پیاده‌سازی یا اثبات جایگزین پیشنهادی نیست.

| Invariant / خاصیت فعلی | مسئول پیشنهادی | شواهد فشرده یا مرز اثبات لازم |
|---|---|---|
| `TypeOK` | Core | Type و Boundهای State عملیاتی فشرده |
| `RequestLockCoherence` | Core | پروتکل Request/Lock بدون تغییر |
| `SingleClaimOwner` | Core | رابطه State جاری، Owner، Token و Lease |
| `GenerationHighWaterNeverRegresses` | Core | برابری Generation جاری با High-water یکنواخت |
| `NewClaimHasCurrentOwnerAndToken` | Core | سازگاری State جاری |
| `InitialClaimOnlyFromReady` | Core + Audit | بررسی Source State در Guard/Transition و بازسازی Source State از Event |
| `ClaimTokenNeverReused` | Core + Audit | مجموعه Tokenهای مصرف‌شده در Core؛ بررسی مستقل Event Stream در Audit |
| `ClaimEventCountMatchesGeneration` | Core + Audit | شمارنده Scalar در Core؛ تطبیق Cardinality رویدادها با Generation نهایی در Audit |
| `ClaimTokenIsLatest` | Core + Audit | سازگاری Token جاری در Core؛ بازسازی آخرین Token Commit‌شده در Audit |
| `HeartbeatDoesNotAdvanceGeneration` | Core + Audit | خلاصه آخرین Transition/بررسی Action در Core؛ بررسی تمام Eventهای Heartbeat در Audit |
| `EveryAcceptedMutationWasAuthorized` | Audit + Bridge | شواهد کامل Event پذیرفته‌شده؛ معنای Guard در Core و تطبیق Event |
| `LeaseNeverRenewedAfterExpiry` | Core + Audit | Guard مبتنی بر زمان مرجع در Core؛ بررسی تمام رکوردهای Heartbeat در Audit |
| `LifecycleEventSequenceUnique` | Audit | یکتایی Sequence کامل Eventها |
| `LifecycleEventSequenceComplete` | Audit | نبود Gap یا Duplicate در Event Stream پذیرفته‌شده |
| `GuardFailureHasZeroMutation` | Core | در Stage 2 باید به مقایسه Tuple محافظت‌شده کامل ارتقا یابد، نه فقط mutationCount |

Bridge بین مدل‌ها باید اثبات کند که مجموعه Tokenهای مصرف‌شده، شمارنده Claim، Token/Generation جاری و Sequence در Core دقیقاً Projection رویدادهای پذیرفته‌شده‌ای هستند که همان Transition Relation تولید کرده است. اگر این رابطه قابل اثبات نباشد، خاصیت مربوطه در مدل یکپارچه باقی می‌ماند و جداسازی آن را حل‌شده تلقی نمی‌کنیم.

## ۷. تعهدات Refinement و سازگاری

PASS مستقل Core و Audit کافی نیست. پیش از استفاده از جداسازی به‌عنوان Evidence باید این موارد برقرار شود:

۱. **نگاشت State:** نگاشت کامل از هر State مدل مرجع یکپارچه به State مدل Core تعریف شود؛ متغیرهای Audit که عمداً انتزاع شده‌اند مشخص شوند.  
۲. **تطبیق State اولیه:** هر State اولیه مجاز در مدل مرجع به State اولیه مجاز Core نگاشت شود.  
۳. **شبیه‌سازی گام:** هر Transition مرجع به Transition متناظر Core یا Stuttering نگاشت شود و Label عملیات و پارامترهای مرتبط حفظ شوند.  
۴. **تطبیق Event:** هر عملیات محافظت‌شده پذیرفته یا ردشده تفسیر Event بدون ابهام داشته باشد؛ عملیات ردشده نباید در Audit به‌عنوان Event پذیرفته‌شده ظاهر شود.  
۵. **حفظ Invariant:** هر Invariant اصلی به Core، Audit یا تعهد بین‌مدلی تخصیص یابد. هیچ Invariantی صرفاً به دلیل هزینه بالا حذف نشود.  
۶. **بازپخش Trace:** Trace عملیات تولیدشده از Core به Audit داده شود و تفسیر Event یکسان باشد. Checker ممیزی باید Event ناقص، تکراری، جابه‌جا، بدساخت یا فاقد مجوز را رد کند.  
۷. **Negative Control بین‌مدلی:** حداقل یک Mutation که رفتار Core را تغییر می‌دهد و باید توسط Audit شناسایی شود، و یک تخریب Event که Audit رد می‌کند ولی Projection عملیاتی Core را تغییر نمی‌دهد، وجود داشته باشد.

پیاده‌سازی می‌تواند از مدل Refinement یکپارچه TLA+، مدل Trace Conformance یا هر دو استفاده کند. مرز اثبات باید صریح باشد. اگر TLC نتواند رابطه ترکیبی را Exhaust کند، محدودیت گزارش می‌شود؛ از دو PASS نامرتبط نمی‌توان Refinement را نتیجه گرفت.

## ۸. پروتکل اندازه‌گیری

برای هر اجرا موارد زیر ثبت شود:
- SHA دقیق Commit و Hash فایل‌های مدل/Config/Runner/JAR؛
- نسخه TLC و Java، Heap، Worker، Seed و تنظیمات Fingerprint/Symmetry؛
- Generated States، Distinct States، Queue، بیشترین Depth و زمان سپری‌شده؛
- Peak RSS/Heap فقط در صورت اندازه‌گیری قابل‌اعتماد Runner؛
- وضعیت Complete/Cancelled/Timeout/Exception؛
- Invariant بررسی‌شده و Trace دقیق Counterexample هر Mutant؛
- Artifact ID، فهرست فایل‌ها، حجم Archive و SHA-256.

برای مقایسه پیشرفت در صورت ناممکن بودن Exhaust کامل، ابتدا بازه تشخیصی ثابت (در شروع ۱۰ دقیقه برای هر Variant) استفاده شود. نمونه‌برداری در بازه زمانی اثبات یا PASS نیست. آمار دوره‌ای TLC از Log ثبت شود. سپس Variant امیدوارکننده با بودجه‌ای جداگانه تا تکمیل اجرا شود. Log خام حفظ و اجراها از هم ایزوله باشند.

اندازه‌گیری روی ماشین‌ها، نسخه‌های ابزار، Seedها، Heapها یا تعداد Workerهای متفاوت نباید آزمایش کنترل‌شده تلقی شود.

## ۹. دروازه‌های پذیرش

هیچ جایگزین Core/Audit واجد شرایط پذیرش نیست مگر اینکه:
- مدل مرجع حفظ و وضعیت ناقص بودن آن صریح اعلام شده باشد؛
- هر Ablation فقط یک تغییر داشته و تحلیل اختلاف معنایی مستند باشد؛
- تمام Invariantهای اصلی تعیین تکلیف شده باشند؛
- تعهدات Refinement/Trace Conformance روی SHA دقیق PASS شوند؛
- Baseline مدل Core بدون نقض Invariant کامل شود؛
- Baseline مدل Audit بدون نقض Invariant کامل شود؛
- تمام Negative Controlها Counterexample دقیق مورد انتظار را تولید کنند؛
- Traceهای Counterexample مستقل بازبینی شوند؛
- اسناد فارسی و انگلیسی همگام باشند.

این کار تشخیصی مجوز Merge، Deploy یا ادعای آمادگی Production نیست.

## ۱۰. یافته فعلی و اقدامات بعدی

مجموعه‌های History به‌دلیل ذخیره رکوردهای چندفیلدی به‌صورت متغیرهای مجموعه‌ای، نامزدهای معتبر افزایش هزینه فضای حالت‌اند؛ اما تا زمان اندازه‌گیری مستقل A1 و A2، این موضوع فقط فرضیه ساختاری است.

گام‌های بعدی:
۱. ساخت Candidate تشخیصی Core روی همین Branch، بدون ویرایش PR #81.  
۲. ابتدا اجرای A1؛ رابطه Transition و تمام ابعاد غیرتاریخی State ثابت بمانند.  
۳. پیش از حذف هر Predicate تاریخی از Core، تعهد معنایی منتقل‌شده به Audit ثبت شود.  
۴. A2 فقط پس از ثبت Diff و اندازه‌گیری A1، در Commit جداگانه پیاده‌سازی شود.  
۵. پیش از بررسی A3، Checker صریح Mapping/Trace Conformance اضافه شود.


## ۱۰-الف. مرز پیاده‌سازی A1 (Candidate تشخیصی)

A1 اکنون در فایل‌های `formal/A1WorkerLeaseGeneration.tla` و `formal/A1WorkerLeaseGeneration.cfg` پیاده‌سازی اولیه شده است. منبع آن مدل خط مبنای PR #81 است. Actionهای عملیاتی، Guardها، Constantها، Workerها، کران‌های زمانی، Interleaving درخواست/قفل و رکوردهای Claim Event باید بدون تغییر باقی بمانند.

تنها تغییر در نمایش History چنین است:
- مجموعه `acceptedHistory` شامل رکوردهای کامل، با `acceptedMutationCount` و یک رکورد `lastAcceptedMutation` جایگزین شده است؛
- Count دقیقاً یک بار در هر Protected Mutation پذیرفته‌شده افزایش می‌یابد؛
- Snapshot آخرین رکورد در همان Transition بازنویسی می‌شود؛
- تخصیص Sequence رویداد با فرمول `acceptedMutationCount + Cardinality(claimEvents) + 1` حفظ می‌شود.


### رابطه State الزامی از A0 به A1

رابطه Refinement زیر باید اثبات شود و نباید فرض گرفته شود:

- در State مرجع، `acceptedMutationCount = Cardinality(acceptedHistory)`؛
- اگر History مرجع خالی باشد، A1 مقدار `NoAcceptedMutation` را نگه می‌دارد؛
- در غیر این صورت، `lastAcceptedMutation` برابر با یکتاترین رکورد مرجع دارای بیشترین Event Sequence است؛
- `claimEvents` در هر دو Projection یکسان است؛
- تمام متغیرهای غیرتاریخی State بدون تغییر نگاشت می‌شوند.

چون Sequence هر Accepted Record از مجموع Count فعلی عملیات پذیرفته‌شده و Cardinality رویدادهای Claim به‌علاوه یک تخصیص می‌یابد و هر Claim Event دقیقاً یک بار Cardinality را افزایش می‌دهد، این نگاشت مبنای استقرایی معقولی دارد. بااین‌حال اثبات باید تمام Actionها، به‌ویژه Competing Reclaim، Protected Mutation پذیرفته‌شده و Guard ردشده را پوشش دهد. اجرای TLC مدل A1 به‌تنهایی این تعهد Refinement را برآورده نمی‌کند.

Snapshot آخرین رکورد فقط برای Invariantهای ایمنی Event-local کافی است؛ زیرا TLC Invariantها را در تک‌تک Stateهای قابل‌دستیابی بررسی می‌کند. بنابراین اگر یک Mutation پذیرفته‌شده ناقض خاصیت باشد، Successor State ناقض پیش از آنکه Transition بعدی Snapshot را بازنویسی کند، قابل مشاهده خواهد بود. این استدلال **بازسازی کامل جریان تاریخی Eventها** را اثبات نمی‌کند.

A1 کنترل‌های فشرده زیر را نگه می‌دارد:
- فیلدهای مجوز Mutation پذیرفته‌شده؛
- عدم افزایش Generation در Heartbeat؛
- عدم تمدید Lease پس از انقضا در Heartbeat؛
- یکتایی و محدوده Sequenceهای مشاهده‌شده Claim Eventها.

کامل بودن Sequence تاریخی، بازسازی تمام عملیات پذیرفته‌شده و Replay مستقل همچنان تعهد Audit/Bridge هستند. Config مربوط به A1 تشخیصی است و جایگزین معیار پذیرش نیست.

Runner و Workflow:
- `scripts/formal/run_g09_m3_a1.sh`
- `.github/workflows/formal-g09-m3-a1.yml`

Runner اکنون A0 و A1 را به‌صورت ترتیبی روی یک GitHub-hosted Runner اجرا می‌کند؛ برای هر Variant بودجه ۶۰۰ ثانیه‌ای و تنظیمات یکسان TLA+ Tools v1.7.4/TLC 2.19، Heap جاوا، تعداد Worker، Seed و Fingerprint اعمال می‌شود. آخرین آمار State مشاهده‌شده، Depth، Exit Status و Outcome در فایل TSV ثبت می‌شوند. Timeout به‌عنوان اجرای ناقص ثبت می‌شود و هرگز PASS گزارش نمی‌شود. اجرای ترتیبی مانع رقابت CPU و حافظه بین A0 و A1 در آزمایش جفت‌شده است. Workflow اختصاصی نیز مانع اجرای ناخواسته Workflow یکپارچه ۴۵ دقیقه‌ای M3 خواهد شد.

**وضعیت اجرا:** مدل و Runner روی شاخه تشخیصی Commit شده‌اند؛ نتیجه اجرای TLC هنوز در انتظار است. فعلاً هیچ ادعای بهبود عملکرد یا اثبات A1 مطرح نمی‌شود.

## ۱۱. منابع

- Leslie Lamport، کتاب *Specifying Systems* (ماشین حالت TLA+، Refinement و Invariant).
- مستندات رسمی TLA+ Tools / TLC: https://github.com/tlaplus/tlaplus
- مستندات گزینه‌های خط فرمان TLC و Checkpoint/Recovery در نسخه Pin‌شده TLA+ Tools.
