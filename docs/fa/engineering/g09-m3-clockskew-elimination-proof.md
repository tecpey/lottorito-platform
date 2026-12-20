# اثبات حذف آزمایشی SetWorkerClockSkew از Projection در G09 M3

**شناسه سند:** LOT-G09-M3-CLOCKSKEW-ELIMINATION-FA
**نسخه:** 0.2.0
**وضعیت:** پژوهشی — در حال تکمیل


## وضعیت فعلی شواهد

- نوع: تحقیق و اثبات رسمی؛ مدل Canonical بدون تغییر
- دامنهٔ مجاز: فقط پیکربندی `Mutation = "none"`
- مدل مرجع: `G09M3WorkerLeaseGeneration.tla`
- SHA منبع Canonical: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLAPS: **PASS، هر ۲۷ تعهد اثبات‌شده** در اجرای exact-head با ابزار pin‌شده؛ ۸ اثبات SMT و ۱۹ تعهد trivial.
- کنترل منفی Mutation: اجرا کامل شده، اما یک مورد INCONCLUSIVE است؛ جزئیات پایین‌تر.
- Benchmark جفت‌شدهٔ Canonical VIEW در برابر Reduced VIEW: هنوز در حال اجرا؛ هیچ نتیجهٔ Performance صادر نشده است.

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

بنابراین:
- مدل Canonical در هر دو حالت، حساسیت مورد انتظار را نشان داد.
- اجرای Reduced در `prelock_time` نقض را همچنان آشکار کرد.
- اجرای Reduced در `worker_clock` به علت timeout نتیجهٔ قطعی ندارد.
- هیچ‌یک از این دو حالت به دامنهٔ مجاز کاهش اضافه نمی‌شوند. برای `worker_clock` باید کنترل محدودتر/هدفمندتر طراحی شود؛ timeout را نباید به‌عنوان اثبات شکست یا موفقیت تفسیر کرد.

## Benchmark جفت‌شده و معیار Performance

[Paired TLC run 50633588815](https://github.com/tecpey/lottorito-platform/actions/runs/50633588815) مدل Canonical VIEW و Reduced VIEW را ترتیبی روی یک runner اجرا می‌کند؛ ابزار، نسخه، منابع، worker count، heap، GC، seed و fingerprint index یکسان و برای هر مورد سقف ۱۰ دقیقه است.

تا زمان ثبت این نسخه، اجرای paired هنوز کامل نشده و artifact نهایی در دسترس نیست. هیچ ادعایی دربارهٔ بهبود زمان یا throughput مجاز نیست.

برای پذیرش Performance:
1. هر دو اجرای اولیه باید وضعیت و شواهد قابل‌مقایسه داشته باشند.
2. اجرای چندباره با ترتیب متناوب Canonical/Reduced و چند seed، روی runner class کنترل‌شده انجام شود.
3. source SHA، config hash، JAR hash، Java، heap، GC، workers، seed، fp index، runner و elapsed time ثبت شوند.
4. زمان واقعی و throughput، نه صرفاً شمار state، معیار تصمیم باشد.
5. اگر هر طرف timeout شود، آن جفت برای ادعای برتری Performance ناکافی است.

## معیارهای پذیرش

این تحقیق فقط زمانی می‌تواند به‌عنوان بهینه‌سازی محدود پذیرفته شود که:
- اثبات TLAPS با ابزار pin‌شده PASS باشد؛ **انجام شده**.
- محدودیت Mutationها و نتایج کنترل منفی مستند باشند؛ **مستند شده، با یک مورد INCONCLUSIVE**.
- Reduced TLC با همان invariantها بررسی شود؛ **در حال اجرا/ارزیابی**.
- benchmark جفت‌شده و تکرارهای کنترل‌شده، بهبود واقعی زمان/throughput را نشان دهند؛ **انجام نشده**.

## محدودیت‌های غیرقابل‌مذاکره

- فایل Canonical، ثابت‌ها، Actionهای اصلی و invariantها در این تحقیق تغییر نمی‌کنند.
- `Mutation = "worker_clock"` و `Mutation = "prelock_time"` خارج از دامنهٔ حذف هستند.
- TLAPS success معادل TLC PASS نیست.
- timeout در TLC نتیجهٔ INCONCLUSIVE است.
- کاهش شمار state به‌تنهایی اثبات Performance improvement نیست.
- این تحقیق هیچ ادعایی دربارهٔ صحت Runtime، Integration یا Production Readiness ایجاد نمی‌کند.

## خروجی‌ها

- ماژول مستقل `G09M3ClockSkewEliminationProof.tla`
- مدل مشترک `G09M3ClockSkewReducedTLC.tla` برای proof و TLC
- اجرای مستقل و قابل‌ردیابی TLAPS
- اسناد فارسی و انگلیسی هم‌محتوا
- پیکربندی‌های جداگانهٔ Canonical/Reduced و کنترل‌های منفی
- benchmark جفت‌شده، بدون تغییر در مدل Canonical

