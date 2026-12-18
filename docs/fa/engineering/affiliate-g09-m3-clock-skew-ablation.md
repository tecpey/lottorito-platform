# آزمایش حذف Action مربوط به Clock Skew در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-CLOCK-SKEW-ABLATION-001  
**نسخه:** ۰.۱.۱  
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

Wrapper دو تعریف دیگر نیز دارد:

- `ClockSkewPinned`: نگاشت اولیه ساعت Workerها در تمام رفتارهای مدل محدودشده صفر باقی می‌ماند.
- `ClockSkewAblationTransitionSubset`: هر Transition غیر-Stuttering در مدل محدودشده، رابطه Transition مدل Canonical را نیز ارضا می‌کند.

استدلال شمول مستقیماً از تعریف به دست می‌آید: `ClockSkewAblatedNext == Next /\ UNCHANGED workerClock`؛ پس `ClockSkewAblatedNext => Next`. این رابطه یک‌طرفه است. مدل Ablated عمداً رفتارهای Canonical را که ساعت Worker را تغییر می‌دهند حذف می‌کند؛ بنابراین با مدل کامل معادل رفتاری نیست.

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

Runner هر جفت Canonical/Ablated را به‌صورت متوالی روی یک Hosted Runner اجرا می‌کند. ترتیب اجرای جفت‌ها بین خانواده‌ها جابه‌جا می‌شود تا سوگیری ساده ناشی از ترتیب کاهش یابد. Profiler/Coverage در اجرای زمان‌سنجی خاموش است. نسخه TLA+ Tools v1.7.4 / TLC 2.19 با SHA-256 تأییدشده زیر Pin می‌شود: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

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

در حال حاضر فقط طراحی تشخیصی پیشنهادی وجود دارد. هیچ اجرای TLC یا نتیجه عملکردی با این سند ادعا نمی‌شود. Sourceهای Canonical A0/A2، Mapping از A0 به A2 و Configهای Negative Control بدون تغییر باقی می‌مانند. PR در وضعیت Draft است و نباید به‌عنوان تغییر پذیرفته‌شده M3 Merge شود.

## ۹. نتیجه غربالگری Immutable در Run شماره 50224299893

- شناسه Artifact: `17195540345`؛ SHA-256 فایل ZIP برابر `75d8b9f5945088bade1b5f3e097741b92ef0de5a624b1354734557ba9192fb01`.
- Checkout برابر `7ddfc1a207bb24dd3df6d1d65390de1b876fd96d`؛ Head مربوط به PR برابر `89a2dd4e8154456201f9acc8550d463a804936de`؛ SHA-256 فایل TLC پین‌شده برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- هر سه Case مربوط به Ablated پیش از شروع State Exploration و هنگام Semantic Analysis در TLC متوقف شدند. خطا در خط ۲۰ فایل `G09M3ClockSkewAblation.tla` بود: `[] followed by action not of form [A]_v`. Exit Status برابر ۱۵۰ و زمان اجرا ۰٫۵۷ تا ۰٫۶۲ ثانیه بود. این‌ها خطای Tool/Configuration هستند، نه Counterexample.
- Caseهای Canonical به بودجه ۱۸۰ ثانیه رسیدند و ناقص ماندند: A0 برابر 36,893,592 تولیدشده / 5,784,559 متمایز / عمق ۱۸؛ A2 برابر 30,133,011 / 4,747,652 / عمق ۱۷؛ Refinement برابر 9,629,260 / 1,582,066 / عمق ۱۵. این اعداد Snapshot آخرین پیشرفت‌اند، نه تعداد نهایی Stateها.
- از این Run هیچ مقایسه معتبر Canonical/Ablated، ادعای Speedup، کاهش State Space، هم‌ارزی یا نتیجه اثباتی قابل استخراج نیست.
- اجرای جداگانه Baseline/Negative Control اصلی M3 با شناسه `50224298896` لغو شد؛ از آن هیچ نتیجه‌ای درباره Negative Controlها ادعا نمی‌شود.
- اصلاح انجام‌شده: تعهد شمول Transition اکنون به‌صورت Implication زمانی بین Relationهای Next-State محصورشده نوشته شده است: `[][ClockSkewAblatedNext]_vars => [][Next]_vars` و به‌عنوان Property در هر سه Config مربوط به Ablated اضافه شده است. Manifest اجرای بعدی نیز Hash فایل Runner، Hash Workflow و زمان شروع آزمایش را ثبت می‌کند. Artifact اولیه Immutable باقی می‌ماند و نتیجه آن به‌صورت گذشته‌نگر تغییر طبقه‌بندی نمی‌شود.
