# اثبات حذف آزمایشی SetWorkerClockSkew از Projection در G09 M3

**شناسه سند:** LOT-G09-M3-CLOCKSKEW-ELIMINATION
**نسخه:** 0.8.2
**وضعیت:** پژوهشی — در حال تکمیل

## وضعیت فعلی شواهد

- نوع: تحقیق و اثبات رسمی؛ مدل Canonical بدون تغییر
- دامنهٔ مجاز: فقط پیکربندی `Mutation = "none"`
- مدل مرجع: `G09M3WorkerLeaseGeneration.tla`
- SHA منبع Canonical: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLAPS: **PASS، هر ۲۷ تعهد اثبات‌شده** در اجرای exact-head با ابزار pin‌شده؛ ۸ اثبات SMT و ۱۹ تعهد trivial.
- کنترل‌های منفی Mutation: Canonical حساسیت مورد انتظار را نشان داد؛ Reduced در دو کنترل مرتبط با clock نتیجهٔ قطعی نداد یا رفتار متفاوتی نشان داد؛ جزئیات پایین‌تر.
- Benchmark جفت‌شدهٔ Canonical VIEW در برابر Reduced VIEW: اجرای اولیه، اجرای ترتیب معکوس و دو تکرار با ترتیب متوازن انجام شدند؛ هر هشت اجرای TLC timeout شدند. Reduced در بودجه زمانی برابر به‌طور سازگار یک عمق بیشتر رسید و stateهای تولیدشده کمتری داشت، اما CPU/RSS تقریباً بدون تغییر بود. این فقط سیگنال پیشرفت جست‌وجوست، نه اثبات سرعت دیواری بهتر یا تکمیل بررسی exhaustive.

## پرسش و محدوده

آیا می‌توان Action مربوط به تغییر `workerClock` را از یک مدل آزمایشی VIEW حذف کرد، بدون آنکه مجموعهٔ رفتارهای قابل‌مشاهده در پیکربندی محدودشده تغییر کند؟

این تصمیم فقط برای `Mutation = "none"` بررسی می‌شود. در حالت‌های `prelock_time` و `worker_clock`، متغیرهای پنهان ممکن است بر Guardهای انتقال‌های بعدی اثر بگذارند؛ بنابراین تعمیم حذف به آن حالت‌ها مجاز نیست.

## شواهد منبع و صورت‌بندی

- `VisibleVars` شامل `workerClock` و `requestPreLockValid` نیست.
- `SetWorkerClockSkew` فقط `workerClock` را تغییر می‌دهد.
- `SetWorkerClockSkewProjected` دقیقاً `UNCHANGED VisibleVars` را تعریف می‌کند.
- در `Mutation = "none"`، شاخه‌های Guard وابسته به `workerClock` و `requestPreLockValid` فعال نیستند.
- `StartRequest` مقدار `requestPreLockValid` را از `workerClock` محاسبه می‌کند، اما در این Mutation مقدار مذکور در Guard قابل‌مشاهدهٔ انتقال‌های بعدی استفاده نمی‌شود.

مدل مشترک TLC-safe، `ReducedNext` را با حذف فقط `SetWorkerClockSkew` تعریف می‌کند؛ ماژول اثبات همان تعریف را import می‌کند تا مدل و قضیه از دو تعریف جداگانه drift نکنند.

قضیهٔ اصلی در سطح مشاهده‌پذیر، برابری stuttering closure است:

`[ProjectedNext]_VisibleVars = [ProjectedNextWithoutClockSkew]_VisibleVars`

## نتیجهٔ اثبات رسمی

اجرای [TLAPS run 50633549193](https://github.com/tecpey/lottorito-platform/actions/runs/50633549193) روی checkout دقیق، با TLA+ Tools v1.7.4 و JAR hash pin‌شده، موفق شد:

- `PROOF_STATUS=PASS`
- `OBLIGATIONS=27`
- `PROVED=8`
- `TRIVIAL=19`

این نتیجه از factorization سیزده Action باقی‌مانده، شمول ReducedNext در Next مرجع، حفظ HiddenTypeOK، وجود hidden extension برای Projection کاهش‌یافته و برابری stuttering closure مشاهده‌پذیر پشتیبانی می‌کند. این اثبات، به‌تنهایی جایگزین TLC model checking یا benchmark نیست.

## نتایج کنترل منفی Mutation

اجرای [negative-control run 50633762142](https://github.com/tecpey/lottorito-platform/actions/runs/50633762142) با checkout و JAR hash تأییدشده تکمیل شد:

| حالت | Canonical | Reduced | تفسیر |
|---|---|---|---|
| `worker_clock` | نقض `EveryAcceptedMutationWasAuthorized` را پیدا کرد | پس از ۴ دقیقه timeout | INCONCLUSIVE؛ نه PASS و نه شاهد عدم نقض |
| `prelock_time` | همان نقض را پیدا کرد | همان نقض را پیدا کرد | حذف Action، این ضدنمونه را در این اجرا پنهان نکرد |

### پیگیری هدفمند worker_clock

[اجرای هدفمند 50634890644](https://github.com/tecpey/lottorito-platform/actions/runs/50634890644) دامنهٔ ثابت دو Worker را حفظ کرد و با یک State Constraint، فعالیت مؤثر را به حداکثر یک Worker محدود کرد. این یک مدل یک‌Worker نیست و فرض `Cardinality(Workers)=2` را تغییر نمی‌دهد.

نتیجه با checkout دقیق `c42ba03b43dcdd96408575e9e294f9e4a971f59c`، TLA+ Tools v1.7.4، JAR hash ثابت، Java 17، دو worker TLC، heap برابر 4 GiB، seed=1 و fp=0:

- Canonical: ضدنمونهٔ `EveryAcceptedMutationWasAuthorized` را در حدود ۲ ثانیه و عمق ۱۰ پیدا کرد؛ 94,336 حالت تولیدشده و 19,558 حالت متمایز.
- Trace Canonical شامل `SetWorkerClockSkew` برای W0 با تغییر ساعت از 0 به -1 و سپس `ApplyProtectedTransition` است. در حالت نهایی، `persistenceTime=2`، `workerClock[W0]=-1`، `requestPreLockValid=TRUE` و یک رویداد heartbeat در `acceptedHistory` ثبت شده است که invariant مجوزدهی را نقض می‌کند.
- Reduced: در سقف ۶ دقیقه timeout شد؛ آخرین پیشرفت ثبت‌شده 45,249,949 حالت تولیدشده، 15,613,832 حالت متمایز، 4,601,513 حالت در صف و عمق ۲۴ بود.
- نتیجهٔ Reduced همچنان **INCONCLUSIVE** است؛ timeout اثبات نمی‌کند که ضدنمونه در Reduced وجود ندارد. بااین‌حال، این آزمایش نشان می‌دهد Canonical ضدنمونه را در زیرمجموعهٔ هدفمند سریع پیدا می‌کند، در حالی که Reduced در همان بودجه آن را پیدا نکرد.

این شاهد، تعمیم حذف به `Mutation="worker_clock"` را ناموجه می‌کند. برای این حالت، Action حذف‌شده فقط یک stutter بی‌اثر در رفتار قابل‌مشاهده نیست؛ تغییر متغیر پنهان، Guard انتقال قابل‌مشاهدهٔ بعدی را تحت تأثیر قرار می‌دهد. اثبات موفق موجود فقط برای `Mutation="none"` است.

### جمع‌بندی کنترل‌ها

- Canonical در هر دو حالت clock-dependent، حساسیت مورد انتظار را نشان داد.
- Reduced در `prelock_time` نقض را همچنان آشکار کرد.
- Reduced در `worker_clock` در هر دو کنترل timeout شد؛ هیچ PASS یا عدم‌نقضی اثبات نشده است.
- هر دو حالت `worker_clock` و `prelock_time` خارج از دامنهٔ مجاز کاهش باقی می‌مانند.

## Benchmark جفت‌شده و معیار Performance

[Paired TLC run 50633588815](https://github.com/tecpey/lottorito-platform/actions/runs/50633588815) روی یک runner، Canonical VIEW و سپس Reduced VIEW را با TLA+ Tools v1.7.4، JAR hash ثابت، Java 17، دو worker، heap برابر 4 GiB، Parallel GC، seed=1، fp=0 و سقف ۱۰ دقیقه برای هر مورد اجرا کرد. هر دو مورد timeout شدند؛ بنابراین هیچ‌کدام TLC PASS نیستند.

آخرین نمونهٔ پیشرفت هر مورد دقیقاً پس از حدود ۹ دقیقه و ۳ ثانیه ثبت شده است:

| شاخص | Canonical VIEW | Reduced VIEW |
|---|---:|---:|
| Generated | 161,536,637 | 112,547,360 |
| Distinct | 23,142,996 | 36,289,220 |
| Queue | 7,867,777 | 11,708,151 |
| Depth | 23 | 24 |
| Generated/min | 17.85M | 12.44M |
| Distinct/min | 2.56M | 4.01M |

این مشاهده با Action Coverage قبلی هم‌جهت است: در [run 50631302697](https://github.com/tecpey/lottorito-platform/actions/runs/50631302697)، برای `SetWorkerClockSkew` مقدار count برابر صفر و cost برابر 32,242,542 ثبت شده بود. طبق [تعریف رسمی TLC Coverage](https://www.docs.tlapl.us/using%3Acoverage)، count تعداد حالت‌های متمایز حاصل از Action و cost تعداد عملیات enumeration برای ارزیابی مجموعه‌هاست؛ cost واحد زمان یا CPU-second نیست.

در snapshot هم‌زمانِ حدود ۹:۰۳، Reduced حدود ۳۰.۳٪ تولید کمتر، ۵۶.۸٪ حالت متمایز بیشتر و یک سطح عمق بیشتر داشت. برای مقایسهٔ محافظه‌کارانه‌تر، اولین نمونه‌ای را نیز مقایسه کردیم که هر دو اجرا به عمق ۲۳ رسیده بودند:

| شاخص در اولین نمونهٔ عمق ۲۳ | Canonical VIEW | Reduced VIEW |
|---|---:|---:|
| زمان نمونهٔ پیشرفت از شروع | ۸:۰۳ | ۵:۰۳ |
| Generated | 143,885,420 | 63,915,105 |
| Distinct | 20,583,733 | 21,252,542 |
| Queue | 6,895,661 | 7,150,820 |

در این مقایسهٔ هم‌عمق، Reduced در اولین نمونهٔ ثبت‌شده حدود ۳ دقیقه زودتر به عمق ۲۳ رسید، با حدود ۵۵.۶٪ تولید کمتر و ۳.۲٪ حالت متمایز بیشتر. گزارش TLC در فاصله‌های یک‌دقیقه‌ای است؛ بنابراین زمان رسیدن دقیق نیست و فقط بازهٔ بین دو نمونه را محدود می‌کند.

این الگو با حذف enumeration تکراری ناشی از Action پنهان سازگار است. بااین‌حال، هر دو اجرا timeout شدند، Canonical همیشه اول اجرا شد، queue/frontier متفاوت بود و فقط یک جفت آزمایش داریم؛ پس هنوز اثبات بهبود elapsed-time یا Performance پایدار نیست.

شش فایل مدل و پیکربندی در checkoutهای benchmark با branch فعلی byte-for-byte مقایسه شدند و یکسان بودند. دو آزمایش تکمیلی زیر نیز تکمیل شده‌اند:

### جفت با ترتیب معکوس

در [run 50635828998](https://github.com/tecpey/lottorito-platform/actions/runs/50635828998)، ابتدا Reduced و سپس Canonical با سقف ۱۰ دقیقه برای هر اجرا بررسی شدند. در اولین نمونهٔ ثبت‌شدهٔ عمق ۲۲:

| شاخص | Reduced VIEW | Canonical VIEW |
|---|---:|---:|
| زمان نمونه از شروع | ۴:۰۴ | ۷:۰۳ |
| Generated | 40,274,118 | 99,701,308 |
| Distinct | 13,770,519 | 14,568,303 |
| Queue | 4,996,031 | 5,094,760 |

نمونهٔ عمق ۲۲ برای Reduced حدود سه دقیقه زودتر ثبت شد؛ با ۵۹.۶٪ حالت تولیدشده کمتر، ۵.۵٪ حالت متمایز کمتر و ۱.۹٪ صف کوچک‌تر. چون TLC هر دقیقه گزارش پیشرفت می‌دهد، این زمان‌ها زمان دقیق رسیدن به عمق نیستند. هر دو اجرا timeout شدند.

### دو جفت تکراری با ترتیب متوازن

[Run 50635927294](https://github.com/tecpey/lottorito-platform/actions/runs/50635927294) دو جفت ۶ دقیقه‌ای را روی یک Runner اجرا کرد: جفت A با ترتیب Reduced سپس Canonical و جفت B با ترتیب Canonical سپس Reduced.

| جفت / مدل | عمق | Generated | Distinct | Queue |
|---|---:|---:|---:|---:|
| A — Reduced | 22 | 38,425,837 | 13,210,721 | 4,900,105 |
| A — Canonical | 21 | 56,574,408 | 8,606,882 | 3,288,046 |
| B — Canonical | 21 | 57,366,692 | 8,700,684 | 3,303,663 |
| B — Reduced | 22 | 36,876,978 | 12,740,615 | 4,780,444 |

در آخرین نمونهٔ پیشرفت ثبت‌شده (حدود ۵:۰۳ پس از شروع هر اجرا؛ سقف timeout هر مورد ۶ دقیقه بود)، Reduced در هر دو ترتیب یک سطح عمق بیشتر داشت. تعداد حالت‌های تولیدشده در دو جفت به‌ترتیب ۳۲.۱٪ و ۳۵.۷٪ کمتر بود (میانگین کاهش ۳۳.۹٪). در مقابل، حالت‌های متمایز ۵۳.۵٪ و ۴۶.۴٪ بیشتر (میانگین افزایش ۵۰.۰٪) و صف ۴۹.۰٪ و ۴۴.۷٪ بزرگ‌تر (میانگین افزایش ۴۶.۹٪) بود. اعداد جدول، آخرین نمونهٔ گزارش‌شده‌اند و شمار نهایی دقیق در لحظهٔ timeout نیستند.

ثبت منابع کاهش CPU یا حافظه را نشان نداد:
- CPU مصرف‌شدهٔ User برای Reduced به‌ترتیب حدود ۰.۵٪ و ۱.۱٪ بیشتر بود (میانگین ۰.۸٪).
- حداکثر RSS به‌ترتیب حدود ۰.۱٪ و ۰.۲٪ بیشتر بود (میانگین ۰.۲٪).
- هر اجرا بنا بر طراحی حدود ۶ دقیقه طول کشید.

### تفسیر تکمیلی

در جفت اولیه، جفت معکوس و دو جفت با ترتیب متوازن، سیگنال یکسانی دیده می‌شود: Reduced با بودجهٔ برابر حالت‌های کمتری تولید می‌کند و یک سطح عمق بیشتر را می‌پیماید. بااین‌حال، تعداد حالت‌های متمایز و صف در Reduced بالاتر است و نباید از گزارش حذف شود. این شواهد از بهبود پیشرفت جست‌وجو/کاهش enumeration پشتیبانی می‌کند، نه از کاهش زمان دیواری، CPU یا حافظه. همهٔ هشت اجرای TLC timeout شدند؛ هیچ TLC PASS ثبت نشده است.

گزینهٔ `-seed` در مستندات رسمی برای simulation تعریف شده است، نه تصادفی‌سازی BFS model checking؛ بنابراین دو برچسب seed در این آزمایش فقط شناسهٔ تکرارهای هم‌پیکربندی هستند و نمونه‌گیری تصادفی BFS محسوب نمی‌شوند. اگر اثبات تکمیل exhaustive یا برتری زمان اجرا لازم باشد، گام عملکردی بعدی یک مقایسهٔ طولانی‌تر با ترتیب متوازن است؛ نه تغییر seed یا دست‌کاری شرایط آزمایش فعلی.

**نکتهٔ روش‌شناختی:** مستندات رسمی TLC، گزینهٔ `-seed` را برای مولد شبه‌تصادفی در حالت simulation تعریف می‌کنند؛ این آزمایش‌ها BFS model checking هستند. بنابراین تغییر مقدار `-seed` را تنوع تصادفی مؤثر در BFS تلقی نمی‌کنیم. تکرارهای مستقل و جابه‌جایی ترتیب اجرا، ابزار کنترل اثر ترتیب و نوسان Runner هستند. [TLA+ current tools](https://github.com/tlaplus/tlaplus/blob/master/general/docs/current-tools.md).

برای پذیرش Performance:
1. هر دو اجرای اولیه باید وضعیت و شواهد قابل‌مقایسه داشته باشند.
2. چند تکرار مستقل با ترتیب متناوب Canonical/Reduced روی runner class کنترل‌شده انجام شود؛ تغییر `-seed` در BFS را تنوع تصادفی محسوب نکنیم.
3. source SHA، config hash، JAR hash، Java، heap، GC، workers، seed، fp index، runner و elapsed time ثبت شوند.
4. زمان واقعی و throughput، نه صرفاً شمار state، معیار تصمیم باشد.
5. اگر هر طرف timeout شود، آن جفت برای ادعای برتری Performance ناکافی است.

## معیارهای پذیرش

این تحقیق فقط زمانی می‌تواند به‌عنوان بهینه‌سازی محدود پذیرفته شود که:
- اثبات TLAPS با ابزار pin‌شده PASS باشد؛ **انجام شده**.
- محدودیت Mutationها و نتایج کنترل منفی مستند باشند؛ **مستند شده؛ کنترل هدفمند worker_clock همچنان INCONCLUSIVE است**.
- Reduced TLC با همان invariantها بررسی شده است؛ **تمام اجراهای benchmark timeout و INCONCLUSIVE شدند؛ کنترل‌های clock-dependent نیز نتیجهٔ قطعی ندارند**.
- جفت اولیه، جفت ترتیب معکوس و دو جفت تکراری متوازن انجام شدند؛ هر هشت اجرا timeout شدند. شواهد پیشرفت جست‌وجو تکرارپذیر است، اما برتری زمان/throughput یا تکمیل exhaustive **اثبات نشده است**.

## محدودیت‌های غیرقابل‌مذاکره

- فایل Canonical، ثابت‌ها، Actionهای اصلی و invariantها در این تحقیق تغییر نمی‌کنند.
- `Mutation = "worker_clock"` و `Mutation = "prelock_time"` خارج از دامنهٔ حذف هستند.
- TLAPS success معادل TLC PASS نیست.
- timeout در TLC نتیجهٔ INCONCLUSIVE است.
- کاهش شمار state به‌تنهایی اثبات Performance improvement نیست.
- State Constraint هدفمند فقط برای بازتولید witness است؛ نتیجهٔ آن معادل بررسی exhaustive مدل بدون constraint نیست.
- این تحقیق هیچ ادعایی دربارهٔ صحت Runtime، Integration یا Production Readiness ایجاد نمی‌کند.

## خروجی‌ها

- ماژول مستقل `G09M3ClockSkewEliminationProof.tla`
- مدل مشترک `G09M3ClockSkewReducedTLC.tla` برای proof و TLC
- اجرای مستقل و قابل‌ردیابی TLAPS
- اسناد فارسی و انگلیسی هم‌محتوا
- پیکربندی‌های جداگانهٔ Canonical/Reduced و کنترل‌های منفی
- benchmark جفت‌شده، بدون تغییر در مدل Canonical
