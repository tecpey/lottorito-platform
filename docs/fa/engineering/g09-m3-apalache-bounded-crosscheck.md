# اعتبارسنجی نمادین محدود Apalache برای G09 M3

**شناسه سند:** LOT-G09-M3-APALACHE-CROSSCHECK
**نسخه:** 0.1.0
**وضعیت:** تحقیق آزمایشی — در انتظار اجرای اولیه

## هدف

اجرای یک بررسی مستقل نمادین و محدود برای ایمنی روی دو سیستم انتقال Canonical و Reduced در G09 M3 که در بررسی TLC استفاده شده‌اند. این بررسی ابزار تشخیصی مکمل است و جایگزین TLC، TLAPS یا اثبات projection congruence نیست.

## هویت ابزار

- نسخه Apalache: v0.63.0
- فایل انتشار: apalache-0.63.0.tgz
- SHA-256: a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- محیط: Runner با Ubuntu 24.04؛ نسخه اصلی Java باید حداقل 17 باشد و نسخه دقیق ثبت می‌شود.
- SMT backend: موتور پیش‌فرض Z3 در Apalache؛ بدون override کردن encoding آزمایشی.
- مرجع هویت انتشار: متادیتای رسمی Release در GitHub پروژه Apalache.

## چرا Wrapper مستقل لازم است؟

مدل منبع شامل فرض زیر است:

~~~tla
ASSUME
    /\ Cardinality(Workers) = 2
    /\ LeaseDuration = 2
    /\ Mutation \in Mutations
~~~

مستندات قابلیت‌های پشتیبانی‌شده Apalache تصریح می‌کند که ASSUME parse می‌شود، اما قیود آن به SMT solver منتقل نمی‌شوند. بنابراین parse شدن ماژول Canonical به‌تنهایی تضمین نمی‌کند که تحلیل روی همان نمونه پارامتری موردنظر انجام شده باشد.

دو ماژول Wrapper مستقل، مقداردهی ثابت‌های ApalacheConstInit را صریحاً تعریف می‌کنند:

- Workers = {"W0", "W1"}
- LeaseDuration = 2
- Mutation = "none"
- قیود دامنه محدود اصلی نیز دوباره به‌صورت constraint درج شده‌اند.

مدل اصلی و عبارت ASSUME آن بدون تغییر باقی می‌مانند. مقداردهی ثابت‌ها فقط برای اجرای Apalache است.

## چه چیزی بررسی می‌شود؟

هر دو Wrapper از گزاره ترکیبی یکسان ApalacheInvariant استفاده می‌کنند که شامل موارد زیر است:

- TypeOK و VisibleLifecycleInvariant
- سازگاری درخواست/قفل و مالکیت یکتای Claim
- مجازبودن Mutationهای پذیرفته‌شده و حسابداری شکست Guard
- invariantهای Lease، Generation، Claim Token، Claim Event و توالی رویدادهای Lifecycle.

Wrapper مدل Canonical، Next را بررسی می‌کند و Wrapper مدل Reduced، ReducedNext را. هر دو از ثابت‌ها، مجموعه invariantها، طول محدود ۶، نسخه Apalache و SMT backend یکسان استفاده می‌کنند.

طول ۶ انتخاب شده، چون یک مسیر نماینده کوتاه می‌تواند Claim را انجام دهد، درخواست محافظت‌شده را شروع کند، قفل Serialization را بگیرد و Mutation محافظت‌شده پذیرفته‌شده را ثبت کند. بااین‌حال، این فقط یک کران محدود است: پیدا نشدن ضدنمونه تا شش انتقال، اثبات ایمنی نامحدود یا هم‌ارزی نیست.

## قواعد تفسیر نتایج

- شکست Parse یا Type-check: ناسازگاری ابزار یا مشخصات؛ باید نخستین Pass شکست‌خورده طبقه‌بندی شود.
- Counterexample: Trace کامل بررسی و توالی Action آن با شواهد TLC و TLAPS مقایسه می‌شود. خطای Solver یا Tool نباید خودکار به‌عنوان نقص منطقی تفسیر شود.
- Timeout یا اتمام منابع: نتیجه INCONCLUSIVE است.
- اجرای محدود موفق: فقط این عبارت مجاز است: **تا طول ۶ برای این نمونه ثابت پارامتری، ضدنمونه‌ای پیدا نشد.**
- یکسان‌بودن نتیجه محدود Canonical و Reduced، projection congruence، stuttering equivalence یا صحت نامحدود را ثابت نمی‌کند. این ادعاها همچنان به اثبات مستقل TLAPS متکی هستند.

## ملاحظه عملکرد

مدل فعلی از Cardinality مجموعه‌ها و گزاره‌های کمّی روی History Setها استفاده می‌کند. مستندات Apalache هشدار می‌دهد که Cardinality(S) ممکن است برای مجموعه‌ای با اندازه n، قیود SMT از مرتبه O(n^2) ایجاد کند. بنابراین این اجرای نخست برای سنجش سازگاری و ایمنی محدود است، نه مسابقه عملکرد Apalache در برابر TLC. برای گرفتن نتیجه سبز، invariantهای تاریخچه‌ای را ساده یا حذف نمی‌کنیم.

## بازتولیدپذیری و Artifactها

Workflow موارد زیر را ثبت می‌کند:

- Git checkout دقیق و SHA منبع Canonical
- SHA-256 فایل انتشار Apalache و نسخه Java
- هش Wrapperها و فایل‌های منبع
- خط فرمان دقیق، طول محدود و SMT backend پیش‌فرض
- زمان اجرا، معیارهای CPU/RSS، لاگ‌ها و خروجی میانی Apalache.

Workflow روی Branch مستقل research/g09-m3-apalache-crosscheck قرار دارد. این کار PR شماره ۱۱۰، مدل Canonical، کد Production یا وضعیت Deployment را تغییر نمی‌دهد.

## وضعیت فعلی

دو تلاش نخست CI پیش از Parse یا Type-check متوقف شدند: Apalache نسخه 0.63.0 به پشتیبانی Bytecode جاوای ۲۱ نیاز دارد، درحالی‌که Runner ابتدا Java 17 ارائه می‌کرد. تلاش نخست برای نصب Runtime نیز رشته SemVer چهارقسمتی را نپذیرفت. سپس Workflow اصلاح شد تا از Action نسخه v5.0.0 با SHA ثابت و انتخابگر سازگار SemVer برای Temurin 21.0.13 استفاده کند. اجرای اصلاح‌شده در انتظار نتیجه است. تا تکمیل Parse، Type-check، بررسی‌های محدود و تطبیق هش Artifact، هیچ نتیجه‌ای درباره مدل ادعا نمی‌شود.
