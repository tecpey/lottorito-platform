# اعتبارسنجی نمادین محدود Apalache برای G09 M3

**شناسه سند:** LOT-G09-M3-APALACHE-CROSSCHECK
**نسخه:** 0.2.1
**وضعیت:** بررسی محدود تکمیل شد؛ شواهد صرفاً محدود

## هدف

اجرای یک بررسی مستقل نمادین و محدود برای ایمنی روی دو سیستم انتقال Canonical و Reduced در G09 M3 که در بررسی TLC استفاده شده‌اند. این بررسی ابزار تشخیصی مکمل است و جایگزین TLC، TLAPS یا اثبات projection congruence نیست.

## هویت ابزار

- نسخه Apalache: v0.63.0
- فایل انتشار: apalache-0.63.0.tgz
- SHA-256: a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- محیط: Runner با Ubuntu 24.04؛ Eclipse Temurin Java نسخه 21.0.13.1 (نسخه دقیق ثبت شده است).
- نصب Runtime: actions/setup-java نسخه v5.0.0 با commit ثابت dded0888837ed1f317902acf8a20df0ad188d165.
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

Apalache برای متغیرهای حالت به Type Annotation صریح نیاز دارد. برای حفظ مدل Canonical به‌صورت byte-for-byte، Workflow از یک Mirror مستقل در مسیر formal/apalache استفاده می‌کند. Mirror ماژول Worker فقط Commentهای @type را اضافه می‌کند؛ CI این خطوط را حذف و نتیجه را با منبع Canonical به‌صورت بایتی مقایسه می‌کند. سه ماژول واردشده دیگر نیز نسخه‌های byte-for-byte هستند و CI آن‌ها را تطبیق می‌دهد. Git blob منبع Canonical همچنان 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a است.

## چه چیزی بررسی می‌شود؟

هر دو Wrapper از گزاره ترکیبی یکسان ApalacheInvariant استفاده می‌کنند که شامل موارد زیر است:

- TypeOK و VisibleLifecycleInvariant
- سازگاری درخواست/قفل و مالکیت یکتای Claim
- مجازبودن Mutationهای پذیرفته‌شده و حسابداری شکست Guard
- invariantهای Lease، Generation، Claim Token، Claim Event و توالی رویدادهای Lifecycle.

Wrapper مدل Canonical، Next را بررسی می‌کند و Wrapper مدل Reduced، ReducedNext را. هر دو از ثابت‌ها، مجموعه invariantها، طول محدود ۶، نسخه Apalache و SMT backend یکسان استفاده می‌کنند.

Invariant اصلی LifecycleEventSequenceComplete از بازه عددی پویا 1..N استفاده می‌کند که Apalache نسخه 0.63.0 فعلاً آن را نمی‌پذیرد. Wrapper مخصوص Apalache از صورت معادل استفاده می‌کند: اگر N برابر مجموع Cardinality دو مجموعه رویداد باشد، مجموعه شناسه‌های توالی باید Cardinality برابر N داشته باشد و هر شناسه در بازه 1 تا N قرار بگیرد. مجموعه‌ای شامل N عدد صحیح که زیرمجموعه این بازه باشد، الزاماً برابر کل بازه است. Predicate اصلی Canonical بدون تغییر باقی می‌ماند و این بازنویسی فقط در Wrapperهای Apalache وجود دارد.

طول ۶ انتخاب شده، چون یک مسیر نماینده کوتاه می‌تواند Claim را انجام دهد، درخواست محافظت‌شده را شروع کند، قفل Serialization را بگیرد و Mutation محافظت‌شده پذیرفته‌شده را ثبت کند. بااین‌حال، این فقط یک کران محدود است: پیدا نشدن ضدنمونه تا شش انتقال، اثبات ایمنی نامحدود یا هم‌ارزی نیست.

## اجرای تأییدشده

- Workflow run: 50638817854
- Checkout دقیق: 2c361706354e01e6dccdcb047e9c257b58fbc66d
- Canonical A0 source blob: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a
- Artifact ID: 17371226246
- SHA-256 فایل Artifact: f2f354e31371454857bcb0fc1fa65ff27ec9ab76646ee6ddc0502bc4258ba92b
- Canonical: خروجی 0؛ NoError تا طول محاسباتی ۶؛ زمان 7.98 ثانیه؛ حداکثر RSS برابر 545,764 KiB.
- Reduced: خروجی 0؛ NoError تا طول محاسباتی ۶؛ زمان 8.07 ثانیه؛ حداکثر RSS برابر 568,444 KiB.
- هر دو اجرا Type-check را گذراندند و ۱۰۵ Verification Condition تولید کردند.

این‌ها دو بررسی محدود موفق هستند، نه اثبات نامحدود. زمان‌های ثبت‌شده صرفاً تشخیصی‌اند و نباید به‌عنوان مقایسه عملکرد Canonical و Reduced تفسیر شوند.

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

Documentation Governance برای این Branch در [اجرای Push شماره 50639375141](https://github.com/tecpey/lottorito-platform/actions/runs/50639375141) و [اجرای PR شماره 50639379316](https://github.com/tecpey/lottorito-platform/actions/runs/50639379316) موفق شد.

مراجع رسمی: [قابلیت‌های پشتیبانی‌شده Apalache](https://apalache-mc.org/docs/apalache/features.html)، [راهنمای Type Annotation](https://apalache-mc.org/docs/HOWTOs/howto-write-type-annotations.html) و [مرور Bounded Checking](https://apalache-mc.org/docs/apalache/index.html).

## وضعیت فعلی

تلاش‌های اولیه سه ناسازگاری را آشکار و اصلاح کردند: باینری Apalache به Java 21 نیاز داشت؛ Apalache به Type Annotation صریح نیاز داشت؛ و بازه عددی پویا در منبع به بازنویسی معادل مخصوص Wrapper نیاز داشت. اجرای نهایی کنترل برابری Mirror، Parse، Type-check و هر دو بررسی محدود را با موفقیت گذراند. برای هیچ‌یک از دو مدل تا طول ۶ ضدنمونه‌ای پیدا نشد. این شواهد همچنان محدود هستند.
