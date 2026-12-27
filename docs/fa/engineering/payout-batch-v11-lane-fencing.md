# LOT-PAYOUT-001-BATCH-V11 — نوار اجرای مستقل، تلاش‌ها و Fencing

**شناسه سند:** LOT-PAYOUT-001-BATCH-V11 | **نسخه:** ۰.۲.۰ | **وضعیت:** پیاده‌سازی Runtime در CI روی PR پیش‌نویس تأیید شده؛ Merge و Production نشده | **تاریخ:** ۲۰۲۶-۱۲-۲۳

## ۱. هدف و مرجعیت

این سند اسلایس قابلیت اطمینان بعد از V10 را مشخص می‌کند. وجود پیاده‌سازی، راستی‌آزمایی، آمادگی Production، تأیید Provider، اختیار نگهداری وجوه یا مجوز اجرای پرداخت واقعی را ادعا نمی‌کند.

سیاست مورد تأیید مالک:

**NoNewBatchWhilePriorLaneIsUnresolved — تا وقتی نوار اجرای قبلی تعیین‌تکلیف نشده، Batch جدید آغاز نشود.** اگر Batch روزانه قبلی برای همان Tenant/Product/Pipeline همچنان حل‌نشده باشد، Batch روز بعد نباید شروع شود. اگر Lease کارگر آن منقضی شده باشد، ابتدا باید Attempt منقضی ثبت و همان Batch منطقی با Attempt جدید و Fencing Token بزرگ‌تر، به‌شکل امن بازیابی شود. اگر بازیابی امن ممکن نباشد، فقط اپراتور مجاز می‌تواند با ثبت دلیل و شواهد آن را تعیین‌تکلیف کند. هیچ کار مربوط به روز ازدست‌رفته‌ای نباید بی‌صدا حذف، جایگزین یا موفق فرض شود.

سیاست مالک پذیرفته شده است. Schema افزایشی V11 و سرویس Runtime مبتنی بر TypeScript اکنون به‌صورت یکپارچه در PR شماره ۱۴۳ با وضعیت Draft وجود دارند و آزمون‌های CI تعریف‌شده را با موفقیت گذرانده‌اند؛ بااین‌حال Candidate ادغام‌نشده و در انتظار بازبینی است و پیاده‌سازی فعال Production محسوب نمی‌شود. Runtime هنوز به Scheduler/Server متصل نشده، Credential یا مرز Pool مربوط به Worker تولیدی اثبات نشده و Cutover Production انجام نشده است. مدت Lease باید برای هر Tenant/Product/Pipeline صریحاً پیکربندی شود و مقدار پیش‌فرض Production مصوبی ندارد. اختیار و جریان Retry/Waiver طبق Issue شماره ۱۴۵ همچنان باز است.

## ۲. خط مبنای V10 و عیب‌های تأییدشده

منبع روی `main` در Commit زیر بررسی شد:

`975c7f5022e6cedb89222403c310221605687c37`

- مهاجرت `V10__payout_batch_runs.sql` یک Batch منطقی با کلید یکتای `(tenant_id, product_id, run_date, kind)` تعریف می‌کند؛ وضعیت‌ها `running | succeeded | failed` هستند.
- تابع `start_payout_batch` ردیف موجود را برمی‌گرداند و آن را بازیابی نمی‌کند؛ Lease کارگر، Heartbeat و Fencing Token ندارد.
- در `batch.ts`، ردیف موجود با وضعیت `succeeded` به `succeeded` و هر وضعیت دیگری به `failed` تبدیل می‌شود. بنابراین Batch موجود با وضعیت `running` به‌اشتباه در خروجی برنامه `failed` گزارش می‌شود؛ این عیب در نتیجهٔ Application است، نه تغییر وضعیت دیتابیس.
- `sweeper.ts` پرداخت‌های مانده را در محدوده Tenant/Product انتخاب می‌کند و مجموعه کاندیداها را به تاریخ یک Batch محدود نمی‌کند.
- آشتی‌دهی V8 جمعیت `payout_instructions` در وضعیت‌های `settled` و `in_transit` را در محدوده جاری بررسی می‌کند؛ به یک Batch V10 یا تاریخ خاص محدود نیست.
- Sweep، Reconciliation و Finalization اکنون در تراکنش‌های جداگانه اجرا می‌شوند. در هر تراکنش اثرگذار، مالکیت اجرایی مشترکی اعتبارسنجی نمی‌شود.
- تابع `record_payout_recon_run` کلیدهای سطح بالای JSONB را با عملگر الحاق به `stages` اضافه می‌کند؛ سپس `finish_payout_batch` کل `stages` را با شیء نتایج Stage جایگزین می‌کند. نتیجه TypeScript فعلی، `runId` را داخل `stages.recon.detail` نیز نگه می‌دارد؛ پس هویت Recon به‌طور کامل از بین نمی‌رود، اما Metadata سطح بالا بازنویسی می‌شود و Schema نیز پیوند Foreign Key نوع‌دار و مختص هر Attempt ندارد.
- تست شماره ۵ در `payout.batch.test.ts` وجود لینک Recon را اثبات نمی‌کند؛ شرط جایگزین `Object.keys(stages).length >= 2` می‌تواند بدون بررسی Run ID واقعی موفق شود.

تست‌های Batch در V10 روی PGlite اجرا شده‌اند. این تست‌ها قفل‌گذاری چندنشستی PostgreSQL یا رقابت واقعی Workerها را اثبات نمی‌کنند.

## ۳. مدل داده پیشنهادی

### ۳.۱ Batch منطقی

`payout_batch_runs` را به‌عنوان هویت پایدار نگه می‌داریم:

`(tenant_id, product_id, run_date, kind)`

بازیابی یا Retry باید همان شناسه Batch منطقی را استفاده کند. ساخت Batch جایگزین با تاریخ بعدی برای دور زدن کار حل‌نشده مجاز نیست.

### ۳.۲ Execution Lane

جدول `payout_execution_lanes` با کلید یکتای زیر اضافه شود:

`(tenant_id, product_id, kind)`

فیلدهای پیشنهادی:

- `active_batch_id`: Batch منطقی که در حال حاضر مالک یا مسدودکننده Lane است؛
- `active_attempt_id`: Attempt دارای Lease فعلی؛ وقتی Lane به‌علت تصمیم اپراتور مسدود است می‌تواند تهی باشد؛
- `lease_owner`، `lease_expires_at` و `heartbeat_at`؛
- `fencing_token` با افزایش یکنواخت؛
- `last_resolved_run_date` یا نشانگر پیشرفت معادل که معنای آن صریحاً تعریف شده باشد؛
- زمان‌ها و قیود یکپارچگی.

Lane مرز سریال‌سازی است. تاریخ‌های متفاوت برای همان Tenant/Product/Pipeline باید روی یک ردیف مشترک رقابت کنند. کلید Batch که فقط `run_date` را دربر می‌گیرد، مرز هم‌زمانی کافی نیست.

### ۳.۳ Attemptها و رویدادهای حسابرسی

جدول `payout_batch_attempts` اضافه شود: یک هویت مستقل برای هر بار تصاحب Worker، شامل شماره Attempt، شناسه Worker، Fencing Token، زمان شروع/Heartbeat/پایان، نتیجه، طبقه‌بندی خطا، خلاصه Stageها و مرجع nullable به Recon Run.

نتایج Attempt حداقل باید `running`، `succeeded`، `failed` و `lease_expired` را از هم جدا کنند. انقضای Lease شکست تجاری نیست.

رویدادهای افزایشی و تغییرناپذیر Lane/تصمیم برای Claim، Heartbeat، انقضا، بازیابی، Retry اپراتور و Waiver/تعیین‌تکلیف اضافه شوند. تصمیم اپراتور باید هویت احراز‌شده بازیگر، نوع تصمیم، دلیل، مرجع/هش شواهد و زمان را ثبت کند. هویت بازیگر را از رشته آزاد ارسالی Client استنباط نکنید.

مرجع Recon باید Foreign Key مرکب `(tenant_id, product_id, recon_run_id)` به `payout_recon_runs` باشد؛ کلید مرجع دقیق در زمان پیاده‌سازی مهاجرت بررسی شود.

## ۴. قرارداد وضعیت و بازیابی

۱. **Lane بدون مالک:** Lane به‌صورت اتمیک ایجاد/خوانده و قفل می‌شود؛ سپس Batch منطقی در آن Claim می‌شود.

۲. **Lease معتبر:** پاسخ `busy/running` برگردد؛ Attempt جدید ساخته نشود و Stageها دوباره اجرا نشوند.

۳. **Lease منقضی:** Attempt قبلی به `lease_expired` تغییر وضعیت دهد، رویداد ثبت شود، Fencing Token در Lane افزایش یابد و Attempt جدید برای همان Batch در یک تراکنش ساخته شود.

۴. **Attempt بازیابی‌شده:** همان Batch ادامه پیدا کند؛ اجرای روز جدید نباید جای آن را بی‌صدا بگیرد.

۵. **Attempt موفق:** نتیجه تمام Stageهای الزامی ثبت شود، Batch پایان یابد، Attempt موفق و Lane آزاد شود؛ همه در یک تراکنش.

۶. **شکست تجاری:** Attempt شکست‌خورده حفظ و Lane مسدود شود. تاریخ بعدی تا تعیین‌تکلیف مجاز شروع نشود.

۷. **Retry اپراتور:** Attempt جدید برای همان Batch ساخته شود و تمام Attemptهای قبلی باقی بمانند. اگر وضعیت خلاصه Batch در V10 باید از `failed` به `running` برگردد، V11 باید Guard را با مسیر انتقالی محدود و کنترل‌شده جایگزین کند. تاریخچه Attempt هرگز بازنویسی نشود.

۸. **Waiver/تعیین‌تکلیف اپراتور:** Lane فقط با تصمیم صریح و قابل‌ممیزی آزاد شود. Batch همچنان به‌عنوان failed/waived ثبت می‌ماند؛ صرفاً برای بازکردن زمان‌بندی نباید موفق نام‌گذاری شود.

نقش دقیق اپراتور، الزام کنترل دو نفره، قالب شواهد و نیاز به Checker دوم برای Waiver هنوز تصمیم حاکمیتی باز هستند. تا زمان تعیین آن‌ها، پیاده‌سازی باید Fail-closed باشد و اختیار جدیدی اختراع نکند.

## ۵. پروتکل Lease و Fencing

- دیتابیس مرجع مالکیت Lease و تولید Fencing Token است.
- Claim و بازیابی در تراکنشی کوتاه انجام می‌شوند: ایجاد Lane در صورت فقدان؛ `SELECT ... FOR UPDATE`؛ بررسی Batch/Attempt فعلی؛ رد Lease فعال معتبر؛ یا انقضا/بازیابی همان Batch با Token بعدی.
- تصمیم انقضا با زمان دیتابیس گرفته شود. پس از گرفتن قفل ردیف Lane از `clock_timestamp()` استفاده کنید؛ ساعت Worker یا زمان شروع تراکنش مبنای انقضا نباشد.
- Heartbeat فقط در صورت تطبیق Tenant/Product/Lane، Attempt، شناسه Worker، Token و معتبر بودن Lease پذیرفته شود. Heartbeat قدیمی خطای `LeaseLost` برگرداند.
- هر نوشتن منتسب به Batch باید در همان تراکنش اثر، Lane را اعتبارسنجی و قفل کند؛ از جمله Transition پرداخت همراه Journal و Outbox، درج Escalation، درج Recon Run/Break، ثبت Audit مربوط به Attempt/Stage و Finalization.
- ترتیب قفل در همه مسیرها یکسان باشد: Lane ← Batch ← Attempt ← ردیف‌های Payout/Reconciliation ← ردیف‌های Posting لجر. هیچ مسیری نباید پس از گرفتن قفل Payout یا Ledger تازه Lane را قفل کند.
- `LeaseLost` سیگنال توقف جریان است، نه رد دامنه. باید از مسیرهای Catch-and-Escalate عبور داده نشود و Worker قدیمی را فوراً متوقف کند.
- Fencing Token باید در مرز دیتابیسیِ پذیرندهٔ Write کنترل شود. بررسی سمت Process یا Heartbeat به‌تنهایی کافی نیست.
- TTL و فاصله Heartbeat باید از پیکربندی Runtime مبتنی بر اندازه‌گیری تزریق و اعتبارسنجی شوند. مقدار Production دلخواه انتخاب نکنید. اگر پیکربندی موجود یا معتبر نیست، Worker نباید شروع شود.

قفل ردیفی PostgreSQL تا پایان تراکنش نگهداری می‌شود و با قفل/نوشتن متعارض روی همان ردیف تداخل می‌کند؛ برای Lane مشخص از `FOR UPDATE` استفاده شود، نه `SKIP LOCKED` که عمداً ردیف قفل‌شده را رد می‌کند و نمایی ناسازگار، مناسب مصرف‌کننده‌های صف، ارائه می‌دهد. `clock_timestamp()` زمان واقعی هنگام فراخوانی را برمی‌گرداند؛ برخلاف `now()` که زمان شروع تراکنش است.

## ۶. نقاط اتصال اجباری

- `batch.ts`: وضعیت‌های `busy/running/blocked/recovery_required` را جداگانه برگرداند؛ ردیف running را failed نکند. Context نوع‌دار Lease را به همه Stageها منتقل و Finalization را Fence کند.
- `service.ts`: مسیر اختصاصی Worker Batch برای Payout Event فراهم کند که پیش از هر خواندن/Transition/Journal/Outbox پرداخت، Token Lane را در همان تراکنش اعتبارسنجی کند. مسیر انسانی/API حاکم‌شده فعلی حفظ شود؛ Worker نباید بتواند بی‌صدا به مسیر بدون Fence سقوط کند.
- `sweeper.ts`: Context Lease را به لغو و Escalation منتقل کند؛ `LeaseLost` را جدا طبقه‌بندی و فوراً متوقف شود.
- `recon.ts` و مرز تابع V8: اجرای Recon و اتصال Run ID به Attempt فعلی در همان تراکنش و زیر Fence Lane انجام شود. ماهیت فقط‌خواندنی Recon نسبت به دامنه پرداخت حفظ شود.
- SQL در V11: توابع Claim، Heartbeat، Assert، تکمیل Attempt، اتصال Recon و تعیین‌تکلیف اپراتور را مالک باشد. Grantهای اجرا محدود باشند. توابع Security Definer باید Search Path مطمئن و غیرقابل‌نوشتن برای کاربر غیرمجاز داشته باشند (ترجیحاً `pg_catalog, pg_temp` همراه Schema-qualified بودن اشیای برنامه) و پیش از Grant دقیق، دسترسی پیش‌فرض PUBLIC لغو شود.
- سازگاری V10: پس از فعال‌سازی V11 نباید مسیر قدیمی و بدون Fence برای Worker باقی بماند. Cutover نیازمند توقف و Drain کردن Workerهای قدیمی پیش از V11، سپس استقرار Worker دارای Fence و بعد از آن فعال‌سازی دوباره Scheduler است.

در این اسلایس هیچ فراخوانی Provider/Rail اضافه نمی‌شود. هر اثر خارجی آینده به قرارداد مستقل Idempotency و Fencing/Authorization در مقصد نیاز دارد.

## ۶.۱ قیود تأییدشده مسیرهای Catch در Runtime

بازبینی تازه‌ی کد روی `main` جزئیات اجرایی دیگری را تأیید می‌کند که باید معیار پذیرش باشند:

- `PayoutBatchService.runDailyBatch` تمام خطاهای Sweep و Reconciliation را Catch می‌کند، شکست Stage را ثبت می‌کند و ادامه می‌دهد. خطای `LeaseLost` باید پیش از این رفتار Fault-Isolation دوباره پرتاب شود؛ در غیر این صورت Worker قدیمی می‌تواند وارد Stageهای بعدی شود.
- `PayoutSweeper.sweep` هم Catch داخلی پیرامون لغو Payout در وضعیت submitted و هم Catch بیرونی per-item دارد. در وضعیت فعلی هر دو Catch می‌توانند هر Exception را به Escalation یا آیتم Skipped تبدیل کنند. هر دو باید `LeaseLost` را بدون Escalation، Mutation جایگزین یا ادامه پردازش دوباره پرتاب کنند.
- `PayoutService.payoutEvent` Transition پرداخت و ثبت Journal را در یک تراکنش ترکیب می‌کند. Assert مربوط به Fence باید در همان تراکنش و پیش از اثرات Transition/Journal/Outbox اجرا شود؛ تراکنش Preflight جداگانه کافی نیست.
- `PayoutSweeper.escalate` تراکنش مستقلی دارد و `private.flag_payout_escalation` را فراخوانی می‌کند. پیش از نوشتن Escalation، همان تراکنش به Assert مستقل Lane Fence نیاز دارد.
- `PayoutReconService.runReconciliation` تراکنش مستقل دارد و `private.run_payout_reconciliation` را فراخوانی می‌کند که Recon Run و Break می‌نویسد. Fence باید در همان تراکنشِ این Writeها اعتبارسنجی شود و Run ID حاصل به Attempt دقیق متصل گردد.
- Finalization مربوط به Batch هم‌اکنون لینک Recon و پایان‌دادن Batch در V10 را در یک تراکنش انجام می‌دهد. V11 باید پیش از هر دو Write در همان تراکنش Fence جاری را اعتبارسنجی کند.
- `oldestStuck` فقط‌خواندنی است. Ingestion سند بانکی/PSP یک عملیات مستقل دریافت شواهد است و صرفاً به‌دلیل اشتراک سرویس Recon، اثر جانبی Batch محسوب نمی‌شود؛ نباید بی‌دلیل Fence شود.
- انتخاب کاندیداهای Sweeper و Reconciliation در محدوده Tenant/Product است، نه تاریخ. Lane، Pipeline را سریال می‌کند؛ معنای جمعیت فعلی را بی‌صدا به پردازش per-date تغییر نمی‌دهد.

قاعده کنترل جریان دقیق است: `LeaseLost` شکست Stage نیست و نباید به شکست تجاری، آیتم Skipped یا Escalation تبدیل شود. این خطا Worker Attempt جاری را متوقف می‌کند؛ Batch منطقی حل‌نشده باقی می‌ماند تا Lease منقضی و بازیابی امن انجام شود.

## ۷. محافظت مهاجرت و Cutover

- مهاجرت V11 اضافه شود؛ تاریخچه V10 بازنویسی نشود.
- وضعیت Lane از ردیف‌های V10 Backfill شود، بدون انتخاب دلخواه بین چند Batch حل‌نشده. اگر برای یک Tenant/Product/Pipeline بیش از یک Batch حل‌نشده وجود دارد، Migration با پیام تشخیصی قابل‌اقدام متوقف شود و Reconciliation صریح لازم باشد.
- ردیف‌های `running` موجود ممکن است هنوز در حال اجرا باشند. Scheduler/Worker قدیمی باید پیش از Migration متوقف و Drain شود؛ دیتابیس نمی‌تواند Process قدیمی فاقد Token را به‌صورت بازگشتی Fence کند.
- شناسه Batch، وضعیت و JSON مرحله‌های V10 حفظ شوند. Attempt/Audit تاریخی با منشأ صریح Backfill شود؛ Metadata نامعلوم Worker باید Unknown ثبت شود، نه اینکه ساخته شود.
- مسیرهای قدیمی Worker بدون Fence در Cutover کنترل‌شده لغو یا غیرفعال شوند.
- ایمنی Migration Production تا اجرای تست Upgrade، Rollback/Forward-Recovery و رقابت چندنشستی روی نسخه پشتیبانی‌شده PostgreSQL تأیید نمی‌شود.

## ۷.۱ اسلایس پیاده‌سازی دیتابیس V11 — پیش‌نویس، غیرقابل استفاده در Production

در شاخه مستقل DB به نام `feat/payout-batch-v11-db-review`، Migration افزایشی V11 و آزمون‌های متمرکز اضافه شده‌اند؛ این شاخه DB به‌تنهایی Migration را به Worker مبتنی بر TypeScript متصل نمی‌کند. Candidate یکپارچه جداگانه و شواهد CI دقیق آن در بخش ۷.۲ ثبت شده‌اند.

موارد پیاده‌سازی‌شده در این پیش‌نویس:
- جدول‌های پیکربندی Lane، Execution Lane، Attempt و Eventهای Append-only مربوط به Lane.
- فعال‌سازی اجباری RLS و حذف مجوز نوشتن مستقیم جدول‌ها برای `ledger_executor`؛ توابع محدود `SECURITY DEFINER` از Search Path مورداعتماد `pg_catalog, pg_temp` استفاده می‌کنند.
- توابع Claim، Heartbeat، Assert کردن Fence درون تراکنش، پایان Terminal و Wrapper آشتی‌دهی متصل به Attempt دقیق. Fencing Tokenها در JSON به‌صورت رشته ده‌دهی برگردانده می‌شوند تا دقت bigint در مصرف‌کننده‌های JavaScript از بین نرود. پاسخ Claim در وضعیت‌های claimed، recovered، busy، blocked و succeeded تاریخ واقعی Batch منطقی (`runDate`) را برمی‌گرداند؛ بنابراین پاسخ Recovery با تاریخ جدید درخواستی Scheduler اشتباه گرفته نمی‌شود. تراکنش طولانی Reconciliation در پایان، Lease را دوباره اعتبارسنجی و در صورت زنده‌بودن تمدید می‌کند؛ اگر Lease در طول تراکنش منقضی شده باشد، کل Reconciliation Rollback می‌شود. Finalization نیز پیش از Commit در انتها دوباره اعتبارسنجی می‌شود.
- اتصال دقیق Recon به Attempt: ردیف Reconciliation شناسه Batch و Attempt را نگه می‌دارد و Composite Foreign Keyها مانع اتصال Run متعلق به Attempt دیگر می‌شوند. مرز مهم دامنه: تابع V8 که فراخوانی می‌شود همچنان کل جمعیت settled/in-transit در سطح Tenant/Product را اسکن می‌کند؛ لینک V11 انتساب حسابرسی به Attempt اجراکننده است، نه فیلتر کردن داده‌ها به تاریخ همان Batch منطقی.
- Migration پیش از Preflight/Backfill نسخه V10، قفل‌های تراکنشی `SHARE ROW EXCLUSIVE` را ابتدا روی `payout_recon_runs` و سپس روی `payout_batch_runs` می‌گیرد. این ترتیب، ترتیب قفل موجود Recon→Batch در V10 را حفظ می‌کند و مانع رقابت Mutationهای هم‌زمان ردیف‌های V10 با Snapshot می‌شود. این قفل‌ها جایگزین Drain کردن Workerها یا Fence کردن کار خارجی نیستند؛ توقف و Drain جداگانه همچنان الزامی است. Preflight برای Backfill نسخه V10، وجود چند Batch حل‌نشده در یک Lane یا Batch موفق پس از Batch حل‌نشده را رد می‌کند. ردیف قدیمی Running به‌صورت Attempt جاری با Lease منقضی و Token صفر بازنمایی می‌شود؛ اولین Claim نسخه V11 انقضا را ثبت و همان Batch منطقی را با Token یک بازیابی می‌کند. Workerهای قدیمی باید پیش از Migration متوقف و Drain شوند.
- هیچ مقدار پیش‌فرضی برای Lease درج نمی‌شود. Claim تا زمان ثبت پیکربندی صریح Lease برای Tenant/Product/Pipeline با Fail-Closed متوقف می‌ماند. تغییر پیکربندی روی همان ردیف Lane قفل و سریال می‌شود و هنگام Running یا Blocked بودن Lane رد می‌شود تا TTL در میانه Attempt تغییر نکند.
- **مرز اعتماد هویت Tenant:** توابع Definer در V11، Tenant/Product را از زمینه تراکنشی `app.tenant_id` و `app.product_id` در مسیر فعلی Trusted Backend Executor می‌خوانند. این هویت احرازشده‌ی دیتابیس نیست و مرز اعتماد شناخته‌شده‌ی Shared Executor/Custom GUC را نمی‌بندد. نقش‌های LOGIN مربوط به Tenant در V4 عمداً عضو نقش‌های Executor نیستند و Grant اجرای توابع V11 را دریافت نمی‌کنند؛ مسیر فعلی V11 فرض می‌کند فقط Backend مورداعتماد برنامه Credential مربوط به Executor را دارد. صدور Credential اختصاصی هر Tenant و Poolهای جداگانه، جریان کاری مستقلی است که همچنان نیازمند تصمیم مالک است. Credential مشترک Executor و این قابلیت‌های Definer نباید در اختیار Tenant قرار گیرند.

مواردی که صریحاً در این اسلایس پیاده‌سازی نشده‌اند:
- مجوزدهی Operator برای Retry/Waiver و گردش‌کار Audit آن. Batch ناموفق، Lane را Blocked نگه می‌دارد؛ هیچ مسیر دورزدن یا آزادسازی بی‌صدا وجود ندارد.
- Migration نسخه V11 دسترسی `ledger_executor` به توابع قدیمی `start_payout_batch`، `finish_payout_batch` و `record_payout_recon_run` در V10 را لغو و Capability Functionهای نسخه V11 را مجاز می‌کند. این یک Cutover دسترسی در زمان Migration است، نه اثبات استقرار Runtime یا Scheduler نسخه V11. یک آزمون Regression روی PostgreSQL واقعی باید هر دو سوی این مرز دسترسی را بررسی کند.
- اثبات هم‌زمانی Production با PostgreSQL، Cutover Runtime، Merge یا Deploy.

آزمون‌های Migration/State با PGlite و مجموعه آزمون دو Session واقعی PostgreSQL 18.7، همراه با آزمون مرز دقت bigint فراتر از بیشینه عدد صحیح امن JavaScript، اضافه شده‌اند. نتیجه فقط بر اساس Workflow اجراشده روی HEAD دقیق شاخه تعیین می‌شود؛ از روی بررسی Source، PASS فرض نمی‌شود. این پیش‌نویس تا زمان اتصال Runtime به Capabilityهای V11 در همان تراکنش هر اثر جانبی و غیرفعال‌سازی مسیر قدیمی بدون Fence در Cutover کنترل‌شده، نباید وارد Production شود.

**شواهد روی HEAD دقیق (۲۰۲۶-۱۲-۲۳):** اجرای PostgreSQL Integration با شناسه `51425688318` و اجرای Push با شناسه `51425673296` هر دو روی SHA `0985702a69df4424e0526f611e78cbb73d6eb381` با موفقیت کامل شدند. Job با Node.js 26.13 و PostgreSQL 18.7 اجرا شد. Build/Compile موفق بود؛ مجموعه PGlite شامل ۱۳۷ تست (۱۳۲ موفق، صفر ناموفق، ۵ Skip) و مجموعه PostgreSQL واقعی چندنشستی شامل ۵ تست (۵ موفق، صفر ناموفق، صفر Skip) بود. پنج تست PostgreSQL واقعی شامل بازیابی ردیف قدیمی و Fence کردن Attempt منقضی، دقت Bigint Token، Claim هم‌زمان در دو Session، مسدودشدن تاریخ بعدی پشت Batch شکست‌خورده ثبت‌شده و مرز دسترسی Executor بین V10 و V11 است. این شواهد فقط CI اسلایس دیتابیس را اثبات می‌کند؛ Candidate یکپارچه DB+Runtime، پیوستگی سررسیدها، تمرین مهاجرت Production، Cutover Runtime یا تأیید آمادگی Production را اثبات نمی‌کند.

## ۷.۲ Candidate یکپارچه DB + Runtime — Draft، اعتبارسنجی‌شده در CI، غیرقابل استفاده در Production

یک Candidate مستقل یکپارچه در PR #143 با شاخه integration/payout-batch-v11-db-runtime-candidate ثبت شده است. این شاخه بر Head دیتابیس 2661a4e5b9b42967f96228b44c4be54cc3533cad ساخته شده و Source مربوط به Runtime را از Head شماره 3959888bf8ee3ef875d6e2aba216d91b43bd1416 در PR #141 منتقل می‌کند. Head شاخه Candidate که در CI آزموده شد 4fec2a8046bd9575aecc932bdec882d6ba66d0ea بود.

**آخرین شواهد دقیق یکپارچگی:** اجرای PostgreSQL Integration با شناسه 51430344209 روی Head شاخه Candidate برابر 8dd0ca136a96b200fb73abaccfeef51a8e47788f با PASS کامل شد. GitHub Actions، Merge Commit با SHA برابر e17a8e8e57a644ff439b64dd8ee3a46d6dfa4fa6 را Checkout کرد؛ والدهای آن 2661a4e5b9b42967f96228b44c4be54cc3533cad (شاخه DB) و 8dd0ca136a96b200fb73abaccfeef51a8e47788f (شاخه Candidate) هستند. اجرای Documentation Governance با شناسه 51430344025 نیز روی همان Head موفق شد. محیط آزمون Node.js 26.13 و PostgreSQL 18.7 بود. Build/Compile موفق شد؛ مجموعه PGlite شامل ۱۴۵ تست (۱۳۸ موفق، صفر ناموفق، ۷ Skip) و مجموعه PostgreSQL واقعی چندنشستی شامل ۷ از ۷ تست موفق، صفر ناموفق و صفر Skip بود. SHA-256 فایل شواهد CI برابر 34a195abed84cd33d97ca532f8832ff5f03b8ea86bd60eb82277d7a2f7c5d12d است و Manifest نتیجه POSTGRES_TEST_EXIT_CODE=0 و POSTGRES_TEST_OUTCOME=PASS را ثبت می‌کند.

هفت تست PostgreSQL واقعی شامل بازیابی V10 و Fence کردن Attempt منقضی، دقت Bigint Fencing Token، Claim هم‌زمان در Sessionهای مستقل، تکمیل کامل Runtime و اتصال Recon به Attempt دقیق، رد اثر Worker منقضی روی Payout/Journal/Outbox/Escalation، مسدودشدن Lane پس از Batch ناموفق و مرز مجوزهای توسعه‌یافته V10/V11 است. تست آخر هر پنج Capability Function نسخه V11، لغو سه Entry Point نسخه V10، نبود PUBLIC EXECUTE برای هشت تابع مرتبط، نبود دسترسی مستقیم Executor به چهار جدول Lane و NOLOGIN/NOSUPERUSER/NOBYPASSRLS بودن نقش‌های ledger_owner و ledger_executor را بررسی می‌کند.

**آخرین راستی‌آزمایی روی Head دقیق (Candidate با مستندات به‌روزشده):** اجرای PostgreSQL Integration با شناسه 51430970484 روی Head مورد انتظار Candidate برابر `7adb0e7cece5bf4a4d4175cbf84b951d1401a33e` با PASS کامل شد. Job، Merge Commit با SHA برابر `38866783c815f16fe33375125c6cf6247ed44cad` را Checkout کرد؛ والدهای آن شاخه DB با SHA `2661a4e5b9b42967f96228b44c4be54cc3533cad` و Candidate با SHA `7adb0e7cece5bf4a4d4175cbf84b951d1401a33e` هستند. اجرای Documentation Governance با شناسه 51430970815 نیز روی همان Head دقیق موفق شد. محیط آزمون Node.js 26.13 و PostgreSQL 18.7 بود؛ Build/Compile موفق شد؛ مجموعه PGlite شامل ۱۴۵ تست (۱۳۸ موفق، صفر ناموفق، ۷ Skip) و مجموعه PostgreSQL واقعی چندنشستی شامل ۷ از ۷ تست موفق، صفر ناموفق و صفر Skip بود. Digest فایل ZIP شواهد Workflow برابر `sha256:d2bbcdea1c8e718f328a8b41939cfff053de994622e3860ed3bfe39f7404dda6` است. شش Commit از Candidate قبلیِ آزموده‌شده در سطح کد، یعنی `8dd0ca136a96b200fb73abaccfeef51a8e47788f` تا Head فعلی، فقط شش فایل مستندات دوزبانه را تغییر داده‌اند؛ در این فاصله هیچ Source مربوط به Runtime یا Test تغییر نکرده است. این شواهد همچنان فقط اعتبارسنجی CI برای Candidate دارای وضعیت Draft است.



**آخرین Candidate دقیق برای Regression امنیتی:** اجرای PostgreSQL Integration با شناسه 51434632378 روی Head شاخه Candidate برابر `ae351460f319703ec5d7fc13a2c5dfaa0c7daefd` با PASS کامل شد. GitHub Actions، Merge Commit شماره `a5b7b84b946b844b51314ca4663c74f12937505f` را Checkout کرد؛ والدها: DB با SHA `2661a4e5b9b42967f96228b44c4be54cc3533cad` و Candidate با SHA `ae351460f319703ec5d7fc13a2c5dfaa0c7daefd`. اجرای Documentation Governance با شناسه 51434632393 نیز روی همان Head موفق شد. محیط آزمون Node.js 26.13 و PostgreSQL 18.7 بود؛ PGlite شامل ۱۴۵ تست (۱۳۸ موفق، صفر ناموفق، ۷ Skip) و PostgreSQL واقعی چندنشستی ۷/۷ موفق، صفر ناموفق و صفر Skip بود. تست هفتم توسعه‌یافته هر سه Predicate عضویت Role یعنی `MEMBER`، `USAGE` و `SET` را برای هر دو نقش `ledger_executor` و `ledger_owner`، در برابر دو نقش Tenant ساخته‌شده با V4 و نیز `lottorito_app` و `creds_owner` بررسی می‌کند؛ همچنین نبود USAGE روی Schema خصوصی `private` و نبود مجوز مستقیم روی تمام ۱۷ جدول Payout از V6 تا V11 را می‌سنجد. Digest فایل ZIP شواهد Workflow برابر `sha256:2efa80a984744a51998b3f1ca5e7e1b2b439d9e10baf9fd795507161d9a17fcd` است. این فقط Regression گراف Roleهای ساخته‌شده توسط Migration را اثبات می‌کند؛ Grantهای Production خارج از Migration، هویت LOGIN/مرز Secret و Pool مربوط به Worker، یا رفتار جعل GUC زیر هویت Worker مستقرشده را اثبات نمی‌کند.

**آخرین اثبات خصمانه‌ی دقیق Session:** اجرای PostgreSQL Integration با Run شماره 51436577484 روی Head شاخه Candidate برابر `2b84fb4ec6bdae5607afee4a271aae9e922c40e5` موفق شد؛ Merge Commit Checkout‌شده `5d39924070a224ff57b1484b0a8b2e52b29a3fe4` والدهای DB با SHA `2661a4e5b9b42967f96228b44c4be54cc3533cad` و Candidate با SHA `2b84fb4ec6bdae5607afee4a271aae9e922c40e5` را دارد. Documentation Governance با Run شماره 51436577381 روی همان Head موفق شد. محیط Node.js 26.13 و PostgreSQL 18.7 بود؛ PGlite شامل ۱۴۶ تست (۱۳۸ موفق، صفر ناموفق، ۸ Skip) و PostgreSQL واقعی چندنشستی ۸/۸ موفق، صفر ناموفق و صفر Skip بود. تست هشتم، `session_user` احرازشده را برای دو نقش Tenant ساخته‌شده با V4 و نیز `lottorito_app` و `creds_owner` شبیه‌سازی می‌کند، GUC جعلی Tenant B را تنظیم می‌کند و سپس SQLSTATE `42501` را برای SET ROLE ledger_executor، Capability گذار Payout از V6/V7، Reconciliation از V8، Break Resolution از V9، شروع Batch قدیمی V10، Claim نوار V11 و خواندن مستقیم دستورهای Payout تأیید می‌کند. Digest شواهد برابر `sha256:1e1d4b00cdacd0a8d31289a5036ba89b99d148da971bd167516cbbde8cd30322` است. این تست فقط مسیرهای مبتنی بر Migration برای Principalهای یادشده را می‌بندد؛ هویت واقعی LOGIN مربوط به Worker تولیدی، جداسازی Secret/Pool و رفتار جعل GUC زیر هویت Executor مجاز هنوز اثبات نشده است.**مرز امنیتی باز در کل دامنه Payout از V6 تا V11:** Policyهای Tenant-login در V4 هویت را برای شش جدول دفترکل از `session_user` حل می‌کنند؛ این Policyها خودبه‌خود جداول دامنه Payout را پوشش نمی‌دهند. جداول Payout در V6 تا V11 از Policyهای مالک مبتنی بر GUC استفاده می‌کنند و توابع `SECURITY DEFINER` آن‌ها با نقش `ledger_owner` و تنظیمات تراکنشی `app.tenant_id` و `app.product_id` اجرا می‌شوند. تست ACL نسخه V11 ثابت نمی‌کند کدام Loginهای Production می‌توانند نقش `ledger_executor` را بگیرند و هنوز مسیر Credential/Pool مربوط به Worker تولیدی در مخزن اثبات نشده است. Issue شماره ۱۴۴ اکنون کل مرز اعتماد Payout از V6 تا V11 را پوشش می‌دهد.

**محدودیت دامنه:** این نتیجه Candidate یکپارچه کد در CI را تأیید می‌کند، نه تمرین مهاجرت یا استقرار Production. پیوستگی Due Occurrence (موفقیت D / سررسید ثبت‌نشده D+1 / درخواست D+2) اثبات نشده و در Issue #142 پیگیری می‌شود؛ مرز اعتماد هویت Tenant مبتنی بر Shared Executor/Custom GUC نیز در Issue #144 باز است. اختیار Retry/Waiver اپراتور در Issue #145 تعیین‌تکلیف نشده و Cutover Scheduler Production نیز انجام نشده است. PR #143 همچنان Draft است و هیچ Merge یا Deploy انجام نشده است.
## ۸. ماتریس پذیرش

مجموعه تعیین‌کننده باید روی PostgreSQL واقعی و حداقل دو اتصال مستقل اجرا شود؛ PGlite فقط مکمل باقی می‌ماند:

۱. دو Claim هم‌زمان برای یک Lane: دقیقاً یک مالک Lease.

۲. دو تاریخ برای یک Tenant/Product/Pipeline: تاریخ دوم تا حل‌شدن تاریخ اول مسدود بماند.

۳. Lease فعال قابل‌تصاحب نباشد؛ Lease منقضی همان Batch را با Token بزرگ‌تر بازیابی کند.

۴. Heartbeat فقط برای مالک/Token فعلی و Lease معتبر موفق شود.

۵. Token قدیمی نتواند Payout را Cancel/Settle کند یا Journal/Outbox ایجاد کند.

۶. Token قدیمی نتواند Escalation، Recon Run/Break، Stage Record یا Finalization ایجاد کند.

۷. از دست رفتن Lease در مسیر Catch مربوط به Sweeper باعث توقف فوری شود؛ Escalation جایگزین انجام نشود.

۸. Crash بعد از Claim، Sweep، Recon، Alerts و پیش از Finish بدون اثر مالی تکراری بازیابی شود.

۹. Run ID و آمار Recon با Foreign Key مرکب به Attempt دقیق متصل باشد.

۱۰. Batch شکست‌خورده تا Retry یا تصمیم قابل‌ممیزی اپراتور، تاریخ‌های بعدی را مسدود کند.

۱۱. تلاش بین Tenant یا Product با شکست بسته مواجه شود.

۱۲. Mutation Test با حذف عمدی یکی از Fenceها باید کنترل منفی را شکست دهد.

نسخه دقیق PostgreSQL، سطح Isolation، Checksum مهاجرت/Schema، تعداد اتصال‌ها، دستور تست، شناسه CI و SHA کد آزموده‌شده ثبت شوند. Timeout، تست Skipشده یا نتیجه صرفاً PGlite، Pass محسوب نمی‌شود.

## ۹. پیوستگی سررسیدها — پیگیری الزامی (در V11 پیاده‌سازی نشده)

Lane در V11، Batchهای ثبت‌شده را سریال می‌کند و تا وقتی Batch قبلیِ ثبت‌شده حل‌نشده باشد، تاریخ بعدی را مسدود می‌کند؛ اما اثبات نمی‌کند تمام تاریخ‌هایی که باید سررسید می‌شدند، واقعاً ثبت شده‌اند. تابع Claim فعلی تاریخ درخواستی را در صورت بزرگ‌تر بودن از `last_resolved_run_date` می‌پذیرد؛ بنابراین اگر تاریخ D موفق شده باشد و هیچ ردیفی برای D+1 ایجاد نشده باشد، فراخواننده می‌تواند D+2 را درخواست کند. تست فعلی PostgreSQL برای Batch شکست‌خورده‌ای که ثبت شده، این حالت حذف کامل سررسید را پوشش نمی‌دهد.

### قرارداد پیشنهادی دیتابیس (صرفاً طراحی)

سررسید را به‌عنوان یک تعهد زمان‌بندی مستقل و تغییرناپذیر مدل کنید؛ جدا از Batch پرداخت و جدا از Attempt کارگر:

- تعریف Schedule نسخه‌دار دقیقاً متعلق به یک Tenant/Product/Pipeline است و نسخه سیاست تقویم تأییدشده، شناسه منطقه زمانی IANA در صورت نیاز به زمان مدنی محلی، هویت Generator/Build و بازه اثرگذاری را ثبت می‌کند.
- رکورد Materialization گواهی می‌کند یک نسخه Schedule در یک بازه محدود به‌طور کامل ارزیابی شده است. بازه، نسخه Generator، نسخه پایگاه داده منطقه زمانی در صورت کاربرد، Digest ورودی/منبع، Digest خروجی و زمان تکمیل ثبت می‌شوند. صرفاً ثبت بیشترین تاریخ، اثبات کامل بودن نیست.
- هر Due Occurrence مادی‌سازی‌شده شناسه پایدار، تاریخ منطقی سررسید (و در صورت الزام سیاست مصوب، لحظه/مهلت دقیق)، ارجاع به نسخه Schedule و وضعیت چرخه عمر دارد. ارجاع Batch و Attempt هنگام Claim به‌صورت اتمیک متصل می‌شود؛ موفقیت یا Waiver مجاز آن سررسید را حل می‌کند. کار شکست‌خورده یا منقضی‌مانده همچنان حل‌نشده است.
- Claim ابتدا Lane و سپس رکوردهای پوشش Schedule/Occurrence را در همان تراکنش قفل می‌کند. فقط قدیمی‌ترین Occurrence آغازنشده در محدوده Materialization معتبر قابل Claim است. نبود پوشش، کهنگی، ناپیوستگی یا ناسازگاری باید Fail Closed شود؛ تاریخ بزرگ‌تری که فراخواننده ارسال کرده، مرجع مجاز محسوب نمی‌شود.
- تغییر سیاست Schedule نباید Occurrenceهای Claim‌شده یا تاریخی را بازنویسی کند. جایگزینی Occurrenceهای آینده که هنوز آغاز نشده‌اند، به رویداد Supersession نسخه‌دار با Actor، دلیل و شواهد نیاز دارد. Occurrenceهای تاریخی مفقود را از ردیف‌های Batch نسخه V10 استنتاج نکنید؛ آن ردیف‌ها شروع کار را ثبت می‌کنند، نه تعهدهایی را که هرگز آغاز نشده‌اند.

Materializer یک مرز اعتماد است: Manifest پوشش مشخص می‌کند کدام Generator و ورودی، مجموعه ثبت‌شده را تولید کرده‌اند؛ اما به‌تنهایی صحت سیاست تقویم را اثبات نمی‌کند. قواعد تکرار، منابع تعطیلات، استثناها و کنترل تغییر آن باید مستقلاً آزموده و به تأیید مالک برسند. «روزانه» را بی‌صدا معادل تمام روزهای تقویمی یا روزهای کاری فرض نکنید.

### تست‌های پذیرش الزامی PostgreSQL

۱. سررسیدهای D، D+1 و D+2 را Materialize کنید؛ D را موفق کنید؛ در حالی که D+1 هنوز Pending/آغازنشده است، D+2 را درخواست کنید. Claim باید وضعیت Blocked/Not Due برگرداند و برای D+2 هیچ Batch یا Attempt نسازد.

۲. نبود پوشش یا ناقص بودن آن باید حتی در صورت ارسال تاریخ بزرگ‌تر از سوی فراخواننده، Fail Closed شود.

۳. Materialization تکراری با همان Version/Range/Digest باید Idempotent باشد؛ خروجی متعارض برای همان Version/Range تغییرناپذیر باید رد و Audit شود.

۴. تغییر Version تقویم نباید Occurrenceهای Claim‌شده، شکست‌خورده، موفق یا Waive‌شده را تغییر دهد؛ Supersession سررسیدهای آینده و آغازنشده باید صریح و قابل‌ممیزی باشد.

۵. انقضای Lease باید همان Occurrence و همان Batch منطقی را با Fencing Token بزرگ‌تر بازیابی کند؛ Occurrence جایگزین نسازد.

۶. خواندن، Materialization، Claim و Supersession بین Tenant/Product باید Fail Closed شود.

۷. تولید مهلت محلی در شکاف/تکرار ساعت DST و به‌روزرسانی قواعد منطقه زمانی فقط پس از انتخاب سیاست تقویم و معنای منطقه زمانی توسط مالک آزموده شود.

### مرز تقویم و منطقه زمانی

مجموعه متناهی و مرتب سررسیدها در مدل رسمی، ورودی مدل است و الگوریتم تقویم نیست. پایگاه داده منطقه زمانی IANA گذارهای زمان مدنی را ثبت می‌کند و تصریح می‌کند قواعد منطقه زمانی و حتی Offsetها ممکن است تغییر کنند؛ بنابراین اگر زمان مدنی محلی اهمیت دارد، Offset ثابت UTC جایگزین بادوامی برای منطقه زمانی IANA نیست. RFC 5545 نمایش استاندارد تکرار را با DTSTART/RRULE/RDATE/EXDATE و TZID ارائه می‌کند، اما سیاست روز کاری یا تعطیلات این محصول را تعیین نمی‌کند. PostgreSQL برای نام منطقه زمانی از داده IANA استفاده می‌کند و پیامدهای DST برای Offset ثابت را مستند کرده است. این منابع روش پیاده‌سازی را راهنمایی می‌کنند؛ سیاست مالک را تعیین نمی‌کنند.

## ۱۰. تصمیم‌های باز و ادعاهای صریحاً خارج از دامنه

موارد باز: مقادیر TTL/Heartbeat؛ منبع هویت Worker؛ نقش اپراتور و سیاست چهارچشم؛ قالب شواهد Retry/Waiver؛ منطقه زمانی/تقویم کسب‌وکار و سیاست تاریخ ازدست‌رفته؛ نسخه PostgreSQL پشتیبانی‌شده و روش Cutover استقرار.

این طراحی وجود Scheduler عملیاتی، دیتابیس Production، Rail پرداخت واقعی، حضانت، تأیید حوزه قضایی یا آمادگی Production را اثبات نمی‌کند.

## ۱۱. منابع

- PostgreSQL 18، قفل‌گذاری در `SELECT`: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18، قفل‌گذاری صریح ردیف‌ها: https://www.postgresql.org/docs/18/explicit-locking.html
- توابع تاریخ/زمان PostgreSQL (`clock_timestamp` در برابر زمان تراکنش): https://www.postgresql.org/docs/18/functions-datetime.html
- دستور `CREATE FUNCTION` در PostgreSQL، ایمنی `SECURITY DEFINER` و مجوز PUBLIC: https://www.postgresql.org/docs/18/sql-createfunction.html
- Martin Kleppmann، «How to do distributed locking» (Fencing Token): https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html


## ۱۱. snapshot پیاده‌سازی و راستی‌آزمایی — ۲۰۲۶-۱۲-۲۳

**شاخه پیاده‌سازی:** `feat/payout-batch-v11-runtime`  
**PR پیش‌نویس:** [#139](https://github.com/tecpey/lottorito-platform/pull/139)، مبتنی بر PR مستندات #138  
**Commit دقیق آزموده‌شده:** `112a3f9b5ad76d0a178b65186ba49c51819cd122`  
**اجرای CI:** [51351283739 — PASS](https://github.com/tecpey/lottorito-platform/actions/runs/51351283739)

شواهد تأییدشده روی همان SHA:

- Strict TypeScript Build موفق شد.
- مجموعه کامل تست‌های پلتفرم: **۱۳۱ از ۱۳۱ موفق، صفر شکست**.
- تست یکپارچه واقعی روی **PostgreSQL 18.7** اجرا شد؛ سطح Isolation پیش‌فرض `READ COMMITTED` بود و تراکنش‌های Worker نیز صریحاً از همین سطح استفاده کردند.
- دو Session مستقل PostgreSQL، سریال‌سازی روی قفل ردیف Lane را نشان دادند. Claim تاریخ بعدی تا زمان تعیین‌تکلیف Batch قبلی مسدود شد و Claim هم‌زمان همان تاریخ پاسخ busy گرفت.
- پس از انقضای Lease با ساعت دیتابیس، بازیابی همان Batch منطقی را با Attempt شماره ۲ و Fencing Token شماره ۲ انجام داد. Token قدیمی رد شد و Finish موفق Lane را آزاد کرد.
- تست‌های Regression در PGlite، Backfill از V10، رد Backfill مبهم، تاریخچه Attempt/Stage، پیوند نوع‌دار Recon، رد تغییر Payout توسط Worker قدیمی همراه با ثابت‌ماندن شمار Journal/Outbox و رد Recon قدیمی را پوشش دادند.
- دسترسی مستقیم `ledger_executor` به جدول‌های Lane/Attempt/Event و Metadata مربوط به Fencing لغو شده است؛ مرز دسترسی، توابع محدود و دارای Definer است.

**محدودیت‌های مهم:** این نتیجه، شواهد تست مصنوعی در یک شاخه است، نه Migration یا انتشار Production. Scheduler عملیاتی، Rail پرداخت خارجی، فراخوانی Provider، عملیات حضانت یا دیتابیس Production آزموده نشده‌اند. تعیین‌تکلیف اپراتوری Retry/Waiver عمداً هنوز پیاده‌سازی نشده است؛ Batch شکست‌خورده مسدود می‌ماند. مرجع هویت Worker، تقویم کسب‌وکار و روزهای ازدست‌رفته، انتخاب TTL عملیاتی و روش Cutover همچنان باز هستند. هنوز اثبات TLA+ برای ماشین حالت V11 انجام نشده است.

اولین اجرای CI به‌دلیل فرض نادرست در تست/Schema و یک Constraint نامعتبر که نمایش Lease منقضی را غیرممکن می‌کرد، شکست خورد. این موارد اصلاح شدند؛ تنها اجرای دقیق Commit بالا، مدرک PASS محسوب می‌شود.
