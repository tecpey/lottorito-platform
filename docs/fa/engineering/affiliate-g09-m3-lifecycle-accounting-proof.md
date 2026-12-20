# اثبات حسابداری چرخه عمر G09 M3 — نامزد پژوهشی

**شناسه سند:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**نسخه:** 0.5.0  
**وضعیت:** اثبات‌های حسابداری و فاکتورگیری Actionها در Head دقیق `336ac156628ea338c46d0f7d86fd053bbd69fa36` موفق شده‌اند؛ اجرای TLC نامزد VIEW در همان Head با Timeout متوقف شده است. قضیهٔ حذف وجودی صریح در commit بعدی اضافه شده و هنوز منتظر اثبات exact-head است. این سند شواهد نامزد پژوهشی است، نه پذیرش M3.

## دامنه و مرز منبع

PR شماره [107](https://github.com/tecpey/lottorito-platform/pull/107) از نوع Draft است و روی PR شماره 106 و شاخه research/g09-m3-heartbeat-guard-proof قرار دارد. اثبات به فایل Canonical زیر متصل است:

formal/G09M3WorkerLeaseGeneration.tla

Git Blob مبنا: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a

تمام ادعاهای چرخه عمر و Projection در این نامزد فقط برای Mutation = "none" و LeaseDuration = 2 معتبر هستند. حالت‌های Mutation منفی کنترل‌های مستقل باقی می‌مانند. هیچ تغییری در مدل Canonical، پیکربندی Canonical TLC، نگاشت Refinement یا تنظیم Canonical VIEW ایجاد نشده است.

## ناوردای نامزد

ناوردای چرخه عمر از TypeOK، LifecycleAccounting، LifecycleEventSequenceBound، LifecycleEventSequenceTyped و LifecycleEventSetsFinite تشکیل شده است.

~~~tla
LifecycleAccounting ==
  mutationCount =
    Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
  /\ \A e \in claimEvents : e[15] <= mutationCount
  /\ \A e \in acceptedHistory : e[20] <= mutationCount
~~~

فیلد توالی برای رکورد Claim Event در اندیس 15 و برای رکورد Protected Mutation در اندیس 20 است. تازگی از رابطه NextEventSequence = mutationCount + 1 نتیجه می‌شود که از رابطه حسابداری به دست می‌آید. چهار Action تولیدکننده رویداد عبارت‌اند از InitialClaim، Reclaim، CompetingReclaim و ApplyProtectedTransition. ده خانواده دیگر از Actionهای Next، در حالت Mutation مبنا، مجموعه‌های چرخه عمر و شمارنده را حفظ می‌کنند.

## شواهد TLAPS با Head دقیق

اجرای CI با Head دقیق، شماره **50592807249** و commit زیر، با موفقیت تکمیل شد:

42de0053d221a8eb1a1ef6d13d0190f595fd61e0

Artifact نگهداری‌شده: g09-m3-lifecycle-accounting-50592807249-1 با شناسه 17352701772.

| واحد اثبات | نتیجه |
|---|---:|
| تازگی عمومی توالی | ۱ از ۱ |
| Cardinality برای Singleton تازه و مجموعه خالی | ۴ از ۴ |
| Initialization و تازگی رکوردهای چرخه عمر | ۳۰ از ۳۰ |
| لم‌های حسابی مستقل | ۳ از ۳ |
| استقرای Actionهای چرخه عمر | ۴۶۳ از ۴۶۳ |
| خوش‌نوعی Visible TypeOK و رکوردها | ۵۷۸ از ۵۷۸ |
| مونتاژ ناوردای استقرایی و زمانی | ۱۶۳ از ۱۶۳ |

نتیجه استقرای Actionها شامل ۱۵۸ تعهد اثبات‌شده با SMT و ۳۰۵ تعهد بدیهی است. نتیجه TypeOK شامل ۱۷۹ تعهد SMT و ۳۹۹ تعهد بدیهی است. مونتاژ ناوردا شامل ۴۴ تعهد SMT و ۱۱۹ تعهد بدیهی است؛ تعهد بسته‌شدن زمانی با LS4/PTL اثبات شده است. تطبیق SHA مربوط به Checkout دقیق و ثابت‌ماندن Git Blob منبع Canonical A0 نیز تأیید شده است.

کنترل منفی سخت‌گیرانه باید شکست بخورد: یک تعهد آن عمداً ناموفق است، فرایند با کد خروجی ۱۰ خاتمه می‌یابد و نشانگر نتیجه false ثبت می‌شود. فرمان‌های اثبات مثبت با موفقیت خاتمه یافته‌اند. در اجرای قبلی، با وجود اثبات تمام تعهدهای تولیدشده، یک توجیه SUFFICES جا افتاده بود و TLAPS به‌درستی کد ۱۱ (اثبات ناقص) برگرداند. توجیه مفقود اضافه شد و اجرای دقیق فعلی با اثبات هر ۱۶۳ تعهد و بدون گزارش اثبات ناقص به پایان رسید.

## شواهد Projection Congruence و مرز VIEW

در workflow شماره **50598464363** روی Head دقیق `336ac156628ea338c46d0f7d86fd053bbd69fa36`، هر شش ماژول Factorization/Projection در حالت strict اجرا شدند و مجموع **۷۴/۷۴ تعهد** را اثبات کردند. نتیجهٔ ثبت‌شده در Manifest برابر `PROJECTION_CONGRUENCE_ALL_MODULES=PASS` است. این ۷۴ تعهد، علاوه بر اثبات‌های چرخه عمر، بخشی از مجموع **۱٬۳۲۲/۱٬۳۲۲ تعهد اثبات‌شده** در همان اجرای TLAPS هستند. این شمارنده تعداد تعهدهای اثبات‌شده را نشان می‌دهد، نه تضمین صحت Runtime یا تکمیل Model Checking.

ممیزی منبع در همان Head نشان می‌دهد Tuple کامل حالت ۳۱ متغیر دارد: ۲۹ متغیر در `VisibleVars` و دقیقاً دو متغیر پنهان یعنی `workerClock` و `requestPreLockValid`. تخصصی‌سازی Heartbeat Guard برای `Mutation = "none"` ثابت می‌کند guard قابل مشاهده به `LeaseGuard(persistenceTime)` تقلیل می‌یابد؛ این نتیجه به حالت‌های منفی Mutation تعمیم ندارد. `TypeOK` کامل دو متغیر پنهان را نیز پوشش می‌دهد؛ بنابراین پیکربندی VIEW باید ناوردای `VisibleTypeOK` را بررسی کند و خوش‌نوعی بخش پنهان از مسیر اثبات رسمی پشتیبانی شود.

**نتیجهٔ TLC نامزد VIEW در Run شماره 50598464363:** اجرای دقیق روی همان SHA با کد **124** در سقف ۲۵ دقیقه متوقف شد. آخرین شمارنده‌ها: **292,564,884 حالت تولیدشده، 40,829,871 حالت متمایز و 13,160,362 حالت در صف**. لاگ counterexample یا نقض invariant گزارش نکرد؛ اما اجرای کامل هم نشده است. وضعیت رسمی **TIMEOUT / INCONCLUSIVE** است، نه PASS و نه شکست صحت مدل. Artifact شماره **17356235365** با digest برابر `sha256:3d13428288415db8e452e95e6ef6ee87b8fa1854ec89e9b5fdb6b59a4d13b25b` لاگ را نگه می‌دارد.

پس از این اجرا، قضیهٔ صریح `VisibleNextExistentialProjection` اضافه شد تا حذف وجودی `workerClock'` و `requestPreLockValid'` از `Next` را مستقیماً با `ProjectedNext` برابر کند. این تغییر در commit **a9262edc10ef362b32110c74083fdf1f9b32bd31** ثبت شده است. در زمان این به‌روزرسانی، برای این قضیه هنوز شاهد TLAPS با Head دقیق در دست نیست؛ بنابراین آن را اثبات‌شده تلقی نمی‌کنیم.

هیچ Full-State baseline متناظری با همان نسخه ابزار، ثابت‌ها، JVM، تعداد Worker و سقف زمان هنوز اجرا و ثبت نشده است. ازاین‌رو هیچ ادعایی دربارهٔ درصد کاهش فضای حالت یا افزایش سرعت مجاز نیست. پیکربندی Canonical TLC و تنظیم Canonical VIEW دست‌نخورده باقی مانده‌اند.

## دروازه‌های باقی‌مانده

1. اجرای strict قضیهٔ `VisibleNextExistentialProjection` روی Head دقیق فعلی و نگهداری Log/Manifest؛ تا آن زمان قضیه pending است.
2. بازبینی مستقل اینکه رابطهٔ `ProjectedNext` هیچ وابستگی به متغیرهای پنهان حالت جاری ندارد و هر Action family دارای hidden extension کامل و نوع‌دار است.
3. اجرای Full-State baseline متناظر با همان منبع، ثابت‌ها، نسخه ابزار، JVM، تعداد Worker و سقف زمان؛ سپس مقایسهٔ generated/distinct/queued states، زمان، حافظه و Fingerprint.
4. بررسی جداگانهٔ کارایی و گلوگاه‌های حالت قابل مشاهده؛ Timeout فعلی نشان می‌دهد حذف دو متغیر پنهان به‌تنهایی برای تکمیل TLC در ۲۵ دقیقه کافی نبوده است.
5. بازبینی مستقل کل اثبات، اسناد و Artifactها؛ سپس تصمیم دربارهٔ گام بعدی M3.



1. اجرای strict هر شش ماژول Factorization/Projection در Workflow روی SHA دقیق، ثبت شمار تعهدات هر ماژول و نگهداری Log و Manifest؛ شکست یا نبود Artifact مانع عبور است.
2. اجرای TLC نامزد با Artifact دقیق TLA+ Tools و نگهداری Stateها، Fingerprintها، زمان و Logهای کامل. Timeout یا اجرای ناقص PASS نیست.
3. اجرای Full-State متناظر با همان منبع، ثابت‌ها، نسخه ابزار، JVM، تعداد Worker و سقف زمان؛ تا پیش از آن هیچ درصد کاهش فضای حالت یا سرعت اعلام نشود.
4. بازبینی مستقل فاکتورگیری، اثبات چرخه عمر، فرض‌ها، اسناد و Artifactها.
5. پس از تکمیل موارد بالا ارزیابی شود که آیا شواهد برای دروازه پذیرش بعدی M3 کافی هستند یا خیر.

## مواردی که این نامزد ادعا نمی‌کند

این نامزد صحت Production/Runtime، Refinement از A0 به A2، صحت تسویه مالی واقعی یا پذیرش M3 را اثبات نمی‌کند. همچنین مجوز Merge، Deploy، تغییر مدل Canonical یا فعال‌سازی VIEW در پیکربندی Canonical TLC نیست. PR شماره 107 همچنان Draft/Open باقی می‌ماند.

## منابع روش‌شناختی

- [راهنمای رسمی TLAPS برای اثبات‌های سلسله‌مراتبی](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html)
- [Lamport — Proving Safety Properties](https://lamport.azurewebsites.net/tla/proving-safety.pdf)
- [راهنمای TLAPS درباره گزینه‌های پیشرفته و کدهای خروج Strict](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Advanced_options.html)


## آخرین شواهد exact-head — ۲۰ دسامبر ۲۰۲۶

- شواهد مبنای پیش از اصلاح: Head `dab9f6f84abd6287f887d16fc39811e345b90877`؛ Checkout دقیق و Git Blob مدل Canonical A0 تأیید شدند.
- Workflow شماره **50594522835**: Job اثبات چرخه عمر موفق شد؛ Artifact شماره **17353545588** شامل Manifest و لاگ‌هاست. نتیجه مونتاژ ناوردا **۱۶۹/۱۶۹** (۴۷ SMT و ۱۲۲ بدیهی)، استقرای Actionها **۴۶۳/۴۶۳** و TypeOK **۵۷۸/۵۷۸** است.
- Job TLC نامزد با کد **124** در سقف ۲۵ دقیقه متوقف شد. این Timeout است؛ نه PASS و نه counterexample.
- اصلاح Workflow اکنون در شاخه PR اعمال شده است: شش ماژول Factorization/Projection در حالت strict، به ترتیب وابستگی اجرا و Log/Manifest هرکدام در Artifact نگهداری می‌شوند. نتیجه این دروازه فقط پس از تکمیل اجرای جدید روی Head اصلاح‌شده قابل اعلام است.

