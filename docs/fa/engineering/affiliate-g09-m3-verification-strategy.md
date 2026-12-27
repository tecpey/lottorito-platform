# راهبرد پژوهش Verification و سنجش عملکرد G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-VERIFICATION-STRATEGY-001  
**نسخه:** ۰.۱.۳  
**وضعیت:** راهبرد پژوهشی پیشنهادی؛ فاقد اثر تصویب معیار پذیرش

## ۱. تصمیم

مدل‌های Canonical A0/A2 و تمام Negative Controlها بدون تغییر باقی بمانند. کار به سه صفحه شواهد مستقل تفکیک شود: ۱) صحت معنایی و Invariantهای ایمنی، ۲) صحت Refinement از A0 به A2، ۳) تشخیص عملکرد. موفقیت CI معادل تکمیل Proof نیست؛ هر اجرا باید بر اساس خروجی TLC و Artifact نگهداری‌شده طبقه‌بندی شود.

## ۲. شواهد تأییدشده

**PR #94:** Head دقیق بررسی‌شده `d1a772eb605b42e0b2d663cc8707b0359873c008` است. Run `49480981105` بودجه ۱۸۰۰ ثانیه‌ای را تمام کرد و نتیجه `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` داد؛ نه PASS و نه Counterexample. Negative Control، نقض مورد انتظار `A0ToA2MappingWellDefined` را از مسیر `ApplyProtectedTransition` کشف کرد؛ این حساسیت Oracle را نشان می‌دهد، نه صحت Baseline را.

**PR #96:** Run `50048205361`، Artifact `17114773473`، Checkout برابر `43922d76b13997b24532b1be86a75ac60738e34d`، TLC 2.19 / TLA+ Tools v1.7.4، SHA-256 مربوط به JAR برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`، چهار Worker، Heap برابر ۱ GiB، Seed برابر ۱، Fingerprint Seed برابر صفر و Timeout برابر ۴۸۰ ثانیه برای هر Case داشت. هر سه Case به Timeout رسیدند:

| Case | Generated | Distinct | Queue | عمق |
|---|---:|---:|---:|---:|
| Invariantهای A0 | 91,318,757 | 14,164,883 | 5,640,820 | 19 |
| Invariantهای نگاشت‌شده A2 | 87,842,690 | 13,654,621 | 5,464,878 | 19 |
| فقط Refinement | 36,514,577 | 5,706,288 | 2,300,595 | 18 |

این اعداد Snapshot آخرین پیشرفت‌اند، نه تعداد نهایی Stateها. Coverage هر دو دقیقه فعال بوده است. مستندات TLC سربار Profiling را توضیح می‌دهند و Enumeration Cost را شمارش انتزاعی عملیات می‌دانند، نه زمان CPU نمونه‌برداری‌شده. Workloadها نیز یکسان نیستند: ۱۷ Invariant در A0، ده Invariant نگاشت‌شده در A2 و Property زمانی `Refinement`. کنترل بدون Property وجود ندارد. پیشرفت کمتر Refinement-only فقط علامتی برای اندازه‌گیری هدفمند است، نه نسبت‌دادن قطعی هزینه یا نتیجه Benchmark. Manifest نیز نسخه دقیق Java/Runtime و Metadata منابع ماشین را ثبت نکرده است.

**PR #97:** شاخه Draft با Head برابر `09059ee6cef582509b2bdb727c20d3dbcf1844fc` و نام `research/g09-m3-clock-skew-ablation`. دو تلاش غربالگری Immutable طبقه‌بندی شده‌اند: Run `50224299893` / Artifact `17195540345` به‌دلیل Syntax زمانی نادرست، پیش از Exploration مدل Ablated متوقف شد؛ Run `50236349433` / Artifact `17199244569` نیز به‌دلیل ردشدن Temporal Property عمومی حاوی Action توسط TLC، پیش از Exploration مدل Ablated متوقف شد. هر شش Case مربوط به Canonical در دو اجرا به Timeout برابر ۱۸۰ ثانیه رسیدند. هیچ‌یک مقایسه جفت‌شده، Counterexample، Speedup یا Proof ارائه نمی‌کند. اجرای اصلاح‌شده `50345646268`، اجرای Baseline/Negative Control بدون تغییر `50345646285`، اجرای Cost Diagnostics با شناسه `50345646198` و Benchmark تکراری `50345646225` هم‌زمان در حال اجرا هستند. Wrapper مربوط به Ablation همچنان محدودسازی رفتاری است، نه اثبات هم‌ارزی مشاهده‌پذیر.

## ۳. یافته Source-level

در A0 و A2، `Init` مقدار ساعت Workerها را صفر می‌کند؛ `SetWorkerClockSkew` مستقل از Mutation در `Next` قرار دارد؛ `StartRequest` مقدار `requestPreLockValid` را از شرط `persistenceTime + workerClock[w] < leaseExpiry` می‌سازد. `HeartbeatGuard` فقط در حالت `prelock_time` مقدار `requestPreLockValid` و فقط در حالت `worker_clock` مقدار `workerClock` را می‌خواند. با `Mutation=none`، Guard از `LeaseGuard(persistenceTime)` استفاده می‌کند. پس این دو متغیر در همین حالت می‌توانند State داخلی اضافه کنند، بدون اینکه تصمیم Guard عملیاتی را تعیین کنند. این مشاهده Source-level است، نه Proof هم‌ارزی. هر دو متغیر باید در Negative Controlهای مربوطه فعال بمانند.

## ۴. آزمایش معنایی پیشنهادی: Projection، نه حذف

پنهان‌سازی را با Temporal Existential Quantification یعنی `\EE` در Property بررسی‌شونده توسط TLC کد نکنید. کتاب *Specifying Systems* اثر Lamport، فصل ۱۴، صریحاً می‌گوید TLC نمی‌تواند Temporal Existential Quantification را مستقیماً بررسی کند؛ مسیر استاندارد TLC استفاده از Refinement Mapping و بررسی Specification نگاشت‌شده است. `Next` اصلی را ویرایش نکنید، متغیرهای پنهان را به Constant تبدیل نکنید و TLC `VIEW` را معادل Temporal Hiding معرفی نکنید.

یک آزمایش مستقل و محدود می‌تواند از TLC `VIEW` به‌عنوان Quotient صرفاً برای **بررسی Safety مبتنی بر State Invariant** استفاده کند. `VIEW` Stateهایی را که View یکسان دارند ادغام می‌کند؛ بنابراین فقط پس از اثبات Projection Congruence برای مجموعه Invariantهای موردنظر معتبر است: هر دو State قابل‌دسترسی با Projection یکسان باید برای هر Action، Enabledness متناظر داشته باشند و مجموعه یکسانی از Successor Projectionها تولید کنند. تعهد اولیه باید برای هر Action بررسی شود، نه صرفاً با مقایسه تعداد Stateها. در مدل Quotient اولیه، Symmetry و Temporal `PROPERTY` را غیرفعال نگه دارید. `TypeOK` را در اجرای جداگانه Full-state بررسی کنید، چون هر دو متغیر پنهان را محدود می‌کند؛ فقط Invariantهایی را از اجرای Projected حذف کنید که واقعاً به متغیر پنهان وابسته‌اند. Mapping فعلی A0-to-A2، هر دو متغیر `workerClock` و `requestPreLockValid` را با Identity نگاشت می‌کند؛ بنابراین بررسی Full-state مربوط به `Refinement` باید بدون Projection باقی بماند.

ممیزی Source فقط سه خانواده Action مرتبط را نشان می‌دهد: `StartRequest` مقدار `workerClock` را می‌خواند، اما مقدار مشتق‌شده `requestPreLockValid` را فقط در State پنهان می‌نویسد؛ `SetWorkerClockSkew` فقط `workerClock` را تغییر می‌دهد؛ `HeartbeatGuard` هرکدام از این دو مقدار را فقط در Mutation Modeهای `prelock_time` یا `worker_clock` می‌خواند. در `Mutation=none`، Guard به بررسی عادی Lease بر مبنای Persistence Time تقلیل می‌یابد. Actionهای دیگر هیچ‌یک از این دو مقدار پنهان را نمی‌خوانند. این استدلال Congruence امیدوارکننده است، اما باید در یک Transition Matrix صریح ۱۴-Action ثبت و روی Git Blob SHA دقیق Source کنترل شود. Projection در هر دو Negative Control Mutation Mode غیرفعال بماند.

### ۴.۱. ماتریس ۱۴-Action مبتنی بر Source Pinning

| Action در مدل Canonical | تعامل با متغیر پنهان در `Mutation=none` | تعهد لازم برای گام Projected |
|---|---|---|
| `StartRequest` | فقط برای محاسبه `requestPreLockValid'` پنهان، `workerClock` را می‌خواند؛ Guard و Updateهای قابل‌مشاهده به این مقدار وابسته نیستند. | Guard قابل‌مشاهده و Successor قابل‌مشاهده یکسان؛ Write پنهان Abstract می‌شود. |
| `AcquireSerializationPoint` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `ReleaseSerializationPoint` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `InitialClaim` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `Reclaim` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `RejectClaim` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `CompetingReclaim` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `ApplyProtectedTransition` | به `HeartbeatGuard` می‌رسد؛ در `Mutation=none` شاخه‌های وابسته به مقادیر پنهان غیرفعال‌اند. | Guard و Successor قابل‌مشاهده یکسان. |
| `RejectProtectedTransition` | به `HeartbeatGuard` می‌رسد؛ در `Mutation=none` شاخه‌های وابسته به مقادیر پنهان غیرفعال‌اند. | Guard و Successor قابل‌مشاهده یکسان. |
| `AcquireSerializationBlocker` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `ReleaseSerializationBlocker` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `AdvancePersistenceTime` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |
| `SetWorkerClockSkew` | فقط `workerClock` پنهان را تغییر می‌دهد. | در Projection قابل‌مشاهده، Stuttering است. |
| `AdvanceLifecycleVersion` | هیچ Read یا Write روی متغیر پنهان ندارد. | Transition قابل‌مشاهده یکسان. |

پیش از استفاده از این ماتریس به‌عنوان Artifact اثباتی، آن را با Git Blob SHA دقیق Sourceهای A0/A2 تطبیق دهید. برای هر ردیف، هم حفظ Enabledness و هم برابری Projection مربوط به Successor را اثبات کنید؛ «Invariant قابل‌مشاهده در VIEW پاس شد» جایگزین تعهد Congruence نیست. دامنه این ماتریس فقط `Mutation=none` است.

از TLC برای جست‌وجوی Counterexample متناهی و بررسی State Invariant استفاده کنید؛ از TLAPS برای تعهدات Inductive و Step Simulation غیرزمانی که پشتیبانی می‌کند بهره بگیرید؛ Temporal Refinement کامل را جدا و Full-state نگه دارید. Benchmark مبتنی بر VIEW به‌تنهایی اثبات هم‌ارزی معنایی نیست.

## ۵. پروتکل Benchmark

- اجرای Profiler/Coverage فقط برای یافتن Hotspot باشد؛ زمان اجرای آن Benchmark نیست.
- اجرای Timing بدون Coverage باشد و Wall Time یکنواخت، Process CPU Time، Peak RSS و Resource Limitها را ثبت کند.
- Source، Constants، Symmetry، TLC/Java، Worker، Heap و Timeout در مقایسه‌ها یکسان باشند. Matrix شامل Baseline بدون Property، Invariantهای A0، Invariantهای A2، در صورت نیاز مجموعه ترکیبی، Refinement-only و پس از اثبات معنایی Projection باشد. برای هر Config، Hash مستقل ثبت شود.
- اجرای اولیه فقط Screening است. Benchmark قابل‌استناد به Warm-up حذف‌شده و حداقل پنج نمونه جفت‌شده کامل روی یک کلاس Runner نیاز دارد؛ ترتیب ABBA/BAAB یا تصادفی، گزارش همه نمونه‌ها، Median، IQR و نسبت جفت‌شده لازم است. Timeoutها جدا گزارش شوند و وارد Median زمان تکمیل نشوند. از نمونه کوچک ادعای معناداری آماری نکنید.
- Manifest باید Repository/PR/Event/Run/Attempt، Head/Base/Checkout SHA، Blob SHA و SHA-256 تمام Sourceها/Wrapperها/Configها/Runner/Workflow، نسخه و Hash TLC، Vendor/Version جاوا و JVM Args، Image/OS/Kernel/CPU و Quotaهای Cgroup، محدودیت حافظه، Constants/Mutation/Symmetry/Seed/Fingerprint/Workers/Heap/Timeout/Profiler، زمان Wall/CPU، Peak RSS، Exit/Classification، Snapshot پیشرفت و Hash Log را ثبت کند.
- زمان تکمیل فقط میان اجراهای کامل مقایسه شود. در Timeout، پیشرفت در بودجه زمانی یکسان مقایسه و Incomplete ثبت شود. Worker یا Heap را حدسی افزایش ندهید؛ ابتدا Quota واقعی را بررسی کنید. ارتقای ابزار به آزمایش مستقل نیاز دارد.

قواعد منتشرشده SPEC از اجرای تکراری و Median (یا مقدار کندتر از دو اجرا) و گزارش شرایط مؤثر بر عملکرد استفاده می‌کنند. اصل بازتولیدپذیری را اقتباس کنید، نه ادعای انطباق با SPEC.

## ۶. تعهدات Proof از A0 به A2

Contract/Transition Matrix، مدل Canonical، Exploration در TLC، Negative Controlها، Lemmaهای Inductive ایمنی، Refinement Mapping، شواهد CI روی Head دقیق و Proof بعدی Runtime/History مستقل بمانند. برای Mapping مربوط به Generation جداگانه اثبات شود: طبیعی‌بودن Generation؛ Coverage در Init و حفظ آن توسط هر ۱۴ Action؛ Injectivity؛ متناهی‌بودن مجموعه Event؛ برابری Cardinality فقط پس از Coverage/Injectivity/Finiteness؛ وجود و یکتایی Witness مربوط به `CHOOSE`؛ Sentinel در Generation صفر. Coverage به‌تنهایی Injectivity را نتیجه نمی‌دهد. Mutant افزایش Generation بدون افزودن Claim Event باید Counterexample باقی بماند.

برای Safety از Proofهای Hierarchical در TLAPS با Context کوچک استفاده شود. TLAPS برای Safety غیرساده مناسب است، اما Temporal Reasoning عمومی ندارد. Apalache برای تعهدات Bounded/Invariant پشتیبانی‌شده قابل ارزیابی است؛ Experimental است و جایگزین شواهد پین‌شده نیست.


### صحت Symmetry و CHOOSE

Configها از `WorkerPermutations` استفاده می‌کنند، اما TLC معتبر بودن Symmetry Set اعلام‌شده را اثبات نمی‌کند. در Wrapper مربوط به Refinement نیز `A2LastClaimEvent` با `CHOOSE` روی `claimEvents` تعریف شده است. مستندات TLC صریحاً هشدار می‌دهند که `CHOOSE` می‌تواند یک Expression متقارن را به Expression نامتقارن تبدیل کند. پیش از اتکا به Symmetry در Proof مربوط به Refinement، باید ثابت شود Witness مربوط به آخرین Generation در تمام Stateهای قابل‌دستیابی آن مدل یکتا است و تمام Propertyها/Mappingهای بررسی‌شده تحت جایگشت Workerها ناوردا هستند. تا زمان بسته‌شدن این تعهد، یک کنترل کوچک بدون Symmetry اجرا شود و Refinement کاهش‌یافته با Symmetry تنها مدرک محسوب نشود.

## ۷. Gateها و تصمیم فعلی

| Gate | شواهد لازم |
|---|---|
| G0 | Hash دقیق، اعتبار Config و یکپارچگی Toolchain |
| G1 | Baseline Canonical و همه Negative Controlهای مورد انتظار |
| G2 | شبیه‌سازی Observable دوطرفه / Stuttering Refinement با `Mutation=none` |
| G3 | Benchmark جفت‌شده تکراری بدون Instrumentation و Manifest کامل |
| G4 | Mapping، Witness، تعهدات Inductive و Evidence روی Head دقیق |
| G5 | Proof جداگانه Implementation/History؛ هرگز استنتاج از TLA+ به‌تنهایی |

PRهای #94/#96/#97 همچنان Draft هستند. آن‌ها را به‌عنوان پذیرش M3 Merge/Deploy نکنید؛ مدل Canonical را تغییر ندهید و Negative Control را تضعیف نکنید. سه Timeout در PR #96 ناقص‌اند. ابتدا Artifactهای PR #97 و اجرای اصلی Negative Controlهای M3 بررسی شوند. اولویت بعدی، Spike کوچک Temporal Hiding/Projection و Benchmark بدون Instrumentation است، نه بهینه‌سازی حدسی مدل Canonical.

## ۸. منابع

- TLC Profiling: https://tla.msr-inria.inria.fr/tlatoolbox/ci/doc/model/profiling.html
- TLC Options: https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html
- TLC Symmetry و نکته `CHOOSE`: https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/model-values.html
- TLAPS: https://proofs.tlapl.us/
- Apalache: https://apalache-mc.org/docs/apalache/index.html
- Lamport، *Auxiliary Variables in TLA+*: https://arxiv.org/abs/1703.05121
- Lamport، *Specifying Systems*: https://lamport.azurewebsites.net/tla/book-02-02-28.pdf
- SPEC CPU 2026: https://www.spec.org/cpu2026/docs/runrules.html
- ACM Artifact Review and Badging: https://www.acm.org/publications/policies/artifact-review-and-badging-current

### غربالگری Clock Skew در PR #97 — طبقه‌بندی‌شده
- Run شماره `50224299893`، Artifact شماره `17195540345`: هر سه Case مربوط به Ablated به‌دلیل فرمول زمانی نادرست، پیش از State Exploration در Semantic Analysis متوقف شدند؛ هر سه Case مربوط به Canonical نیز در ۱۸۰ ثانیه Timeout شدند. این نه مقایسه Speedup است و نه Counterexample مدل.
- Syntax مربوط به Ablation در شاخه PR #97 اصلاح شده است. هنوز اجرای موفقی روی Head اصلاح‌شده تأیید نشده است. اجرای جداگانه Baseline/Negative Control اصلی M3 با شناسه `50224298896` لغو شد و هیچ نتیجه‌ای برای Negative Controlها ارائه نمی‌کند.
- اصلاح پژوهشی: TLC قادر به Model-check کردن Specificationهای دارای Temporal Existential `\EE` نیست؛ TLC `VIEW` فقط برای بررسی Safety روی Quotient حالت‌ها، با توجیه دقیق، مناسب است و نباید برای Refinement زمانی استفاده شود. Refinement کامل باید روی State کامل باقی بماند.

## ۷. محدودیت Runnerهای ناهمگون در Benchmark V2 از PR #96

Run شماره `50345646225` از ۱۵ Job مستقل Matrix روی Hosted Runnerهای جداگانه استفاده می‌کند (پنج تکرار برای هرکدام از A0، A2 و Refinement)، به‌علاوه سه Job برای Profiling. سه Artifact اولیه A0 (`17249316841`، `17249270994`، `17249596214`) هر سه در ۱۸۰ ثانیه Timeout شدند. آخرین Snapshot تعداد Stateهای تولیدشده/متمایز به‌ترتیب 60.29M/9.53M، 54.99M/8.65M و 36.70M/5.75M بود. Manifestها سه مدل CPU متفاوت را نشان می‌دهند: AMD EPYC 9V45، Intel Xeon 6975P-C و AMD EPYC 7763. این‌ها مشاهدات ناقص‌اند، نه تعداد نهایی Stateها. چون هر تکرار به Runner مستقل تخصیص یافته و سخت‌افزار متفاوت است، این Matrix Benchmark جفت‌شده روی یک Host نیست؛ تفاوت Throughput بین اجراها با تفاوت Host مخدوش می‌شود. سه اجرای Profiling نیز مستقل‌اند و در بودجه ۱۸۰ ثانیه ناقص مانده‌اند. این نتایج فقط به‌عنوان Screening تشخیصی حفظ شوند.

دو Artifact دیگر نیز در دسترس قرار گرفته‌اند: تکرار چهارم A0 (`17248367663`) روی همان کلاس Xeon 6975P-C تکرار دوم اجرا شد و به 53.40M State تولیدشده / 8.39M متمایز رسید؛ تکرار پنجم A0 (`17248048453`) روی همان کلاس EPYC 7763 تکرار سوم اجرا شد و به 37.90M / 5.94M رسید. هر دو Timeout شدند. درون این دو کلاس CPU تکرارشده، ضریب تغییرات Snapshot تولیدشده/متمایز تقریباً ۲٫۱ تا ۲٫۳ درصد است؛ درحالی‌که کلاس‌های CPU متفاوت، Throughput به‌طور محسوسی متفاوتی دارند. تکرار اول A2 (`17248023519`) نیز ناقص است: EPYC 9V45 با 47.79M State تولیدشده / 7.49M متمایز. این شواهد ضرورت تفکیک بر اساس مدل CPU را تقویت می‌کند، اما هنوز Median تکمیل یا مقایسه جفت‌شده A0/A2/Refinement به دست نمی‌دهد.

### اصلاح معیار پذیرش Benchmark

برای Benchmark قابل‌استناد، Warm-up حذف‌شده و حداقل پنج جفت کامل A/B باید به‌صورت متوالی درون یک Job و روی همان Runner فیزیکی (یا ماشین ثابت و اثباتاً یکسان) اجرا شوند. ترتیب را متوازن یا تصادفی کنید و تمام نمونه‌ها، Median، IQR و نسبت‌های جفت‌شده را گزارش دهید. Matrix متشکل از Jobهای مستقل روی Hosted Runnerهای متفاوت برای Screening عمومی مفید است، اما Benchmark جفت‌شده محسوب نمی‌شود؛ نتایج را بر اساس مدل واقعی CPU تفکیک کنید و Throughput بدون جفت را طوری مقایسه نکنید که انگار سخت‌افزار کنترل شده است. این رویکرد از اصل بازتولیدپذیری در قواعد SPEC CPU اقتباس می‌شود: تکرار اندازه‌گیری، انتخاب Median از سه اجرا (یا مقدار کندتر از دو اجرا) و افشای شرایط مؤثر بر عملکرد. ادعای انطباق با SPEC نداریم.