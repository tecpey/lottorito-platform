# G09 M3 — دفتر ثبت تعهدات اثبات Refinement از A0 به A2

**شناسه سند:** G09-M3-A0-A2-PROOF-OBLIGATIONS-FA-V1  
**نسخه:** ۰.۱.۰  
**وضعیت:** مبنای طراحی؛ Draft؛ بدون ادعای اثبات یا پذیرش M3  
**محدوده:** `formal/G09M3WorkerLeaseGeneration.tla` (A0)، `formal/A2WorkerLeaseGeneration.tla` (A2)، `formal/A0ToA2Refinement.tla`  
**کار پیشین مرتبط:** PR #93، Wrapper تشخیصی Refinement از A0 به A2

## ۱. هدف و مرز اثبات

این دفتر، Refinement Mapping پیشنهادی فعلی را پیش از هر اجرای بزرگ دیگر TLC به تعهدات اثبات صریح و قابل‌ردیابی تبدیل می‌کند.

جهت بررسی **A0 Concrete به A2 Abstract** است. پیکربندی اعلام‌شده مدل متناهی و ثابت است:

- `Workers = {W0, W1}`
- `LeaseDuration = 2`
- `Mutation = "none"`
- مقادیر تعریف‌شده در Source برای `MaxGeneration = 2` و `MaxTime = 2`
- `SYMMETRY WorkerPermutations`

تعهدات این دفتر فقط تحت همین پیکربندی معتبرند، مگر اینکه تغییر بعدی فرض‌ها را صریحاً گسترش دهد. به‌ویژه این کار، صحت تمام حالت‌های Mutation، تعداد دلخواه Workerها، Generation نامحدود یا اجرای Production را اثبات نمی‌کند.

## ۲. نگاشت State و معادلات کلیدی

متغیرهای عملیاتی مشترک به‌صورت Identity نگاشت می‌شوند. چهار متغیر Summary در A2 از A0 به شکل زیر به دست می‌آیند:

```tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \in claimEvents}
claimEventSequences  <- {e[15] : e \in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN A2NoClaimEvent
                        ELSE CHOOSE e \in claimEvents :
                               e[2] = claimGeneration
```

عبارت‌های Sequence نیز باید هم‌تراز باشند:

```tla
A0.NextEventSequence ==
    Cardinality(acceptedHistory) + Cardinality(claimEvents) + 1

A2.NextEventSequence ==
    Cardinality(acceptedHistory) + claimEventCount + 1
```

تحت Mapping، این دو عبارت برابرند. این برابری مهم است: Protected Transitionها به `acceptedHistory` رکورد اضافه می‌کنند، اما Claim Event جدیدی نمی‌سازند؛ Sequence رویداد Claim بعدی باید در هر دو مدل سازگار باقی بماند.

### تقویت شمارنده برای اثبات کران Sequence

کران فیلد Sequence در `TypeOK` مدل A0 به یک Lemma شمارشی استقرایی صریح نیاز دارد. تقویت پیشنهادی:

```tla
AcceptedEventCountBound ==
    Cardinality(acceptedHistory) + Cardinality(claimEvents)
        <= mutationCount
```

این یک Invariant تقویتی است و صرفاً از `TypeOK` نتیجه نمی‌شود. در Baseline اعلام‌شده، هر Action موفق Claim، `mutationCount` را افزایش می‌دهد و یک Claim Event اضافه می‌کند؛ `ApplyProtectedTransition` نیز شمارنده را افزایش داده و یک رکورد به Accepted History می‌افزاید؛ سایر Actionها هر دو طرف را حفظ می‌کنند یا فقط سمت راست را افزایش می‌دهند. هیچ Action ردشده‌ای در Baseline بدون رکورد پذیرفته‌شده `mutationCount` را افزایش نمی‌دهد. این رابطه باید از `Init` و تمام Actionهای `Next` اثبات شود.

ابتدا باید `MutationCountRange == mutationCount \in 0..10` را به‌عنوان یک جزء مستقل از A0 `TypeOK` (تعهد PO-COUNT-00) اثبات کنیم؛ در این مرحله نباید به قضیه کامل `TypeOK` استناد کنیم. با PO-COUNT-00 داریم:

```tla
NextEventSequence <= mutationCount + 1
                  <= 11
```

برای هر Actionی که واقعاً رکورد درج می‌کند، Guard آن `mutationCount < 10` است؛ بنابراین Sequence رکورد درج‌شده حداکثر ۱۰ خواهد بود و در دامنه فعلی `1..12` در A0 و A2 قرار می‌گیرد. اثبات باید جداگانه نشان دهد هر رکورد درج‌شده Sequence فعلی `NextEventSequence` را دریافت می‌کند و هیچ Actionی History را حذف نمی‌کند. رابطه ضعیف‌تر `Cardinality(acceptedHistory) <= mutationCount` به‌تنهایی برای توجیه عبارت ترکیبی Sequence در A0 کافی نیست.

دو برابری کمکی دیگر نیز برای Action Correspondence لازم‌اند:

- مقدار A0 برای `UsedClaimTokens` باید با `consumedClaimTokens` در A2 برابر باشد؛ در نتیجه `FreshTokenValues` در هر دو مدل برابر می‌شود. این برابری برای اثبات یکسان بودن انتخاب Tokenهای مجاز در Actionهای Claim لازم است.
- مقدار A0 و A2 برای `LifecycleEventSequences` باید تحت Mapping مربوط به Set توالی‌ها و `acceptedHistory` مشترک برابر باشد. این شرط برای Invariantهای یکتایی و کامل بودن Sequence لازم است.

Predicate مربوط به تعریف‌پذیری Mapping باید بر پایه Invariant پیشنهادی زیر پشتیبانی شود:

```tla
ClaimEventGenerationRange ==
    {e[2] : e \in claimEvents} \subseteq 1..claimGeneration

ClaimEventGenerationInjective ==
    \A e1, e2 \in claimEvents :
        e1[2] = e2[2] => e1 = e2

ClaimEventGenerationCoverage ==
    {e[2] : e \in claimEvents} = 1..claimGeneration

MapInv ==
    /\ ClaimEventGenerationRange
    /\ ClaimEventGenerationInjective
    /\ ClaimEventCountMatchesGeneration
```

مسیر ترجیحی اکنون **استقرای مستقیم روی `ClaimEventGenerationCoverage`** است؛ نه استنتاج آن از برابری Cardinality. دامنهٔ این قضیه باید صریحاً به مدل پایه با `Mutation = "none"` محدود شود. در Init، تصویر نسل‌های Event خالی و بازه `1..0` نیز خالی است. در هر یک از سه Action تولیدکننده Claim، `claimGeneration` از `g` به `g+1` افزایش می‌یابد و `ClaimEventRecord` جدیدی با مؤلفه دوم `g+1` به `claimEvents` افزوده می‌شود؛ با فرض Coverage قبلی، تصویر قبلی دقیقاً `1..g` است و بنابراین تصویر جدید دقیقاً `1..(g+1)` خواهد بود. در سایر Actionهای Baseline، هم `claimGeneration` و هم `claimEvents` بدون تغییر می‌مانند. این استدلال باید برای هر ۱۴ خانواده Action به‌صورت صریح باز شود. Mutant عمدی `heartbeat_generation` استثنای مهم است: `ApplyProtectedTransition` در آن پیکربندی نسل را بدون درج Event افزایش می‌دهد؛ بنابراین خارج از Context قضیه Baseline باقی می‌ماند و باید Negative Control آن همچنان Mapping را نقض کند. پس از Coverage، `ClaimEventGenerationRange` به‌عنوان نتیجهٔ مستقیم Coverage اثبات می‌شود. سپس Injectivity با استفاده از این واقعیت اثبات می‌شود که نسل رکورد تازه `g+1` در تصویر قبلی `1..g` وجود ندارد. همین تازگی، عدم عضویت رکورد جدید در `claimEvents` قبلی را می‌دهد و اثبات استقرایی `Cardinality(claimEvents) = claimGeneration` را ممکن می‌کند. Coverage وجود شاهد نسل جاری و Injectivity یکتایی آن را تضمین می‌کنند. برای نسل صفر، Coverage تصویر را خالی می‌کند و در نتیجه `claimEvents = {}`؛ این حالت باید جداگانه در اثبات هویت Sentinel بسته شود. هیچ‌یک از Coverage، Injectivity یا Count نباید به‌عنوان فرض وارد شود. `PO-FINITE-01` برای تعهدات متناهی‌بودن و Cardinality دیگر استفاده می‌شود، نه به‌عنوان پیش‌نیاز استقرای مستقیم Coverage. `PO-HELPER-01`، `PO-HELPER-02` و `PO-SEQ-01` همچنان تعهدات مستقل بازکردن تعریف و بازنویسی تحت Mapping هستند.

## ۳. بازبینی Source انجام‌شده برای این دفتر

مقایسه سطح Source تأیید می‌کند که عملگرهای `Next` در A0 و A2 شامل ۱۴ خانواده Action یکسان هستند. مقایسه خط‌به‌خط بدنه Actionها فقط تفاوت‌های موردانتظار در Summary رویداد را نشان داد. در Baseline با `Mutation = "none"`، `ApplyProtectedTransition`، `acceptedHistory` مشترک را تغییر می‌دهد، اما `claimGeneration` و `claimEvents` را حفظ می‌کند. در Mutant عمدی `heartbeat_generation` همین Action نسل را بدون درج Event افزایش می‌دهد؛ این تفاوت باید در Negative Control حفظ شود. این صرفاً بازبینی ساختاری است و اثبات منطقی Implicationهای زیر محسوب نمی‌شود.

۱۴ خانواده Action عبارت‌اند از:

| شناسه | Action در A0/A2 | اثر انتزاعی مورد انتظار | تعهد اصلی |
|---|---|---|---|
| PO-STEP-01 | `StartRequest` | تغییر وضعیت Request؛ Summary بدون تغییر | انتقال Request در A2 و حفظ هر چهار Summary |
| PO-STEP-02 | `AcquireSerializationPoint` | تغییر Lock/Request؛ Summary بدون تغییر | انتقال Lock در A2 و حفظ Summary |
| PO-STEP-03 | `ReleaseSerializationPoint` | تغییر Lock/Request؛ Summary بدون تغییر | انتقال Release در A2 و حفظ Summary |
| PO-STEP-04 | `InitialClaim` | افزودن یک Claim Event و به‌روزرسانی هر چهار Summary | Generation جدید، Token تازه، Sequence بعدی و Event آخر |
| PO-STEP-05 | `Reclaim` | افزودن یک Claim Event و به‌روزرسانی هر چهار Summary | همان تطبیق Summary در InitialClaim |
| PO-STEP-06 | `RejectClaim` | رد Request؛ Summary بدون تغییر | عدم ساخت Event و عدم تغییر Summary |
| PO-STEP-07 | `CompetingReclaim` | افزودن یک Claim Event و به‌روزرسانی هر چهار Summary | تطبیق Reclaim با وجود Request در حالت Waiting |
| PO-STEP-08 | `ApplyProtectedTransition` | افزودن Accepted History؛ Summary مربوط به Claim Event بدون تغییر | حفظ محاسبه Sequence برای Claim Event بعدی |
| PO-STEP-09 | `RejectProtectedTransition` | رد Protected Request؛ Summary بدون تغییر | حفظ نگاشت رفتار Rejection و Mutation Count |
| PO-STEP-10 | `AcquireSerializationBlocker` | تغییر External Blocker/Lock؛ Summary بدون تغییر | انتقال مختص Lock |
| PO-STEP-11 | `ReleaseSerializationBlocker` | تغییر External Blocker/Lock؛ Summary بدون تغییر | انتقال مختص Lock |
| PO-STEP-12 | `AdvancePersistenceTime` | تغییر ساعت Persistence؛ Summary بدون تغییر | حفظ Mapping در انتقال زمان |
| PO-STEP-13 | `SetWorkerClockSkew` | تغییر ساعت Worker؛ Summary بدون تغییر | حفظ Mapping در انتقال Clock |
| PO-STEP-14 | `AdvanceLifecycleVersion` | تغییر Lifecycle Version؛ Summary بدون تغییر | حفظ Mapping در انتقال Lifecycle |

شکل قضیه هدف برای هر خانواده Action چنین است:

```tla
A0Action_i
  => A2Abstract!Action_i
```

که در آن `A2Abstract` همان Instance فعلی A2 تحت Mapping است. اثبات باید Tuple متغیرهای A0 و A2 را صریحاً لحاظ کند؛ یکسان بودن نام Operatorها شاهد اثبات نیست.

برای سه Action تولیدکننده Claim Event، هر چهار به‌روزرسانی Summary باید اثبات شوند:

- `claimEventCount' = claimEventCount + 1`
- `consumedClaimTokens' = consumedClaimTokens \cup {token}`
- `claimEventSequences' = claimEventSequences \cup {NextEventSequence}`
- `lastClaimEvent' = ClaimEventRecord(...)`

برای ۱۱ Action دیگر باید ثابت شود Summary نگاشت‌شده بدون تغییر باقی می‌ماند. `ApplyProtectedTransition` یک Action غیر Claim ویژه است: `acceptedHistory` را تغییر می‌دهد، ولی وضعیت Claim Event را تغییر نمی‌دهد. اثر آن بر Sequence بعدی از طریق Cardinality مشترک `acceptedHistory` ثبت می‌شود.

## ۴. تعهدات اثبات موردنیاز

| شناسه | تعهد | گزاره / شاهد پیشنهادی | وضعیت |
|---|---|---|---|
| PO-INIT-01 | نگاشت حالت اولیه | `A0.Init => A2Abstract!Init` تحت Mapping؛ مجموعه خالی Event در A0 به Count صفر، Setهای خالی و `NoClaimEvent` در A2 نگاشت شود | اثبات نشده |
| PO-MAP-01 | بازه Generation | از Coverage نتیجه می‌شود: `{e[2] : e \in claimEvents} \subseteq 1..claimGeneration` | قضیهٔ مشتق‌شده؛ هنوز اثبات نشده |
| PO-MAP-02 | تزریقی بودن Generation | با استفاده از Coverage و تازگی Generation در هر درج Event اثبات شود | تعهد استقرایی؛ هنوز اثبات نشده |
| PO-MAP-03 | برابری تعداد Event و Generation | با استفاده از Coverage و اثبات عدم عضویت رکورد تازه در مجموعه قبلی، به‌صورت Inductive اثبات شود | Invariant موجود در TLC؛ اثبات استنتاجی هنوز نداریم |
| PO-MAP-04 | Coverage Generation | `{e[2] : e \in claimEvents} = 1..claimGeneration` مستقیماً از Init و تمام Actionهای Baseline با فرض `Mutation = "none"` استقرا شود | تقویت استقرایی ترجیحی؛ هنوز اثبات نشده |
| PO-MAP-05 | تعریف‌پذیری Mapping | با Coverage و Injectivity، وجود Witness مربوط به Generation جاری و یکتایی آن را اثبات و سازگاری History خالی با Generation جاری را نتیجه بگیریم؛ سپس `A0ToA2MappingWellDefined` را اثبات کنیم | در TLC Config بررسی می‌شود؛ اثبات استنتاجی هنوز نداریم |
| PO-MAP-06 | هویت No Event | `A2NoClaimEvent = A2Abstract!NoClaimEvent` | در TLC Config قرار دارد؛ اثبات استنتاجی هنوز نداریم |
| PO-HELPER-01 | برابری Fresh Token | برابری A0 `UsedClaimTokens` با A2 `consumedClaimTokens` و در نتیجه برابری `FreshTokenValues` تحت Mapping اثبات شود | اثبات نشده |
| PO-HELPER-02 | برابری Lifecycle Sequence | برابری `LifecycleEventSequences` در A0 و A2 تحت Mapping مربوط به Set توالی‌ها و `acceptedHistory` مشترک اثبات شود | اثبات نشده |
| PO-COUNT-00 | کران شمارنده Mutation | اثبات استقرایی `mutationCount \in 0..10` از A0 `Init` و تمام Actionهای `Next` با `Mutation = "none"` | جزء Type مربوط به A0 `TypeOK`؛ اثبات مستقل هنوز نداریم |
| PO-COUNT-01 | کران شمارنده رویدادهای پذیرفته‌شده | اثبات استقرایی `Cardinality(acceptedHistory) + Cardinality(claimEvents) <= mutationCount` از `Init` و تمام Actionهای `Next` در A0 | تقویت پیشنهادی؛ اثبات نشده |
| PO-TYPE-01 | Invariant نوع‌درستی A0 | اثبات استقرایی `TypeOK` در A0؛ کران Tupleهای Sequence با PO-COUNT-01 و Guardهای درج اثبات شود | در TLC بررسی می‌شود؛ اثبات استقرایی هنوز نداریم |
| PO-SEQ-01 | برابری عبارت Sequence | با فرض `claimEventCount = Cardinality(claimEvents)` برابری `NextEventSequence` در A0 و A2 اثبات شود | اثبات نشده |
| PO-NEXT-01 | پوشش Disjunction مربوط به Next | هر ۱۴ شاخه A0 به Action متناظر A2 متصل باشد و هیچ شاخه‌ای حذف نشود | تطبیق سطح Source بررسی شده؛ اثبات در انتظار است |
| PO-STEP-01…14 | شبیه‌سازی Action | ۱۴ Implication مربوط به Actionها، جداگانه و مطابق بخش ۳ اثبات شوند | اثبات نشده |
| PO-INV-01 | Invariantهای A2 | Type، Summary Coherence، Well-formedness رویداد، منشأ Initial Claim، یکتایی Token، Generation/Count، یکتایی/کامل بودن Sequence و Latest Token در Mapping اثبات شوند | در TLC Config بررسی می‌شوند؛ اثبات Inductive هنوز نداریم |
| PO-STUTTER-01 | حفظ Stuttering | Stuttering در A0 تحت State Mapping به Stuttering در A2 تبدیل شود | اثبات نشده |
| PO-SYM-01 | صحت Symmetry | جایگشت Workerها باید Actionها، Invariantها و Mapping هر دو مدل را حفظ کند | در TLC Config فرض شده؛ اثبات/بازبینی مستقل در انتظار است |
| PO-ASSUME-01 | مرز فرض‌ها | ثابت‌ها و `Mutation="none"` ثبت و اعمال شوند؛ هر ادعای گسترده‌تر نیازمند Config اثبات جدید است | پیکربندی ثبت شده؛ حالت‌های گسترده‌تر خارج از محدوده‌اند |
| PO-ASSUME-02 | کنترل منفی Mutation | نشان دهیم چرا Mapping برای `Mutation="heartbeat_generation"` ادعا نمی‌شود و این مرز به‌عنوان Negative Control عمدی حفظ شود | Config و بررسی Runner اختصاصی Mapping اضافه شده‌اند؛ شواهد CI در انتظار اجراست |

### چرا PO-MAP-01 و PO-MAP-02 صریح هستند؟

Wrapper فعلی از عبارت `CHOOSE e \in claimEvents : e[2] = claimGeneration` استفاده می‌کند. تعریف‌پذیری و یکتایی این انتخاب باید در تمام Stateهای قابل‌دسترسی توجیه شود. مسیر اثبات عمداً به حقایق استقرایی محلی و یک قضیه مشتق‌شده درباره مجموعه‌های متناهی تقسیم شده است:

۱. بازه Generation: Generation هر Event ثبت‌شده مثبت و حداکثر برابر `claimGeneration` جاری باشد.
۲. تزریقی بودن Generation: دو Claim Event متمایز Generation یکسان نداشته باشند.
۳. برابری شمارش موجود: `Cardinality(claimEvents) = claimGeneration`.
۴. دامنه متناهی Eventها: PO-FINITE-01 متناهی بودن `claimEvents` را از دامنه متناهی Record اثبات کند؛ مستقل از اثبات کامل `TypeOK`.

Coverage را مستقیماً با استقرا اثبات می‌کنیم. در هر سه Action تولیدکننده Claim، رکورد تازه مؤلفه نسل `g+1` دارد و تصویر قبلی طبق فرض استقرا `1..g` است؛ در نتیجه تصویر جدید `1..(g+1)` می‌شود. در سایر Actionهای Baseline، نسل و مجموعه Eventها ثابت‌اند. این قضیه فقط تحت فرض صریح `Mutation = "none"` معتبر است؛ چون Mutant عمدی `heartbeat_generation` در `ApplyProtectedTransition` نسل را بدون درج Event افزایش می‌دهد و باید بیرون از قضیه مثبت باقی بماند. سپس Range از Coverage نتیجه می‌شود؛ Injectivity از تفاوت نسل تازه با تمام نسل‌های قبلی؛ و Count equality از اثبات تازگی و افزایش یک‌واحدی Cardinality در هر درج. این‌ها قضایای جداگانه‌اند و نباید به‌عنوان فرض استفاده شوند.

Mutant عمدی `heartbeat_generation` مقدار `claimGeneration` را بدون افزودن رکورد به `claimEvents` افزایش می‌دهد؛ در نتیجه برابری شمارش را نقض می‌کند و باید خارج از Context قضیه Baseline یعنی `Mutation = "none"` باقی بماند. دو خاصیت Range و Injectivity باید برای تمام ۱۴ Action Baseline و به‌صورت Action-by-action اثبات شوند، نه اینکه از اجرای متناهی TLC استنتاج شوند.
## ۵. تفکیک اثبات و تخصیص ابزار

### مرحله A — Lemmaهای سطح State
۱. PO-FINITE-01 را از دامنه‌های متناهی Record و مستقل از TypeOK کامل A0 اثبات کنیم.
۲. PO-MAP-04 یعنی `ClaimEventGenerationCoverage` را مستقیماً از Init و تمام ۱۴ Action Baseline استقرا کنیم. Context قضیه باید صریحاً `Mutation = "none"` باشد. در سه Action Claim، از مؤلفه دوم `ClaimEventRecord` یعنی `claimGeneration + 1` استفاده کنیم؛ در سایر Actionها حفظ `claimGeneration` و `claimEvents` را بررسی کنیم.
۳. PO-MAP-01 یعنی Range را به‌عنوان نتیجه Coverage اثبات کنیم.
۴. PO-MAP-02 یعنی Injectivity را با استفاده از Coverage و تازگی نسل `g+1` در هر درج Event اثبات کنیم.
۵. PO-MAP-03 یعنی `Cardinality(claimEvents) = claimGeneration` را با استفاده از Coverage و اثبات صریح عدم عضویت رکورد جدید در مجموعه قبلی، به‌صورت Inductive اثبات کنیم.
۶. `MapInv == ClaimEventGenerationRange /\ ClaimEventGenerationInjective /\ ClaimEventCountMatchesGeneration` را برقرار کنیم؛ هیچ‌یک از اجزا یا `A0ToA2MappingWellDefined` را از پیش فرض نگیریم.
۷. PO-COUNT-00 یعنی `MutationCountRange` را به‌عنوان جزء مستقل Inductive اثبات کنیم و به TypeOK کامل A0 ارجاع ندهیم.
۸. PO-COUNT-01 یعنی `AcceptedEventCountBound` را از A0 `Init` و همه Actionها اثبات کنیم؛ سه Action تولیدکننده Claim، `ApplyProtectedTransition` و `RejectProtectedTransition` را در Baseline صریحاً لحاظ کنیم.
۹. کران Type مربوط به Generation و PO-TYPE-01 یعنی TypeOK کامل A0 را از `Init` و همه Actionها اثبات کنیم؛ برای کران Sequence در Tupleهای Event از PO-COUNT-00 و PO-COUNT-01 استفاده کنیم؛ سپس TypeOK در A2 را تحت Mapping نتیجه بگیریم.
۱۰. PO-MAP-05 یعنی تعریف‌پذیری Mapping را از Coverage و Injectivity اثبات کنیم؛ وجود و یکتایی Witness نسل جاری و حالت Generation صفر/History خالی را صریحاً ببندیم.
۱۱. PO-MAP-06 یعنی هویت No Event و PO-HELPER-01 و PO-HELPER-02 را با بازکردن Mapping و Definitionهای Source اثبات کنیم.
۱۲. PO-SEQ-01 را با بازکردن `NextEventSequence` و استفاده از برابری Count رویدادهای نگاشت‌شده اثبات کنیم.
۱۳. PO-INIT-01 را اثبات کنیم.
### مرحله B — شبیه‌سازی Action

PO-STEP-01 تا PO-STEP-14 را اثبات کنیم. ابتدا سه Action تولیدکننده Claim Event را انجام دهیم؛ زیرا هر چهار متغیر Summary را درگیر می‌کنند. سپس ۱۱ Action حفظ‌کننده Summary را اثبات کنیم. `ApplyProtectedTransition` باید جداگانه بررسی شود، چون `acceptedHistory` را تغییر می‌دهد و در نتیجه Sequence رویداد بعدی را تحت تأثیر قرار می‌دهد.

### مرحله C — Invariantها و Refinement رفتار

PO-INV-01 و PO-STUTTER-01 را اثبات و سپس استدلال Refinement در سطح Behavior را تکمیل کنیم. درخت قضیه موردنظر:

۱. `A0.Init => A2Abstract!Init` تحت Mapping.
۲. `MapInv /\ A0.Next => A2Abstract!Next` تحت Mapping.
۳. `MapInv` یک Invariant استقرایی باشد و با Stuttering حفظ شود.
۴. برای Implication زمانی نهایی `A0.Spec => A2Abstract!Spec`، در صورتی که قضیه دقیقاً به Fragment زمانی گزاره‌ای پشتیبانی‌شده تقلیل یابد، از Backend به نام `PTL` استفاده شود.

هر نتیجه باید صریحاً به‌عنوان Invariant، Action Implication یا قضیه Temporal طبقه‌بندی شود. برای `A2LastClaimEvent`، تعهدات `CHOOSE` باید صریحاً بسته شوند: وجود Event مربوط به Generation جاری، یکتایی آن و اثبات ویژگی موردنیاز برای هر Event واجد شرط انتخاب. مقدار `Mutation = "none"` باید در Context رسمی قضیه (یا از قضیه فرض صریح) درج شود؛ مقداردهی در فایل TLC `.cfg` به‌تنهایی فرض استنتاجی TLAPS نیست. اگر Backend مربوط به PTL نتواند گام نهایی را بررسی کند، محدودیت باید صریحاً گزارش شود و Implication زمانی نهایی به‌عنوان استدلال ریاضی جداگانه و بازبینی‌شده باقی بماند؛ کل Proof نباید Mechanically Checked معرفی شود.

### سیاست ابزارها

- **TLAPS:** گزینه اصلی برای بررسی مکانیکی Lemmaهای Safety در سطح State و Action است. پیش از نوشتن Proof کامل، یک Compatibility Spike با نسخه Release پین‌شده اجرا می‌کنیم. آخرین نسخه پایدار شماره‌دار 1.5.0 است؛ پروژه Build پیش‌انتشار Rolling با نام 1.6.0-pre نیز منتشر می‌کند. Tag این نسخه متغیر است؛ بنابراین باید Commit حل‌شده و Digest فایل اجرایی پلتفرم Pin شوند. در بازبینی ۲۰۲۶-۱۲-۰۵، Tag به Commit برابر با 290e5f01c849f285b2ef9d6e119545dec750b76f اشاره می‌کرد و Digest فایل x86_64 Linux برابر با sha256:9483aa49a31973412c742c7a5db6797c6aede77fef1ddf30bdb8e7f6aba1b16a بود. این Build قابلیت --strict را دارد (ادغام‌شده در TLAPS PR #278): کد ۱۰ برای تعهد ناموفق، ۱۱ برای اثبات ناقص و ۱۲ برای Target صریح خالی. CI باید --strict را اجرا کند، تعداد مورد انتظار تعهدات را کنترل کند و Markerهای خطای ساختاریافته را بررسی کند؛ تا پیش از اجرای Fixtureهای سازگاری، کد خروجی به‌تنهایی کافی نیست. TLAPS استدلال Temporal عمومی انجام نمی‌دهد، اما Backend با نام `PTL` می‌تواند گام‌های مناسب Propositional-Temporal را پس از اثبات تعهدات State/Action بررسی کند. تجزیه هدف چنین است: Invariant بودن Mapping، نگاشت Initialization، شبیه‌سازی Next تحت آن Invariant، حفظ Stuttering و در نهایت Implication رفتاری با `PTL` در محدوده پشتیبانی‌شده.
- **TLC:** برای کشف Counterexample متناهی و Regression در Configهای هدفمند حفظ می‌شود. اجرای کامل متناهی فقط شاهد محدود است.
- **Apalache:** مستندات رسمی درباره پشتیبانی از Bounded `CHOOSE` با یکدیگر ناسازگارند. جدول Supported Features، عبارت `CHOOSE x \in S : p` را پشتیبانی‌نشده اعلام می‌کند و استفاده از `Some`، `ApaFoldSet` یا `ApaFoldSeqLeft` را پیشنهاد می‌دهد؛ اما صفحه جداگانه Logic معنای Bounded Choice را شرح می‌دهد و می‌گوید Apalache یک عضو واجد شرط را انتخاب می‌کند. صرفاً از توضیح معنایی نمی‌توان پشتیبانی اجرایی ابزار را نتیجه گرفت. تا زمانی که Fixture مستقل با نسخه Pin‌شده Apalache 0.63.0 خلاف آن را نشان نداده، عبارت `A2LastClaimEvent` را برای Apalache پشتیبانی‌نشده فرض می‌کنیم. هر Adaptation باید معنای Singleton Witness را حفظ کند و هم‌ارزی آن اثبات شود. محدودیت مستندشده در Propagation مربوط به `ASSUME`، پشتیبانی جزئی `INSTANCE ... WITH` و هزینه O(n²) مربوط به Encoding `Cardinality` نیز باید جداگانه آزمایش شوند.

## ۶. اصلاح یکپارچگی شواهد

Runner مربوط به Refinement قبلاً خروجی کوتیشن‌دار `java -version` را مستقیماً داخل JSON قرار می‌داد و ممکن بود `manifest.json` معتبر نباشد. اکنون Runner فایل‌های `manifest.json`، `negative-control-result.json` و `final-result.json` را با JSON Serializer استاندارد Python تولید می‌کند و هرکدام را با `python3 -m json.tool` اعتبارسنجی می‌کند. این تغییر مسیر Serialization را اصلاح می‌کند، اما Manifest اجرای Timeout قبلی را به‌صورت عطف‌به‌ماسبق معتبر نمی‌کند.

## ۷. دروازه‌های پذیرش این کار

این دفتر فقط زمانی به‌عنوان Artifact طراحی مهندسی پذیرفته می‌شود که:

- هر ۱۴ خانواده Action به Operatorهای Source متصل باشند؛
- برای هر متغیر Mapping و هر Clause تغییر/عدم تغییر، تعهد مشخص تعیین شده باشد؛
- Invariantهای تقویتی پیشنهادی از نظر Inductiveness بررسی شوند، نه اینکه صرفاً به TLC Config افزوده شوند؛
- نسخه دقیق ابزارها و Syntax پشتیبانی‌شده پیش از ورود به CI تأیید شود؛
- نسخه فارسی و انگلیسی از نظر معنا همگام بمانند.

این دفتر Refinement را اثبات نمی‌کند، M3 را نمی‌بندد و مجوز A3، Merge یا Deployment صادر نمی‌کند. PR تا زمان وجود Artifactهای واقعی اثبات و بازبینی مستقل باید Draft باقی بماند.

## ۸. مبنای پژوهشی

- [Abadi و Lamport، The Existence of Refinement Mappings (LICS 1988)](https://www.microsoft.com/en-us/research/publication/the-existence-of-refinement-mappings/): Refinement Mapping، State و Stepهای پیاده‌سازی را به Spec انتزاعی متصل می‌کند؛ تحت فرض‌های مقاله ممکن است به متغیرهای کمکی نیاز باشد.
- [مستندات رسمی TLAPS](https://proofs.tlapl.us/): بررسی مکانیکی اثبات‌های سلسله‌مراتبی TLA+؛ استدلال Temporal عمومی انجام نمی‌دهد.
- [آموزش TLAPS — Hierarchical Proofs](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html): تفکیک تعهدات Initialization و Next-step استقرایی از گام Temporal نهایی با Backend مربوط به `PTL`.
- [یادداشت انتشار TLAPS 1.4.5](https://github.com/tlaplus/tlapm/releases/tag/v1.4.5): نسخه 1.4.5 یک Soundness Bug را اصلاح می‌کند؛ نسخه 1.4.4 نباید استفاده شود.
- [راهنمای شروع Apalache](https://apalache-mc.org/docs/apalache/index.html): تفاوت Model Checking نمادین با TLC و محدودیت اجرای Bounded.
- [فهرست قابلیت‌های Apalache](https://apalache-mc.org/docs/apalache/features.html): سازگاری Syntax فعلی، از جمله عدم پشتیبانی از `CHOOSE` و محدودیت‌های `ASSUME` و Module Instanceها.
- [Lamport و Merz، Auxiliary Variables in TLA+](https://lamport.org/pubs/auxiliary.pdf): متغیرهای History، Prophecy و Stuttering و توسعه‌های حفظ‌کننده رفتار.


## ۹. شواهد آخرین اجرا (۲۰۲۶-۱۲-۰۳)

Workflow مربوط به Refinement روی HEAD زیر از PR اجرا شد:

`1d3f439a48aabc6c4a8e814f99b1139070f10ded`

- اجرای Workflow: [47198402811](https://github.com/tecpey/lottorito-platform/actions/runs/47198402811)، تلاش اول؛ Job برابر `144582917504`.
- زنجیره ابزار: TLC 2.19 از JAR پین‌شده TLA+ Tools 1.7.4؛ مقدار SHA-256 فایل JAR برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- کنترل منفی: **EXPECTED_MAPPING_VIOLATION**. Runner نقض مورد انتظار `A0ToA2MappingWellDefined` را از مسیر `ApplyProtectedTransition` مشاهده کرد. SHA-256 لاگ کنترل منفی: `b651ac4bad2e18dd4841365b16eb633f56135ec72a29a4044be436e06827a400`.
- اجرای پایه: **TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS**؛ TLC پس از پایان بودجه زمانی تنظیم‌شده ۱۸۰۰ ثانیه، با کد خروجی `124` متوقف شد. SHA-256 لاگ TLC: `fa129bb34c795340a25d1bd240d82859e09c4f94ee58d5ef8d34aa1aa5e98024`.
- در آخرین گزارش پیشرفت، TLC تعداد ۱۵۴٬۳۱۹٬۹۷۱ حالت تولید کرده بود؛ ۲۳٬۶۰۹٬۳۰۳ حالت متمایز یافته بود و ۹٬۱۶۵٬۵۰۸ حالت در عمق ۲۰ در صف باقی مانده بود. اجرا با چهار Worker و Heap یک GiB انجام شد.
- Artifact حفظ‌شده: [شناسه 15773503280](https://github.com/tecpey/lottorito-platform/actions/runs/47198402811/artifacts/15773503280)، مقدار SHA-256 برابر `017152d86b58e898429793546d3539fd2ced5bd5666bb249434862e445e9bc21` (حجم ۴۷۴٬۳۵۵٬۷۵۵ بایت).
- اجرای Documentation Governance با شناسه [47198402836](https://github.com/tecpey/lottorito-platform/actions/runs/47198402836) روی همان HEAD موفق شد.

تفسیر: کنترل منفی برای Mutation و پیکربندی متناهی اعلام‌شده اعتبارسنجی شده است. Refinement پایه **تکمیل نشده است**؛ Timeout نه Counterexample است و نه PASS. رشد فضای حالت اکنون مسئله فوری مقیاس‌پذیری TLC است. صرفاً افزایش Timeout نباید راهبرد اثبات تلقی شود. گام تشخیصی بعدی باید بررسی‌های زیر را از هم جدا کند: (الف) ناورداهای ایمنی A0، (ب) ناورداهای Summary در A2 نگاشت‌شده، و (ج) ویژگی زمانی `Refinement`. برای هرکدام باید تکمیل اجرا و مصرف منابع جداگانه ثبت شود. هم‌زمان مسیر اثبات استنتاجی ادامه یابد: ابتدا ناورداهای تقویتی استقرایی و `TypeOK` در A0، سپس تعریف‌پذیری Mapping و شبیه‌سازی تک‌تک Actionها. Context قضایا باید صریحاً به `Mutation = "none"` محدود باشد.

این شواهد، عبارت‌های قبلی این دفتر را که کنترل منفی را در انتظار اجرا یا اجرای پایه را همچنان در حال انجام توصیف می‌کردند، به‌روزرسانی می‌کند. این شواهد Refinement، صحت نامحدود، بسته‌شدن M3 یا مجوز A3 را اثبات نمی‌کند.


## ۱۰. اجرای پیگیری و یافته‌های بازبینی (۲۰۲۶-۱۲-۰۵)

اجرای Refinement با شناسه 47287111858 و Job برابر 144886349572 روی HEAD برابر با 2d4a6df9cf895f20d1c6a979fd8e4a2e0b7a1a70 نیز با Timeout خاتمه یافت. اجرای Documentation Governance با شناسه 47287111852 موفق شد.

- کنترل منفی: EXPECTED_MAPPING_VIOLATION؛ SHA-256 لاگ: 6b359ef7ea6362b95839e7f74e1f0ca8fcaa737a46aa49294a95154cd4e63fca.
- Baseline: TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS؛ کد خروجی TLC برابر 124؛ SHA-256 لاگ: 1933676022ff07fedaf32568bfc03ce4b6def80e530b4eaeff20d2bdbefcb60c.
- هنگام Timeout تعداد 140,697,076 حالت تولید شده، 21,683,260 حالت متمایز بوده و 8,512,740 حالت در عمق 19 در صف باقی مانده بود. این نتیجه Refinement PASS نیست.
- Artifact با شناسه 15820200679 حجمی برابر با 450,322,942 بایت داشت (Digest برابر با 43b4ad19566390a8c2150438af155081883b7fc8d1d2e3b491c4c3b4d2589d16) و شامل 1,142 فایل بود.

### ترتیب اصلاح‌شده وابستگی تعهدات اثبات

دفتر اثبات باید این تعهدات مستقل را صریحاً اضافه کند:

- PO-FINITE-01: اثبات IsFiniteSet(claimEvents) و IsFiniteSet(acceptedHistory) از Initialization خالی و بسته‌بودن مجموعه متناهی نسبت به افزودن یک عضو. این اثبات نباید به Cardinality، کل TypeOK یا کران شمارنده رویدادهای پذیرفته‌شده وابسته باشد.
- PO-SEQ-02: اثبات LifecycleEventSequenceUnique و LifecycleEventSequenceComplete به‌صورت یک Invariant ترکیبی و استقرایی. نباید یکی را در اثبات ترتیبی، فرض لازم برای اثبات دیگری قرار داد.
- PO-FRESH-01: برای هر Action افزاینده History، از کامل‌بودن توالی قبلی نتیجه بگیریم Sequence جدید N+1 در مجموعه 1..N وجود ندارد؛ سپس ثابت کنیم رکورد جدید قبلاً عضو مجموعه History نبوده است. این مرحله ضروری است، زیرا S' = S ∪ {record} به‌تنهایی افزایش Cardinality به‌اندازه یک را تضمین نمی‌کند.
- PO-SEQ-01 برای برابری حسابی NextEventSequence در A0 و A2 حفظ شود؛ این شناسه نباید با Invariant ترکیبی History جایگزین شود.

ترتیب پیشنهادی وابستگی‌ها: PO-FINITE-01؛ PO-COUNT-00؛ PO-SEQ-02 همراه با استدلال صریح تازگی PO-FRESH-01؛ PO-COUNT-01؛ PO-TYPE-01؛ تعریف‌پذیری Mapping؛ برابری‌های کمکی؛ Initialization؛ شبیه‌سازی ۱۴ Action؛ Stuttering و Refinement رفتاری. درخت دقیق اثبات می‌تواند اصلاح شود، اما باید بدون دور وابستگی بماند و نباید Invariant مورد اثبات را از پیش فرض کند.

### یافته مربوط به Symmetry

Property مربوط به Refinement ساختار A2Abstract!Spec را دارد و Spec برابر Init / [][Next]_vars است. TLC این ساختار را به بررسی ImpliedInit و ImpliedAction تبدیل می‌کند، نه یک Property مستقل از نوع Liveness. استفاده از Symmetry در این بررسی‌ها فقط در صورتی معتبر است که Specification Concrete و تمام Propertyهای نگاشت‌شده پس از Substitution متقارن باشند. عملگر CHOOSE در Mapping، در Stateهای قابل‌دسترسی Baseline و به شرط اثبات یکتایی Event مربوط به Generation جاری، تحت جایگشت Workerها هم‌وردا خواهد بود. Mutant مربوط به heartbeat-generation عمداً این شرط را نقض می‌کند؛ بنابراین Config کنترل منفی باید بدون WorkerPermutations اجرا شود. مبنا: Lamport، کتاب Specifying Systems، بخش 14.3.4.

### تغییرات ثبت شواهد CI

Runner اکنون SHA مربوط به Checkout، Head و Base مربوط به PR، GitHub Event/Ref و Git Blob Hash مربوط به A0، A2، Wrapper، دو Config، Runner و Workflow را ثبت می‌کند. پوشه‌های Metadata مربوط به TLC از مسیر Artifact خارج شده‌اند تا Artifact معمولی فقط Log، Config و نتایج را نگهداری کند، نه صدها مگابایت State داخلی. فیلتر مسیر Workflow نیز دو ماژول Source مربوط به A0 و A2 را پوشش می‌دهد. Symmetry از Config کنترل منفی heartbeat-generation حذف شده است.

این تغییرات کد پس از اجرای ۱۸ روی Branch مربوط به PR Commit شده‌اند؛ رفتار آن‌ها هنوز در CI بعدی اعتبارسنجی نشده است. هیچ اثبات Refinement، نتیجه نامحدود، بسته‌شدن M3، مجوز A3، Merge یا Deployment حاصل نشده است.


## ۱۱. تشخیص اجرای ۲۰ و طراحی گام بعدی اعتبارسنجی (۲۰۲۶-۱۲-۰۵)

اجرای ۲۰ با شناسه `47560551501` با Timeout طبقه‌بندی‌شده خاتمه یافت و PASS نیست. Hash لاگ Baseline برابر `c6b83e5770482abad8f9e35a2b6b886a84a76ee6abc43b9cc3cd509d7fede343` است؛ فایل `final-result.json` کد خروجی TLC برابر ۱۲۴ و وضعیت `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` را ثبت می‌کند. آخرین خط Progress در ثانیه ۱۸۰۰، تعداد 143,625,352 حالت تولیدشده، 22,090,417 حالت متمایز و 8,650,075 حالت در صف در عمق ۲۰ را نشان می‌دهد. کنترل منفی تأیید شد (کد خروجی ۱۲؛ Hash لاگ `673e61f81d7345fd597a3c9170035087e882a80f5383a37c5051bf1f2a22117e`)؛ State Trace واقعی و چاپ‌شده توسط TLC شامل `ApplyProtectedTransition` است. حجم Artifact با شناسه `15950437332` برابر 16,094 بایت است.

### یافته‌ها و اصلاحات

- صف Baseline در زمان Timeout همچنان به‌طور قابل‌توجهی در حال رشد بود؛ افزایش ساده Timeout، بهینه‌سازی مبتنی بر شواهد نیست. ابتدا باید Coverage مربوط به Actionها و Operatorها و عوامل اصلی رشد فضای State جمع‌آوری شود.
- شرط قبلی Runner برای کنترل منفی، نام `ApplyProtectedTransition` را در کل Log جست‌وجو می‌کرد. با اینکه Trace واقعی Run 20 این Action را دارد، Predicate پذیرش از خود شواهد ضعیف‌تر بود. Runner اکنون فقط متن پس از Marker مربوط به Counterexample را Parse می‌کند و وجود Heading به‌شکل `State N: <ApplyProtectedTransition ...>` را بررسی می‌کند.
- Runner اکنون Coverage را هر پنج دقیقه درخواست می‌کند و از `-XX:+UseParallelGC` استفاده می‌کند؛ این کار با توصیه Throughput که JVM/TLC در Log چاپ کرده منطبق است. این موارد تنظیمات تشخیصی/کارایی هستند و فرض صحت مدل نیستند.
- هنگام اندازه‌گیری این تغییرات، نسخه TLC ثابت نگه داشته می‌شود. Run 20 نسخه `TLC2 Version 2.19 ... rev 5a47802` را گزارش می‌کند؛ تغییر هم‌زمان Checker، مقایسه عملکرد را مخدوش می‌کند. نسخه پیش‌انتشار مستقل TLA+ Tools 1.8.0 بعداً و در Matrix جداگانه، پس از Profile اولیه Benchmark می‌شود.
- نام ابزارها باید دقیق تفکیک شود: TLC Model Checker درون `tla2tools.jar` قرار دارد؛ TLAPS یک سیستم اثبات جداگانه است. Pin نسخه TLAPS 1.6.0-pre و سیاست `--strict` فقط به Job اثبات TLAPS در آینده مربوط است، نه Runner مربوط به TLC. هنوز هیچ Proof با TLAPS اجرا نشده است.
- مستندات Apalache درباره Bounded `CHOOSE` تعارض دارند: جدول Supported Features آن را پشتیبانی‌نشده می‌داند، درحالی‌که صفحه Logic معنای آن را توضیح می‌دهد. تا زمان رفع تعارض با Fixture اجرایی روی نسخه Pin‌شده، این Operator را برای Wrapper فعلی پشتیبانی‌نشده تلقی می‌کنیم. همچنین باید `ASSUME`، `INSTANCE ... WITH` و هزینه O(n²) مربوط به Encoding `Cardinality` آزمایش شوند.

### دروازه‌های بعدی

۱. خروجی Coverage جدید را بررسی و Actionها و Expressionهای پرتکرار یا پرهزینه را شناسایی کنیم.
۲. Compatibility Spike جداگانه و Pin‌شده با Apalache 0.63.0 روی Fixtureهای مستقل Bounded-CHOOSE، INSTANCE، ASSUME و Cardinality اجرا کنیم؛ Baseline TLC فعلاً تغییر نکند.
۳. تجزیه Proof-oriented را حول PO-FINITE-01، PO-SEQ-02، PO-FRESH-01، کران شمارنده‌ها، پوشش/یکتایی Generation و ۱۴ شبیه‌سازی Action بسازیم. TLC همچنان ابزار کشف Counterexample متناهی است؛ PASS متناهی به‌تنهایی قضیه نامحدود نیست.
۴. هر نوع کاهش فضای State (مانند VIEW، State/Action Constraint، حذف Action یا کاهش Worker) باید استدلال صریح حفظ Property مورد بررسی را همراه داشته باشد. صرفاً برای سبزکردن CI، Constraint اضافه نکنیم.

Instrumentation مربوط به Runner و اصلاح مستندات برای اعتبارسنجی ثبت شده‌اند؛ هنوز اجرای Workflow بعدی آن‌ها را تأیید نکرده است. M3 باز می‌ماند؛ اثبات نامحدود، مجوز A3، Merge یا Deployment حاصل نشده است.


## ۱۲. شواهد Run 22 و ممیزی تطبیق Checkerها (۲۰۲۶-۱۲-۱۱)

### Run 22 — Baseline با TLC 2.19

Workflow با شناسه [48775287436](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436)، Job برابر `149949645836`، روی Head مربوط به PR با شناسه `9e467780258d019478fe03f30dd07e8a4707a1b3` اجرا شد (Checkout مربوط به Merge در GitHub برابر `a3fd4be91074829826ed0c9dd2748307cd6a1ee3`). هویت ابزار: TLC 2.19، Revision برابر `5a47802`، فایل JAR از TLA+ Tools 1.7.4 با SHA-256 برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

- کنترل منفی: **EXPECTED_MAPPING_VIOLATION**، کد خروجی TLC برابر ۱۲؛ نتیجه، `A0ToA2MappingWellDefined` و `ApplyProtectedTransition` را ثبت کرده است. SHA-256 لاگ: `f9d6b999605c991babe0093610a3c57b7104ebd9c93c89b5372c49efd46c14b9`.
- Baseline: **TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS**، کد خروجی TLC برابر ۱۲۴ پس از ۱۸۰۰ ثانیه. SHA-256 لاگ: `da2915bd83640752f127c56f573ed44276756b20ffdde9bfb18c21788d8b14b5`.
- آخرین Progress: تعداد 77,672,403 حالت تولیدشده، 12,163,032 حالت متمایز و 4,929,852 حالت در صف در عمق ۱۹. صف همچنان در حال رشد بود؛ گراف حالت کامل نشد و Refinement PASS به دست نیامد.
- Artifact با شناسه [16520610474](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436/artifacts/16520610474)، حجم ZIP برابر 58,985 بایت و SHA-256 برابر `337018181ce4b1904e9f749484aa3c2cf7001fd01cfa82a237432b3542496c73`. شواهد استخراج‌شده شامل Configهای دقیق، Sourceهای A0/A2/Wrapper، Manifest، Trace کنترل منفی و Log مربوط به TLC است.
- اجرای Documentation Governance با شناسه [48775287409](https://github.com/tecpey/lottorito-platform/actions/runs/48775287409) موفق شد.

تفسیر: این یک Timeout دیگر برای Baseline است، نه Counterexample و نه PASS. شواهد کنترل منفی برای Mutant و مدل متناهی تعریف‌شده معتبر است. کاهش Throughput در Run 22 و رشد صف، افزایش ساده زمان اجرا را توجیه نمی‌کند. مطالعه کارایی بعدی باید بررسی Invariantها را از Property زمانی Refinement جدا و Coverage مربوط به TLC را برای شناسایی Operatorها/Actionهای پرهزینه استفاده کند؛ هر اجرای Partitionشده صرفاً تشخیصی است و نباید به‌عنوان بررسی کامل Refinement معرفی شود.

### آزمایش سازگاری TLX — Gate زنجیره تأمین

نخستین تلاش تطبیق، [48779497520](https://github.com/tecpey/lottorito-platform/actions/runs/48779497520)، پیش از اجرای مدل متوقف شد. نصب و بررسی TLX v0.2.1 موفق بود، اما URL انتشار TLC نسخه v1.8.0 فایلی با SHA-256 متفاوت از Oracle پین‌شده در TLX ارائه کرد. SHA مورد انتظار در Pin رسمی TLX v0.2.1 برابر `b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92` است؛ Digest فعلی Asset انتشار GitHub برابر `f2f243b0a8207e164e7291ef14d0c1fae7be9c7ff00f3b613a72fc407ac4e22a` گزارش شده است. مستندات رسمی TLX صریحاً هشدار می‌دهد Asset انتشار v1.8.0 با Revision دیگری مجدداً بارگذاری شده است. Workflow به‌درستی Fail-closed شد؛ در این تلاش هیچ نتیجه مدل یا Artifact وجود ندارد.

اجرای اصلاح‌شده و مستقل [48782248658](https://github.com/tecpey/lottorito-platform/actions/runs/48782248658)، JAR دقیق پین‌شده را از Commit تغییرناپذیر Source مربوط به TLX v0.2.1 با شناسه `1a3635dc4134187f7f41c325c29901d5074e0eb1` و مسیر `tests/deps/tla2tools.jar` دریافت می‌کند و سپس SHA-256 و Revision در Manifest را بررسی می‌کند. هنگام به‌روزرسانی این دفتر، نصب TLX و بررسی Oracle مربوط به TLC موفق شده و اجرای مدل تطبیقی تک‌Worker در جریان بود. هنوز نتیجه Parity اعلام نمی‌شود.

Oracle دقیق TLC همان نسخه‌ای است که TLX v0.2.1 اعلام کرده است، نه Asset متغیر و مجدداً بارگذاری‌شده‌ای که URL انتشار TLA+ v1.8.0 اکنون ارائه می‌دهد. اجرای تک‌Worker کامل باید Verdict و نام Propertyها، تعداد Generated/Distinct، عمق و اعتبار معنایی Counterexample را طبق قرارداد سازگاری رسمی مقایسه کند. این همچنان تطبیق متناهی Checkerهاست، نه اثبات Refinement نامحدود یا بسته‌شدن M3.


## ۱۱. یافته‌های پروفایل اجرا و برنامه تشخیصی بازنگری‌شده (۲۰۲۶-۱۲-۱۵)

### اجرای جدید روی Head مربوط به PR

اجرای فعلی روی Head مربوط به PR، شماره [48783274739](https://github.com/tecpey/lottorito-platform/actions/runs/48783274739) و Commit برابر با `a6b8209fb4e7883a8f4470cd1410bc14c5bb6b42` است. SHA مربوط به Checkout/Merge در Workflow برابر `b47a58046197a2c67effbb05141bfb678e2fc75d` بوده است.

- تأیید SHA-256 فایل JAR ثابت‌شده TLC موفق بود: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- Negative Control: نتیجه `EXPECTED_MAPPING_VIOLATION`؛ SHA-256 لاگ `6358e383984e3728080164b2f475967dcb80b04bf55e6f092158c328b3598661`.
- Baseline: نتیجه `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`؛ کد خروج TLC برابر `124` پس از ۱۸۰۰ ثانیه؛ SHA-256 لاگ `d624647ef340c5c79a465ebb2243000531145638f6f7d06d3b11f29919e3588d`.
- Artifact: [16522953831](https://github.com/tecpey/lottorito-platform/actions/runs/48783274739/artifacts/16522953831)، با SHA-256 برابر `bdc6725d8bdfad3f82115e79f79da59041fdc670c1affe7dcf2b73601fae9aa9`.

### شواهد Coverage و تفسیر آن‌ها

این اجرا از Instrumentation پنج‌دقیقه‌ای Coverage در TLC استفاده کرده است. شمار ارزیابی نهایی برخی عبارت‌ها به این صورت است:

| محل عبارت | تعداد ارزیابی |
|---|---:|
| A0ToA2Refinement.tla، خط ۳۰ (جایگزینی `requestState` در نگاشت Instance) | 465,961,097 |
| A0ToA2Refinement.tla، خط ۱۱ (Predicate برابر `e[2] = claimGeneration` داخل `CHOOSE`) | 455,526,361 |
| A0ToA2Refinement.tla، خط ۵۱ (عبارت نگاشت `A2LastClaimEvent`) | 286,009,271 |
| A2WorkerLeaseGeneration.tla، خطوط ۶۷۹ تا ۶۸۳ (`ClaimTokenIsLatest`) | 15,865,510 |

این اعداد، تعداد دفعات ارزیابی‌اند؛ نه زمان CPU و نه مقادیر Cost مربوط به شمارش/پیمایش مجموعه‌ها. مستندات Coverage در TLC میان تعداد فراخوانی و هزینه Enumeration تمایز می‌گذارد. این اعداد، باز‌ارزیابی مکرر Mapping را به یک فرضیه بهینه‌سازی قابل‌اندازه‌گیری تبدیل می‌کنند؛ اما اثبات نمی‌کنند که `CHOOSE` به‌تنهایی عامل غالب زمان اجراست. آزمایش بعدی باید سهم علّی آن را بدون تغییر مدل‌های Canonical جدا کند.

منابع: [معنای Coverage در TLC](https://docs.tlapl.us/using%3Acoverage)، [مستندات Profiling در TLC](https://tla.msr-inria.inria.fr/tlatoolbox/ci/doc/model/profiling.html).

### آزمایش مستقل Normalization

شاخه مستقل `research/g09-m3-noop-skew-normalization` با Commit برابر `0f5a02d2bf0c9a62b08a1e1447b0d63c7914c5e2`، اجرای [48783692093](https://github.com/tecpey/lottorito-platform/actions/runs/48783692093) را با Negative Control مورد انتظار به پایان رساند؛ اما Baseline آن نیز پس از ۱۸۰۰ ثانیه Timeout شد (کد خروج TLC برابر `124`؛ SHA-256 لاگ `7aadfeb99e9f6f6893d430444fee309767d9a74fb691ca556e8b22063d77b4ff`). این آزمایش نه بهبود کارایی اثبات‌شده‌ای ارائه می‌دهد و نه اثبات Refinement محسوب می‌شود. آن را بدون ممیزی و تصمیم مستقل به PR #94 منتقل نکنید.

### پروتکل بازنگری‌شده برای گام بعد

۱. **فعلاً اجرای سراسری TLC تکرار نشود.** Timeout فعلی و پروفایل ارزیابی‌ها، تشخیص هدفمند را توجیه می‌کنند، نه افزایش Timeout.

۲. **پیکربندی‌های تشخیصی با Sourceهای Canonical و بدون تغییر A0/A2 اجرا شوند.** این سه حالت با هم مقایسه شوند: (الف) فقط Invariantهای A0، (ب) فقط Invariantهای نگاشت‌شده A2، و (ج) فقط Property مربوط به `Refinement`. ثابت‌های مدل، Worker Symmetry، Seed، Toolchain، Heap و تعداد Workerهای Checker باید ثابت بمانند. تعداد Stateها، Queue/Depth، زمان اجرا و شمار ارزیابی عبارت‌ها ثبت شود. این اجراها فقط برای تشخیص هزینه‌اند و هیچ‌کدام به‌تنهایی Refinement را اثبات نمی‌کنند.

۳. **یک آزمایش محدود برای هزینه اثبات Generation Coverage انجام شود.** مسیر Induction مستقیم هنوز فرضیه است، نه نتیجه اثبات‌شده: سه Action تولیدکننده Claim هم‌زمان Generation را افزایش می‌دهند و Event متناظر را درج می‌کنند؛ سایر Actionهای Baseline هر دو را حفظ می‌کنند. پیش از انتخاب این روش به‌عنوان مسیر اصلی، Predicate مربوط به Coverage باید از `Init` و تمام ۱۴ Action در یک Proof سلسله‌مراتبی کوچک اثبات شود. تا موفقیت این آزمایش، استنتاج مبتنی بر Cardinality متناهی به‌عنوان مسیر جایگزین و Cross-check حفظ شود.

۴. **از TLAPS برای اثبات Inductive Safety و تعهدات Action استفاده شود؛ TLC برای کشف Counterexampleهای متناهی باقی بماند.** آموزش رسمی Proofهای سلسله‌مراتبی TLAPS، جداسازی Initialization، حفظ Inductive در Next، حفظ Stuttering و گام نهایی PTL در صورت پشتیبانی را نشان می‌دهد. صفحه رسمی فعلی TLAPS هنوز نسخه ۱.۴.۵ را نمایش می‌دهد، در حالی که صفحه رسمی Releaseهای GitHub اکنون نسخه Rolling و قابل‌تغییر ۱.۶.۰-pre را با Commit برابر `3d9a552eaa963ed13473bdbe2313bc5dfdb31833` منتشر کرده است. Asset فعلی Linux x86_64 دارای SHA-256 برابر `3a9ab65b423faaa59bdd21190db76f6861df8f220a8201e80707804634a83785` است. Build قبلی ثبت‌شده با Commit `290e5f...` همچنان یک Pin قدیمی اما قابل‌بازتولید است؛ نباید بی‌سروصدا جایگزین شود. مقایسه دو نسخه فقط با Fixtureهای مثبت، منفی، ناقص و هدف خالی، و با Pin دقیق Asset و Source Revision انجام شود. خود Tag مربوط به Rolling Release ثابت نیست.

۵. **Apalache فعلاً ابزار بعدی فوری نیست و باید Candidate سازگاری آینده بماند.** صفحه فعلی Supported Features، استفاده از `CHOOSE` محدودشده را پشتیبانی‌نشده اعلام می‌کند و هشدار می‌دهد که `Cardinality` ممکن است قیود SMT از مرتبه O(n²) ایجاد کند. Wrapper فعلی هم از `CHOOSE` و هم از Cardinality برای فیلدهای Mapping استفاده می‌کند.

۶. **TLX فقط پس از تطبیق دقیق Tool Identity و تکمیل Parity به‌عنوان Cross-check مستقل استفاده شود.** اجرای جفت‌شده [48782248658](https://github.com/tecpey/lottorito-platform/actions/runs/48782248658)، هویت TLX 0.2.1 و JAR مرجع TLC را تأیید کرد (SHA-256 برابر `b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92`؛ Revision ثبت‌شده در Manifest برابر `1813307068bbc5759a441df820f3f548948d6b7a`). هر دو Negative Control نتیجه `EXPECTED_MAPPING_VIOLATION` داشتند؛ اما Baseline هر دو پس از ۱۸۰۰ ثانیه با وضعیت `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` پایان یافت. بنابراین نتیجه `PARITY_RESULT=NOT_COMPARABLE_INCOMPLETE` است. SHA-256 مربوط به Artifact برابر `c97bd801f1576c674a8f376c92e24f267a935273e9263a8a2bc0261c2c95510e` است. این نتیجه برای تطبیق هویت ابزار و Negative Control مفید است، اما نه مقایسه کارایی است و نه اثبات صحت. Benchmark عمومی TLX، Median Speedup برابر 9.27× را برای یک مجموعه مشخص شامل ۱۸۴ پیکربندی گزارش می‌کند؛ این عدد پیش‌بینی عملکرد مدل Lottorito نیست و جایگزین اثبات صحت نمی‌شود.

منابع: [Proofهای سلسله‌مراتبی TLAPS](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html)، [Releaseهای رسمی TLAPS](https://github.com/tlaplus/tlapm/releases)، [قابلیت‌های پشتیبانی‌شده Apalache](https://apalache-mc.org/docs/apalache/features.html)، [روش Benchmark و نتایج TLX](https://github.com/tlaplus-x/tlx).

### تصمیم نهایی این مرحله

M3 باز می‌ماند. هیچ Refinement PASS، اثبات نامحدود، مجوز A3، Merge یا Deploy ادعا نمی‌شود. در این تحلیل هیچ ماژول Canonical در TLA+، پیکربندی مدل موجود یا فرض اثباتی تغییر داده نشده است.
