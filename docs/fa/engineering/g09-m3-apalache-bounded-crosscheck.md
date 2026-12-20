# اعتبارسنجی نمادین محدود Apalache برای G09 M3

**شناسه سند:** LOT-G09-M3-APALACHE-CROSSCHECK
**نسخه:** 0.2.6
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

## اجرای تأییدشده و کنترل‌های منفی

[اجرای نهایی Workflow شماره 50639629007](https://github.com/tecpey/lottorito-platform/actions/runs/50639629007) از موارد زیر استفاده کرد:
- Checkout دقیق: 5dc7763e3f671a5f07d499d0184b7c0b1be72f2b
- Canonical A0 source blob: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a
- Artifact ID: 17371162633
- SHA-256 فایل Artifact: 64122c551e47c292fb3579fba17c7e0ee763b7d2a04a38ee92794422f9d82cba
- Apalache v0.63.0، با SHA-256 انتشار a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- Eclipse Temurin Java 21.0.13.1؛ setup-java نسخه v5.0.0 با commit ثابت.

### حالت پایه: Mutation = none، طول ۶

| مورد | نتیجه | زمان | حداکثر RSS |
|---|---|---:|---:|
| Canonical Next | NoError تا طول ۶ | 11.45s | 545,132 KiB |
| ReducedNext | NoError تا طول ۶ | 11.10s | 557,276 KiB |

هر دو Parse و Type-check را گذراندند و هرکدام ۱۰۵ Verification Condition تولید کردند. این نتایج محدود هستند؛ نه اثبات نامحدود و نه مقایسه عملکرد.

### کنترل منفی: Mutation = worker_clock، طول ۱۰

| مورد | نتیجه | زمان | حداکثر RSS |
|---|---|---:|---:|
| Canonical Next | ضدنمونه پیدا شد (خروجی ۱۲) | 31.75s | 505,136 KiB |
| ReducedNext | NoError تا طول ۱۰ | 59.70s | 588,692 KiB |

ضدنمونه Canonical ساعت Worker شماره W1 را از صفر به منفی یک تغییر می‌دهد؛ سپس زمان Persistence را به ۲ می‌رساند، درحالی‌که انقضای Lease نیز ۲ است؛ در ادامه Heartbeat پذیرفته می‌شود. رکورد acceptedHistory زمان پذیرش ۲ و زمان انقضای Lease برابر ۲ دارد؛ بنابراین شرط strict یعنی acceptanceTime < leaseExpiry برقرار نیست. این وضعیت بندهای اعتبار Lease در EveryAcceptedMutationWasAuthorized و LeaseNeverRenewedAfterExpiry را نقض می‌کند.

اجرای محدود Reduced این witness را پیدا نمی‌کند، چون ReducedNext کنش SetWorkerClockSkew را حذف کرده است. نتیجه NoError فقط تا طول ۱۰ معتبر است و نبود ضدنمونه در عمق‌های بیشتر را ثابت نمی‌کند. این واگرایی موردانتظار در کنترل منفی، دلیل مستقلی برای خارج نگه‌داشتن worker_clock از محدوده کاهش است.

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

Documentation Governance برای نسخه همگام‌شده 0.2.2 در [اجرای Push شماره 50640011191](https://github.com/tecpey/lottorito-platform/actions/runs/50640011191) و [اجرای PR شماره 50640013418](https://github.com/tecpey/lottorito-platform/actions/runs/50640013418) موفق شد.

مراجع رسمی: [قابلیت‌های پشتیبانی‌شده Apalache](https://apalache-mc.org/docs/apalache/features.html)، [راهنمای Type Annotation](https://apalache-mc.org/docs/HOWTOs/howto-write-type-annotations.html) و [مرور Bounded Checking](https://apalache-mc.org/docs/apalache/index.html).

## گسترش کنترل‌شده کران پایه به طول ۱۰ — اجرا در انتظار

پس از موفقیت Governance نسخه 0.8.2 در PR #110 و بازبینی مستندات رسمی Apalache، آزمایش بعدی روی همین Branch مستقل تعریف شد: اجرای دوبارهٔ هر دو مدل Canonical و Reduced با `Mutation="none"` و همان Wrapperها، ثابت‌ها، invariantها، نسخه ابزار و SMT backend، اما با `--length=10` به‌جای ۶. سقف زمانی هر مورد ۱۰ دقیقه باقی می‌ماند. دو کنترل منفی `worker_clock` در طول ۱۰ بدون تغییر می‌مانند.

این اجرا فقط کران bounded را گسترش می‌دهد؛ عمق ۱۰ اثبات نامحدود نیست. اگر هر مورد Timeout شود، نتیجه INCONCLUSIVE است. اگر خطای Solver/Tool رخ دهد، باید از ضدنمونه واقعی تفکیک و طبقه‌بندی شود. هیچ invariant حذف یا ساده نمی‌شود و فایل Canonical یا Reduced transition relation تغییر نمی‌کند. نتیجهٔ جدید تا پایان Workflow و بررسی artifactها ثبت نخواهد شد.

## وضعیت فعلی

تلاش‌های اولیه سه ناسازگاری را آشکار و اصلاح کردند: باینری Apalache به Java 21 نیاز داشت؛ Apalache به Type Annotation صریح نیاز داشت؛ و بازه عددی پویا در منبع به بازنویسی معادل مخصوص Wrapper نیاز داشت. اجرای نهایی کنترل برابری Mirror، Parse، Type-check، دو بررسی پایه و دو کنترل منفی را با موفقیت طبقه‌بندی کرد. در حالت worker_clock، Canonical ضدنمونه را یافت و Reduced تا طول ۱۰ آن را نیافت؛ این نتیجه، محدودبودن دامنه مجاز کاهش را تأیید می‌کند و اثبات نامحدود نیست.


## گام بعدی: آزمون القایی مجموعهٔ کامل invariantها

پس از اجرای BMC طول ۱۰، گام مستقل بعدی بررسی القایی است. برای هر دو مدل Canonical و Reduced، همان عملگر `ApalacheInvariant` (شامل TypeOK و تمام invariantهای موجود) به‌عنوان نامزد invariant القایی آزموده می‌شود؛ هیچ conjunctی حذف یا تضعیف نمی‌شود.

چهار تعهد مستقل اجرا می‌شوند:

| مدل | تعهد | تنظیم |
|---|---|---|
| Canonical | IndInit | `Init => ApalacheInvariant`، طول ۰ |
| Canonical | IndNext | `ApalacheInvariant /\ Next => ApalacheInvariant'`، طول ۱ |
| Reduced | IndInit | `Init => ApalacheInvariant`، طول ۰ |
| Reduced | IndNext | `ApalacheInvariant /\ ReducedNext => ApalacheInvariant'`، طول ۱ |

در همهٔ موارد `ApalacheConstInit` ثابت‌های Mutation=none، دو Worker و LeaseDuration=2 را تثبیت می‌کند. نسخهٔ Apalache 0.63.0، Java 21.0.13 و Z3 حفظ می‌شوند. هر تعهد سقف ۱۰ دقیقه دارد و logs، timing، intermediate artifacts و SHAها ذخیره می‌شوند.

تفسیر:
- هر چهار تعهد با خروجی NoError: مجموعهٔ کامل `ApalacheInvariant` برای هر دو مدل، با ثابت‌های محدود فوق، القایی است.
- شکست IndInit: ناسازگاری حالت آغازین با نامزد invariant؛ باید conjunct و trace دقیق شناسایی شود.
- شکست IndNext: نامزد در کل فضای حالت‌های تعریف‌شده توسط خودش بسته نیست؛ trace باید به conjunct ناقض و action family نسبت داده شود. این شکست به‌تنهایی نقض safety در حالت‌های reachable را اثبات نمی‌کند.
- Timeout یا خطای ابزار/solver: INCONCLUSIVE یا نیازمند طبقه‌بندی؛ نه PASS و نه counterexample تا وقتی trace واقعی تأیید نشده باشد.

این بررسی القایی، مستقل از نتیجهٔ BMC طول ۱۰ است. اگر مجموعهٔ کامل القایی نباشد، هیچ invariant حذف نمی‌شود؛ ابتدا trace و conjunct شکست‌خورده تحلیل می‌شوند و سپس فقط یک strengthening مستدل و traceable پیشنهاد می‌شود.


## نتایج اجرای BMC طول ۱۰ و طبقه‌بندی اجرای Inductiveness

### BMC پایه — Run 50642291671

- Commit دقیق: `9d3c76ab34c9c6f40f8c829a3303087939155b15`
- Canonical، `Mutation="none"`: خروجی `NoError` تا طول ۱۰؛ زمان ۶۴٫۵۰ ثانیه؛ حداکثر RSS برابر ۵۹۲٬۷۰۸ KiB.
- Reduced، `Mutation="none"`: خروجی `NoError` تا طول ۱۰؛ زمان ۵۹٫۴۹ ثانیه؛ حداکثر RSS برابر ۵۵۵٬۷۸۰ KiB.
- این دو نتیجه صرفاً Bounded Safety تا طول ۱۰ هستند؛ اثبات نامحدود یا اثبات هم‌ارزی دو مدل نیستند.

### کنترل منفی worker_clock — همان Run

- Canonical با `Mutation="worker_clock"`: ضدنمونه واقعی در State 9؛ invariant مربوط به عدم تمدید heartbeat پس از انقضای lease نقض شد.
- در trace، ساعت W0 به `-1` تغییر می‌کند؛ سپس heartbeat در `persistenceTime=2` پذیرفته می‌شود، درحالی‌که lease قبلی نیز در `leaseExpiry=2` منقضی شده است. رکورد پذیرفته‌شده شرط strict `persistenceTime < leaseExpiry` را نقض می‌کند.
- Reduced با همان Mutation و طول ۱۰: `NoError` تا طول ۱۰. این فقط نشان می‌دهد این رفتار در Reduced محدودشده یافت نشده است؛ نبود ضدنمونه در کران محدود، اثبات ایمنی نیست.
- نتیجه: کنترل منفی واگرایی مورد انتظار را نشان داد و دلیل دیگری است که حذف `SetWorkerClockSkew` فقط در دامنهٔ `Mutation="none"` مجاز بماند.

### Inductiveness diagnostic — Run 50642534611

- Commit دقیق: `ef9de19df97af597a5aa2504011e70fc79bcc59b`
- Canonical IndInit: `NoError`، حدود ۵٫۳۸ ثانیه.
- Reduced IndInit: `NoError`، حدود ۵٫۶۲ ثانیه.
- Canonical IndNext و Reduced IndNext هر دو پیش از تولید تعهدهای SMT در `TransitionFinderPass` متوقف شدند:
  `Assignment error: G09M3WorkerLeaseGeneration.tla:610:8-610:22: acceptedHistory' is used before it is assigned.`
- این خطا از نوع assignment extraction / مدل‌سازی Apalache است؛ نه ضدنمونهٔ منطقی invariant، نه Timeout و نه شکست Z3. هیچ نتیجه‌ای دربارهٔ القایی بودن یا نبودن مجموعهٔ invariantها از این دو مورد نمی‌توان گرفت.
- artifact شامل logs، timing و intermediate files است. در این اجرا IndNext برای هر دو مدل حدود ۴٫۶ ثانیه تا خطا متوقف شد؛ هیچ مرحلهٔ SMT حل‌کننده اجرا نشده است.

### اقدام اصلاحی بعدی

پیش از هر تغییر در مدل، باید assignment extraction را به‌صورت action-family isolation بررسی کنیم: اجرای هر action family به‌صورت مستقل با همان toolchain و یک invariant خنثی، فقط برای تشخیص اینکه کدام action یا نحوهٔ ترکیب actionها موجب استفادهٔ زودهنگام از `acceptedHistory'` می‌شود. سپس تنها در یک wrapper تشخیصی و با حفظ معنای رابطهٔ انتقال، ترتیب یا annotationهای assignment بررسی می‌شود. Canonical و Reduced اصلی تا زمان اثبات حفظ معنای انتقال بدون تغییر می‌مانند.

هیچ invariant حذف یا تضعیف نمی‌شود. نتیجهٔ IndInit موفق، به‌تنهایی فقط تعهد آغازین را پوشش می‌دهد و جای IndNext را نمی‌گیرد.


## جداسازی Assignment Extraction بر اساس Action Family

برای تشخیص دقیق خطای IndNext، دو Wrapper تشخیصی مستقل اضافه شده‌اند:

- `G09M3ApalacheCanonicalAssignmentIsolation.tla`
- `G09M3ApalacheReducedAssignmentIsolation.tla`

Workflow `.github/workflows/formal-g09-m3-apalache-assignment-isolation.yml` هر Action Family را جداگانه با `Init`، ثابت‌های یکسان، `ApalacheNoInvariant == TRUE` و طول ۱ اجرا می‌کند. این انتخاب عمداً invariant را خنثی می‌کند تا این مرحله فقط Assignment Extraction و امکان ساخت symbolic transition را تشخیص دهد؛ خروجی این Workflow هیچ ادعای Safety یا Inductiveness ندارد.

خانواده‌ها در Canonical و Reduced جداگانه آزمایش می‌شوند؛ تنها Canonical شامل `SetWorkerClockSkew` است. نسخه و SHA ابزار ثابت است. برای هر مورد log، timing و intermediate artifact نگهداری می‌شود. نتیجهٔ نهایی تا بررسی artifactها ثبت نمی‌شود.

هدف، یافتن کوچک‌ترین action familyای است که خطای `acceptedHistory'` را بازتولید می‌کند. اگر همهٔ actionها به‌تنهایی از TransitionFinder عبور کنند اما ترکیب `Next` شکست بخورد، فرضیهٔ بعدی تعامل/ترتیب ساخت symbolic transitionهاست؛ این فرضیه تا مشاهدهٔ خروجی آزمایش تأییدشده محسوب نمی‌شود. هیچ تغییر در مدل Canonical، ReducedNext یا invariantها انجام نشده است.


## بررسی نمایش Fixed-Slot — وضعیت تشخیصی

یک prototype مستقل در فایل `formal/apalache/G09M3HistorySlotsEncodingProbe.tla` ساخته شده تا امکان نمایش دو مجموعهٔ تاریخچه به‌صورت تابع‌هایی با دامنهٔ ثابت slotهای ۱ تا ۱۲، همراه با presence flag و payloadهای tuple با نوع ساختاری، بررسی شود. این آزمایش صرفاً تشخیصی است و جایگزین مدل Canonical نیست؛ مدل اصلی، ReducedNext و invariantهای آن‌ها را تغییر نمی‌دهد.

- نخستین تلاش toolchain در Run [50644987468](https://github.com/tecpey/lottorito-platform/actions/runs/50644987468) به‌دلیل خطای دستور checksum در shell متوقف شد: newline به‌صورت literal بخشی از مسیر آرشیو شده بود. مدل اصلاً Parse نشد؛ بنابراین این Run هیچ نتیجه‌ای دربارهٔ نمایش جدید نمی‌دهد.
- اجرای اصلاح‌شدهٔ Harness در Run [50645100414](https://github.com/tecpey/lottorito-platform/actions/runs/50645100414)، با checkout دقیق `90d6b2a2f2e365eec9e7336b027f89bcc4763f02`: بررسی toolchain و Parse ماژول موفق بود؛ سپس Apalache در مرحلهٔ type-input با خطای `Expected a type annotation for VARIABLE claimRecord` و exit code 255 متوقف شد. اجرا به BoundedChecker یا حل SMT نرسید. این نقص annotation در prototype است، نه ضدنمونه و نه شاهدی علیه نمایش تابعی.
- سپس prototype با annotationهای ساختاری صریح برای هر چهار تابع slot بازنویسی شد و ساخت دامنه‌های Cartesian عظیم رکوردها در TypeOK حذف شد. TypeOK تشخیصی فعلی دامنهٔ هر تابع را دقیقاً به SlotIndices محدود می‌کند؛ شکل tupleها از annotationهای Apalache می‌آید. آخرین commit تحقیق: `8bbedbfb60db20e4e45b1828486c5026cbb42c90`.
- هنوز نتیجهٔ CI روی همین commit اصلاح‌شده به‌دست نیامده است. بنابراین قابلیت پردازش نمادین هنوز تأیید نشده. هیچ اثبات Bijection، حفظ invariant، factorization خانواده‌های action یا refinement انجام نشده و چنین ادعایی مطرح نیست.

گیت بعدی اجرای نسخهٔ اصلاح‌شده روی همان toolchain پین‌شدهٔ Apalache 0.63.0 با SHA-256 برابر `a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df` و Java 21 است. موفقیت این آزمایش محدود فقط نشان می‌دهد این نمایش کوچک Fixed-Slot با toolchain مشخص قابل پردازش است؛ هم‌ارزی معنایی با تاریخچه‌های Canonical را اثبات نمی‌کند. هر شکست باید بر اساس مرحله و log دقیق طبقه‌بندی شود، نه به‌عنوان ضدنمونهٔ مدل.

کران‌های cardinality استخراج‌شده از invariantها (حداکثر ۲ رویداد claim و ۱۰ رویداد accepted history و حداکثر ۱۲ جایگاه توالی مشترک) مشروط به برقرار بودن invariantهای چرخهٔ عمر هستند. این کران‌ها نباید به‌عنوان فرض مستقل و بدون شرط در TypeOK وارد شوند. Adapter نهایی باید یکتایی sequence ID و خاصیت complete-prefix را حفظ کند و برای هر خانوادهٔ action، هم‌ارزی enabledness و successorهای فرافکنی‌شده بررسی شود.


### تکرار Bounded Cross-Check با منبع دقیق — Run 50645100341

- Checkout دقیق: `90d6b2a2f2e365eec9e7336b027f89bcc4763f02`؛ هویت منبع Canonical A0 و parity تمام mirrorهای بررسی‌شده در gateهای Workflow تأیید شد.
- Apalache 0.63.0 با SHA-256 آرشیو `a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df`؛ Java 21.0.13.1؛ Z3.
- Canonical با `Mutation="none"`: نتیجهٔ `NoError` تا طول ۱۰ (حدود ۳۷٫۵ ثانیه).
- Reduced با `Mutation="none"`: نتیجهٔ `NoError` تا طول ۱۰ (حدود ۳۵٫۵ ثانیه).
- کنترل منفی Canonical با `worker_clock`: ضدنمونهٔ مورد انتظار یافت شد (exit 12). کنترل منفی Reduced با `worker_clock`: نتیجهٔ `NoError` تا طول ۱۰. این‌ها صرفاً بررسی محدود هستند و ایمنی نامحدود یا هم‌ارزی را اثبات نمی‌کنند.
- Artifact ID برابر 17373676966؛ digest برابر `sha256:e3b023fbe43ccc6252ed00d05a3d21a6540c6f21fa1a55e9f542a1867727c055`.

این Run یک تکرار Bounded Check از transition systemهای Canonical و Reduced بدون تغییر، روی checkout تحقیقاتی جدیدتر است. این نتیجه مانع assignment extraction در IndNext را حل نمی‌کند و prototype مربوط به Fixed-Slot را نیز اعتبارسنجی نمی‌کند. بررسی Fixed-Slot روی revision اصلاح‌شده و دقیق همچنان در انتظار اجراست.
