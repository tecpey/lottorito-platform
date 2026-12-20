# اثبات حسابداری چرخه عمر G09 M3 — نامزد پژوهشی

**شناسه سند:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**نسخه:** 0.4.0  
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

در اجرای قبلی CI شماره **50440234704** روی commit `7e4a3f2b4263a350bcb26605b173eebe2cc026ff`، مونتاژ Projection با **۵۲/۵۲ تعهد** (۱۹ SMT و ۳۳ بدیهی) موفق شد؛ Artifact آن `17289887192` است. این شاهد تاریخی به نسخه پیشین چیدمان ماژول‌ها تعلق دارد.

در PR فعلی، تعریف‌های مشترک `VisibleVars` و TypeOK به ماژول `G09M3LifecycleModelPredicates.tla` منتقل شده‌اند و زنجیره EXTENDS در ماژول‌های Factorization تغییر کرده است. Workflow روی Head فعلی هنوز این شش ماژول اثبات Projection را اجرا نمی‌کند؛ بنابراین نتیجه ۵۲/۵۲ را نمی‌توان شاهد exact-head برای SHA فعلی دانست. گام اصلاحی این commit، اجرای strict و ثبت جداگانه هر شش ماژول به ترتیب وابستگی در همان job اثبات است.

ساختار اثبات شامل ۱۴ خانواده Action است: هر Action به رابطه قابل مشاهده و Extension متغیرهای پنهان فاکتور می‌شود؛ Extensionهای پنهان برای StartRequest، stutter و تغییر Worker Clock صریح و total هستند. مونتاژ `ProjectedStepCharacterization` این رابطه را در دامنه `Mutation = "none"` جمع‌بندی می‌کند. این ادعا به حالت‌های منفی Mutation تعمیم داده نمی‌شود. معیار نهایی، اجرای strict روی SHA دقیق و بررسی لاگ و Artifact جدید است.

ممیزی منبع نشان می‌دهد Tuple کامل حالت ۳۱ متغیر دارد: ۲۹ متغیر در VisibleVars و دقیقاً دو متغیر پنهان یعنی workerClock و requestPreLockValid. هر ۱۶ ناوردای غیر از TypeOK در پیکربندی Canonical فقط به حالت قابل مشاهده وابسته‌اند. خود TypeOK دو متغیر پنهان را نیز پوشش می‌دهد؛ بنابراین در TLC مبتنی بر VIEW باید VisibleTypeOK بررسی شود و نباید TypeOK کامل را به‌اشتباه ناوردای سازگار با View فرض کرد. خوش‌نوعی متغیرهای پنهان در اثبات رسمی پوشش داده شده است.

**پیکربندی نامزد VIEW جداگانه ایجاد شده است؛ اما اجرای TLC آن در Run شماره 50594522835 روی SHA فعلی با Timeout پایان یافت، نه با PASS و نه با نقض invariant.** پس از ۲۵ دقیقه، TLC تعداد 257,794,214 حالت تولیدشده، 35,844,780 حالت متمایز و 11,420,447 حالت در صف گزارش کرد. Artifact شماره 17354610089 لاگ را نگه می‌دارد. این اعداد وضعیت میانی در لحظه Timeout هستند و برآورد کل فضای حالت نیستند.

پیکربندی Canonical TLC دست‌نخورده باقی مانده است. VIEW فقط برای پیکربندی نامزد و پس از تأیید exact-head اثبات Congruence قابل ارزیابی است؛ اجرای فعلی به دلیل نبود اثبات کامل Projection در همان Head، شاهد پذیرش VIEW محسوب نمی‌شود.

## دروازه‌های باقی‌مانده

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

