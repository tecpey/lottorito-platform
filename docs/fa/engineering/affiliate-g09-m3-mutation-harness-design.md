# طراحی Harness جهش برای Claim Event در M3 پروژه G09

**شناسه سند:** LOT-AFFILIATE-G09-M3-MUTATION-HARNESS-DESIGN-001  
**نسخه:** ۰.۱.۰  
**وضعیت:** طرح پیشنهادی راستی‌آزمایی؛ صرفاً تشخیصی؛ بدون تغییر در معیار پذیرش M3.  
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
| NC-03 تکرار Sequence | در یک Action رویداد بعدی، به‌جای Sequence جدید از `lastClaimEvent[15]` قبلی استفاده شود | `LifecycleEventSequenceUnique` | Reclaim؛ CompetingReclaim (۲) |
| NC-04 ناسازگاری آخرین Token | در سازنده مشترک `ClaimEventRecord`، مقدار `WrongToken(token)` به‌جای `token` در فیلد ۶ ثبت شود | `ClaimTokenIsLatest` | InitialClaim؛ Reclaim؛ CompetingReclaim (۳) |
| NC-05 تغییر Summary در عملیات ردشده | در یک Action ردکننده، `claimEventCount` افزایش یابد، به‌جای آنکه بدون تغییر بماند | خاصیت Action/Temporal عدم تغییر | RejectClaim؛ RejectProtectedTransition (۲) |
| NC-06 عدم تطبیق شمارنده رویداد | در دقیقاً یک Action تولیدکننده رویداد، `claimEventCount` ثابت بماند، درحالی‌که Generation افزایش می‌یابد | `ClaimEventCountMatchesGeneration` | InitialClaim؛ Reclaim؛ CompetingReclaim (۳) |

**جمع کل:** ۱۲ گونه جهش منبع مستقل و ۱۵ اجرای وابسته به مسیر. NC-01 و NC-04 هر کدام یک جهش منبع دارند که روی چند مسیر اجرا می‌شود. NC-02، NC-03، NC-05 و NC-06 در محل‌های Action مشخص‌شده، گونه‌های تک‌عاملی جداگانه دارند.

### انزوای جهش

- در اجرای NC-02 یا NC-06 هر سه Action تولیدکننده رویداد را هم‌زمان تغییر ندهید. چنین تغییری یک Mutant چندمحلی ایجاد می‌کند و تشخیص Action مسئول را دشوار می‌سازد.
- NC-03 فقط روی مسیرهای رویداد بعدی اعمال می‌شود. اولین رویداد باید همچنان از `NextEventSequence` استفاده کند؛ در غیر این صورت جهش به‌جای تکرار Sequence، یک Sequence اولیه نامعتبر را آزمایش می‌کند.
- NC-04 یک فیلد از سازنده مشترک را تغییر می‌دهد. اجرای هر مسیر باید تأیید کند که هر سه تولیدکننده از همین سازنده استفاده می‌کنند و خاصیت Latest Token ناسازگاری را تشخیص می‌دهد.
- NC-05 در هر اجرا فقط یک متغیر Summary را در یک Action ردکننده تغییر می‌دهد. خاصیت Temporal هدف هر چهار متغیر Summary را بررسی می‌کند و بنابراین تغییر هرکدام را تشخیص می‌دهد.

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

## ۴. NC-05: خاصیت Action غیرمدور

از `GuardFailureHasZeroMutation` به‌عنوان جایگزین استفاده نکنید؛ آن Invariant فقط `mutationCount` را محدود می‌کند، نه چهار متغیر Summary مربوط به Claim Event را.

تعریف متغیرهای Summary:

```tla
ClaimEventSummaryVars ==
    <<claimEventCount,
      consumedClaimTokens,
      claimEventSequences,
      lastClaimEvent>>
```

عملگرهای `RejectClaimTrigger(w)` و `RejectProtectedTransitionTrigger(w)` باید Guard رد مربوطه و واقعیت‌های پس از Transition را که به Summary مربوط نیستند (آزادسازی Request/Lock و `lastGuardFailed' = TRUE`) بازتعریف کنند؛ اما نباید به هیچ متغیر Summary فعلی یا Primed ارجاع دهند و نباید Action اصلی رد را فراخوانی کنند.

تعریف Trigger باید تمام انتساب‌های پس از Transition مربوط به Action ردکننده را که به Summary مربوط نیستند، دربر بگیرد. به‌طور مشخص، هر دو Trigger باید شامل `lastFailureMutationCount' = mutationCount` باشند؛ `RejectClaimTrigger` همچنین باید `mutationCount' = mutationCount` را شامل شود، درحالی‌که `RejectProtectedTransitionTrigger` باید انتساب شرطی دقیق Action منبع را داشته باشد: `mutationCount' = IF Mutation = "guard_mutates" THEN mutationCount + 1 ELSE mutationCount`. با این وجود، هیچ‌یک نباید به چهار متغیر Summary ارجاع دهند.

خواص هدف:

```tla
NC05a_Target ==
    \A w \in Workers :
        [] [RejectClaimTrigger(w) =>
            UNCHANGED ClaimEventSummaryVars]_vars

NC05b_Target ==
    \A w \in Workers :
        [] [RejectProtectedTransitionTrigger(w) =>
            UNCHANGED ClaimEventSummaryVars]_vars
```

برای هر هدف، دو بررسی مستقل لازم است:

۱. **شاهد Reachability:** مدل متمرکز مربوطه با Invariant برابر `~lastGuardFailed` اجرا شود؛ انتظار می‌رود TLC ردّپایی پیدا کند که به عملیات ردشده برسد. ردّپا باید به خانواده Rejection موردنظر برسد، نه صرفاً Action ردکننده دیگر.  
۲. **بررسی Property:** Baseline بدون جهش باید اجرای خود را بدون نقض خاصیت Temporal تکمیل کند. Mutant باید همان خاصیت را نقض کند و ردّپای آن Trigger رد موردنظر و تغییر حداقل یکی از چهار متغیر Summary را نشان دهد.

نقض خاصیت Temporal فقط پس از Parse ردّپا و تأیید Trigger مورد انتظار و اختلاف Summary به‌عنوان Kill پذیرفته می‌شود.

## ۵. قرارداد اجرای Harness

برای هر جفت Mutant/Path:

۱. SHA دقیق مدل پایه و SHA-256 فایل JAR مربوط به TLA+ بررسی شود.  
۲. فقط یک تبدیل منبع روی ماژول موقت تولیدشده اعمال شود. هر Anchor باید دقیقاً به تعداد مورد انتظار تطبیق کند؛ در غیر این صورت اجرا Fail-Closed شود.  
۳. شناسه Mutation، Action، Property هدف، سناریو، تعداد Anchor، SHA منبع، SHA ماژول تولیدشده، SHA تنظیمات، SHA ابزار، نسخه Java، فرمان TLC، Seed و بودجه زمانی ثبت شوند.  
۴. پیکربندی Baseline و Mutant از یک برش یکسان `Next` و ثابت‌های یکسان تولید شود. تنها تفاوت معنایی باید همان Mutation اعلام‌شده باشد.  
۵. هر اجرا در Metadir و پوشه خروجی مستقل انجام شود.  
۶. برای موارد Invariant فقط `TypeOK` و Property هدف نام‌گذاری‌شده فعال باشند تا نقض یک Invariant نامرتبط به‌عنوان Kill گزارش نشود.  
۷. برای NC-05 از `PROPERTIES` و خاصیت Temporal استفاده شود؛ آن را به State Invariant تبدیل نکنید و از شمارنده Mutation نامرتبط استفاده نکنید.  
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
- برای NC-05، هر دو خانواده Rejection دارای Reachability Witness و بررسی Temporal Property مستقل باشند.
- هیچ Timeout، خطای Parser، نقض نامرتبط یا Artifact ناقص به‌عنوان موفقیت ثبت نشده باشد.
- پیش از اعلام PASS برای Mutation Harness، نتایج به‌صورت مستقل بازبینی شده باشند.

حتی نتیجه کامل ۱۲/۱۲ نیز فقط کفایت همین مجموعه جهش اعلام‌شده را در برابر همین Propertyها و همین کران‌های متناهی نشان می‌دهد. این نتیجه کامل‌بودن مجموعه Invariantها، Refinement میان A2 و A0 یا بسته‌شدن M3 را اثبات نمی‌کند.

## ۸. مبنای پژوهشی

- Black، Okun و Yesha، **Mutation Operators for Specifications**، کنفرانس ASE 2000، DOI: [10.1109/ASE.2000.873653](https://doi.org/10.1109/ASE.2000.873653). مبنای انتخاب Operatorها بر اساس کلاس خطا و اثربخشی، به‌جای بیشینه‌کردن تعداد خام Mutantها.
- Fellner، Tabaei Befrouei و Weissenbacher، **Mutation testing with hyperproperties**، مجله *Software and Systems Modeling*، جلد ۲۰ (۲۰۲۱)، صفحات ۴۰۵ تا ۴۲۷، DOI: [10.1007/s10270-020-00850-1](https://doi.org/10.1007/s10270-020-00850-1). تفکیک Potential Kill و Definite Kill در مدل‌های غیرقطعی.
- Lamport و Merz، **Auxiliary Variables in TLA+**، شناسه arXiv:1703.05121. تشریح متغیرهای History، Prophecy و Stuttering و نقش آن‌ها در Refinement.
- استاندارد NASA-STD-7009B (۲۰۲۴)، **Standard for Models and Simulations**. چارچوبی منضبط برای شواهد Verification مدل، Validation، فرض‌ها و محدودیت‌ها.
- راهنمای رسمی پیکربندی TLC در افزونه TLA+ VS Code؛ بخش `PROPERTIES` فرمول‌های Action-level و Temporal را می‌پذیرد. برای الزام NC-05 از Box-Action Property استفاده می‌کنیم: [راهنمای TLC](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tlc-config-files.md).

## ۹. وضعیت فعلی

این سند فقط طرح طراحی آزمایش است. Mutation Generator، مدل‌های متمرکز، Runner، Trace Validator و Job مربوط به CI با این سند پیاده‌سازی نشده‌اند. اجرای A0/A2 در PR شماره ۹۰ مستقل است و باید اجازه دهیم کامل شود. A2 همچنان تشخیصی است؛ این سند مجوز Merge، Deployment، A3 یا بستن M3 صادر نمی‌کند.
