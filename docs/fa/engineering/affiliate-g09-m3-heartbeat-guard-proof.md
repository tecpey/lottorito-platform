# اثبات تخصصی‌سازی HeartbeatGuard در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**نسخه:** ۰.۱.۱۰  
**وضعیت:** Guard، فاکتوری‌بندی چهار خانواده Action و سه نتیجه حفظ TypeOK کامل به‌صورت مکانیکی اثبات شدند؛ Projection Congruence کلی همچنان باز است

## ۱. هدف و مرز Source

این ماژول همراه، یک تعهد اثباتی کوچک از G09 M3 را جدا می‌کند: تحت ثابت Baseline پین‌شده با مقدار Mutation = "none"، عملگر HeartbeatGuard با یک Guard صرفاً قابل‌مشاهده برابر است. این ماژول، مدل دقیق A0 را Extend می‌کند و مدل Canonical را تغییر نمی‌دهد.

ماژول Source: formal/G09M3WorkerLeaseGeneration.tla  
Blob منبع A0: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a  
ماژول Proof: formal/G09M3HeartbeatGuardSpecializationProof.tla

## ۲. قضیه

ماژول همراه فرض Mutation = "none" را اعمال می‌کند و عملگر زیر را تعریف می‌کند:

\[
\begin{aligned}
HeartbeatGuardVisible(w) \equiv {}&
OwnerGuard(w) \land ExpectedStateGuard("claimed") \\
&\land workState = "claimed" \\
&\land GenerationGuard(requestGeneration) \\
&\land TokenGuard(requestToken) \\
&\land LifecycleGuard(requestLifecycle) \\
&\land TenantGuard(requestTenant) \\
&\land InstallationGuard(requestInstallation) \\
&\land LeaseGuard(persistenceTime)
\end{aligned}
\]

قضیه اول:

\[
\forall w \in Workers:\quad
HeartbeatGuard(w)=HeartbeatGuardVisible(w)
\]

ماژول همراه همچنین ProtectedTransitionGuardVisible را تعریف می‌کند که فقط شاخه heartbeat را با HeartbeatGuardVisible جایگزین می‌کند و شاخه‌های complete/retry/park/OTHER را از A0 بدون تغییر نگه می‌دارد. قضیه دوم:

\[
\forall w \in Workers:\quad
ProtectedTransitionGuard(w)=ProtectedTransitionGuardVisible(w)
\]

هر دو، تساوی در سطح State برای تمام مقداردهی‌های State و تمام Workerهای عضو Workers هستند و فقط به ثابت دقیق Baseline وابسته‌اند. این قضیه‌ها به Stateهای قابل‌دسترسی از Init محدود نیستند.

## ۳. دلیل اعتبار تخصصی‌سازی

تعریف Source برای HeartbeatGuard سه شاخه وابسته به Mutation دارد:

- اگر Mutation = "prelock_time" باشد، requestPreLockValid انتخاب می‌شود.
- اگر Mutation = "worker_clock" باشد، عبارت LeaseGuard(persistenceTime + workerClock[w]) انتخاب می‌شود.
- اگر Mutation = "expired_heartbeat" باشد، نتیجه TRUE است.

تحت Mutation = "none" هر سه شرط نادرست‌اند؛ بنابراین شاخه نهایی یعنی LeaseGuard(persistenceTime) انتخاب می‌شود. سایر شروط Guard بدون تغییر از تعریف Source حفظ شده‌اند.

قضیه اول استقلال State پنهان را برای HeartbeatGuard مشخص می‌کند: در تعریف HeartbeatGuardVisible نه workerClock و نه requestPreLockValid حضور ندارند. قضیه دوم این تخصصی‌سازی را از طریق Operator مربوط به Dispatch عملیات درخواست گسترش می‌دهد؛ شاخه‌های غیر heartbeat بدون تغییر حفظ می‌شوند.

## ۴. دروازه اعتبارسنجی مکانیکی

Workflow اختصاصی از این اجزا استفاده می‌کند:

- JAR مربوط به TLA+ Tools v1.7.4 / TLC 2.19 با SHA-256 برابر 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88؛ صرفاً برای استخراج ماژول استاندارد منطبق TLC.tla.
- نسخه Rolling از TLAPS با نام 1.6.0-pre؛ SHA-256 آرشیو Linux x86-64 برابر 69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7.
- اجرای tlapm --strict --toolbox 0 0 تا تعهد اثبات‌نشده باعث شکست Job شود.
- یک قضیه عمداً نادرست به‌عنوان Negative Control: CI الزام می‌کند اجرای strict دقیقاً با Exit Code برابر `10` خاتمه یابد، دقیقاً یک Obligation داشته باشد و نشانه صریح `reason:false` ثبت کند؛ صرف Timeout برای قبولی کافی نیست.
- Proof مثبت باید با کد صفر خاتمه یابد و دقیقاً سه Obligation تولیدشده گزارش کند: دو مورد با وضعیت `proved` توسط SMT و یک مورد با وضعیت `trivial`؛ هیچ Obligation نباید failed باشد.

استفاده از Strict اهمیت دارد. Issue Tracker رسمی TLAPS ثبت کرده است که بعضی اجراهای معمول در نسخه‌های قدیمی و حتی Rolling ممکن بود با وجود شکست Proof، Exit Code صفر برگردانند؛ حالت --strict در نسخه Rolling این خطر اتوماسیون را برطرف می‌کند. Negative Control نیز رفتار خود دروازه را می‌سنجد. Artifact اجرای دقیق اولیه، Exit Code برابر ۱۰ و نشانه `reason:false` را ثبت کرده است؛ در Hardening بعدی CI، هر دو مقدار دقیقاً مطالبه می‌شوند و هر Exit غیرصفر به‌تنهایی کافی نیست. اجرای مجدد این دروازه سخت‌گیرانه روی Workflow به‌روزشده در جریان است و تا تکمیل اجرای جدید روی Head دقیق، PASS محسوب نمی‌شود.

صفحه رسمی نصب Linux، آرشیو Rolling نسخه 1.6.0 را Relocatable معرفی کرده و نیازهای Runtime مربوط به Z3 همراه آن را توضیح می‌دهد. CI از Ubuntu 24.04 استفاده می‌کند و پیش از اجرا Digest آرشیو را کنترل می‌کند.

## ۵. شواهد Proof روی Head دقیق

Workflow مربوط به PR روی Head دقیق در تاریخ ۲۰۲۶-۱۲-۱۸ موفق شد:

- PR شماره ۱۰۶؛ Head دقیق اجرای Proof برابر `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1`.
- Workflow Run شماره `50364938363` (با Trigger از Push روی Commit دقیق شاخه): موفق؛ Job با عنوان TLAPS local proof and strict-gate negative control کامل شد.
- Artifact شماره `17257650681`؛ SHA-256 فایل ZIP برابر `06f2487b79c7fdb0112a93ae9c749d980222f3088ad1ad70768b1cf7ce8bdc2e`.
- هویت Checkout: SHA مورد انتظار و SHA واقعی هر دو برابر `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1` هستند.
- Documentation Governance در Run شماره `50364950764` روی همین Head موفق شد.
- قضیه‌های مثبت: در مجموع ۳ Obligation تولید شد؛ ۲ مورد توسط SMT با وضعیت `proved` و یک مورد با وضعیت `trivial` بسته شد. TLAPS عبارت `All 3 obligations proved` را گزارش کرد.
- Negative Control حالت Strict: دقیقاً یک Obligation طبق انتظار شکست خورد؛ Exit Code حالت Strict برابر `10` و نشانه `reason:false` ثبت شد.
- Build مربوط به TLAPS با شناسه `342a744`؛ SHA-256 آرشیو پین‌شده برابر `69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7`.
- Blob منبع A0 همچنان `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a` است؛ SHA-256 فایل Source برابر `590d754b68aae5584127a280cd85810e7675614457d7a7ce734abaa1b97b1535` و SHA-256 فایل Proof برابر `d6b762057cdb5de54e36b612c81952a75fdfbe125b5aa60da15d9da4d2a12b92` است.

اولین تلاش Proof به‌درستی شکست خورد، زیرا فرض Baseline در سطح Module تعریف شده بود و وارد Context مربوط به ASSUME/PROVE قضیه نشده بود. انتقال فرض به داخل قضیه، آن را به‌صورت صریح وارد Obligation کرد. اجرای بعدی نیز نبودن Binding متغیر محیطی Checkout SHA در سطح Job را آشکار کرد؛ Workflow اصلاح شد و سپس با کنترل هویت Checkout دقیق دوباره اجرا شد. یک تلاش CI دیگر در ابتدا دو Obligation کل را انتظار داشت؛ اما Proof Manager به‌درستی سه مورد تولید کرد (دو مورد اثبات‌شده توسط SMT و یک تعهد وابستگی با وضعیت trivial). دروازه CI برای همین توزیع دقیق اصلاح شد. هیچ‌یک از این اجراهای ناموفق به‌عنوان PASS محاسبه نشده‌اند.

## ۶. شواهد فاکتوری‌بندی Actionهای محافظت‌شده

ماژول همراه دوم، `formal/G09M3ProtectedActionFactorizationProof.tla`، رابطه‌های Projected را تعریف می‌کند که فقط شامل ۲۹ متغیر قابل‌مشاهده هستند. TLAPS برای هر دو Action محافظت‌شده تجزیه دقیق زیر را اثبات می‌کند:

- `ApplyProtectedTransition(w) = ApplyProtectedTransitionProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>`
- `RejectProtectedTransition(w) = RejectProtectedTransitionProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>`

بدنه Projected هر Action به‌صورت مستقل با بدنه Source مقایسه شد؛ پس از یکسان‌سازی جایگزینی Guard و حذف Tuple مربوط به `UNCHANGED`، هسته قابل‌مشاهده از نظر متنی یکسان بود و هیچ‌یک از دو بدنه Projected به متغیر پنهان ارجاع نداشت. سپس Proof مکانیکی، برابری دقیق Actionها را بررسی کرد؛ بنابراین نتیجه صرفاً متکی به مقایسه متنی نیست.

شواهد اجرای دقیق:
- Commit برابر `499d9efcee6fd4be73eed297d6bb07f3218001bc`؛ اجرای TLAPS با Run شماره `50367054270` و تطبیق هویت Checkout موفق شد.
- Artifact شماره `17257962424`؛ SHA-256 فایل ZIP برابر `e1a9da9187807608552debe0cf2209292d81fb33aa465d546aaffa14d40acf68`.
- SHA-256 ماژول Action برابر `e9bbd370798afef56b748967e0e2597b4f5be22cb24dfc1d530446686c5084cb`.
- هر چهار Obligation مربوط به Proof سطح Action بسته شدند: دو مورد SMT-proved و دو مورد trivial. ماژول Guard در همان اجرا نتیجه سه Obligation خود را حفظ کرد (دو SMT-proved و یک trivial).
- Negative Control با Exit Code حالت Strict برابر ۱۰ خاتمه یافت و نشانه `reason:false` را ثبت کرد.

دروازه CI با شمارش دقیق نیز روی Head به‌روزشده موفق شد:
- Commit برابر `7613cca98528d6cbaf5c3ee90b5af09c5e7d158e`؛ اجرای TLAPS با Run شماره `50367313297` موفق شد و SHA مورد انتظار و واقعی Checkout برابر بود.
- Artifact شماره `17258341841`؛ SHA-256 فایل ZIP برابر `2c53716423510e9b305a64f568c148572778b70cb8ebe7a133de142c5631e512`.
- دروازه دقیقاً ۴ Obligation سطح Action (۲ SMT-proved و ۲ trivial)، دقیقاً ۳ Obligation سطح Guard (۲ SMT-proved و ۱ trivial) و Negative Control با Exit Code دقیق ۱۰، یک Obligation و شاهد `reason:false` را مطالبه و تأیید کرد. Manifest فایل Artifact هر سه مقدار SHA-256 مربوط به Source/Proof را ثبت کرده است.

## ۷. اثبات‌های StartRequest و SetWorkerClockSkew

دو خانواده مهم دیگر از Actionهای دارای State پنهان نیز اکنون به‌صورت مکانیکی بسته شده‌اند.

**StartRequest**
- فاکتوری‌بندی: `StartRequest(w,op) = StartRequestProjected(w,op) /\\ UNCHANGED workerClock /\\ requestPreLockValid' = (persistenceTime + workerClock[w] < leaseExpiry)`.
- تمایز حیاتی: امتداد پنهان به مقدار فعلی `workerClock` وابسته است؛ رابطه Projected قابل‌مشاهده از هر دو متغیر پنهان مبدأ مستقل است. لازم نیست Update پنهان از State پنهان مستقل باشد.
- یک قضیه جداگانه مؤلفه‌های پنهان TypeOK را اثبات می‌کند و قضیه سوم، حفظ کامل `TypeOK` توسط `StartRequest` را در تمام دامنه تعریف‌شده `Mutation` اثبات می‌کند.
- Run دقیق شماره `50369208466` روی Commit برابر `0cde148d8806338dd54a49083f8ce48657d899e1`: هر ۳ Obligation با SMT اثبات شدند.
- SHA-256 ماژول برابر `8188f82d0b4523f240bff94cde75daa1a86cdffb47f705f5be2b7a52386f1de1`.

**SetWorkerClockSkew**
- فاکتوری‌بندی: `SetWorkerClockSkew(w,skew) = SetWorkerClockSkewProjected(w,skew) /\\ workerClock' = [workerClock EXCEPT ![w] = skew] /\\ UNCHANGED requestPreLockValid`.
- `SetWorkerClockSkewProjected` دقیقاً یک Action از نوع Stuttering روی ۲۹ متغیر قابل‌مشاهده است.
- قضیه جداگانه حفظ کامل `TypeOK` را اثبات می‌کند؛ از جمله دامنه/برد تابع به‌روزشده workerClock و Boolean باقی‌ماندن requestPreLockValid که بدون تغییر می‌ماند.
- همان Run دقیق شماره `50369208466`: هر ۲ Obligation با SMT اثبات شدند.
- SHA-256 ماژول برابر `d6da89b1f1582085e564b9fbd5e14b4413b063a470fefd4e7c24acc8f13f7a4e`.

Artifact مشترک: `17259360822`؛ SHA-256 فایل ZIP برابر `4f67d071a2f6c0749f466aec6b58daefa7c1cf13280fe08c8543e07a3d1726fc`. Manifest هویت Checkout دقیق و Hash ماژول‌های Guard، Apply/Reject، StartRequest و SetWorkerClockSkew را تأیید می‌کند. Negative Control حالت Strict همچنان به Exit Code برابر `10`، یک Obligation و نشانه `reason:false` مقید است.

## ۷. دامنه Proof و محدودیت‌ها

نتایج پذیرفته‌شده، تساوی شرطی HeartbeatGuard و ProtectedTransitionGuard در سطح State و نیز فاکتوری‌بندی دقیق رابطه قابل‌مشاهده/امتداد پنهان برای ApplyProtectedTransition و RejectProtectedTransition را تحت Mutation=none اثبات می‌کنند؛ اما موارد زیر را ثابت نمی‌کنند:
- Hidden Extension و رابطه Projected برای StartRequest؛
- Stuttering قابل‌مشاهده و حفظ TypeOK برای SetWorkerClockSkew؛
- فاکتوری‌بندی ده خانواده Action باقی‌مانده؛
- Projection Congruence برای همه Actionها؛
- Refinement از A0 به A2؛
- Soundness یک VIEW واقعی در TLC؛
- بهبود Performance یا آمادگی Production.

هیچ مدل Canonical، Config پایه TLC، Invariant مربوط به TypeOK، Invariant مربوط به A2TypeOK، رابطه Refinement یا Negative Control مربوط به Clock Skew تغییر نمی‌کند.

## ۸. تعهدهای اثباتی بعدی

گام بعدی بستن ده خانواده Action باقی‌مانده با رابطه‌های Projected پین‌شده به Source و فاکتوری‌بندی دقیق امتداد پنهان h'=h است. هم‌زمان باید حفظ کامل TypeOK برای ApplyProtectedTransition و RejectProtectedTransition اثبات شود؛ فاکتوری‌بندی Action آن‌ها قبلاً اثبات شده، اما این نتیجه به‌تنهایی قضیه حفظ TypeOK نیست. سپس استدلال Congruence همه Actionها با قیود TypeOK مبدأ و مقصد ترکیب شود؛ TypeOK/A2TypeOK و Refinement از A0 به A2 باید Full-state باقی بمانند و فقط پس از آن می‌توان VIEW واقعی پروتکل را بررسی کرد.

## منابع

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287
