# آزمایش تشخیصی Projection VIEW ایمنی در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-PROJECTION-VIEW-001  
**نسخه:** ۰.۱.۰  
**وضعیت:** آزمایش پژوهشی پیشنهادی؛ Draft؛ بدون تغییر معیار پذیرش M3

## ۱. هدف و مرز تصمیم

این آزمایش بررسی می‌کند آیا می‌توان گراف State متناهی G09 M3 را در TLC با حذف دقیقاً دو متغیر داخلی از View ایمن‌سازی کرد: `workerClock` و `requestPreLockValid`، در پیکربندی `Mutation = "none"`.

مجموعه یکسان Invariantهای ایمنی A0 و A2 در دو حالت مقایسه می‌شود: Exploration با State کامل و Exploration با `VIEW ProjectionView`. این آزمایش متغیرها را از Specification Canonical حذف نمی‌کند، `Next` را تغییر نمی‌دهد و Refinement زمانی را از طریق VIEW بررسی نمی‌کند.

## ۲. ممیزی دقیق وابستگی در Source

هویت Sourceهای پین‌شده:

- A0، فایل `formal/G09M3WorkerLeaseGeneration.tla`: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.
- A2، فایل `formal/A2WorkerLeaseGeneration.tla`: `20144f914f725c4e40bd40d7e353604f9fa5a38d`.
- Mapping، فایل `formal/A0ToA2Refinement.tla`: `ea14db8316a07203a81059d927f971c939fd4c22`.

ممیزی Source در A0 تنها محل‌های عملیاتی خواندن/تغییر این دو متغیر را مشخص می‌کند:

| Action / محل | کاربرد | اثر روی State قابل‌مشاهده با `Mutation=none` |
|---|---|---|
| `StartRequest`، خطوط ۱۳۵ تا ۱۶۸ | مقدار `workerClock[w]` را فقط برای محاسبه و انتساب به `requestPreLockValid'` می‌خواند؛ مقصد نیز متغیر پنهان است. | تمام انتساب‌های Next-state قابل‌مشاهده مستقل از دو مقدار پنهان‌اند. |
| `SetWorkerClockSkew`، خطوط ۳۶۹ تا ۳۷۹ | فقط `workerClock` را تغییر می‌دهد. | سایر متغیرها بدون تغییر می‌مانند؛ گام در گراف Project شده یک Self-loop است. |
| `HeartbeatGuard`، خطوط ۴۰۱ تا ۴۱۶ | `requestPreLockValid` را فقط در حالت `prelock_time` و `workerClock` را فقط در حالت `worker_clock` می‌خواند. | با `Mutation=none` شاخه انتخاب‌شده `LeaseGuard(persistenceTime)` است. |
| سایر خانواده‌های Action | هر دو متغیر را حفظ می‌کنند و در Guard یا Update قابل‌مشاهده نمی‌خوانند. | Enabledness و Successorهای قابل‌مشاهده فقط به State قابل‌مشاهده و Constantها وابسته‌اند. |

همین الگوی وابستگی دو متغیر در ماژول A2 پین‌شده نیز بررسی شده است. `Next` اصلی همچنان هر ۱۴ خانواده Action را دارد. این استدلال Source-level برای Quotient پیشنهادی است، نه اثبات Bisimulation که قبلاً به‌صورت مستقل و مکانیکی تکمیل شده باشد.

## ۳. TLC VIEW چه می‌کند و چه نمی‌کند؟

`VIEW` در TLC هر State کامل را به مقدار یک State Function نگاشت می‌کند. TLC به‌جای State کامل، Nodeهای گراف را با مقدار View ذخیره می‌کند. مرجع رسمی TLC هشدار می‌دهد که View غیرپیش‌فرض می‌تواند باعث شود TLC بسیاری از Stateهای کامل را بررسی نکند؛ Safety Propertyها را روی Stateهای Quotient بررسی‌شده درست کنترل می‌کند، اما ممکن است Temporal Propertyها را نادرست ارزیابی کند.

بنابراین:

- این آزمایش فقط Invariantهای State-based را بررسی می‌کند که تابع `ProjectionView` هستند.
- در مقایسه اولیه Symmetry غیرفعال است تا دو نوع Reduction هم‌زمان نشوند و به فرض تقارن در حضور `CHOOSE` اتکا نکنیم.
- `TypeOK` و `A2TypeOK` از Configهای VIEW حذف شده‌اند؛ زیرا صریحاً محدوده `workerClock` و `requestPreLockValid` را کنترل می‌کنند.
- تعریف `ProjectionHiddenTypeOK` به‌عنوان هدف اثبات برای بخش پنهان TypeOK ارائه شده است؛ این آزمایش ادعای تکمیل اثبات Induction آن را ندارد.
- Property زمانی `Refinement` از A0 به A2 هرگز با VIEW بررسی نمی‌شود. Config موجود Refinement با State کامل بدون تغییر باقی می‌ماند.

Temporal Existential Quantification در TLA+ یعنی `\EE` عملگر ریاضی پنهان‌سازی است، اما ابزارهای رسمی TLA+ قادر به Model-check کردن Specificationهایی که با آن نوشته شده‌اند نیستند. در Configهای TLC این آزمایش از آن استفاده نمی‌شود.

## ۴. استدلال ضروری Congruence برای Quotient

پیش از آنکه اجرای VIEW را مدرک معتبر برای Invariantهای اصلی بدانیم، باید ثابت شود:

اگر `ProjectionView(s_1) = ProjectionView(s_2)` باشد، مجموعه Successor Viewهای هر دو State برای تمام Stateهای قابل‌دستیابی و Constantهای ثابت مدل یکسان است.

تحلیل موردی Source چنین است:

۱. `StartRequest`: مقدارهای پنهان فقط روی انتساب پنهان `requestPreLockValid'` اثر دارند؛ انتساب‌ها و Enabledness قابل‌مشاهده به آن‌ها وابسته نیستند.  
۲. `SetWorkerClockSkew`: فقط `workerClock` را تغییر می‌دهد و در گراف Project شده یک Self-loop است.  
۳. `HeartbeatGuard`: در پیکربندی ثابت `Mutation=none`، هیچ‌یک از دو متغیر پنهان در شاخه Guard انتخاب‌شده خوانده نمی‌شود.  
۴. سایر Actionها: متغیرهای پنهان را حفظ می‌کنند و بر Guard یا Next-state قابل‌مشاهده اثر ندارند.

این تحلیل باید در برابر Hashهای دقیق Source بالا کنترل شود. اگر Action آینده‌ای یکی از این دو متغیر را در Guard یا انتساب قابل‌مشاهده بخواند، استدلال تا زمان بازبینی مجدد معتبر نخواهد بود.

## ۵. Configهای تشخیصی جفت‌شده

چهار Config اضافه شده است:

| Case | هویت State | خانواده Invariant |
|---|---|---|
| A0 Full | همه متغیرها | Invariantهای ایمنی A0 |
| A0 VIEW | `ProjectionView` | همان Invariantهای ایمنی A0 |
| A2 Full | همه متغیرها | Invariantهای ایمنی نگاشت‌شده A2 |
| A2 VIEW | `ProjectionView` | همان Invariantهای ایمنی نگاشت‌شده A2 |

هر چهار مورد از `Workers={W0,W1}`، `LeaseDuration=2`، `Mutation="none"`، Seed برابر ۱، Fingerprint برابر صفر، چهار Worker پردازشی، Heap برابر ۱ GiB و Timeout برابر ۱۸۰ ثانیه برای هر اجرا استفاده می‌کنند. Symmetry و Profiler غیرفعال‌اند. Invariant مربوط به `A0ToA2MappingWellDefined` در هر دو خانواده باقی می‌ماند تا Witness مربوط به `CHOOSE` در Generation جاری در Stateهای بررسی‌شده یکتا باشد.

Runner، Hash فایل‌های Source/Config/Runner/Workflow/JAR، نسخه Java/Runtime و Metadata منابع Host، Wall Time یکنواخت، Process CPU Time، Peak RSS، Exit Status، آخرین پیشرفت TLC و Digest لاگ خام را ثبت می‌کند. یک نمونه جفت‌شده فقط غربالگری است. Timeout ناقص است؛ نه PASS و نه Counterexample.

## ۶. Gateهای پذیرش

این آزمایش فقط زمانی ارزش فنی قابل‌اتکا دارد که:

۱. هر چهار Config روی Head دقیق PR Parse و اجرا شوند؛  
۲. Configهای Full-state و VIEW دقیقاً مجموعه یکسانی از Invariantهای قابل‌سنجش با View را بررسی کنند؛  
۳. استدلال Congruence به‌صورت مستقل بازبینی و به Hashهای دقیق Source متصل شود؛  
۴. بخش‌های پنهان TypeOK با یک اثبات Inductive جداگانه بسته شوند؛  
۵. اجرای Temporal Refinement از A0 به A2 با State کامل و مستقل باقی بماند؛  
۶. هم‌ارزی معنایی مستندات فارسی و انگلیسی بازبینی شود.

این آزمایش به‌طور خودکار هیچ نتیجه عملکردی، ادعای هم‌ارزی، تغییر مدل Canonical، بسته‌شدن M3، Merge یا مجوز Deployment ایجاد نمی‌کند.

## ۷. منابع پژوهشی

- [TLC Model Checking و VIEW](https://lamport.azurewebsites.net/tla/xmxx01-06-27.pdf#page=250)، کتاب *Specifying Concurrent Systems with TLA+*، بخش ۱۴.۳.۳، صفحات ۲۳۹ تا ۲۴۰.
- [TLC Options](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html): قابلیت VIEW و هشدار سربار Profiling.
- [Lamport و Merz، Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): پنهان‌سازی، Refinement Mapping و Stuttering.
- [یادداشت Lamport درباره Temporal Existential Quantifier](https://lamport.azurewebsites.net/tla/rhtml/EE.html).

## ۸. وضعیت فعلی

آزمایش تشخیصی پیشنهادی و محدود به Safety است. در زمان ایجاد سند هیچ نتیجه TLC یا اثبات کامل Quotient ادعا نمی‌شود. ماژول‌های Canonical A0/A2، عملگرهای `Next`، Negative Controlهای اصلی و Config مربوط به Refinement کامل بدون تغییر باقی می‌مانند. PR شماره ۹۹ در وضعیت Draft است.
