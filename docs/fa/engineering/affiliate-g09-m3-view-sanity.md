# G09 M3 — دروازه صحت‌سنجی انتزاع VIEW در TLC

**شناسه سند:** LOT-AFFILIATE-G09-M3-VIEW-SANITY-001  
**نسخه:** ۰.۱.۰  
**وضعیت:** کنترل پژوهشی پیشنهادی؛ فقط مدل ساختگی؛ هیچ Projection روی مدل M3 تصویب نشده است

## ۱. هدف

پیش از استفاده از قابلیت VIEW در TLC برای کاهش فضای حالت G09 M3، ابتدا معنای ابزار و خطر انتزاع فاقد Congruence را با یک مدل کوچک، مستقل و قابل‌بازتولید اعتبارسنجی می‌کنیم.

این آزمایش به یک State Machine ساختگی با دو متغیر محدود است. هیچ تغییری در A0، A2، Refinement از A0 به A2، رابطه Canonical یعنی Next یا هیچ‌یک از Negative Controlها ایجاد نمی‌کند. این آزمایش VIEW را روی پروتکل G09 M3 اعمال نمی‌کند.

## ۲. علت نیاز به این دروازه

قابلیت VIEW در TLC هویت State را تغییر می‌دهد: Stateهایی که View یکسان دارند در Exploration معادل در نظر گرفته می‌شوند. این کار می‌تواند گراف مورد پیمایش را کوچک کند؛ اما اگر انتزاع، Stateهایی با Enabled Action متفاوت یا مجموعه متفاوتی از Successorهای قابل‌مشاهده را ادغام کند، ممکن است رفتار قابل‌دستیابی و نقض Invariant را پنهان کند.

مدل ساختگی دو حالت دارد:

- **Baseline دارای Congruence:** متغیر پنهان بر Enabledness یا اثر قابل‌مشاهده Transition اثر ندارد. اجرای Full-state و VIEW باید هر دو بدون نقض Invariant قابل‌مشاهده کامل شوند.
- **Negative Control فاقد Congruence:** Transition قابل‌مشاهده فقط پس از تغییر متغیر پنهان فعال می‌شود و مقداری خارج از محدوده برای متغیر قابل‌مشاهده تولید می‌کند. مدل Full-state باید نقض Invariant را پیدا کند؛ VIEW عمداً Successor پنهان را با State اولیه ادغام می‌کند و انتظار می‌رود نقض را از دست بدهد.

نتیجه دوم یک نمایش عمدی False Negative است؛ نتیجه موفقیت‌آمیز Verification محسوب نمی‌شود.

## ۳. منطق پذیرش رسمی

این تست فقط در صورتی موفق است که هر چهار خروجی مورد انتظار رخ دهد:

۱. مدل دارای Congruence، Full-state: تکمیل بدون نقض Invariant؛
۲. مدل دارای Congruence، VIEW: تکمیل بدون نقض Invariant؛
۳. Mutant فاقد Congruence، Full-state: کشف نقض مورد انتظار VisibleBounded؛
۴. Mutant فاقد Congruence، VIEW: تکمیل بدون کشف نقض؛ این خروجی نشان می‌دهد چرا بدون استدلال Congruence نمی‌توان به VIEW اعتماد کرد.

خروجی چهارم صریحاً نمایش مورد انتظار از Unsoundness انتزاع است، نه PASS برای Mutant.

## ۴. پیامدها برای G09 M3

ممیزی فعلی Source نشان می‌دهد که شاید بتوان workerClock و requestPreLockValid را فقط از بررسی State Invariantهای A0/A2 و فقط در حالت Mutation = none پنهان کرد. این موضوع هنوز اثبات نشده است.

پیش از هر اجرای واقعی VIEW روی G09 M3، تمام موارد زیر باید تثبیت شوند:

- هر Invariant در Config مربوط به Projection باید فقط از متغیرهای باقی‌مانده در View استفاده کند. TypeOK و A2TypeOK از اجرای Projected حذف می‌شوند، زیرا متغیرهای پنهان را نیز بررسی می‌کنند؛ این دو باید در اجرای جداگانه Full-state باقی بمانند.
- برای هر یک از ۱۴ خانواده Action در مدل Canonical، Enabledness معادل و مجموعه یکسان Successor Projectionهای قابل‌مشاهده برای Stateهایی با Projection یکسان اثبات شود.
- StartRequest ممکن است workerClock را فقط برای محاسبه requestPreLockValid' پنهان بخواند؛ این Read نباید بر Guard یا Update قابل‌مشاهده اثر بگذارد.
- SetWorkerClockSkew باید در Projection قابل‌مشاهده یک Stuttering Transition باشد.
- HeartbeatGuard باید مقادیر پنهان را فقط در Mutation Modeهای prelock_time و worker_clock بخواند. Projection در هر دو Mode باید غیرفعال بماند.
- بررسی Temporal Refinement از A0 به A2 باید Full-state باقی بماند؛ زیرا Mapping فعلی workerClock و requestPreLockValid را با Identity نگاشت می‌کند.
- Negative Controlهای موجود بدون تغییر باقی بمانند و بدون VIEW اجرا شوند.

ماتریس Source به تفکیک Action در سند Verification Strategy، ابزار بازبینی است، نه Proof مکانیکی. موفقیت آزمایش ساختگی، تعهدهای اختصاصی پروتکل را برآورده نمی‌کند.

## ۵. کنترل ابزار و شواهد

- SHA-256 فایل TLC روی 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88 پین شده است.
- Runner برای Exploration کوچک و قطعی از یک TLC Worker استفاده می‌کند.
- هویت Config، ماژول Source، Runner Script، Workflow و JAR ثبت می‌شود.
- Log خام و طبقه‌بندی نتیجه به‌صورت Artifact غیرقابل‌تغییر ذخیره می‌شود.
- Workflow فقط زمانی موفق تلقی می‌شود که Oracle چهارحالته Full/View و Mutant/False-Negative دقیقاً مطابق انتظار باشد.

## ۶. اهداف خارج از محدوده و محدودیت‌ها

این دروازه هیچ‌یک از موارد زیر را ادعا نمی‌کند: Congruence مربوط به Projection در G09 M3؛ تکمیل Invariantهای A0/A2؛ Refinement یا هم‌ارزی Temporal؛ کاهش State Space یا بهبود Performance؛ صحت Production/Runtime؛ پذیرش M3 یا مجوز Merge/Deployment.

## ۷. منابع

- [مرجع پیکربندی TLC — VIEW](https://docs.tlapl.us/using:tlc:config_file): گزینه VIEW برای State Abstraction.
- [TLA+ By Example — انتزاع View](https://learning.tlapl.us/blocking-queue/view/): Stateهای دارای View یکسان معادل در نظر گرفته می‌شوند؛ خاصیت مورد بررسی باید تحت View حفظ شود.
- [Learn TLA+ — بهینه‌سازی Model Checking](https://learntla.com/topics/optimization.html): VIEW می‌تواند فضای حالت را کاهش دهد، اما انتخاب نادرست آن Stateهای معتبر را نیز حذف می‌کند.
- [Lamport، کتاب Specifying Systems، فصل ۱۴](https://lamport.azurewebsites.net/tla/book-02-02-27.pdf): معنای Model Checking در TLC و کلاس Propertyهای پشتیبانی‌شده.
- [وب‌سایت رسمی TLAPS](https://proofs.tlapl.us/): TLAPS اثبات‌ها را مکانیکی بررسی می‌کند و برای Safety مناسب است، اما Temporal Reasoning انجام نمی‌دهد.

## ۸. وضعیت فعلی

این یک دروازه پیشنهادی و صرفاً ساختگی است. این سند هیچ Config واقعی VIEW برای G09 M3 ایجاد نمی‌کند. گام بعدی مخصوص پروتکل، صورت‌بندی و بازبینی مستقل Projection Congruence بر مبنای Git Blob SHA دقیق Sourceهای A0/A2 است؛ سپس باید TypeOK به‌صورت Full-state و Invariantهای قابل‌مشاهده به‌صورت Matched و جداگانه اجرا شوند.