# اثبات تخصصی‌سازی HeartbeatGuard در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**نسخه:** ۰.۱.۷  
**وضعیت:** دو تخصصی‌سازی محلی Guard روی Head دقیق اثبات مکانیکی شدند؛ Proof سطح Action باز است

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

## ۶. دامنه Proof و محدودیت‌ها

نتیجه پذیرفته‌شده تساوی شرطی HeartbeatGuard در سطح State و انتقال آن به ProtectedTransitionGuard را اثبات می‌کند؛ اما موارد زیر را ثابت نمی‌کند:
- فاکتوری‌بندی کامل ApplyProtectedTransition یا RejectProtectedTransition؛
- کامل‌بودن Hidden Extension برای StartRequest؛
- حفظ TypeOK در SetWorkerClockSkew؛
- Projection Congruence برای همه Actionها؛
- Refinement از A0 به A2؛
- Soundness یک VIEW واقعی در TLC؛
- بهبود Performance یا آمادگی Production.

هیچ مدل Canonical، Config پایه TLC، Invariant مربوط به TypeOK، Invariant مربوط به A2TypeOK، رابطه Refinement یا Negative Control مربوط به Clock Skew تغییر نمی‌کند.

## ۷. تعهد اثباتی بعدی

از این دو لم Guard به‌عنوان مقدمات محلی در اثبات مستقل فاکتوری‌بندی ApplyProtectedTransition و RejectProtectedTransition استفاده می‌شود. Logها و Artifact اجرای دقیق با Run شماره 50364938363 بررسی شدند و رفتار هر دو قضیه مثبت و Negative Control حالت Strict مطابق انتظار بود. Hash فایل‌های Source و Proof در Artifact با مقادیر ثبت‌شده در بالا تطبیق دارند. گام بعدی فاکتوری‌بندی سطح Action است: اثبات Updateهای قابل‌مشاهده در مبدأ و مقصد برای ApplyProtectedTransition و RejectProtectedTransition، استفاده از دو لم Guard به‌عنوان مقدمه و بستن تعهدهای Hidden-state Extension/UNCHANGED با اتکا به Inventory وابستگی حل‌شده توسط SANY. تخصصی‌سازی ProtectedTransitionGuard قبلاً اثبات شده و نباید دوباره به‌عنوان تعهد باز ثبت شود. Proof باید رابطه Projection قابل‌مشاهده را از Stutter صریح State پنهان در Action کامل (`workerClock' = workerClock` و `requestPreLockValid' = requestPreLockValid`) جدا کند؛ امتداد پنهان یک تعهد شاهد است، نه مجوز نگه‌داشتن خاموش متغیرهای پنهان در رابطه Projection.

## منابع

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287
