# تعهدهای اثبات فاکتوربندی رابطه انتقال در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-TRANSITION-FACTORIZATION-001 | **نسخه:** ۰.۱.۳ | **وضعیت:** پیشنهاد پژوهشی؛ هنوز اثبات نیست

## ۱. هدف و حدود اختیار

این سند پرونده کاندید هم‌ارزی Projection با شناسه LOT-AFFILIATE-G09-M3-PROJECTION-CONGRUENCE-001 را دقیق‌تر می‌کند و معماری اثبات را برای نسخه دقیق ماژول A0 تعریف می‌کند. این سند قضیه‌ای را به‌صورت مکانیکی اثبات نمی‌کند، مجوز ساخت VIEW واقعی TLC نمی‌دهد، مدل Canonical را تغییر نمی‌دهد و مجوز Merge، Runtime، عملیات مالی یا Production ایجاد نمی‌کند.

منبع بررسی‌شده در این تحلیل، فایل `formal/G09M3WorkerLeaseGeneration.tla` با Blob SHA برابر `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a` است. دو متغیر حذف‌شونده عبارت‌اند از `workerClock` و `requestPreLockValid`؛ tuple قابل‌مشاهده شامل ۲۹ متغیر دیگر با ترتیب دقیق ثبت‌شده در سند والد است.

## ۲. نتیجه پژوهش

استدلال اصلی پیشنهادی، **فاکتوربندی رابطه انتقال (Transition-Relation Factorization)** است، نه ساخت یک مدل دوکپی بزرگ و همگام.

برای هر خانواده Action، سه بخش را جدا می‌کنیم:
۱. Guard و دامنه پارامترها؛
۲. قیود و انتساب‌های متغیرهای primed قابل‌مشاهده؛
۳. قیود متغیرهای primed پنهان.

سپس ثابت می‌کنیم Guard قابل‌مشاهده، دامنه پارامترها و رابطه جانشین قابل‌مشاهده فقط به حالت قابل‌مشاهده فعلی و ثابت‌های مدل وابسته‌اند؛ همچنین از هر حالت پنهانِ خوش‌نوع، برای هر گام قابل‌مشاهده مجاز، دست‌کم یک امتداد معتبر به حالت پنهان بعدی وجود دارد.

Harness زوج-State همچنان برای جست‌وجوی مستقل Counterexample و بررسی حساسیت روش مفید است؛ اما قضیه اصلی نیست و اجرای محدود، اثبات نامحدود محسوب نمی‌شود.

## ۳. بیان ریاضی

حالت را به‌صورت s = (v, h) نمایش می‌دهیم؛ v = pi(s) تصویر ۲۹ متغیر قابل‌مشاهده و h زوج متغیر پنهان است. D(v,h) گزاره خوش‌نوع‌بودن حالت بر اساس TypeOK در A0 است. A_i(v,h,v',h',p) یک خانواده Action در A0 با پارامترهای صریح p را نشان می‌دهد.

برای یک حالت پنهان قبلی ثابت h تعریف می‌کنیم:

~~~text
R_i^h(v, v') ==
  EXISTS h', p :
    D(v, h) /\ A_i(v, h, v', h', p) /\ D(v', h')
~~~

گزاره Congruence موردنیاز:

~~~text
FOR ALL v, h1, h2, v' :
  D(v, h1) /\ D(v, h2)
    => (R_i^h1(v, v') <=> R_i^h2(v, v'))
~~~

حالت پنهان قبلی در هر رابطه ثابت می‌ماند؛ فقط حالت پنهان بعدی و پارامترهای Action به‌صورت وجودی کمیت‌گذاری می‌شوند. هم حالت مبدأ و هم Successor باید گزاره دقیق TypeOK را برقرار کنند. به این ترتیب، درباره انتقال‌هایی که از دامنه تعریف‌شده حالت خارج می‌شوند، بی‌صدا استدلال نمی‌کنیم. تعهد مستقل حفظ TypeOK در Full-state باید ثابت کند انتقال‌های Canonical از حالت TypeOK به همان دامنه بازمی‌گردند؛ تا پیش از آن، شرط D در سمت مقصد صریحاً حفظ می‌شود.

یک شرط کافی برای فاکتوری‌بندی هر Action:

~~~text
A_i(v, h, v', h', p)
  <=> G_i(v, p) /\ U_i(v, v', p) /\ K_i(v, h, h', p)
~~~

با این شروط:
- G_i به h وابسته نباشد؛
- دامنه پارامتر P_i به h وابسته نباشد؛
- U_i به h و h' وابسته نباشد؛
- کامل‌بودن امتداد پنهان: برای هر حالت مبدأ خوش‌نوع (v,h) و هر p و v' مجاز که G_i /\ U_i را برقرار می‌کند، دست‌کم یک h' وجود داشته باشد که هم K_i و هم D(v',h') را برقرار کند.

در این صورت رابطه تصویرشده فقط به v و v' وابسته خواهد بود؛ بنابراین فعال‌بودن Action و مجموعه جانشین‌های قابل‌مشاهده برای حالت‌هایی با v یکسان برابر می‌شود.

دامنه قضیه باید دقیق باشد: ثابت‌های مشخص، Source دقیق A0، دامنه TypeOK اعلام‌شده و پیکربندی مشخص Mutation = "none". این قضیه Congruence را برای پیکربندی‌های دیگر Mutation اثبات نمی‌کند.

## ۴. مشاهدات متصل به Source و تعهدهای اثبات

### ۴.۱. دامنه پارامترهای Action

۱۴ شاخه `Next` در A0 از دامنه‌های پارامتری زیر استفاده می‌کنند:
- `w \in Workers`
- `op \in Ops \ {"none"}`
- `token \in FreshTokenValues`
- `skew \in (-1)..1`

`Workers`، `Ops` و دامنه skew در تعریف ماژول/ثابت‌ها مشخص‌اند. `FreshTokenValues` از `claimEvents` محاسبه می‌شود که جزو Projection قابل‌مشاهده است. بنابراین دامنه‌های پارامتری در سطح Source، کاندید وابستگی صرفاً به حالت قابل‌مشاهده‌اند. این موضوع باید با ممیزی مکانیکی وابستگی، شامل Closure توابع کمکی، تأیید شود.

### ۴.۲. StartRequest

کنش `StartRequest(w, op)`، متغیر `workerClock[w]` را فقط در RHS متغیر primed پنهان `requestPreLockValid'` می‌خواند. Guardهای قابل‌مشاهده و انتساب‌های قابل‌مشاهده آن به هیچ‌یک از دو متغیر پنهان وابسته نیستند.

تعهد امتداد پنهان ساده اما الزامی است: برای هر State قبلی خوش‌نوع و پارامترهای قابل‌مشاهده انتخاب‌شده، عبارت `persistenceTime + workerClock[w] < leaseExpiry` یک Boolean تولید می‌کند و نوع Boolean متغیر `requestPreLockValid'` را برآورده می‌کند. این مقدار پنهان، هیچ قید اضافه‌ای بر انتساب‌های قابل‌مشاهده بعدی تحمیل نمی‌کند.

### ۴.۳. HeartbeatGuard و انتقال‌های محافظت‌شده

A0 عملگر `HeartbeatGuard` را با شاخه‌های `prelock_time`، `worker_clock` و `expired_heartbeat` و سپس شاخه پیش‌فرض `LeaseGuard(persistenceTime)` تعریف می‌کند.

در پیکربندی دقیق و ثابت `Mutation = "none"`، هر سه آزمون برابری False هستند. بنابراین ساده‌سازی کاندید، `LeaseGuard(persistenceTime)` است که فقط به State قابل‌مشاهده وابسته است.

این ساده‌سازی باید به‌صورت مکانیکی و در برابر Source دقیق بررسی شود. این نتیجه فقط برای پیکربندی Baseline معتبر است. Negative Controlهای `worker_clock` و `prelock_time` باید بدون Projection و بدون تغییر باقی بمانند.

هر دو کنش `ApplyProtectedTransition` و `RejectProtectedTransition` به `ProtectedTransitionGuard` وابسته‌اند؛ بنابراین فاکتوربندی آن‌ها به اثبات Guard و بررسی جداگانه سایر عبارت‌های هر Action، از جمله `ProtectedMutationRecord`، وابسته است.

### ۴.۴. SetWorkerClockSkew

کنش `SetWorkerClockSkew(w, skew)` فقط `workerClock'` را تغییر می‌دهد؛ هر ۲۹ متغیر قابل‌مشاهده با `UNCHANGED` ثابت نگه داشته می‌شوند. گام تصویرشده آن یک Self-step قابل‌مشاهده است. Guard و دامنه پارامترهای آن به مقدار قبلی ساعت پنهان وابسته نیستند. کامل‌بودن امتداد پنهان از دامنه متناهی skew و انتساب Action نتیجه می‌شود؛ مشروط به دامنه دقیق TypeOK.

### ۴.۵. سایر خانواده‌های Action

ده خانواده باقی‌مانده در Inventory ایستای فعلی، در Guardها یا عبارت‌های به‌روزرسانی قابل‌مشاهده، ارجاعی به State پنهان ندارند. این مشاهده هنوز قضیه نیست. برای هر خانواده باید موارد زیر بازبینی شود:
- تمام عملگرهای کمکی فراخوانی‌شده به‌صورت انتقالی؛
- تمام دامنه‌های پارامترهای Existential؛
- هر انتساب primed قابل‌مشاهده؛
- تمام قیود متغیرهای پنهان، از جمله `UNCHANGED`؛
- شرط کامل‌بودن امتداد پنهان.

Inventoryای که Closure عملگرهای کمکی را نادیده بگیرد یا `UNCHANGED` را بی‌اهمیت فرض کند، کافی نیست.

## ۵. دفتر اثبات ۱۴ خانواده

| شناسه | خانواده Action در A0 | تعهد اصلی |
|---|---|---|
| PCC-A01 | StartRequest | استقلال Guard/Update قابل‌مشاهده؛ امتداد Boolean پنهان |
| PCC-A02 | AcquireSerializationPoint | استقلال Guard، پارامتر و Update قابل‌مشاهده؛ امتداد پنهان |
| PCC-A03 | ReleaseSerializationPoint | همان |
| PCC-A04 | InitialClaim | احتساب FreshTokenValues و Closure عملگرهای کمکی؛ امتداد پنهان |
| PCC-A05 | Reclaim | احتساب ReclaimGuard و Closure مربوط به FreshTokenValues |
| PCC-A06 | RejectClaim | احتساب Closure مربوط به InitialClaimGuard/ReclaimGuard |
| PCC-A07 | CompetingReclaim | احتساب FreshTokenValues و تمام Updateهای History قابل‌مشاهده |
| PCC-A08 | ApplyProtectedTransition | اثبات ساده‌سازی HeartbeatGuard در Baseline و Closure مربوط به Record |
| PCC-A09 | RejectProtectedTransition | اثبات Guard محافظت‌شده نقیض‌شده و Update قابل‌مشاهده رد |
| PCC-A10 | AcquireSerializationBlocker | استقلال Guard و Update قابل‌مشاهده |
| PCC-A11 | ReleaseSerializationBlocker | استقلال Guard و Update قابل‌مشاهده |
| PCC-A12 | AdvancePersistenceTime | استقلال Guard و Update قابل‌مشاهده |
| PCC-A13 | SetWorkerClockSkew | Stuttering قابل‌مشاهده و کامل‌بودن امتداد پنهان |
| PCC-A14 | AdvanceLifecycleVersion | استقلال Guard و Update قابل‌مشاهده |

اثبات در سطح خانواده Action یک انضباط محافظه‌کارانه برای بازبینی است. عملگر سطح بالای `Next` اجتماع این Actionهاست؛ اثبات باید دقیقاً همین اجتماع و کمیت‌گذاری وجودی پارامترها را حفظ کند.

## ۶. دامنه Type و امتداد پنهان

رابطه باید روی Stateهای خوش‌نوع بررسی شود، نه انتساب‌های خراب و دلخواه. `TypeOK` در A0، `workerClock` را تابعی از `Workers` به `(-1)..1` و `requestPreLockValid` را عضو `BOOLEAN` محدود می‌کند.

برای هر Action باید صریحاً نشان دهیم قیود متغیر پنهان بعدی مقداری در این دامنه‌ها می‌پذیرند:
- متغیر پنهان بدون تغییر: مقدار فعلی را انتخاب می‌کنیم؛
- `StartRequest`: عبارت Boolean انتساب‌یافته به `requestPreLockValid'` را انتخاب می‌کنیم؛
- `SetWorkerClockSkew`: تابع ساعت به‌روزشده را انتخاب می‌کنیم که مقدار انتخابی آن در `(-1)..1` است.

این سند ادعا نمی‌کند `TypeOK` القایی است. حفظ آن و تمام بررسی‌های Canonical مربوط به TypeOK در A0/A2 همچنان Full-state باقی می‌مانند.

## ۷. معماری اثبات و بررسی

۱. **استخراج وابستگی از Source دقیق:** ماژول واقعی Parse شود و وابستگی‌های انتقالی Helperها استخراج شوند. جست‌وجوی واژگانی ابزار غربالگری است، نه Parser زبان TLA+ و نه Proof.

۲. **لم‌های جبری محلی:** TLAPS فقط برای استدلال State/Action پشتیبانی‌شده استفاده شود. به‌ویژه ساده‌سازی HeartbeatGuard در `Mutation = "none"` و امتداد Boolean پنهان StartRequest اثبات شود. از TLAPS برای اثبات `ENABLED` یا ویژگی‌های Temporal استفاده نشود.

۳. **فاکتوربندی Actionها:** رابطه قابل‌مشاهده و لم‌های امتداد پنهان برای هر ۱۴ خانواده اثبات شوند. کمیت‌گذاری وجودی پارامترهای Action صریح بماند.

۴. **Harness زوج-State:** به‌عنوان جست‌وجوی مستقل Counterexample استفاده شود. پارامترها در جایی که دامنه‌ها برابرند هم‌تراز شوند؛ عدم‌تطابق Enabledness و تطبیق یک‌طرفه Successor جداگانه آزمایش شوند. از اجرای محدود، قضیه نامحدود نتیجه‌گیری نشود.

۵. **تأیید نمادین اختیاری:** Apalache فقط در آزمایش مجزای Pinشده ارزیابی شود. Bounded Model Checking آن اجراها را تا یک کران بررسی می‌کند؛ حالت Inductiveness می‌تواند Invariant القایی را برای پارامترهای ثابت/محدود بررسی کند. باید دقیقاً مشخص شود کدام حالت اجرا شده است. نتیجه UNSAT محدود، اثبات نامحدود نیست.

۶. **TLC Canonical:** TypeOK کامل، A2TypeOK، Refinement از A0 به A2 و Negative Controlهای ساعت Full-state باقی بمانند. فقط پس از عبور قضیه Projection و تعهدهای مشاهده‌پذیری Invariant می‌توان پیشنهاد یک آزمایش جداگانه VIEW را مطرح کرد.

## ۸. محدودیت ابزارها و مبنای پژوهشی

- TLAPS اثبات‌های پشتیبانی‌شده TLA+ را به‌صورت مکانیکی بررسی می‌کند؛ اما مستندات فعلی آن تصریح می‌کنند که استدلال Temporal انجام نمی‌دهد. فهرست قابلیت‌های پشتیبانی‌نشده شامل `ENABLED`، Action Composition، Quantification روی Tupleها و برخی Set Constructorهای مبتنی بر Tuple است. تعهدی که به این قابلیت‌ها وابسته است نباید به‌عنوان Proof مکانیکی‌شده گزارش شود.
- TLC یک Model Checker مبتنی بر Explicit State است. VIEW جایگزین اثبات ایمنی Abstraction نیست؛ یک View بیش‌ازحد درشت می‌تواند Stateهایی را ادغام کند که تفاوتشان برای یک Invariant مهم است.
- Apalache مشخصات را به قیود منطقی برای SMT Solverها تبدیل می‌کند. مستندات رسمی آن Bounded Model Checking را از Inductiveness Checking جدا می‌کنند و فرض ساختارهای داده متناهی و پارامترهای ثابت و متناهی را بیان می‌کنند.
- استدلال Quotient/Bisimulation مستلزم حفظ ساختار انتقال مرتبط است؛ تعهدهای سطح Action در این سند مسیر محافظه‌کارانه‌ای برای رسیدن به آن نتیجه‌اند.

منابع اصلی:
۱. Leslie Lamport، کتاب *Specifying Systems*، بخش ۱۴.۳.۳، Views and Fingerprints: https://wcl.cs.rpi.edu/pilots/library/papers/fp/specifying_systems_lamport.pdf#page=243
۲. نمای کلی رسمی TLAPS: https://proofs.tlapl.us/
۳. قابلیت‌های پشتیبانی‌نشده TLAPS: https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
۴. مستند رسمی Apalache، Getting Started: https://apalache-mc.org/docs/apalache/index.html
۵. Apalache، Five minutes of theory: https://apalache-mc.org/docs/apalache/theory.html
۶. آموزش Symbolic Model Checking در Apalache: https://apalache-mc.org/docs/tutorials/symbmc.html
۷. Christel Baier و Joost-Pieter Katoen، کتاب *Principles of Model Checking*، بخش ۷.۱.۱، Bisimulation Quotient.

## ۹. معیار پذیرش و وضعیت فعلی

پذیرش مستلزم موارد زیر است:
- ثبت Hash دقیق Source و ثابت‌ها/Configها؛
- ممیزی کامل وابستگی انتقالی و دامنه پارامترها؛
- تعهدهای اثبات فاکتوربندی/امتداد پنهانِ بررسی‌شده برای هر ۱۴ Action؛
- استدلال بازبینی‌شده مبنی بر حفظ رابطه تصویرشده در اجتماع `Next`؛
- اثبات وابستگی قابل‌مشاهده برای هر Invariant پیشنهادی VIEW؛
- بررسی Counterexample با Harness زوج-State و/یا روش نمادین، همراه با Mutantهای حساسیت؛
- حفظ بدون تغییر TypeOK، A2TypeOK، Refinement و Negative Controlهای Full-state؛
- بازبینی معنایی دوزبانه و شواهد CI روی Head دقیق.

**طبقه‌بندی فعلی:** `PROOF_ARCHITECTURE_PROPOSED_NOT_MECHANICALLY_PROVED`. Workflow همراه ممیزی Source اکنون XML Exporter پین‌شده SANY را با حالت آفلاین مستندشده `-o` اجرا می‌کند (اعتبارسنجی Schema در این حالت انجام نمی‌شود) و Well-formedness خروجی XML را جداگانه با Python ElementTree بررسی می‌کند. این فقط شاهد Parse است؛ نه اثبات وابستگی AST و نه PASS اعتبارسنجی Schema.

این سند هیچ Config واقعی VIEW برای G09 M3، تغییر مدل Canonical، کاهش Invariant، Merge، Runtime، عملیات مالی یا اقدام Production را مجاز نمی‌کند.

## ۱۰. Inventory وابستگی با شناسه‌های معنایی SANY (۲۰۲۶-۱۲-۱۸)

اکنون Workflow ممیزی Source، درخت Parse معنایی A0 را با JAR پین‌شده TLA+ Tools v1.7.4 / TLC 2.19 صادر می‌کند و ارجاع‌های Operator و Declaration را بر اساس UIDهای SANY حل می‌کند. Analyzer، Closure توابع کمکی را برای هر ۱۴ خانواده Action در A0 و ۱۷ Invariant منتخب در Config تشخیصی پین‌شده A0 محاسبه می‌کند. این ابزار Readهای حالت پنهان بدون Prime، Writeهای حالت پنهان با Prime و متغیرهای پنهان مقیدشده با UNCHANGED را جداگانه گزارش می‌کند.

Run شماره ۲۷ (50360178357) با موفقیت کامل شد. Artifact شماره 17253893436 با SHA-256 فایل ZIP برابر 603e902471114511c7cadd93acbb49f2f157678f03a89d081c783d9e63324564 تولید شد.

نتایج Inventory:
- StartRequest: متغیر workerClock را می‌خواند؛ requestPreLockValid' را می‌نویسد؛ workerClock را با UNCHANGED ثابت نگه می‌دارد.
- ApplyProtectedTransition و RejectProtectedTransition: هر دو متغیر پنهان را از طریق Closure مربوط به Guard محافظت‌شده می‌خوانند؛ هیچ‌کدام را نمی‌نویسند؛ هر دو را با UNCHANGED ثابت نگه می‌دارند.
- SetWorkerClockSkew: workerClock را می‌خواند و می‌نویسد؛ requestPreLockValid را با UNCHANGED ثابت نگه می‌دارد.
- ده خانواده Action دیگر، خارج از UNCHANGED هیچ Read یا Write روی State پنهان ندارند؛ هر دو متغیر پنهان در آن‌ها با UNCHANGED ثابت می‌مانند.
- از میان ۱۷ Invariant منتخب A0، فقط TypeOK هر دو متغیر پنهان را می‌خواند. ۱۶ Invariant منتخب دیگر هیچ Read یا Write روی State پنهان ندارند.

این نتیجه از تطبیق واژگانی نام‌ها قوی‌تر است؛ زیرا ارجاع‌ها به UIDهای معنایی SANY حل شده و Closure توابع کمکی به‌صورت معنایی پیمایش می‌شود. بااین‌حال، این هنوز Inventory است، نه Proof: کامل‌بودن Hidden Extension، هم‌ارزی Enabledness، تطبیق مجموعه Successorها، حفظ TypeOK یا Soundness مربوط به VIEW را اثبات نمی‌کند. تخصص Mutation = "none" برای شاخه‌های شرطی HeartbeatGuard همچنان تعهد اثباتی مستقل است. اعتبارسنجی XML Schema در حالت آفلاین مستندشده Exporter انجام نمی‌شود؛ Well-formedness خروجی XML جداگانه بررسی می‌شود.

## ۱۱. کاندیدهای فاکتوری‌بندی خانواده‌های Action (بازبینی Source؛ هنوز اثبات نشده)

Inventory حاصل از SANY، کار اثبات را به سه الگوی استثنایی و ده امتداد ساده از نوع Stuttering محدود می‌کند. موارد زیر تجزیه پیشنهادی مبتنی بر Source هستند، نه قضیه پذیرفته‌شده.

۱. **StartRequest (A01؛ خطوط ۱۳۵ تا ۱۶۴ در A0).** تنها Write مربوط به State پنهان، requestPreLockValid' است. سمت راست آن مقایسه Boolean برابر persistenceTime + workerClock[w] < leaseExpiry است؛ خود workerClock با UNCHANGED ثابت می‌ماند. Guardها و Updateهای قابل‌مشاهده فیلدهای Request به هیچ‌یک از دو متغیر پنهان وابسته نیستند. TypeOK دامنه Integer برای persistenceTime و leaseExpiry، تابعی از Workers به بازه ۱- تا ۱+ برای workerClock و دامنه Boolean برای requestPreLockValid تعیین می‌کند (خطوط ۵۵۴ تا ۵۷۰). امتداد سازنده پیشنهادی: workerClock را حفظ کنیم و requestPreLockValid' را برابر نتیجه همان مقایسه قرار دهیم. تعهد باقی‌مانده، اثبات دقیق استقلال Guard/Update قابل‌مشاهده و TypeOK مقصد است.

۲. **Protected Transitions (A08–A09؛ خطوط ۴۰۱ تا ۴۱۶، ۴۵۱ تا ۴۵۶ و ۴۶۷ تا ۵۲۶ در A0).** تنها Readهای Source از State پنهان از طریق HeartbeatGuard رخ می‌دهند. تحت Baseline پین‌شده با Mutation = "none"، هر سه شرط مربوط به prelock_time، worker_clock و expired_heartbeat نادرست‌اند؛ بنابراین IF تو‌در‌تو به LeaseGuard(persistenceTime) می‌رسد و شاخه‌های دیگر غیرفعال می‌شوند. هر دو Action، workerClock و requestPreLockValid را با UNCHANGED حفظ می‌کنند. امتداد پیشنهادی: h' = h. بااین‌حال باید ساده‌سازی شرطی تحت Config دقیق و وابستگی قابل‌مشاهده‌بودن سایر Guardها/Updateها اثبات شود.

۳. **SetWorkerClockSkew (A13؛ خطوط ۳۶۹ تا ۳۷۶ در A0).** تنها متغیر به‌روزشده، workerClock پنهان است؛ requestPreLockValid و تمام ۲۹ متغیر قابل‌مشاهده UNCHANGED هستند. برای w در Workers و skew در بازه ۱- تا ۱+، Update از نوع EXCEPT دامنه تابعی TypeOK را حفظ می‌کند. Projection پیشنهادی: گام Stuttering که با TLA stuttering قابل‌تطبیق است.

۴. **ده خانواده Action دیگر.** Inventory معنایی SANY هیچ Read پنهان یا Write با Prime را خارج از UNCHANGED گزارش نمی‌کند؛ هر دو متغیر پنهان ثابت می‌مانند. امتداد پیشنهادی: h' = h. بااین‌حال Guardها، دامنه پارامترها و Updateهای قابل‌مشاهده هر Action همچنان باید در بررسی فاکتوری‌بندی تأیید شوند.

پیاده‌سازی Proof بعدی باید ساده‌سازی محلی HeartbeatGuard و دو لم Hidden Extension برای StartRequest و SetWorkerClockSkew را صوری کند. هنوز نباید Config واقعی VIEW برای پروتکل ایجاد شود.
