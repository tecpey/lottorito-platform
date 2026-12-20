# اثبات حسابداری چرخه عمر G09 M3 — نامزد پژوهشی

**شناسه سند:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**نسخه:** 0.3.0  
**وضعیت:** اثبات TLAPS با Head دقیق و در دامنه مبنای اعلام‌شده کامل شده است. این فقط شواهد یک نامزد پژوهشی است و به‌معنای پذیرش M3 نیست.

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

شاخه پایه‌ای که این PR روی آن قرار گرفته، فاکتورگیری متصل به منبع برای هر ۱۴ خانواده Action از Next را دارد. اجرای دقیق CI شماره **50440234704** با commit 7e4a3f2b4263a350bcb26605b173eebe2cc026ff با موفقیت تکمیل شد و **۵۲ تعهد از ۵۲ تعهد** مونتاژ Projection را اثبات کرد (۱۹ تعهد SMT و ۳۳ تعهد بدیهی). Artifact آن g09-m3-hidden-state-action-proofs-50440234704-1 با شناسه 17289887192 است. مقایسه Git از آن commit تا Head شاخه پایه یعنی ce11b12aaf40b7710d7638530474ac84c0f304b1 نشان می‌دهد commitهای بعدی فقط مستنداتی بوده‌اند و فایل‌های Factorization تغییر نکرده‌اند.

این مونتاژ اثبات می‌کند که رابطه کامل Next به Projection قابل مشاهده هر Action و Extension متغیرهای پنهان آن فاکتور می‌شود و مشخصه‌سازی Projected-Step را در دامنه Mutation = "none" اثبات می‌کند. Extensionهای پنهان برای خانواده‌های StartRequest، Stutter و تغییر Worker Clock صریح و Total هستند. این نتیجه به حالت‌های منفی Mutation تعمیم داده نمی‌شود.

ممیزی منبع نشان می‌دهد Tuple کامل حالت ۳۱ متغیر دارد: ۲۹ متغیر در VisibleVars و دقیقاً دو متغیر پنهان یعنی workerClock و requestPreLockValid. هر ۱۶ ناوردای غیر از TypeOK در پیکربندی Canonical فقط به حالت قابل مشاهده وابسته‌اند. خود TypeOK دو متغیر پنهان را نیز پوشش می‌دهد؛ بنابراین در TLC مبتنی بر VIEW باید VisibleTypeOK بررسی شود و نباید TypeOK کامل را به‌اشتباه ناوردای سازگار با View فرض کرد. خوش‌نوعی متغیرهای پنهان در اثبات رسمی پوشش داده شده است.

**VIEW فقط برای یک پیکربندی TLC نامزد با هویت مستقل، ثابت‌های مبنای دقیق و خواص صرفاً قابل مشاهده واجد شرایط است.** پیکربندی Canonical TLC دست‌نخورده باقی می‌ماند. پیکربندی نامزد VIEW و اجرای TLC آن هنوز ایجاد یا اعتبارسنجی نشده‌اند.

## دروازه‌های باقی‌مانده

1. ایجاد ماژول/پیکربندی جداگانه TLC نامزد با VisibleVars و ناورداهای قابل مشاهده؛ پیکربندی Canonical نباید تغییر کند.
2. اجرای TLC با Artifact دقیق TLA+ Tools و نگهداری تعداد Stateها، Fingerprintها و Logهای کامل. Timeout یا اجرای ناقص PASS نیست.
3. بازبینی مستقل فاکتورگیری کامل، اثبات چرخه عمر، پیش‌فرض‌ها و Artifactها.
4. پس از آن ارزیابی شود که آیا شواهد برای دروازه پذیرش بعدی M3 کافی هستند یا خیر.

## مواردی که این نامزد ادعا نمی‌کند

این نامزد صحت Production/Runtime، Refinement از A0 به A2، صحت تسویه مالی واقعی یا پذیرش M3 را اثبات نمی‌کند. همچنین مجوز Merge، Deploy، تغییر مدل Canonical یا فعال‌سازی VIEW در پیکربندی Canonical TLC نیست. PR شماره 107 همچنان Draft/Open باقی می‌ماند.

## منابع روش‌شناختی

- [راهنمای رسمی TLAPS برای اثبات‌های سلسله‌مراتبی](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html)
- [Lamport — Proving Safety Properties](https://lamport.azurewebsites.net/tla/proving-safety.pdf)
- [راهنمای TLAPS درباره گزینه‌های پیشرفته و کدهای خروج Strict](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Advanced_options.html)
