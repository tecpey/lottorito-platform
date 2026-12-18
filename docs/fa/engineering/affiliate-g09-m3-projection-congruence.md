# پرونده اثبات Congruence در Projection برای G09 M3 — بررسی Action به Action

**شناسه سند:** LOT-AFFILIATE-G09-M3-PROJECTION-CONGRUENCE-001  
**نسخه:** ۰.۱.۱  
**وضعیت:** استدلال ریاضی کاندید؛ هنوز به‌صورت مکانیکی اثبات نشده؛ بدون مجوز VIEW روی پروتکل  
**شواهد والد:** PR شماره ۱۰۱، Head ممیزی Source برابر `b28cb69e74164b4df0d3d4866b62f7571eee00ed`

## ۱. مرز تصمیم

این سند گام طراحی Proof پس از Inventory واژگانی متصل به Source است. در آن، استدلال کاندید Congruence به‌صورت Action به Action برای Baseline تشخیصی محدود و دقیق ثبت می‌شود:

- Blob مربوط به Source A0: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- Blob مربوط به Source A2: `20144f914f725c4e40bd40d7e353604f9fa5a38d`
- Blob مربوط به Mapping از A0 به A2: `ea14db8316a07203a81059d927f971c939fd4c22`
- هر سه Config تشخیصی A0/A2/Refinement مقدار `Mutation = "none"` را Pin می‌کنند.
- Workers برابر `{W0, W1}`؛ مقدار LeaseDuration برابر ۲؛ مقادیر MaxGeneration و MaxTime تعریف‌شده در Source هر دو برابر ۲ هستند.

این استدلال یک قضیه عمومی برای Mutationهای دیگر، مدل‌های بزرگ‌تر یا نامحدود، کد Runtime یا Production نیست. در این تغییر هیچ Config برای VIEW واقعی اضافه نمی‌شود.

## ۲. Projection و رابطه هم‌ارزی

در A0 تعداد ۳۱ متغیر State تعریف شده است. Projection قابل‌مشاهده پیشنهادی شامل ۲۹ متغیر زیر است؛ ترتیب آن‌ها همان ترتیب Tuple مرجع `vars` است، با حذف دو متغیر مشخص‌شده:

```tla
VisibleState ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime,
      workerGeneration, workerToken, workerLifecycle,
      requestState, requestWorker, requestOp, requestGeneration, requestToken,
      requestLifecycle, requestExpectedState, requestTenant, requestInstallation,
      requestStartTime, lockAcquireTime, lockOwner, blockerAvailable,
      mutationCount, lastGuardFailed, lastFailureMutationCount,
      acceptedHistory, claimEvents>>
```

دو متغیر پیشنهادی برای پنهان‌سازی دقیقاً این‌ها هستند:

- `workerClock`
- `requestPreLockValid`

رابطه (s \sim_V t) را به‌صورت (V(s)=V(t)) تعریف می‌کنیم. نتیجه لازم فراتر از این گزاره است که «Invariantهای منتخب به متغیر پنهان ارجاع ندارند»: کلاس‌های هم‌ارزی حاصل از (V) باید تحت Transition Relation پایدار باشند.

برای هر خانواده Action در A0 با نام (A_i)، و هر دو State مانند (s,t) که (V(s)=V(t)) دارند، هدف این است:

[
\{V(s') \mid A_i(s,s')\}
=
\{V(t') \mid A_i(t,t')\}.
]

این تساوی Enabledness را نیز دربرمی‌گیرد: یک Action دقیقاً زمانی Enabled است که مجموعه Successorهای Projected آن تهی نباشد. همچنین Successorهای متناظر را در هر دو جهت فراهم می‌کند. با رعایت شرط Initial View و قابل‌مشاهده‌بودن Invariantها، این همان شرط Bisimulation‌مانند موردنیاز برای Quotient Transition System است. تطبیق در سطح خانواده Action نیز به‌عنوان قاعده بازبینی سخت‌گیرانه‌تر حفظ می‌شود، هرچند `Next` در TLC از اجتماع این خانواده‌ها تشکیل شده است.

## ۳. تعهد مربوط به State اولیه

عملگر `Init` در A0 (خط ۸۰ Source) تمام متغیرهای State را مقداردهی می‌کند، از جمله:

- `workerClock = [w \in Workers |-> 0]`
- `requestPreLockValid = FALSE`

تمام متغیرهای قابل‌مشاهده نیز با برابری‌های صریح یا عبارات ثابت مقداردهی می‌شوند. بنابراین، برای Constantهای ثابت این مدل تشخیصی، تمام Stateهای اولیه روی Projection قابل‌مشاهده یکسان توافق دارند.

**PCC-INIT-01 — استدلال کاندید:** `Init(s) /\ Init(t) => V(s)=V(t)`.

این استدلال از Source استخراج شده است؛ Proof مکانیکی آن همچنان باقی است.

## ۴. دفتر Congruence به تفکیک ۱۴ خانواده Action

۱۴ خانواده Action دقیقاً همان Disjunctهای `Next` در A0 هستند. ممیزی متصل به Source در PR شماره ۱۰۱ نشان داد که پس از کنارگذاشتن موارد `UNCHANGED`، در Closure مربوط به Helperهای ده Action معمولی هیچ ارجاعی به متغیرهای پنهان وجود ندارد. دو Action انتقال محافظت‌شده به `HeartbeatGuard` می‌رسند؛ دو مورد خاص دیگر `StartRequest` و `SetWorkerClockSkew` هستند.

| شناسه | خانواده Action در A0 | وابستگی در سطح Source | استدلال کاندید برای Successor قابل‌مشاهده | وضعیت |
|---|---|---|---|---|
| PCC-A01 | `StartRequest` (خط ۱۳۵) | `workerClock` را فقط در RHS متغیر پنهان `requestPreLockValid'` می‌خواند. | تمام Guardها و Assignmentهای قابل‌مشاهده به State قابل‌مشاهده و Constantها وابسته‌اند. برای هر مقدار فعلی Clock، عبارت پنهان یک Boolean تولید می‌کند و محدودیت اضافی بر Successor قابل‌مشاهده تحمیل نمی‌کند. انتخاب یکسان `w, op` همان Successor قابل‌مشاهده را می‌دهد. | استدلال کاندید؛ اثبات مکانیکی نشده |
| PCC-A02 | `AcquireSerializationPoint` (خط ۱۹۴) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده و مجموعه ثابت Workerها وابسته‌اند. | استدلال کاندید |
| PCC-A03 | `ReleaseSerializationPoint` (خط ۲۱۰) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده و مجموعه ثابت Workerها وابسته‌اند. | استدلال کاندید |
| PCC-A04 | `InitialClaim` (خط ۲۷۶) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guardهای Claim، انتخاب Token و Updateهای قابل‌مشاهده به State قابل‌مشاهده و Constantها وابسته‌اند. `FreshTokenValues` از داده‌های قابل‌مشاهده Claim محاسبه می‌شود. | استدلال کاندید |
| PCC-A05 | `Reclaim` (خط ۳۰۶) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | همان استدلال وابستگی InitialClaim؛ انتخاب Token قابل‌مشاهده در هر دو State یکسان است. | استدلال کاندید |
| PCC-A06 | `RejectClaim` (خط ۳۳۶) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard رد و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده و Constantها وابسته‌اند. | استدلال کاندید |
| PCC-A07 | `CompetingReclaim` (خط ۲۳۰) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guardها، انتخاب Fresh Token و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده و Constantها وابسته‌اند. | استدلال کاندید |
| PCC-A08 | `ApplyProtectedTransition` (خط ۴۶۷) | از طریق `ProtectedTransitionGuard` به `HeartbeatGuard` می‌رسد. | تحت مقدار Pinشده `Mutation = "none"`، Guard مربوط به Heartbeat به بررسی عادی Lease بر اساس Persistence Time ساده می‌شود (بخش ۵). Guardهای سایر عملیات محافظت‌شده نیز مستقل از دو متغیر پنهان‌اند. | ساده‌سازی Guard نیازمند بررسی مکانیکی مستقل |
| PCC-A09 | `RejectProtectedTransition` (خط ۵۰۶) | نقیض همان `ProtectedTransitionGuard` را استفاده می‌کند. | همان ساده‌سازی، هر دو متغیر پنهان را از Guard حذف می‌کند؛ Successor مربوط به رد فقط فیلدهای قابل‌مشاهده Request/Lock/Failure را به‌روزرسانی می‌کند. | ساده‌سازی Guard نیازمند بررسی مکانیکی مستقل |
| PCC-A10 | `AcquireSerializationBlocker` (خط ۱۷۰) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده وابسته‌اند. | استدلال کاندید |
| PCC-A11 | `ReleaseSerializationBlocker` (خط ۱۸۳) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده وابسته‌اند. | استدلال کاندید |
| PCC-A12 | `AdvancePersistenceTime` (خط ۳۵۸) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Update قابل‌مشاهده فقط به Persistence Time قابل‌مشاهده وابسته‌اند. | استدلال کاندید |
| PCC-A13 | `SetWorkerClockSkew` (خط ۳۶۹) | `workerClock'` را تغییر می‌دهد؛ تمام متغیرهای داخل (V) صریحاً بدون تغییر می‌مانند. | تمام Stepهای این Action تحت (V) یک Self-step هستند؛ مستقل از مقدار قبلی Clock پنهان. Guard مربوط به پارامتر نیز به مقدار فعلی متغیر پنهان وابسته نیست. | استدلال کاندید؛ حالت Stuttering |
| PCC-A14 | `AdvanceLifecycleVersion` (خط ۳۸۱) | خارج از `UNCHANGED` هیچ ارجاع پنهانی ندارد. | Guard و Update قابل‌مشاهده فقط به Lifecycle Version قابل‌مشاهده وابسته‌اند. | استدلال کاندید |

### ۴.۱. اهمیت `UNCHANGED`

قید `UNCHANGED` روی یک متغیر پنهان، مقدار قدیمی آن را به Transition قابل‌مشاهده تبدیل به داده قابل‌مشاهده نمی‌کند؛ فقط الزام می‌کند مقدار بعدی متغیر پنهان در همان State برابر مقدار قبلی آن باشد. تحت (V)، مقادیر پنهان Successor دو State می‌توانند همچنان متفاوت بمانند، درحالی‌که Projection قابل‌مشاهده آن‌ها برابر است. برعکس، Actionی مانند `SetWorkerClockSkew` که فقط یک متغیر پنهان را تغییر می‌دهد، تحت Projection به Self-step قابل‌مشاهده تبدیل می‌شود.

بنابراین حذف ارجاعات `UNCHANGED` از گزارش Audit صرفاً یک قرارداد برای Inventory وابستگی است؛ به این معنا نیست که این قیود از Action واقعی TLA+ حذف می‌شوند.

## ۵. ساده‌سازی حیاتی Guard

عملگر `HeartbeatGuard(w)` در A0 (خط ۴۰۱ Source) شامل Conditional تو‌در‌تو زیر است:

```tla
IF Mutation = "prelock_time"
THEN requestPreLockValid
ELSE IF Mutation = "worker_clock"
THEN LeaseGuard(persistenceTime + workerClock[w])
ELSE IF Mutation = "expired_heartbeat"
THEN TRUE
ELSE LeaseGuard(persistenceTime)
```

هر سه Config تشخیصی مقدار `Mutation = "none"` را Pin کرده‌اند. بنابراین در این Baseline:

- شرط `Mutation = "prelock_time"` برابر FALSE است؛
- شرط `Mutation = "worker_clock"` برابر FALSE است؛
- شرط `Mutation = "expired_heartbeat"` برابر FALSE است؛
- شاخه نهایی یعنی `LeaseGuard(persistenceTime)` انتخاب می‌شود.

فرم ساده‌شده کاندید:

```tla
HeartbeatGuardNone(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)
```

**PCC-GUARD-01:** تحت فرض `Mutation = "none"`، تساوی `HeartbeatGuard(w) = HeartbeatGuardNone(w)` را اثبات کنیم.

این یک ساده‌سازی محلی State/Action Formula است و هدف مناسبی برای اولین Proof مکانیکی محسوب می‌شود. این قضیه هنوز با ابزار Proof بررسی نشده است. آن را به کنترل‌های Mutation با مقادیر `worker_clock` یا `prelock_time` تعمیم ندهید.

## ۶. تعهدهای واقعی Congruence

دفتر Actionها یک Proof Sketch است، نه خود Proof. تعهدهای زیر همچنان لازم‌اند:

| شناسه | تعهد | شواهد پذیرش | وضعیت فعلی |
|---|---|---|---|
| PCC-INIT-01 | Projection اولیه در تمام Stateهای اولیه یکسان است. | Proof متصل به Source دقیق یا قضیه مکانیکی بررسی‌شده. | کاندید مبتنی بر Source |
| PCC-EN-01..14 | برای هر خانواده Action و تمام زوج Stateهای دارای View یکسان، Enabledness برابر است. | تطبیق دوطرفه Action / تساوی مجموعه Successorهای Projected از نظر تهی‌نبودن. | مکانیکی اثبات نشده |
| PCC-POST-01..14 | برای هر خانواده Action، مجموعه Projectionهای Successor از زوج Stateهای دارای View یکسان، برابر است. | تطبیق دوطرفه Successor، با احتساب پارامترهای Existential. | مکانیکی اثبات نشده |
| PCC-STUTTER-01 | `SetWorkerClockSkew` و Stepهای Stuttering در TLA، View قابل‌مشاهده را حفظ می‌کنند. | Proof صریح Action. | کاندید مبتنی بر Source |
| PCC-INV-01 | هر Invariant منتخب در اجرای VIEW، صرفاً تابعی از (V) است؛ از جمله وابستگی‌های Transitive در Helperها. | Audit وابستگی روی Source دقیق و بازبینی مستقل. | Audit واژگانی موفق؛ بازبینی معنایی باقی است |
| PCC-TYPE-01 | `TypeOK` در A0 و `A2TypeOK` نگاشت‌شده همچنان در Full-state بررسی می‌شوند. | اجرای جداگانه TLC Canonical بدون VIEW. | سیاست قطعی؛ شواهد Run روی Head دقیق لازم است |
| PCC-REF-01 | Temporal Refinement از A0 به A2 در Full-state باقی می‌ماند، چون Mapping هر دو متغیر پنهان را با Identity حفظ می‌کند. | Config موجود Full-state Refinement و Mapping بدون تغییر. | سیاست قطعی |
| PCC-NEG-01 | Negative Controlهای `worker_clock` و `prelock_time` بدون Projection باقی بمانند و خطاهای هدف خود را همچنان شناسایی کنند. | اجرای Negative Control روی Head دقیق. | الزامی؛ جزو این Proof نیست |

برای Actionهای دارای پارامتر Existential، Proof باید ثابت کند انتخاب همان پارامترها از دو State دارای (V) برابر، در هر دو طرف ممکن است. در این مدل دامنه Worker ثابت است؛ Freshness توکن از `claimEvents` و داده‌های Claim قابل‌مشاهده استخراج می‌شود؛ و Guardها پس از ساده‌سازی باید مستقل از هر دو متغیر پنهان باشند.

## ۷. معماری Verification و محدودیت ابزارها

به‌جای فرض اینکه یک ابزار همه انواع Proof را انجام می‌دهد، از شواهد مکمل استفاده می‌کنیم:

۱. **Inventory روی Source دقیق:** ممیزی واژگانی PR شماره ۱۰۱ هویت Source/Configهای Pinشده و وابستگی‌های نحوی را ثبت کرده است. این ابزار کمک ممیزی است، نه Parser کامل TLA+.  
۲. **Proof جبری محلی:** ساده‌سازی Guard مربوط به `HeartbeatGuard` تحت Constant ثابت و سایر تساوی‌های قابل‌اثبات State/Action را در محدوده پشتیبانی TLAPS بررسی کنیم.  
۳. **بررسی Finite با زوج State:** یک Harness مستقل بسازیم که زوج Stateهای دارای View یکسان را مقایسه و تطبیق دوطرفه Actionها را بررسی کند. این Harness نباید با اجرای VIEW واقعی پروتکل اشتباه گرفته شود.  
۴. **بررسی‌های Canonical در TLC:** اجرای Full-state برای TypeOK در A0/A2 و Refinement، به‌علاوه Negative Controlهای بدون Projection، حفظ شوند.  
۵. **فقط پس از پذیرش معنایی:** Config جداگانه VIEW برای Invariantهای Projected ساخته و سپس آزمایش Performance کنترل‌شده و ترتیبی انجام شود.

محدودیت مهم TLAPS: مستندات رسمی می‌گویند نسخه فعلی Proof System استدلال Temporal انجام نمی‌دهد و فهرست قابلیت‌های پشتیبانی‌نشده آن شامل `ENABLED` و برخی ساختارهای Temporal/Action Composition است. بنابراین Proof ظاهری TLAPS که به استدلال `ENABLED` پشتیبانی‌نشده متکی باشد ننویسیم. تعهد را با روابط صریح State/Action بیان کنیم یا از Harness زوج-State استفاده کنیم و دقیقاً گزارش دهیم هر ابزار چه چیزی را اثبات می‌کند.

VIEW در TLC یک سازوکار Quotienting است: TLC به‌جای State کامل، View را ذخیره و در صف قرار می‌دهد؛ در نتیجه Stateهایی با View برابر ادغام می‌شوند. Lamport در کتاب *Specifying Systems*، بخش ۱۴.۳.۳، هشدار می‌دهد که View غیرپیش‌فرض ممکن است باعث شود TLC برخی Stateها را بررسی نکند و فقط زمانی باید استفاده شود که نیازی به تمایز Stateهای دارای View یکسان وجود نداشته باشد. همان بخش هشدار می‌دهد که بررسی Temporal Propertyها با View غیرپیش‌فرض ممکن است نادرست باشد. بنابراین هر اجرای احتمالی VIEW روی پروتکل فقط به Invariantهای State قابل‌مشاهده محدود می‌شود؛ بررسی‌های Temporal/Refinement/Liveness در Full-state باقی می‌مانند.

## ۸. شواهد و Provenance دقیق Parent

اجرای دقیق PR شماره ۱۰۱:

- PR head: `b28cb69e74164b4df0d3d4866b62f7571eee00ed`
- اجرای Workflow ممیزی Source: `50355451575` — موفق.
- اجرای Documentation Governance: `50355451331` — موفق.
- Artifact ممیزی Source: `17251374807`؛ SHA-256 فایل ZIP برابر `5bc10778787d8689220b3a61def48f92e05816a50f091d4e23b737c79f6b9fa2`.
- طبقه‌بندی Report: `STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF`؛ بدون Failure در Audit؛ پنج تست Parser موفق.

این شواهد Inventory ایستا را روی Commit والد تأیید می‌کنند. این شواهد، این Dossier را به قضیه اثبات‌شده تبدیل نمی‌کنند و مجوز VIEW نیستند.

## ۹. تصمیم پذیرش

**طبقه‌بندی فعلی:** `CANDIDATE_ACTION_CONGRUENCE_ARGUMENT_NOT_MACHINE_PROVED`.

هنوز Directive/Config واقعی VIEW برای G09 M3 اضافه نشود. متغیرهای پنهان از `TypeOK` حذف نشوند، Mapping بین A0 و A2 تغییر نکند، Actionهای Canonical دست‌کاری نشوند و هیچ‌یک از Negative Controlهای مرتبط با Clock تضعیف نشوند. این سند هیچ اختیار Merge، Runtime، مالی یا Production ایجاد نمی‌کند.


## ۱۰. منابع

۱. Leslie Lamport، کتاب *Specifying Systems: The TLA+ Language and Tools for Hardware and Software Engineers*، بخش ۱۴.۳.۳ با عنوان «Views and Fingerprints»؛ به‌ویژه توضیح ادغام Stateها بر اساس View، حذف برخی Stateهای قابل‌دستیابی از Exploration و محدودیت بررسی Temporal Propertyها: https://wcl.cs.rpi.edu/pilots/library/papers/fp/specifying_systems_lamport.pdf#page=243  
۲. منبع آموزشی TLA+ By Example، بخش «View Abstraction»: https://learning.tlapl.us/blocking-queue/view/  
۳. وب‌سایت رسمی TLA+ Proof System و قابلیت‌ها/محدودیت‌های آن: https://proofs.tlapl.us/  
۴. مستند رسمی TLAPS، بخش «Unsupported Features»: https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html  
۵. مستند TLAPS Toolbox، بخش «Running TLAPS» و تولید Proof Obligationها: https://tla.msr-inria.inria.fr/tlatoolbox/doc/prover/runningTlaps.html  
۶. کتاب Christel Baier و Joost-Pieter Katoen، *Principles of Model Checking*، بخش ۷.۱.۱ با عنوان «Bisimulation Quotient»؛ مبنای ریاضی تعریف تطبیق دوطرفه Successorها در استدلال Quotient: https://is.ifmo.ru/books/_principles_of_model_checking.pdf#page=475
