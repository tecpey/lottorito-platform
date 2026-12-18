# آزمایش حذف Action مربوط به Clock Skew در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-CLOCK-SKEW-ABLATION-001  
**نسخه:** ۰.۱.۲  
**وضعیت:** آزمایش تشخیصی پیشنهادی؛ Draft؛ بدون تغییر معیار پذیرش M3

## ۱. هدف و مرز تصمیم

این آزمایش، هزینه و سهم رفتاری Action با نام `SetWorkerClockSkew` را در مدل متناهی G09 M3 به‌صورت مستقل بررسی می‌کند. این کار یک محدودسازی پژوهشی از Specification موجود است. ماژول‌های Canonical A0/A2، رابطه انتقال آن‌ها، Negative Control مربوط به Clock Worker و Mapping از A0 به A2 تغییر نمی‌کنند.

آزمایش دو پرسش مستقل را پاسخ می‌دهد:

۱. **شمول Transition:** آیا تمام Transitionهای غیر-Stuttering مجاز در Specification محدودشده، در Specification Canonical نیز مجاز هستند؟  
۲. **هزینه تشخیصی:** با ثابت‌بودن Constants، Symmetry، نسخه TLC، Heap، تعداد Worker، Seed، Fingerprint و بودجه هر اجرا، آیا مدل محدودشده تغییر قابل‌اندازه‌گیری در نرخ تولید State، تعداد Stateهای متمایز، Queue و Depth نشان می‌دهد؟

نتیجه مثبت هرکدام از این دو پرسش، مجوز حذف رفتار Clock Skew از مدل پذیرش یا Runtime نیست.

## ۲. ساخت دقیق مدل

Wrapper تشخیصی در فایل `formal/G09M3ClockSkewAblation.tla` تعریف می‌شود:

```tla
ClockSkewAblatedNext ==
    Next /\ UNCHANGED workerClock

ClockSkewAblatedSpec ==
    Init /\ [][ClockSkewAblatedNext]_vars
```

به‌جای کپی‌کردن Disjunction چهارده‌گانه Actionها، از `Next` اصلی استفاده می‌کنیم. شرط اضافه، رابطه را فقط به Transitionهایی محدود می‌کند که `workerClock` را بدون تغییر نگه می‌دارند. این روش از تکرار تعریف Actionها جلوگیری می‌کند و خطر فاصله‌گرفتن نسخه تشخیصی از Source اصلی را کاهش می‌دهد.

Wrapper تعریف `ClockSkewPinned` را نیز دارد؛ یک State Invariant که بیان می‌کند نگاشت ساعت Workerها در تمام رفتارها صفر باقی می‌ماند. این Invariant در هر Config مربوط به Ablated توسط TLC بررسی می‌شود. فرمول Action-level با نام `ClockSkewAblationTransitionSubset == ClockSkewAblatedNext => Next` نتیجه مستقیم Propositional از تعریف است و به‌عنوان استدلال ریاضی مستند می‌شود؛ آن را به‌عنوان Temporal `PROPERTY` به TLC نمی‌دهیم. TLC 2.19 فرمول‌های زمانی عمومی حاوی Action را نمی‌پذیرد، مگر در شکل‌های پشتیبانی‌شده `<>[]A` یا `[]<>A`. رفتار Ablated محدودسازی یک‌طرفه است، نه هم‌ارزی: رفتارهای Canonical که ساعت Worker را تغییر می‌دهند عمداً حذف می‌شوند.

## ۳. ممیزی دامنه تغییر Source

SHA فایل‌های Canonical در Base این آزمایش ثابت شده است:

- `formal/G09M3WorkerLeaseGeneration.tla`: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`؛
- `formal/A2WorkerLeaseGeneration.tla`: `20144f914f725c4e40bd40d7e353604f9fa5a38d`؛
- `formal/A0ToA2Refinement.tla`: `ea14db8316a07203a81059d927f971c939fd4c22`.

بازبینی Source نشان می‌دهد `SetWorkerClockSkew(w, skew)` تنها Action Canonical است که `workerClock` را با Prime تغییر می‌دهد. سایر Actionها آن را با `UNCHANGED workerClock` یا یک Tuple بزرگ‌تر شامل آن، ثابت نگه می‌دارند. Wrapper هیچ‌یک از این تعریف‌ها را جایگزین یا ویرایش نمی‌کند.

تمام Configهای Benchmark از `Mutation = "none"` استفاده می‌کنند. این محدودیت ضروری است: حالت‌های Mutation با نام‌های `worker_clock` و `prelock_time` عمداً از مشاهده Clock/Skew برای آزمون حساسیت Guard استفاده می‌کنند. نتیجه Baseline محدودشده را نباید به این Configهای Mutation تعمیم داد.

## ۴. طراحی Benchmark

سه خانواده تشخیصی مقایسه می‌شوند:

| خانواده | Config Canonical | Config محدودشده |
|---|---|---|
| Invariantهای A0 | `A0ToA2A0InvariantsDiagnostic.cfg` | `G09M3ClockSkewAblatedA0.cfg` |
| Invariantهای نگاشت‌شده A2 | `A0ToA2A2InvariantsDiagnostic.cfg` | `G09M3ClockSkewAblatedA2.cfg` |
| Refinement از A0 به A2 | `A0ToA2RefinementOnlyDiagnostic.cfg` | `G09M3ClockSkewAblatedRefinement.cfg` |

Runner هر جفت Canonical/Ablated را به‌صورت متوالی روی یک Hosted Runner اجرا می‌کند. ترتیب اجرای جفت‌ها بین خانواده‌ها جابه‌جا می‌شود تا سوگیری ساده ناشی از ترتیب کاهش یابد. Profiler/Coverage در اجرای زمان‌سنجی خاموش است. Configهای A0/A2 مربوط به Ablated علاوه بر Invariantهای اصلی، Invariant اضافه `ClockSkewPinned` را نیز بررسی می‌کنند؛ مدل Canonical قادر به برآورده‌کردن آن نیست. بنابراین Screening فعلی از نظر مجموعه Invariantها کاملاً Matched نیست و نباید برای ادعای Delta عملکرد خالص استفاده شود. Benchmark بعدی باید `ClockSkewPinned` را به Config مستقل Full-state فقط برای Ablated منتقل کند و سپس Configهای Canonical/Ablated مربوط به A0/A2 را با مجموعه Invariant یکسان مقایسه کند. نسخه TLA+ Tools v1.7.4 / TLC 2.19 با SHA-256 تأییدشده زیر Pin می‌شود: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

اجرای نخست یک **آزمایش غربالگری** است، نه Benchmark نهایی: برای هر خانواده یک نمونه جفت‌شده با سقف ۱۸۰ ثانیه برای هر Case اجرا می‌شود. این اجرا می‌تواند مسیر امیدوارکننده یا Regression را مشخص کند، اما معناداری آماری، Median زمان تکمیل یا Speedup عمومی را اثبات نمی‌کند. اگر اثر قابل‌توجهی دیده شود، مرحله بعد باید Warm-up حذف‌شده و حداقل سه نمونه جفت‌شده کامل برای هر خانواده روی یک کلاس ماشین داشته باشد. نمونه‌های ناقص از Median زمان تکمیل حذف می‌شوند، اما باید در مجموعه شواهد باقی بمانند.

برای هر اجرا ثبت می‌شود:

- هویت دقیق Checkout، PR Head/Base، Source، Wrapper، Config، Runner، Workflow و JAR؛
- نسخه Java/Runtime، Hosted Image، Kernel، مدل CPU، تعداد CPU منطقی و حافظه موجود؛
- مدت Monotonic، کد خروجی TLC و طبقه‌بندی صریح؛
- آخرین Snapshot پیشرفت: Depth، تعداد و نرخ Stateهای تولیدشده، تعداد و نرخ Stateهای متمایز و Queue؛
- Log خام TLC و Digest از نوع SHA-256.

Workflow غربالگری از Timeout ثابت استفاده می‌کند. Timeout مشاهده ناقص است، نه PASS و نه Counterexample مدل. Profiler از اندازه‌گیری زمان جدا می‌ماند؛ زیرا مستندات TLC سربار Profiling را توضیح می‌دهند و هزینه Enumeration را معادل نمونه‌برداری زمان واقعی CPU نمی‌دانند.

## ۵. تفسیر صحیح نتایج

Ablation می‌تواند نشان دهد یک خانواده Transition چه سهمی در گراف State قابل‌دستیابی یا هزینه Exploration دارد. اما نشان نمی‌دهد آن Transition در پروتکل کامل از نظر معنایی غیرضروری است.

به‌طور مشخص:

- Specification محدودشده یک محدودسازی رفتاری است، نه اثبات هم‌ارزی.
- نتایج متناهی A0/A2 با `Mutation = "none"`، Negative Controlهای `worker_clock` یا `prelock_time` را اعتبارسنجی نمی‌کند.
- کاهش تعداد State یا افزایش Throughput در بودجه ثابت، به‌تنهایی اثبات نمی‌کند مدل اصلی می‌تواند با ایمنی Clock Skew را حذف کند.
- اجرای کامل TLC در Bounds متناهی، همچنان شواهد محدود به Constants ثبت‌شده است؛ Timeout نتیجه‌ای قطعی ندارد.
- مدل Canonical، Configهای اصلی Mutation و مسیر Negative Control بدون تغییر باقی می‌مانند.

## ۶. Gateهای پذیرش

این PR پژوهشی فقط زمانی قابل‌تکمیل است که:

۱. Wrapper و هر سه Config محدودشده روی Head دقیق PR Parse و اجرا شوند؛  
۲. هر سه جفت Canonical/Ablated دارای شواهد خام و Hash-addressed باشند؛  
۳. تمام اجراها با یکی از وضعیت‌های Complete، Counterexample، Timeout/Incomplete یا Tool/Configuration Error طبقه‌بندی شوند؛  
۴. ادعای Source-level مبنی بر اینکه فقط `SetWorkerClockSkew` مقدار `workerClock` را تغییر می‌دهد، روی SHA دقیق Source Canonical دوباره بررسی شود؛  
۵. Workflow اصلی Negative Control بدون تغییر باقی بماند و همچنان Mutantهای مورد انتظار مربوط به Clock Worker و Heartbeat Generation را کشف کند؛  
۶. هم‌ارزی معنایی مستندات فارسی و انگلیسی بازبینی شود.

از این آزمایش به‌طور خودکار هیچ تغییر در مدل Canonical، بسته‌شدن M3، Merge یا Deployment نتیجه نمی‌شود.

## ۷. منابع پژوهشی

- [مستندات TLC Options و حالت‌های Model Checking](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html): Exploration فضای حالت و حالت‌های بررسی رفتار.
- [مستندات TLC Profiling](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/profiling.html): معیارهای Expression/Action، هزینه Enumeration و سربار Profiling.
- [Learn TLA+ — بهینه‌سازی Model Checking](https://learntla.com/topics/optimization.html): اندازه مدل متناهی، Symmetry و جداسازی بررسی Safety/Liveness.
- [Lamport و Merz، Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): توسعه‌های حفظ‌کننده رفتار و متغیرهای Stuttering.

## ۸. وضعیت فعلی

اجرای غربالگری سوم هر شش Case را Parse کرد و State Exploration را آغاز نمود؛ در Prefixهای پیمایش‌شده Counterexample گزارش نشد، اما تمام Caseها در ۱۸۰ ثانیه Timeout شدند. این نتیجه نه تکمیل بررسی Invariant است و نه مقایسه معتبر Performance: هر Config مربوط به Ablated یک Invariant اضافی با نام ClockSkewPinned بررسی کرده و بنابراین Workloadها یکسان نبوده‌اند. اجرای Ablated در A0/A2 به Depth برابر ۲۲ رسید، درحالی‌که Canonical به Depthهای ۱۸/۱۹ رسید؛ بااین‌حال تعداد Stateهای متمایز در Snapshot Timeout اندکی کمتر بود. در Refinement، تعداد Stateهای متمایز Ablated در Snapshot بیشتر از Canonical بود. این شمارش‌های ناقص فقط مشاهده پیشرفت Exploration هستند، نه اندازه نهایی State Space یا مدرک Speedup. Benchmark پنج‌تکراری جداگانه از Hosted Runnerهای ناهمگون و هم‌زمان استفاده کرد؛ هر ۱۵ اجرای بدون Profiler Timeout شدند، بنابراین Median زمان تکمیل وجود ندارد و Throughput بین Runnerها کنترل‌شده نیست. سه اجرای Profiler نیز صرفاً تشخیصی‌اند. Workflow مربوط به M3 Baseline/Negative Control و Workflow مربوط به Cost Diagnostics لغو شدند؛ Artifactهای آن‌ها مدرک پذیرش نیستند. Sourceهای Canonical A0/A2، Mapping از A0 به A2 و Configهای اصلی Negative Control بدون تغییر باقی مانده‌اند. PR #97 همچنان Draft است و تغییر پذیرفته‌شده M3 محسوب نمی‌شود.

## ۹. نتیجه غربالگری Immutable در Run شماره 50224299893

- شناسه Artifact: `17195540345`؛ SHA-256 فایل ZIP برابر `75d8b9f5945088bade1b5f3e097741b92ef0de5a624b1354734557ba9192fb01`.
- Checkout برابر `7ddfc1a207bb24dd3df6d1d65390de1b876fd96d`؛ Head مربوط به PR برابر `89a2dd4e8154456201f9acc8550d463a804936de`؛ SHA-256 فایل TLC پین‌شده برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- هر سه Case مربوط به Ablated پیش از شروع State Exploration و هنگام Semantic Analysis در TLC متوقف شدند. خطا در خط ۲۰ فایل `G09M3ClockSkewAblation.tla` بود: `[] followed by action not of form [A]_v`. Exit Status برابر ۱۵۰ و زمان اجرا ۰٫۵۷ تا ۰٫۶۲ ثانیه بود. این‌ها خطای Tool/Configuration هستند، نه Counterexample.
- Caseهای Canonical به بودجه ۱۸۰ ثانیه رسیدند و ناقص ماندند: A0 برابر 36,893,592 تولیدشده / 5,784,559 متمایز / عمق ۱۸؛ A2 برابر 30,133,011 / 4,747,652 / عمق ۱۷؛ Refinement برابر 9,629,260 / 1,582,066 / عمق ۱۵. این اعداد Snapshot آخرین پیشرفت‌اند، نه تعداد نهایی Stateها.
- از این Run هیچ مقایسه معتبر Canonical/Ablated، ادعای Speedup، کاهش State Space، هم‌ارزی یا نتیجه اثباتی قابل استخراج نیست.
- اجرای جداگانه Baseline/Negative Control اصلی M3 با شناسه `50224298896` لغو شد؛ از آن هیچ نتیجه‌ای درباره Negative Controlها ادعا نمی‌شود.
- اصلاح نخست: فرمول Temporal نادرست به Implication در سطح Action یعنی `ClockSkewAblatedNext => Next` تغییر کرد. اجرای بعدی نشان داد این Action Formula نباید به‌عنوان Temporal Property عمومی به TLC داده شود. Manifest Runner، Hashهای Runner Script و Workflow و زمان شروع آزمایش را ثبت می‌کند. Artifact اولیه Immutable باقی می‌ماند.

## ۱۰. نتیجه غربالگری دوم و Immutable در Run شماره 50236349433

- شناسه Artifact برابر `17199244569`؛ SHA-256 فایل ZIP برابر `3ac1f2866037428fb87920237b7ed75e593898d81deda877ae5584ebb09a7dcc`.
- Checkout برابر `fe3afbd04f9104624569b485e66c6911d394d61f`؛ Head مربوط به PR برابر `234927e44684346bcbc4354d0ed6f698c19ad4d7`؛ Base مربوط به PR برابر `1be9cc142d5da97ac3f94fbb2387050693ed8be5`؛ SHA-256 فایل TLC برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- هر سه Case مربوط به Ablated با Exit Status برابر ۲۵۵ و در زمان ۰٫۶۶ تا ۰٫۷۲ ثانیه، پیش از State Exploration متوقف شدند. پیام TLC: `Temporal formulas containing actions must be of forms <>[]A or []<>A.` سازه نامعتبر، Implication زمانی عمومی برای اثبات شمول Transition بود. این محدودیت شکل Property در TLC است، نه Counterexample پروتکل.
- هر سه Case مربوط به Canonical به بودجه ۱۸۰ ثانیه رسیدند و ناقص ماندند: A0 برابر 35,384,064 تولیدشده / 5,537,311 متمایز / Queue برابر 2,238,504 / عمق ۱۷؛ A2 برابر 29,720,701 تولیدشده / 4,693,218 متمایز / Queue برابر 1,937,598 / عمق ۱۷؛ Refinement برابر 9,298,927 تولیدشده / 1,527,219 متمایز / Queue برابر 668,850 / عمق ۱۵. این اعداد Snapshot آخرین پیشرفت هستند، نه تعداد نهایی.
- Manifest Runner، Checkout و PR SHAها، Hash و Git Blob هر شش Config، Wrapper، Runner Script و Workflow، Hash فایل TLC، نسخه Java، OS/Kernel، CPU، Memory، تعداد Worker، Seed، Symmetry و Timeout را ثبت می‌کند.
- اصلاح طراحی برای اجرای بعدی: Implication عمومی حاوی Action را به‌عنوان Temporal `PROPERTY` به TLC ندهیم. رابطه شمول از حذف یکی از اجزای Conjunction در تعریف `ClockSkewAblatedNext == Next /\ UNCHANGED workerClock` مستقیماً نتیجه می‌شود؛ آن را به‌عنوان استدلال اثباتی مستند نگه می‌داریم. `ClockSkewPinned` را به‌عنوان State Invariant در هر سه مدل Ablated اضافه می‌کنیم. Symmetry را از هر دو Config تشخیصی Refinement حذف می‌کنیم، زیرا TLC صریحاً هشدار می‌دهد Symmetry هنگام بررسی Temporal ممکن است نقض‌ها را از دست بدهد. Symmetry در دو خانواده صرفاً Invariant حفظ می‌شود.
- این Run هیچ مقایسه معتبر Canonical/Ablated، ادعای Speedup، کاهش State Space، هم‌ارزی یا نتیجه تکمیل‌شده Refinement ارائه نمی‌کند.

## ۱۱. نتیجه سومین غربالگری در Run شماره 50345646268 (Immutable)

- شناسه Artifact برابر 17250760860؛ لینک Run: https://github.com/tecpey/lottorito-platform/actions/runs/50345646268. Head مربوط به PR در زمان اجرا: 09059ee6cef582509b2bdb727c20d3dbcf1844fc؛ Checkout Merge SHA: 11d6e2b034364de0b90454051b60387387bb7ae0. SHA-256 فایل TLC برابر 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- هر شش Case Parse شدند و State Exploration را آغاز کردند. هر شش مورد در ۱۸۰ ثانیه با وضعیت TIME_BUDGET_EXHAUSTED_INCOMPLETE و TLC Exit برابر ۱۲۴ متوقف شدند. در Prefixهای پیمایش‌شده Counterexample گزارش نشد؛ هیچ Run کامل نشد، بنابراین PASS نیست.
- A0: Canonical برابر 52,989,024 تولیدشده / 8,323,079 متمایز / Queue برابر 3,407,852 / Depth برابر ۱۸؛ Ablated برابر 33,531,995 / 7,843,163 / Queue برابر 2,702,091 / Depth برابر ۲۲.
- A2: Canonical برابر 43,332,246 تولیدشده / 6,783,222 متمایز / Queue برابر 2,748,782 / Depth برابر ۱۹؛ Ablated برابر 27,938,243 / 6,605,345 / Queue برابر 2,402,352 / Depth برابر ۲۲.
- فقط Refinement: Canonical برابر 13,090,107 تولیدشده / 2,192,020 متمایز / Queue برابر 978,201 / Depth برابر ۱۵؛ Ablated برابر 13,667,223 / 3,381,420 / Queue برابر 1,297,519 / Depth برابر ۱۸.
- هر سه Config مربوط به Ablated در A0/A2/Refinement، Invariant اضافی ClockSkewPinned را بررسی می‌کنند؛ بنابراین Workload Invariant آن‌ها با Canonical یکسان نیست. Wrapper یک Strict Transition Subset است، اما Check اضافی مقایسه Throughput را مخدوش می‌کند. این Snapshotهای آخرین پیشرفت، State Space کوچک‌تر یا Speedup را اثبات نمی‌کنند.
- این Run یک نمونه غربالگری متوالی روی یک Runner واحد است (Intel Xeon 6975P-C، چهار CPU منطقی، Heap برابر 1g، چهار TLC Worker و Seed برابر ۱). Manifest، Hashهای Source/Config/Runner/Workflow/JAR را ثبت می‌کند. این Benchmark نهایی نیست.

## ۱۲. نتیجه Benchmark V2 در Run شماره 50345646225 (Immutable)

- Workflow به‌عنوان Harness با موفقیت اجرا شد، اما هر ۱۵ اجرای بدون Profiler (پنج تکرار برای هر خانواده A0، A2 و Refinement-only) در ۱۸۰ ثانیه با وضعیت TIME_BUDGET_EXHAUSTED_INCOMPLETE متوقف شدند. هیچ Median زمان تکمیل یا Speedup مبتنی بر زمان تکمیل قابل محاسبه نیست.
- پنج تکرار به‌صورت Matrix Jobهای مجزا و هم‌زمان اجرا شدند، نه جفت‌های متوالی روی یک Runner ثابت. Manifestها مدل‌های CPU ناهمگون را نشان می‌دهند (AMD EPYC 7763/9V45/9V74 و Intel Xeon 6975P-C/8573C)، با وجود تعداد CPU منطقی برابر چهار، TLC 2.19 JAR، Java 17.0.21.1، چهار Worker و Heap برابر 1g. بنابراین Throughput خام بین این Runnerها مقایسه کنترل‌شده نیست.
- سه Job جداگانه Profiling (A0، A2، Refinement-only) نیز در ۱۸۰ ثانیه Timeout شدند. Coverage Countهای TLC برای یافتن Expressionهای پرهزینه مفیدند، اما زمان CPU سپری‌شده نیستند و نباید با آمار زمان‌سنجی ترکیب شوند.
- Artifactهای اجرای بدون Profiler: A0: 17249316841، 17249270994، 17249596214، 17248367663، 17248048453؛ A2: 17248023519، 17247609497، 17249012324، 17248952697، 17250236449؛ Refinement: 17248284780، 17249414707، 17250850382، 17249519336، 17249677385. Artifactهای Profiling: A0 برابر 17249641715، A2 برابر 17248149649 و Refinement برابر 17247903057.
- این Run فقط مدرک صحت Harness است؛ هیچ Counterexample مدل، Proof تکمیل‌شده، بهبود Performance یا بسته‌شدن M3 را نشان نمی‌دهد.
