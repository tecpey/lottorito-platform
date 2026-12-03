# طراحی Harness جهش برای Claim Event در M3 پروژه G09

**شناسه سند:** LOT-AFFILIATE-G09-M3-MUTATION-HARNESS-DESIGN-001  
**نسخه:** ۰.۲.۰  
**وضعیت:** مبنای طراحی با پیاده‌سازی تشخیصی اعتبارسنجی‌شده در CI در PR شماره ۹۲؛ بدون تغییر در معیار پذیرش M3.  
**زمینه:** PR شماره ۹۰ و آزمایش حذف نمایش تاریخچه Claim Event بین A0/A2.

## ۱. تصمیم و دامنه

شش برچسب NC، خانواده‌های جهش هستند، نه شش اجرای آزمایشی مستقل. بازبینی منبع فایل `formal/A2WorkerLeaseGeneration.tla` سه Transition مستقل تولیدکننده رویداد را تأیید می‌کند:

- `InitialClaim(w, token)`
- `Reclaim(w, token)`
- `CompetingReclaim(w, token)`

عملیات سوم با Reclaim معمولی قابل‌جایگزینی نیست. این عملیات به‌صورت یک Transition اتمیک اجازه می‌دهد Worker رقیب، درحالی‌که درخواست Worker دیگری هنوز در وضعیت `waiting` است، عملیات Reclaim را Commit کند؛ این Action درخواست در انتظار را همان لحظه پاک نمی‌کند. دسترسی به این مسیر به یک برنامه‌ریزی عمدی برای رقابت بر سر Lock نیاز دارد.

بنابراین Harness شامل **۱۲ گونه جهش تک‌عاملی در ۱۵ اجرای وابسته به مسیر** خواهد بود. این اعداد اهداف طراحی هستند، نه نتایج اجراشده. یک جهش یکسان ممکن است روی چند مسیر اجرا شود تا پوشش مسیر اثبات شود؛ اما هر تغییر منبع باید به‌تنهایی و مستقل باشد.

این Harness تشخیصی است و Refinement میان A0/A2، بازسازی کامل Audit، صحت تولید یا بسته‌شدن M3 را اثبات نمی‌کند.

## ۲. ماتریس جهش

| خانواده | جهش تک‌عاملی | خاصیت هدف | اجراهای الزامی مسیر |
|---|---|---|---:|
| NC-01 استفاده مجدد از Token | جایگزینی `FreshTokenValues == TokenValues \ UsedClaimTokens` با `FreshTokenValues == TokenValues` | `ClaimTokenNeverReused` | Reclaim؛ CompetingReclaim (۲) |
| NC-02 حذف Sequence | در دقیقاً یک Action تولیدکننده رویداد، `claimEventSequences` بدون افزودن `NextEventSequence` باقی بماند | `ClaimEventSummaryCoherence` | InitialClaim؛ Reclaim؛ CompetingReclaim (۳) |
| NC-03 تکرار Sequence | در Action رویداد بعدی، Sequence قبلی `lastClaimEvent[15]` هم در Set و هم در Snapshot آخرین رویداد ثبت شود | `LifecycleEventSequenceUnique` | Reclaim؛ CompetingReclaim (۲) |
| NC-04 ناسازگاری آخرین Token | در سازنده مشترک `ClaimEventRecord`، مقدار `WrongToken(token)` به‌جای `token` در فیلد ۶ ثبت شود | `ClaimTokenIsLatest` | InitialClaim؛ Reclaim؛ CompetingReclaim (۳) |
| NC-05 تغییر Summary در عملیات ردشده | در یک Action ردکننده، `claimEventCount` افزایش یابد، به‌جای آنکه بدون تغییر بماند | Invariant مانیتور `RejectPreservesSummary` | RejectClaim؛ RejectProtectedTransition (۲) |
| NC-06 عدم تطبیق شمارنده رویداد | در دقیقاً یک Action تولیدکننده رویداد، `claimEventCount` ثابت بماند، درحالی‌که Generation افزایش می‌یابد | `ClaimEventCountMatchesGeneration` | InitialClaim؛ Reclaim؛ CompetingReclaim (۳) |

**جمع کل:** ۱۲ گونه جهش منبع مستقل و ۱۵ اجرای وابسته به مسیر. NC-01 و NC-04 هر کدام یک جهش منبع دارند که روی چند مسیر اجرا می‌شود. NC-02، NC-03، NC-05 و NC-06 در محل‌های Action مشخص‌شده، گونه‌های تک‌عاملی جداگانه دارند.

### انزوای جهش

- در اجرای NC-02 یا NC-06 هر سه Action تولیدکننده رویداد را هم‌زمان تغییر ندهید. چنین تغییری یک Mutant چندمحلی ایجاد می‌کند و تشخیص Action مسئول را دشوار می‌سازد.
- NC-03 فقط روی مسیرهای رویداد بعدی اعمال می‌شود. رویداد اول همچنان از `NextEventSequence` استفاده می‌کند؛ در Action بعدی هم Set مربوط به Sequence و هم فیلد ۱۵ Snapshot آخرین رویداد از Sequence قبلی استفاده می‌کنند. بنابراین یک خطای واحد و منسجمِ استفاده مجدد از Sequence تزریق می‌شود، نه صرفاً حذف Sequence جدید از Set.
- NC-04 یک فیلد از سازنده مشترک را تغییر می‌دهد. اجرای هر مسیر باید تأیید کند که هر سه تولیدکننده از همین سازنده استفاده می‌کنند و خاصیت Latest Token ناسازگاری را تشخیص می‌دهد.
- NC-05 در هر اجرا فقط یک متغیر Summary را در یک Action ردکننده تغییر می‌دهد. Monitor هر چهار متغیر Summary را بلافاصله پیش از Rejection ذخیره می‌کند؛ بنابراین State Invariant هر نوع تغییر را تشخیص می‌دهد.

## ۳. برنامه‌های دسترسی به مسیرها

تمام برنامه‌ها از کران‌های متناهی موجود استفاده می‌کنند، مگر آنکه پیکربندی مختص یک تست به‌صراحت خلاف آن را ثبت کند: `Workers = {W0, W1}`، `LeaseDuration = 2`، `MaxGeneration = 2`، `MaxTime = 2` و Toolchain ثابت TLA+. هیچ کرانی برای موفق نشان‌دادن یک جهش، بی‌صدا افزایش یا کاهش داده نمی‌شود.

### ۳.۱ InitialClaim

۱. `StartRequest(W0, "initial_claim")`  
۲. `AcquireSerializationPoint(W0)`  
۳. `InitialClaim(W0, token)`

### ۳.۲ Reclaim

۱. یک Initial Claim موفق انجام شود.  
۲. زمان پایگاه داده تا زمان انقضای Lease فعلی جلو برود.  
۳. `StartRequest(W0, "reclaim")`  
۴. `AcquireSerializationPoint(W0)`  
۵. `Reclaim(W0, freshToken)`

### ۳.۳ CompetingReclaim — برنامه مستقل و الزامی

۱. یک Initial Claim موفق توسط W0 انجام شود؛ اکنون زمان انقضای Lease برابر ۲ است.  
۲. درحالی‌که Lock آزاد است، `AcquireSerializationBlocker` اجرا شود.  
۳. `StartRequest(W0, "reclaim")` اجرا شود؛ درخواست به‌دلیل مالکیت Lock توسط Blocker خارجی در وضعیت `waiting` باقی می‌ماند.  
۴. زمان پایگاه داده تا حداقل زمان انقضای Lease جلو برود.  
۵. `ReleaseSerializationBlocker` اجرا شود.  
۶. درحالی‌که درخواست W0 هنوز در وضعیت انتظار است، `CompetingReclaim(W1, freshToken)` اجرا شود.

شاهد مورد انتظار باید W0 را به‌عنوان مالک درخواست در انتظار، W1 را به‌عنوان Claimant رقیب، انقضای Lease در لحظه Transition، Generation/Token جدید و به‌روزرسانی Summary رویداد نشان دهد. اگر این مسیر قابل‌دستیابی نباشد، اجرا نامعتبر/ناتمام است؛ نه Mutant زنده محسوب می‌شود و نه Mutant کشته‌شده.

### ۳.۴ مسیرهای Rejection

- **RejectClaim:** پس از یک Initial Claim موفق، درخواست دوم `initial_claim` آغاز شود، نقطه Serialization گرفته شود و به‌دلیل اینکه Work دیگر در وضعیت اولیه `ready` نیست، رد شود.
- **RejectProtectedTransition:** پس از یک Claim موفق، مقدار `Mutation = "wrong_token"` تنظیم شود، درخواست heartbeat آغاز و نقطه Serialization گرفته شود؛ درخواست به‌دلیل عدم تطابق Token با Claim جاری رد شود.

اجرای Reachability برای هر مسیر رد، مستقل از اجرای خاصیت عدم تغییر Summary است.

## ۴. NC-05: Invariant مبتنی بر Monitor برای عملیات ردشده

TLC 2.19 فرمول Temporal دلخواهی را که شامل Action باشد و برای این کنترل در نظر گرفته شده بود، نمی‌پذیرد. نباید با تضعیف خاصیت یا ثبت فرمول پشتیبانی‌نشده به‌عنوان PASS از این محدودیت عبور کنیم. راه درست، افزودن یک متغیر تاریخچه‌ای کمکی و قطعی فقط به ماژول تشخیصی تولیدشده است.

این Monitor چهار متغیر Summary مربوط به Claim Event را درست پیش از Transitionی ثبت می‌کند که مقدار \`lastGuardFailed\` را از FALSE به TRUE تغییر می‌دهد:

\`\`\`tla
ClaimEventSummaryVars ==
    <<claimEventCount,
      consumedClaimTokens,
      claimEventSequences,
      lastClaimEvent>>

MonitoredNext ==
    /\\ Next
    /\\ rejectionSummarySnapshot' =
         IF lastGuardFailed' /\\ ~lastGuardFailed
         THEN <<claimEventCount, consumedClaimTokens,
                 claimEventSequences, lastClaimEvent>>
         ELSE rejectionSummarySnapshot

monitoredVars == <<vars, rejectionSummarySnapshot>>
Spec == Init /\\ [][MonitoredNext]_monitoredVars

RejectPreservesSummary ==
    lastGuardFailed =>
        rejectionSummarySnapshot = ClaimEventSummaryVars
\`\`\`

فقط در ماژول تولیدشده:
- متغیر کمکی \`rejectionSummarySnapshot\` اضافه شود.
- مقدار اولیه آن \`<<0, {}, {}, NoClaimEvent>>\` باشد.
- این متغیر در \`monitoredVars\` قرار گیرد و Action بعدی Spec از \`MonitoredNext\` استفاده کند.
- خاصیت \`RejectSnapshotTypeOK\` دامنه‌های Summary ذخیره‌شده در Monitor را کنترل کند.
- متغیرها و Transitionهای اصلی A2 بدون تغییر باقی بمانند. Monitor یک History Variable قطعی است و رفتار متغیرهای اصلی را محدود یا تغییر نمی‌دهد.

برای هر خانواده Rejection دو بررسی مستقل انجام شود:

۱. **شاهد Reachability:** از Invariant زیر استفاده شود: \`NoRejectedOperationReached == ~lastGuardFailed\`. انتظار می‌رود TLC یک Counterexample بسازد که به خانواده Rejection موردنظر برسد. Operation در Pre-state باید برای \`RejectClaim\` برابر \`initial_claim\` و برای \`RejectProtectedTransition\` برابر \`heartbeat\` باشد و Reset در Post-state نیز اعتبارسنجی شود.  
۲. **بررسی حفظ Summary:** از \`INVARIANTS TypeOK RejectSnapshotTypeOK RejectPreservesSummary\` استفاده شود. Baseline باید بدون نقض Invariant کامل شود. Mutant در دقیقاً یکی از Actionهای Rejection مقدار \`claimEventCount\` را افزایش می‌دهد؛ Invariant باید نقض شود و Trace هم Rejection موردنظر و هم تغییر Summary را نشان دهد.

این بررسی یک State Invariant است، نه TLC Temporal Property. Monitor فقط به ماژول موقت تولیدشده اضافه می‌شود و منبع اصلی A2 تغییر نمی‌کند. روش History Variable بر قواعد متغیرهای کمکی در پژوهش Lamport و Merz استوار است که رفتار متغیرهای اصلی را حفظ می‌کنند.

## ۵. قرارداد اجرای Harness

برای هر جفت Mutant/Path:

۱. SHA دقیق مدل پایه و SHA-256 فایل JAR مربوط به TLA+ بررسی شود.  
۲. فقط یک تبدیل منبع روی ماژول موقت تولیدشده اعمال شود. هر Anchor باید دقیقاً به تعداد مورد انتظار تطبیق کند؛ در غیر این صورت اجرا Fail-Closed شود.  
۳. شناسه Mutation، Action، Property هدف، سناریو، تعداد Anchor، SHA منبع، SHA ماژول تولیدشده، SHA تنظیمات، SHA ابزار، نسخه Java، فرمان TLC، Seed و بودجه زمانی ثبت شوند.  
۴. پیکربندی Baseline و Mutant از یک برش یکسان `Next` و ثابت‌های یکسان تولید شود. تنها تفاوت معنایی باید همان Mutation اعلام‌شده باشد.  
۵. هر اجرا در Metadir و پوشه خروجی مستقل انجام شود.  
۶. برای موارد Invariant فقط `TypeOK` و Property هدف نام‌گذاری‌شده فعال باشند تا نقض یک Invariant نامرتبط به‌عنوان Kill گزارش نشود.  
۷. برای NC-05 از Monitor تولیدشده و `INVARIANTS TypeOK RejectSnapshotTypeOK RejectPreservesSummary` استفاده شود؛ از Action-containing Temporal Property استفاده نکنید.  
۸. stdout/stderr خام، Trace مربوط به TLC، Source/Config تولیدشده، Manifest، Exit Status و Hashهای Artifact نگهداری شوند.

### واژگان نتیجه

| نتیجه | معنا |
|---|---|
| `BASELINE_COMPLETED` | Baseline تکمیل شده و Property هدف در مدل متناهی دقیقاً تعریف‌شده برقرار مانده است |
| `MUTANT_KILLED` | Property هدف نقض شده و Trace Validator جهش/مسیر مورد انتظار را تأیید کرده است |
| `SURVIVED` | Mutant بدون نقض Property هدف، اجرای خود را تکمیل کرده است |
| `INVALID_OR_INCOMPLETE` | Timeout، خطای Parser/Config، عدم دسترسی به مسیر، نقض نامرتبط، Trace نامعتبر یا شواهد ناقص |
| `EQUIVALENT_CANDIDATE` | در مدل متناهی اعلام‌شده رفتار متمایزی پیدا نشده؛ نیازمند تحلیل است و هرگز خودکار پذیرفته نمی‌شود |

صرفاً Exit Code غیرصفر به معنی Kill نیست. Timeout نه PASS است و نه Kill. Counterexample مربوط به Property نامرتبط نیز Kill محسوب نمی‌شود. موارد `INVALID_OR_INCOMPLETE` نباید در مخرج Mutation Score به‌عنوان Survivor یا Kill وارد شوند.

## ۶. معماری CI

چهار Gate جداگانه حفظ شوند:

۱. **Source and Model Integrity:** Parser، ثابت‌ها، Anchorهای منبع، Tool Pin و Hash فایل‌های تولیدشده.  
۲. **Baseline Checks:** برقرار بودن Propertyهای هدف برای مدل متمرکز بدون جهش.  
۳. **Mutation Sensitivity:** اجرای Reachability، Baseline و Mutant برای هر ردیف ماتریس.  
۴. **Evidence Validation:** Parse ردّپا، Manifest، Log خام، Hashها، گزارش دوزبانه و بازبینی مستقل.

Job مربوط به Mutation نباید به Job عملکرد A0/A2 متصل باشد. تا زمان پایان تشخیص جفت‌شده PR شماره ۹۰، شاخه فعال آن را تغییر ندهید؛ Workflow از هم‌زمانی با قابلیت لغو اجرای قبلی برای همان PR استفاده می‌کند.

## ۷. معیار پذیرش این Harness (نه M3)

- هر ۱۵ اجرای وابسته به مسیر تعیین تکلیف شده باشند.
- هر ۱۲ گونه جهش منبع تک‌عاملی با اعتبارسنجی دقیق Anchor تولید شده باشند.
- تمام Baselineها در کران اعلام‌شده تکمیل شده و Property هدف را حفظ کرده باشند.
- تمام Mutantهای مورد انتظار با Property هدف نام‌گذاری‌شده و Trace معتبر کشته شده باشند.
- برای NC-05، هر دو خانواده Rejection دارای Reachability Witness و بررسی مستقل Monitor Invariant باشند.
- هیچ Timeout، خطای Parser، نقض نامرتبط یا Artifact ناقص به‌عنوان موفقیت ثبت نشده باشد.
- پیش از اعلام PASS برای Mutation Harness، نتایج به‌صورت مستقل بازبینی شده باشند.

حتی نتیجه کامل ۱۵/۱۵ مسیر نیز فقط کفایت همین مجموعه جهش اعلام‌شده را در برابر همین Propertyها و همین کران‌های متناهی نشان می‌دهد. این نتیجه کامل‌بودن مجموعه Invariantها، Refinement میان A2 و A0 یا بسته‌شدن M3 را اثبات نمی‌کند.

## ۸. مبنای پژوهشی

- Black، Okun و Yesha، **Mutation Operators for Specifications**، کنفرانس ASE 2000، DOI: [10.1109/ASE.2000.873653](https://doi.org/10.1109/ASE.2000.873653). مبنای انتخاب Operatorها بر اساس کلاس خطا و اثربخشی، به‌جای بیشینه‌کردن تعداد خام Mutantها.
- Fellner، Tabaei Befrouei و Weissenbacher، **Mutation testing with hyperproperties**، مجله *Software and Systems Modeling*، جلد ۲۰ (۲۰۲۱)، صفحات ۴۰۵ تا ۴۲۷، DOI: [10.1007/s10270-020-00850-1](https://doi.org/10.1007/s10270-020-00850-1). تفکیک Potential Kill و Definite Kill در مدل‌های غیرقطعی.
- Lamport و Merz، **Auxiliary Variables in TLA+**، شناسه arXiv:1703.05121. تشریح متغیرهای History، Prophecy و Stuttering و نقش آن‌ها در Refinement.
- استاندارد NASA-STD-7009B (۲۰۲۴)، **Standard for Models and Simulations**. چارچوبی منضبط برای شواهد Verification مدل، Validation، فرض‌ها و محدودیت‌ها.
- راهنمای پیکربندی افزونه TLA+ VS Code فیلد `PROPERTIES` را توضیح می‌دهد؛ اما این مستند عمومی، اثبات نمی‌کند که Runtime پین‌شده TLC 2.19 هر فرمول Temporal شامل Action را می‌پذیرد. Runtime واقعی، فرمول اولیه NC-05 را رد کرد؛ بنابراین پیاده‌سازی اعتبارسنجی‌شده از Monitor قطعی و State Invariant استفاده می‌کند: [راهنمای پیکربندی TLC](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tlc-config-files.md).

## ۹. جهت Refinement و نگاشت پیشنهادی Abstraction

اینکه A2 نمی‌تواند Payload رویدادهای قدیمی را بازسازی کند، درست است؛ اما این واقعیت به‌تنهایی برای نتیجه‌گیری درباره نبود هر نوع Refinement Mapping کافی نیست. **جهت Refinement تعیین‌کننده است.**

A0 مجموعه کامل \`claimEvents\` را نگه می‌دارد، درحالی‌که A2 یک Summary فشرده ذخیره می‌کند. اگر A0 مدل Concrete و A2 مدل Abstract در نظر گرفته شود، تابع Abstraction پیشنهادی از A0 به A2 چنین است:

\`\`\`tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \\in claimEvents}
claimEventSequences  <- {e[15] : e \\in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN NoClaimEvent
                        ELSE CHOOSE e \\in claimEvents :
                               e[2] = claimGeneration
\`\`\`

تمام متغیرهای عملیاتی مشترک به‌صورت Identity نگاشت می‌شوند. عبارت \`CHOOSE\` نیازمند اثبات این موضوع است که در هر State قابل‌دسترسی و غیرخالی A0، دقیقاً یک Claim Event با Generation جاری وجود دارد.

این جهت برای Abstraction در Model Checking می‌تواند مفید باشد: باید \`A0Spec => A2Spec\` را با اثبات Initialization، شبیه‌سازی گام‌به‌گام تمام ۱۴ Action متناظر و حفظ Stuttering برقرار کنیم. بازبینی قبلی Correspondence در سطح Source فقط شواهد پشتیبان است و خود آن اثبات محسوب نمی‌شود.

ادعای معکوس، یعنی \`A2Spec => A0Spec\`، مسئله متفاوتی است. اگر A0 مشخصات سطح بالاتر باشد و تاریخچه کامل رویدادها در آن قابل مشاهده یا الزامی باشد، A2 اطلاعات لازم برای بازسازی State کامل A0 را فراموش کرده است. در این حالت نگاشت مستقیم معکوس بدون افزودن History Variable مناسب یا تغییر قرارداد مشاهدات امکان‌پذیر نیست. این تمایز با مباحث Refinement Mapping و Auxiliary Variable در پژوهش Lamport، Merz و Abadi–Lamport سازگار است.

هیچ‌یک از دو جهت هنوز اثبات نشده است. کار رسمی بعد از این Harness، ساخت Wrapper مستقل برای Refinement از A0 به A2، اجرای TLC با کران متناهی و سپس بازبینی تعهدات اثبات در سطح Proof خواهد بود.

## ۱۰. نتیجه اجرای جفت‌شده A0/A2

Workflow Run شماره \`47122600055\` با Head برابر \`7f604b4f985f0ab0328c3295bb535702a25312c2\` در سطح Workflow خاتمه یافت. **هر دو اجرای داخلی TLC بودجه ۶۰۰ ثانیه‌ای را مصرف کردند و هیچ‌کدام Model Checking را کامل نکردند.** موفقیت Workflow به این معناست که Runner نتایج ناتمام را درست ثبت کرده است؛ نه اینکه A0 یا A2 موفق به اثبات شده باشند.

| شاخص پیشرفت TLC هنگام Timeout | A0 | A2 |
|---|---:|---:|
| States generated | 64,836,606 | 63,785,158 |
| Distinct states found | 10,231,597 | 10,078,886 |
| States left on queue | 4,207,856 | 4,154,948 |
| بیشترین عمق | ۱۹ | ۱۹ |
| نتیجه داخلی | \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` | \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` |

A2 در این نقطه تعداد کمتری State تولیدشده، Distinct و باقی‌مانده در Queue داشت؛ اما این فقط یک اجرای جفت‌شده و متوالی است و هر دو مدل ناتمام مانده‌اند. این نتیجه بهبود عملکرد از نظر آماری را اثبات نمی‌کند و نباید برای ادعای سریع‌تر بودن A2 یا کوچک‌تر بودن فضای حالت نهایی آن استفاده شود.

- شناسه Artifact: \`15733910407\`
- SHA-256 Artifact: \`77e0337feb1e719d9cf30c60ba83d2c571b499e5e6bd25768bd1c8e618f4d0e5\`

## ۱۱. وضعیت فعلی

- طرح در این سند ثبت شده است؛ پیاده‌سازی در PR شماره ۹۲ قرار دارد و تا زمان بازبینی مستقل در وضعیت Draft باقی می‌ماند.
- اجرای Mutation Harness با Run شماره \`47128057933\` به نتیجه \`MUTATION_SENSITIVITY_PASS\` رسید: ۱۲ گونه جهش تک‌عاملی، ۱۵ اجرای مسیرمحور، ۱۵ از ۱۵ Mutant کشته‌شده، ۱۵ از ۱۵ Baseline تکمیل‌شده، دو شاهد Reachability برای عملیات ردشده، صفر اجرای نامعتبر/ناتمام و صفر Mutant زنده.
- تشخیص جفت‌شده A0/A2 در PR شماره ۹۰ ناتمام است؛ هر دو اجرای TLC به Timeout رسیدند.
- A2 همچنان تشخیصی است. M3 باز است و این نتایج مجوز Merge به Main، Deployment، A3 یا بسته‌شدن M3 صادر نمی‌کنند.
