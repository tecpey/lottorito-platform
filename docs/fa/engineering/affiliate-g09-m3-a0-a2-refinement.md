**شناسه سند:** G09-M3-A0-A2-REFINEMENT-FA-V1  

# بررسی Refinement از A0 به A2 در G09 M3

**نسخه:** ۰.۱.۰  
**وضعیت:** بررسی تشخیصی Refinement؛ در وضعیت Draft؛ بدون تغییر معیار پذیرش M3  
**منابع اصلی:** \`formal/G09M3WorkerLeaseGeneration.tla\` (A0)، \`formal/A2WorkerLeaseGeneration.tla\` (A2)  
**Wrapper:** \`formal/A0ToA2Refinement.tla\`

## ۱. هدف و جهت بررسی

A0 مجموعه کامل \`claimEvents\` را ذخیره می‌کند؛ A2 یک Summary فشرده نگه می‌دارد. این بررسی فقط یک جهت مشخص را ارزیابی می‌کند:

> **A0 رفتار Concrete و A2 رفتار Abstract است. بررسی می‌کنیم آیا هر رفتار A0 به رفتاری مجاز در A2 نگاشت می‌شود یا خیر.**

در TLA+، Wrapper ماژول A2 را با یک Refinement Mapping نمونه‌سازی می‌کند و \`A2Abstract!Spec\` را به‌عنوان Property مربوط به \`Spec\` مدل A0 بررسی می‌کند. جهت معکوس، یعنی A2 به A0، ادعا نمی‌شود؛ زیرا A2 تمام Payloadهای تاریخی لازم برای بازسازی State کامل A0 را نگه نمی‌دارد.

## ۲. تابع Abstraction پیشنهادی

متغیرهای عملیاتی مشترک به‌صورت Identity نگاشت می‌شوند. چهار متغیر Summary در A2 از مجموعه کامل رویدادهای A0 استخراج می‌شوند:

\`\`\`tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \in claimEvents}
claimEventSequences  <- {e[15] : e \in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN A2NoClaimEvent
                        ELSE CHOOSE e \in claimEvents :
                               e[2] = claimGeneration
\`\`\`

\`A2NoClaimEvent\` دقیقاً Tuple مربوط به حالت بدون رویداد در A2 است. Wrapper برابری آن با \`A2Abstract!NoClaimEvent\` را بررسی می‌کند.

عبارت \`CHOOSE\` فقط زمانی معتبر است که در هر State غیرخالی و قابل‌دسترسی A0 دقیقاً یک Event وجود داشته باشد که فیلد Generation جدید آن (\`e[2]\`) با \`claimGeneration\` جاری برابر باشد. خاصیت \`A0ToA2MappingWellDefined\` وجود و یکتایی این Event را بررسی می‌کند؛ Invariantهای Generation و Count در A0 نیز فعال هستند.

## ۳. تعهدات Refinement

Property اصلی TLC چنین است:

\`\`\`tla
Refinement == A2Abstract!Spec
\`\`\`

در Config، رفتار از \`Spec\` مدل A0 گرفته می‌شود و \`Refinement\` به‌عنوان Property بررسی می‌شود. این همان الگوی استاندارد Refinement در TLA+ است: بررسی Spec سطح Abstract نمونه‌سازی‌شده در برابر Spec پیاده‌سازی تحت یک State Mapping.

این اجرا همچنین موارد زیر را بررسی می‌کند:
- Invariantهای فعلی A0 در حوزه Type، Lease، Ownership، Authorization، Generation و History.
- تعریف‌پذیری Mapping و برابری Tuple حالت بدون Event.
- صحت Type و تمام Invariantهای Summary-specific در A2 نگاشت‌شده.
- تقارن Workerها با همان رابطه \`WorkerPermutations\` که در مدل‌های تشخیصی A0/A2 استفاده شده است.

تعهدات اصلی گام‌به‌گام عبارت‌اند از:
۱. Initialization باید History خالی A0 را به Count صفر، Setهای خالی و \`NoClaimEvent\` در A2 نگاشت کند.  
۲. هر یک از ۱۴ Action در A0 باید به یک Step در A2 یا یک Stuttering Step در مدل Abstract نگاشت شود.  
۳. Actionهای تولیدکننده Claim Event باید یک Event به A0 اضافه کنند و Count/Token/Sequence/Latest Event در A2 را به‌صورت سازگار به‌روزرسانی کنند.  
۴. Protected Transitionها باید \`acceptedHistory\` را در هر دو مدل به‌روزرسانی کنند؛ تعداد Eventهای نگاشت‌شده باید \`NextEventSequence\` را هم‌تراز نگه دارد.  
۵. عملیات ردشده و Actionهای نامرتبط باید Mapping را حفظ کنند.  
۶. Stuttering در A0 باید در State نگاشت‌شده A2 نیز Stuttering باقی بماند.

PASS در TLC فقط شواهدی برای مدل متناهی با ثابت‌ها و کران‌های تعریف‌شده است؛ این نتیجه Proof نامتناهی با TLAPS محسوب نمی‌شود.

## ۴. کنترل‌های اجرا

- نسخه پین‌شده TLA+ Tools v1.7.4 / TLC 2.19؛ SHA-256 فایل JAR توسط Runner کنترل می‌شود.
- Git blob SHA فایل‌های منبع A0 و A2 پین و پیش از اجرا اعتبارسنجی می‌شود.
- ثابت‌ها: \`Workers={W0,W1}\`، \`LeaseDuration=2\`، \`Mutation="none"\`؛ مقادیر \`MaxGeneration=2\` و \`MaxTime=2\` در Source تعریف شده‌اند.
- \`SYMMETRY WorkerPermutations\` مطابق Configهای Canonical حفظ می‌شود.
- اجرای آزمایشی Refinement با چهار Worker در TLC، Heap یک گیگابایتی و بودجه ۳۰ دقیقه انجام می‌شود. اجرای جفت‌شده قبلی A0/A2 با یک Worker و بودجه ۱۰ دقیقه انجام شده بود؛ بنابراین نتایج آن‌ها معیار مستقیم مقایسه عملکرد نیستند.
- خروجی خام TLC، کپی Source و Config، پوشه metadir، Manifest و نتیجه نهایی به‌صورت Artifact نگهداری می‌شوند.
- Timeout، خطای Parser/Config یا خروجی طبقه‌بندی‌نشده، ناقص/نامعتبر است و هرگز PASS محسوب نمی‌شود.

## ۵. تفسیر نتیجه

| نتیجه | معنا |
|---|---|
| \`REFINEMENT_PASS\` | TLC بررسی متناهی Refinement از A0 به A2 را کامل کرده و نقضی نیافته است |
| \`REFINEMENT_OR_INVARIANT_VIOLATION\` | TLC Counterexample تولید کرده است؛ باید مشخص شود Mapping، یک Invariant در A2 یا یک Invariant در A0 نقض شده است |
| \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` | جست‌وجو کامل نشده و هیچ نتیجه‌ای درباره Refinement نمی‌توان گرفت |
| \`INVALID_OR_INCOMPLETE\` | خطای Runtime، Parser، Config یا شواهد؛ هیچ نتیجه‌ای درباره Refinement نمی‌توان گرفت |

اجرای موفق ثابت نمی‌کند A2 می‌تواند Payloadهای تاریخی A0 را بازسازی کند، جهت معکوس Refinement را اثبات نمی‌کند و مجوز بسته‌شدن M3، A3، Merge یا Deployment نیست.

## ۶. مبنای پژوهشی

- [TLA+ Spec Refinement — راهنمای رسمی TLA+](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tla-refinement.md): الگوی استاندارد بررسی Spec انتزاعی با Refinement Mapping در TLC.
- [Abadi و Lamport، The Existence of Refinement Mappings (LICS 1988)](https://www.microsoft.com/en-us/research/publication/the-existence-of-refinement-mappings/)، DOI: 10.1109/LICS.1988.5115: مبانی Refinement Mapping، History کمکی و شرایط کامل‌بودن روش.
- [Lamport و Merz، Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): متغیرهای History، Prophecy و Stuttering و توسعه‌های حفظ‌کننده رفتار.
- [مستندات TLAPS](https://proofs.tlapl.us/): بررسی مکانیکی اثبات‌های سلسله‌مراتبی؛ نسخه فعلی استدلال زمانی عمومی را انجام نمی‌دهد.
- [مستندات Apalache](https://apalache-mc.org/docs/apalache/index.html): بررسی نمادین Bounded و Inductiveness به‌عنوان مسیر مکمل.

## ۷. وضعیت فعلی

این Wrapper و Workflow همچنان تشخیصی و در وضعیت Draft هستند. اجرای #47129512299 با وضعیت `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` و کد خروجی TLC برابر 124 پایان یافت؛ این نتیجه نه Counterexample مربوط به Refinement است و نه PASS. در لحظه Timeout، TLC به عمق 20 رسیده بود، 106,293,486 State تولید کرده بود، 16,475,660 State متمایز یافته بود و 6,499,538 State در Queue باقی مانده بود. SHA-256 فایل Artifact برابر `cd4c92a6ddee2020a2e957cda4745c8c10aaada708c5360be45a2e317294d722` است. کنترل JAR پین‌شده و Hash فایل‌های Source پیش از شروع Model Checking با موفقیت انجام شدند.

این اجرا نشان می‌دهد صرفاً افزایش Timeout و تکرار همان جست‌وجوی سراسری، گام بعدی مناسبی نیست. A0 هنوز `acceptedHistory` کامل را نگه می‌دارد و متغیرهای عملیاتی/درخواست/ساعت مشترک را Identity نگاشت می‌کند؛ بنابراین Mapping از A0 به A2 تاریخچه Claim Event را فشرده می‌کند، اما فضای State گسترده مدل Concrete را تا حد زیادی دست‌نخورده باقی می‌گذارد. راهبرد بعدی باید Refinement را به تعهدات جداگانه تقسیم کند: (۱) نگاشت Initialization، (۲) تعریف‌پذیری و Inductiveness نگاشت، (۳) شبیه‌سازی Action به Action با گروه‌های Claim-producing، Protected، Rejected و Administrative/Time/Lock، و (۴) حفظ Stuttering. از TLC برای یافتن Counterexample در مدل‌های متناهی و محدود و Regression استفاده شود؛ از TLAPS برای تعهدات Inductive مربوط به Safety و Action استفاده شود؛ و Apalache به‌عنوان Cross-check نمادین مستقل برای اجرای Bounded/Inductiveness ارزیابی شود، با این قید که نتایج Bounded صریحاً محدود و غیرنامتناهی گزارش شوند.

یک نقص در کیفیت شواهد Runner نیز باقی است: رشته خروجی `java -version` شامل کوتیشن است و بدون Escape در `manifest.json` قرار می‌گیرد؛ بنابراین Manifest باید با JSON Serializer یا Escape امن تولید و با `python3 -m json.tool` اعتبارسنجی شود. Artifact فعلی همچنان برای TLC log خام و سایر شواهد ذخیره‌شده مفید است، اما تا پیش از اصلاح، Manifest نباید JSON معتبر و قابل‌خواندن ماشینی فرض شود. موفقیت Mutation Sensitivity در A0/A2 جایگزین اثبات Refinement نیست. M3 باز می‌ماند و هیچ مجوزی برای A3، Merge یا Deployment صادر نشده است.
