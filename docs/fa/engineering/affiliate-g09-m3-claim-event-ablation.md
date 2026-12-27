# آزمایش حذف تاریخچه Claim Event در M3: مقایسه A0/A2

**شناسه سند:** LOT-AFFILIATE-G09-M3-CLAIM-EVENT-ABLATION-001  
**نسخه:** 0.1.0  
**وضعیت:** صرفاً تحقیق تشخیصی؛ بدون تغییر در معیار پذیرش M3.

## هدف

اندازه‌گیری مستقل اثر جایگزینی مجموعه رکوردهای کامل claimEvents بر فضای حالت و نرخ پیشرفت TLC، درحالی‌که رابطه انتقال مدل PR #81، تاریخچه کامل acceptedHistory، ثابت‌ها، Interleavingهای Worker/Request/Lock، Guardها، حالت‌های Mutation و Toolchain بدون تغییر باقی می‌مانند.

مدل A2 مستقیماً از SHA تغییرناپذیر Baseline در PR #81 یعنی a0e89d11012aeef6bd25959bdf38dc92eae29654 مشتق می‌شود، نه از A1. بنابراین مقایسه A0 و A2 فقط نمایش تاریخچه Claim Event را تغییر می‌دهد.

## نمایش فشرده

A2 مجموعه رکوردهای کامل Claim Event را با چهار مؤلفه فشرده جایگزین می‌کند:

- claimEventCount: شمارنده یکنواخت تعداد رویدادهای پذیرفته‌شده Claim/Reclaim؛
- consumedClaimTokens: مجموعه تمام Tokenهای Commit‌شده برای حفظ Fencing در برابر استفاده مجدد؛
- claimEventSequences: مجموعه شماره‌های Sequence برای حفظ کنترل یکتایی و کامل‌بودن ترتیب؛
- lastClaimEvent: رکورد کامل آخرین Claim Event برای بررسی Predicateهای محلی هر رویداد در هر State قابل‌دستیابی TLC.

فرمول Sequence رویداد به شکل زیر تغییر می‌کند:

Cardinality(acceptedHistory) + claimEventCount + 1

سه Action تولیدکننده رویداد (InitialClaim، Reclaim و CompetingReclaim) هر چهار مؤلفه را به‌صورت اتمیک به‌روزرسانی می‌کنند. سایر Actionها این مؤلفه‌ها را بدون تغییر نگه می‌دارند.

## تعهدات حفظ‌شده

مدل A2 موارد زیر را حفظ می‌کند:
- افزایش دقیقاً یک‌باره Claim Generation؛
- Well-formed بودن Claim/Reclaim و الزام Source State؛
- عدم استفاده مجدد از Token؛
- برابری تعداد Claim Eventها با Generation؛
- یکتایی و کامل‌بودن Lifecycle Sequence در مقایسه با تاریخچه کامل و بدون تغییر Accepted؛
- سازگاری آخرین Claim Token با وضعیت جاری.

Predicateهای محلی رویداد در این مدل روی `lastClaimEvent` تعریف شده‌اند. TLC ناورداهای پیکربندی‌شده را در تمام Stateهای قابل‌دستیابی بررسی می‌کند. هر یک از سه Action تولیدکننده رویداد در A2، مقدار `lastClaimEvent` را به‌صورت اتمیک تغییر می‌دهد و سایر Actionها آن را بدون تغییر نگه می‌دارند؛ بنابراین State بلافاصله پس از تولید هر Event، پیش از آنکه Event بعدی Snapshot را جایگزین کند، با ناورداهای محلی بررسی می‌شود. این پوشش برای سه Predicate محلی که از قبل به‌صورت Invariant روی `lastClaimEvent` تعریف شده‌اند کافی است و به Sticky Boolean Monitor تکراری نیاز ندارد. این نتیجه فقط به همین Predicateهای محلی محدود است؛ Payload کامل رویدادهای قبلی را بازسازی نمی‌کند و رابطه Refinement میان A0 و A2 را نیز اثبات نمی‌کند.

## پروتکل آزمایش

- Baseline: شاخه PR #81 با SHA برابر a0e89d11012aeef6bd25959bdf38dc92eae29654.
- مقایسه تک‌عاملی: A0 در برابر A2؛ فایل‌های مدل و Config مربوط به A0 عیناً از Baseline گرفته می‌شوند.
- TLA+ Tools v1.7.4 / TLC 2.19 با SHA-256 ثابت JAR برابر 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- Java 17، Heap یک گیگابایت، یک Worker برای TLC، Seed برابر 1 و Fingerprint Seed برابر 0.
- اجرای ترتیبی روی یک GitHub-hosted Runner؛ بودجه تشخیصی ۶۰۰ ثانیه برای هر Variant.
- ثبت Hash دقیق مدل/Config/Runner، آخرین خط Progress در TLC، Depth در صورت تکمیل، Exit Status و Log/Artifact خام.

نمونه ۱۰ دقیقه‌ای صرفاً ابزار تشخیص عملکرد است. Timeout یا Cancel به معنی اجرای ناقص است، نه PASS. یک جفت اجرا برای غربالگری است، نه ادعای آماری عملکرد. اگر تفاوت معناداری دیده شود، پیش از تصمیم عملکردی باید اجراهای جفت‌شده تکرار شوند.

## موارد خارج از هدف

A2 جایگزین A0 نیست، Refinement را اثبات نمی‌کند، بازسازی کامل Audit را اثبات نمی‌کند، مجوز A3 یا Merge/Deployment صادر نمی‌کند و باعث بسته‌شدن M3 نمی‌شود. هیچ کران معنایی کاهش نمی‌یابد و هیچ Payload تاریخی از مدل پذیرش بی‌صدا حذف نمی‌شود.

## نکته ابزارگذاری Runner

Runner قبلی A0/A1 سعی می‌کرد خط Progress مربوط به TLC را طوری تطبیق دهد که شمارنده Generated و Distinct پشت‌سرهم باشند. خروجی واقعی TLC بین این دو مقدار، نرخ Throughput را نیز درج می‌کند؛ در نتیجه ستون TSV خالی می‌ماند، با وجود اینکه Log خام آمار را دارد. Runner مربوط به A0/A2 کل آخرین خط Progress را بدون Parse شکننده ذخیره می‌کند.

## رابطه A0/A2: ازدست‌رفتن اطلاعات و راهبرد اثبات

از یک State در A2 نمی‌توان با یک نگاشت تابعی مستقیم، مجموعه کامل `claimEvents` در A0 را بازسازی کرد. A0 Payload کامل تمام رویدادهای Claim/Reclaim را نگه می‌دارد؛ از جمله Worker، Principal، Token قبلی، زمان‌ها، Lifecycle Version، Source State، Tenant، Installation، نوع رویداد و Sequence. در مقابل، A2 فقط آخرین رکورد کامل، Projectionهای تاریخی Token و Sequence و یک شمارنده را حفظ می‌کند. Payload کامل رویدادهای قدیمی‌تر از یک State دلخواه A2 قابل بازیابی نیست.

Projection زیر مفید است، اما نگاشت تابعی کامل به A0 محسوب نمی‌شود:

- `claimEventCount = Cardinality(claimEvents)`;
- `consumedClaimTokens = {e[6] : e ∈ claimEvents}`;
- `claimEventSequences = {e[15] : e ∈ claimEvents}`;
- اگر مجموعه خالی باشد، `lastClaimEvent = NoClaimEvent`؛ در غیر این صورت آخرین رویداد بر اساس بیشترین Sequence؛
- تمام متغیرهای غیرمرتبط با Claim Event، از جمله `acceptedHistory`، بدون تغییر نگاشت می‌شوند.

بنابراین باید آن را یک Relation/Projection پیشنهادی دانست، نه اثبات هم‌ارزی کامل Stateها.

### مدل اثباتی مستقل با متغیر تاریخچه کمکی

دو مدل با اهداف جداگانه نگه داشته می‌شوند:

1. **A2 Performance Model:** مدل فشرده فعلی A2 که برای سنجش جفت‌شده فضای حالت و Throughput بدون تغییر باقی می‌ماند.
2. **A2 Proof Model:** نسخه‌ای مستقل و صرفاً اثباتی از A2 که یک متغیر Ghost/History به نام `ghostClaimEvents` دارد. این متغیر هر بار که `lastClaimEvent` تغییر می‌کند، رکورد کامل رویداد را ثبت می‌کند و در تمام Actionهای دیگر بدون تغییر می‌ماند.

ساختار موردنظر:

- `InitH == Init /\\ ghostClaimEvents = {}`;
- `NextH == Next /\\ ghostClaimEvents' = IF lastClaimEvent' # lastClaimEvent THEN ghostClaimEvents ∪ {lastClaimEvent'} ELSE ghostClaimEvents`;
- `varsH == <<vars, ghostClaimEvents>>`;
- `SpecH == InitH /\\ [][NextH]_varsH`.

این قاعده فقط پس از بازبینی Actionها مجاز است؛ باید اثبات شود که (الف) دقیقاً سه Action تولیدکننده Claim Event مقدار `lastClaimEvent` را تغییر می‌دهند، (ب) هر Action تولیدکننده یک رکورد Event جدید و متمایز ایجاد می‌کند و (ج) تمام Actionهای دیگر آن را بدون تغییر نگه می‌دارند. این شروط باید از تعریف کامل Actionها استخراج شوند، نه از نام آن‌ها.

تعهدات اثبات:

1. **محافظه‌کار بودن History Variable:** با پنهان‌کردن `ghostClaimEvents` از `SpecH`، رفتارهای مدل اصلی A2 به دست آید؛ متغیر Ghost نباید بر Guardها یا Transitionهای State واقعی اثر بگذارد.
2. **رابطه Projection:** اثبات شود شمارنده، مجموعه Tokenهای مصرف‌شده، مجموعه Sequenceها و آخرین رکورد با Projectionهای متناظر از `ghostClaimEvents` برابرند.
3. **Correspondence با A0:** رابطه `ghostClaimEvents` با مجموعه کامل `claimEvents` در A0 تعریف شود و حفظ آن در Init و تمام Actionهای متناظر بعدی، شامل عملیات ردشده و تمام Protected Mutationها، اثبات شود.
4. **ناورداهای تاریخی:** خواص عمومی A0 روی `ghostClaimEvents` بررسی شوند، نه فقط روی `lastClaimEvent`.
5. **Refinement رفتاری:** Step Simulation/Refinement تحت یک نگاشت یا Relation صریح، با احتساب Stuttering و محاسبه Event Sequence، برقرار شود.

مدل کامل‌تاریخچهٔ اثباتی در `formal/A2WorkerLeaseGenerationHistory.tla`، با پیکربندی `formal/A2WorkerLeaseGenerationHistory.cfg` و Runner در `scripts/formal/run_g09_m3_a2_history_proof.sh` پیاده‌سازی شده است. پس از اصلاح خطای اولیهٔ ترتیب تعریف (`NoClaimEvent` باید پیش از `Init` تعریف می‌شد)، TLC هر دو ماژول را Parse و از نظر معنایی پردازش کرد و وارد Breadth-First Model Checking شد. در اجرای `47103686770` با Head SHA برابر `87a47dd7af90394e39f5ccb63ddca2af8dfa956c`، پس از ۶۰۰ ثانیه به عمق ۱۹ رسید: ۷۲٬۱۲۴٬۴۲۲ حالت تولیدشده، ۱۱٬۳۱۱٬۹۷۵ حالت متمایز و ۴٬۵۹۹٬۷۰۷ حالت باقی‌مانده در صف. Runner به‌درستی نتیجهٔ `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` را ثبت کرد؛ پیش از Timeout نقض ناوردایی گزارش نشد، اما تکمیل اجرا یا PASS نیز اثبات نشد. لاگ و Metadata در Artifact شمارهٔ `15716234707` با حجم ۱۸۱٬۵۷۰٬۳۳۹ بایت و SHA-256 برابر `725dee613f3c1f8d024aba3ae14741e1b858b5d67c67aba322957a910c6ed6d5` نگهداری شدند.

این انفجار فضای حالت نشان می‌دهد افزایش Timeout به‌تنهایی گام بعدی مناسبی نیست. یک راهبرد اثباتی کم‌هزینه‌تر در حال ارزیابی است: حفظ مجموعه‌های Token و Sequence موجود در A2 و جایگزینی مجموعهٔ کامل `ghostClaimEvents` با تعداد محدودی Boolean History Monitor یکنواخت. هر Monitor با مقدار `TRUE` آغاز می‌شود و دقیقاً هنگام تغییر `lastClaimEvent`، مقدار قبلی خود را با Predicate متناظر روی Event کامل تازه‌تولیدشده AND می‌کند. این روش می‌تواند تعهدات عمومی Event-local را حفظ کند (برای نمونه، اینکه هر Event تولیدشده دقیقاً یک Generation جلو می‌رود، Well-formed است و قاعدهٔ Source State برای Initial Claim را رعایت می‌کند) بدون آنکه Payload تمام رویدادهای قدیمی را ذخیره کند. مجموعه‌ها، شمارنده و Event جاری A2 همچنان Non-reuse توکن، یکتایی/کامل‌بودن Sequence، تطبیق Count/Generation و سازگاری آخرین Token را پوشش می‌دهند. این یک Property-monitor Abstraction پیشنهادی است، نه نگاشت Refinement کامل بین A0 و A2؛ پیش از پذیرش باید پیاده‌سازی، با Mutation Testing آزموده و به‌طور مستقل بررسی شود. مدل کامل‌تاریخچه تا زمان وجود شواهد کافی به‌عنوان مرجع تشخیصی باقی می‌ماند.

### فهرست تطبیق Actionها

فهرست تطبیق منبع‌محور Actionها در جدول زیر آمده است. ستون «متغیرهای عملیاتی Primed» وضعیت‌هایی را نشان می‌دهد که Action به‌جز نمایش تاریخچه رویداد به‌روزرسانی می‌کند؛ تمام متغیرهایی که در این ستون نیستند باید مطابق بندهای `UNCHANGED` همان Action ثابت بمانند. Guardها و به‌روزرسانی‌های عملیاتی متناظر در A0 و A2 باید یکسان باشند.

| Action | متغیرهای عملیاتی Primed | تاریخچه رویداد A0 | خلاصه‌های رویداد A2 | به‌روزرسانی Ghost در مدل اثباتی |
|---|---|---|---|---|
| `StartRequest` | فیلدهای Request؛ `lastGuardFailed` | بدون تغییر | بدون تغییر | بدون تغییر |
| `AcquireSerializationBlocker` | `lockOwner`، `blockerAvailable` | بدون تغییر | بدون تغییر | بدون تغییر |
| `ReleaseSerializationBlocker` | `lockOwner` | بدون تغییر | بدون تغییر | بدون تغییر |
| `AcquireSerializationPoint` | `lockOwner`، `requestState`، `lockAcquireTime` | بدون تغییر | بدون تغییر | بدون تغییر |
| `ReleaseSerializationPoint` | `lockOwner`، `requestState`، `requestWorker`، `requestOp` | بدون تغییر | بدون تغییر | بدون تغییر |
| `CompetingReclaim` | مالک/Token/Generation/Expiry/State Claim؛ آرایه‌های Claim مربوط به Worker؛ `mutationCount`؛ `lastGuardFailed` | افزودن `ClaimEventRecord(w, "reclaim", token)` | افزایش Count؛ افزودن Token و Sequence؛ جایگزینی آخرین رکورد | افزودن مقدار پس از Transition از `lastClaimEvent` |
| `InitialClaim` | مالک/Token/Generation/Expiry/State Claim؛ آرایه‌های Claim مربوط به Worker؛ `mutationCount`؛ فیلدهای آزادسازی Request و Lock؛ `lastGuardFailed` | افزودن `ClaimEventRecord(w, "claim", token)` | افزایش Count؛ افزودن Token و Sequence؛ جایگزینی آخرین رکورد | افزودن مقدار پس از Transition از `lastClaimEvent` |
| `Reclaim` | مالک/Token/Generation/Expiry/State Claim؛ آرایه‌های Claim مربوط به Worker؛ `mutationCount`؛ فیلدهای آزادسازی Request و Lock؛ `lastGuardFailed` | افزودن `ClaimEventRecord(w, "reclaim", token)` | افزایش Count؛ افزودن Token و Sequence؛ جایگزینی آخرین رکورد | افزودن مقدار پس از Transition از `lastClaimEvent` |
| `RejectClaim` | فیلدهای آزادسازی Request؛ `lastGuardFailed`؛ `lastFailureMutationCount` | بدون تغییر | بدون تغییر | بدون تغییر |
| `AdvancePersistenceTime` | `persistenceTime` | بدون تغییر | بدون تغییر | بدون تغییر |
| `SetWorkerClockSkew` | `workerClock` | بدون تغییر | بدون تغییر | بدون تغییر |
| `AdvanceLifecycleVersion` | `lifecycleVersion` | بدون تغییر | بدون تغییر | بدون تغییر |
| `ApplyProtectedTransition` | State و فیلدهای مالکیت Claim؛ احتمالاً `claimGeneration` در Mutation مشخص؛ `mutationCount`؛ `acceptedHistory`؛ فیلدهای آزادسازی Request و Lock؛ `lastGuardFailed` | بدون تغییر | بدون تغییر | بدون تغییر |
| `RejectProtectedTransition` | فیلدهای آزادسازی Request و Lock؛ احتمالاً `mutationCount` در حالت `guard_mutates`؛ `lastGuardFailed`؛ `lastFailureMutationCount` | بدون تغییر | بدون تغییر | بدون تغییر |

در سه Action تولیدکننده رویداد، A0 و A2 از سازنده یکسان `ClaimEventRecord` استفاده می‌کنند. تنها تفاوت فرمول Sequence رویداد، `Cardinality(claimEvents)` در برابر `claimEventCount` است که تعهد Projection باید برابری آن‌ها را اثبات کند. به همین ترتیب، Comprehension مربوط به `UsedClaimTokens` در A0 باید با `consumedClaimTokens` در A2 برابر باشد تا `FreshTokenValues` در هر دو مدل معادل بماند. هر چهار خلاصه A2 در هر سه Action به‌صورت اتمیک به‌روزرسانی می‌شوند. به‌روزرسانی عمومی Ghost، مقدار جدید `lastClaimEvent` را دقیقاً در همین Transitionها ثبت می‌کند؛ مشروط بر اینکه بررسی منبع تأیید کند هیچ Action دیگری آن متغیر را تغییر نمی‌دهد.

اکنون مقایسه نرمال‌شده منبع برای هر ۱۴ Action و `Next` انجام شده است: پس از جایگزینی به‌روزرسانی‌های اختصاصی تاریخچه A0/A2 با یک Placeholder مشترک، Guardها، متغیرهای عملیاتی Primed و بندهای `UNCHANGED` در دو ماژول یکسان هستند. سازنده `ClaimEventRecord` نیز از نظر متن کد کاملاً یکسان است. جایگزینی‌های باقی‌مانده نمایش تاریخچه صریح‌اند: `UsedClaimTokens` در A0 از `claimEvents` استخراج می‌شود، اما A2 آن را از `consumedClaimTokens` می‌خواند؛ `NextEventSequence` در A0 از `Cardinality(claimEvents)` و در A2 از `claimEventCount` استفاده می‌کند؛ و A0 یک رکورد کامل اضافه می‌کند، درحالی‌که A2 چهار خلاصه خود را به‌صورت اتمیک به‌روزرسانی می‌کند. این جایگزینی‌ها فقط تحت Projection Relation تعریف‌شده معادل‌اند. این نتیجه، شاهد تطبیق منبع‌محور Actionهاست، نه هنوز اثبات استقرایی یا اثبات کامل TLC. عملیات ردشده Claim و Protected Transition نباید Event اضافه کنند یا هیچ خلاصه‌ای را تغییر دهند.

### کنترل‌های منفی الزامی

Harness اثبات باید کنترل‌های منفی مختص هر Mutation را اجرا کند و نشان دهد ناوردای مورد انتظار هر نقص را تشخیص می‌دهد:

- NC-01: استفاده مجدد از Token مصرف‌شده ← نقض عدم استفاده مجدد از Token؛
- NC-02: حذف یک Claim Event Sequence ← نقض کامل‌بودن Sequence؛
- NC-03: تکرار Lifecycle Sequence ← نقض یکتایی Sequence؛
- NC-04: ناسازگاری Token آخرین رکورد با Token جاری ← نقض سازگاری Latest Token؛
- NC-05: تغییر خلاصه‌ها در عملیات ردشده ← نقض عدم Mutation در عملیات ردشده؛
- NC-06: افزودن Event بدون افزایش Generation/Count ← نقض سازگاری تعداد Event و Generation.

هر کنترل باید Counterexample قابل بازتولید علیه ناوردای هدف تولید کند. اگر کنترلی شکست مورد انتظار را ایجاد نکند، نشانه شکاف در ناوردا یا Harness است، نه PASS.

اجرای جفت‌شده TLC برای A0/A2 همچنان فقط ابزار تشخیص عملکرد است و Refinement یا بازسازی کامل Audit را اثبات نمی‌کند. A2 صرفاً تشخیصی باقی می‌ماند؛ این آزمایش مجوز A3، Merge، Deployment یا بستن M3 نیست.

## شواهد آخرین CI و بازبینی Event Monitor

اجرا: [47106633210](https://github.com/tecpey/lottorito-platform/actions/runs/47106633210)  
SHA شاخه PR: `d75550dff2d5a724b4997d24ccdda844c089179f`  
Toolchain: ‏TLA+ Tools v1.7.4 / TLC 2.19؛ مقدار SHA-256 فایل JAR برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

Job مقایسه جفت‌شده A0/A2، Wrapper تشخیصی خود را با موفقیت اجرا کرد؛ اما **هر دو Variant در بودجه ۶۰۰ ثانیه‌ای TLC متوقف شدند**. Runner هر دو را صریحاً با نتیجه `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` ثبت کرد:

| معیار هنگام Timeout | A0 | A2 |
|---|---:|---:|
| حالت‌های تولیدشده | 92,548,050 | 93,150,721 |
| حالت‌های متمایز | 14,341,186 | 14,433,014 |
| حالت‌های باقی‌مانده در صف | 5,700,599 | 5,738,315 |
| آخرین Depth گزارش‌شده | 19 | 19 |

این جفت اجرای ناقص، مزیت عملکردی معناداری برای A2 نشان نمی‌دهد. این نتیجه تکمیل Model Checking نیست و نباید PASS توصیف شود.

Job مربوط به Compact Event Monitor نیز پس از ۶۰۰ ثانیه Timeout شد: عمق ۱۹، تعداد 86,706,837 حالت تولیدشده، 13,496,426 حالت متمایز و 5,417,289 حالت باقی‌مانده در صف. نتیجه آن `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` بود؛ پیش از Timeout نقض Invariant گزارش نشد، اما تکمیل اجرا نیز اثبات نشد.

### تصمیم درباره Sticky Event Monitor

سه Monitor چسبان، بررسی Invariantهای State موجود را برای این سه خاصیت تکرار می‌کنند:
- Generation دقیقاً یک‌بار افزایش یابد؛
- Claim Event جاری و تولیدشده Well-formed باشد؛
- Initial Claim از State برابر `ready` آغاز شود.

TLC ناورداها را در تمام Stateهای قابل‌دستیابی بررسی می‌کند و هر Action تولیدکننده Event مقدار `lastClaimEvent` را به‌صورت اتمیک تغییر می‌دهد. بنابراین Event معیوب در همان State ایجادشده توسط عملیات تولید آن بررسی می‌شود؛ رویداد بعدی نمی‌تواند پیش از بررسی TLC، Counterexample قبلی را پاک کند. در نتیجه Sticky Monitorها برای این سه خاصیت محلی، بدون افزودن پوشش جدید، فقط فضای حالت و هزینه اجرا را افزایش می‌دهند. Job مربوط به Monitor از Workflow اصلی CI حذف می‌شود؛ فایل TLA+ و Runner آن برای بازتولیدپذیری به‌عنوان Artifact تشخیصی غیرمسدودکننده باقی می‌مانند. این تصمیم نیاز به شش Negative Control را حذف نمی‌کند و اثباتی برای هم‌ارزی Payload تاریخی کامل یا Refinement میان A0 و A2 نیست.

### گام بعدی راستی‌آزمایی

یک Mutation Harness ایزوله با شش Mutant مبتنی بر Transition Semantics ساخته می‌شود. برای NC-05، الزام عدم تغییر Summaryها در عملیات ردشده باید به‌صورت Action/Temporal Property بررسی شود؛ این کار باید جداگانه برای `RejectClaim` و `RejectProtectedTransition` انجام شود. اتکا به `GuardFailureHasZeroMutation` به‌تنهایی کافی نیست، زیرا آن Invariant فقط `mutationCount` را بررسی می‌کند، نه هر چهار متغیر Summary رویداد را. هر Mutant باید علیه Property هدف نام‌گذاری‌شده خود Counterexample تولید کند و Baseline بدون Mutation نیز در کران‌های متناهی انتخاب‌شده همان Property را حفظ کند. Timeout، خطای Parser یا نقض یک Invariant نامرتبط، به معنی Kill شدن Mutant نیست.
