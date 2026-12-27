# LOT-PAYOUT-001-BATCH-V11 — نوار اجرای مستقل، تلاش‌ها و Fencing

**شناسه سند:** LOT-PAYOUT-001-BATCH-V11 | **نسخه:** ۱.۳.۰ | **وضعیت:** سیاست مالک پذیرفته شده؛ Primitiveهای دیتابیس V11 و Coordinator اختیاری Runtime در PRهای Draft و متکی به یکدیگر قرار دارند؛ فعال‌سازی Scheduler و Cutover Production آغاز نشده | **تاریخ:** ۲۰۲۶-۱۲-۲۳

## ۱. هدف و مرجعیت

این سند اسلایس قابلیت اطمینان بعد از V10 را مشخص می‌کند. وجود پیاده‌سازی، راستی‌آزمایی، آمادگی Production، تأیید Provider، اختیار نگهداری وجوه یا مجوز اجرای پرداخت واقعی را ادعا نمی‌کند.

سیاست مورد تأیید مالک:

**NoNewBatchWhilePriorLaneIsUnresolved — تا وقتی نوار اجرای قبلی تعیین‌تکلیف نشده، Batch جدید آغاز نشود.** اگر Batch روزانه قبلی برای همان Tenant/Product/Pipeline همچنان حل‌نشده باشد، Batch روز بعد نباید شروع شود. اگر Lease کارگر آن منقضی شده باشد، ابتدا باید Attempt منقضی ثبت و همان Batch منطقی با Attempt جدید و Fencing Token بزرگ‌تر، به‌شکل امن بازیابی شود. اگر بازیابی امن ممکن نباشد، فقط اپراتور مجاز می‌تواند با ثبت دلیل و شواهد آن را تعیین‌تکلیف کند. هیچ کار مربوط به روز ازدست‌رفته‌ای نباید بی‌صدا حذف، جایگزین یا موفق فرض شود.

این سیاست پذیرفته شده است. Schema نسخه V11 و یک اسلایس اختیاری Runtime در PRهای Draft شماره ۱۴۰ و ۱۴۱ پیاده‌سازی شده‌اند و همچنان نیازمند بررسی و تأیید CI روی HEAD دقیق هستند. Retry/Waiver اپراتور، API پیکربندی Lease، معنای تقویم کسب‌وکار و Cutover Production همچنان باز هستند؛ این سند مجوز استفاده در Production نیست.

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

در شاخه مستقل و متکی به PR طراحی، `feat/payout-batch-v11-runtime-db`، یک Migration افزایشی V11 و آزمون‌های متمرکز اضافه شده است. این Migration هنوز به Worker مبتنی بر TypeScript متصل نشده است.

موارد پیاده‌سازی‌شده در این پیش‌نویس:
- جدول‌های پیکربندی Lane، Execution Lane، Attempt و Eventهای Append-only مربوط به Lane.
- فعال‌سازی اجباری RLS و حذف مجوز نوشتن مستقیم جدول‌ها برای `ledger_executor`؛ توابع محدود `SECURITY DEFINER` از Search Path مورداعتماد `pg_catalog, pg_temp` استفاده می‌کنند.
- توابع Claim، Heartbeat، Assert کردن Fence درون تراکنش، پایان Terminal و Wrapper آشتی‌دهی متصل به Attempt دقیق. Fencing Tokenها در JSON به‌صورت رشته ده‌دهی برگردانده می‌شوند تا دقت bigint در مصرف‌کننده‌های JavaScript از بین نرود. پاسخ Claim در وضعیت‌های claimed، recovered، busy، blocked و succeeded تاریخ واقعی Batch منطقی (`runDate`) را برمی‌گرداند؛ بنابراین پاسخ Recovery با تاریخ جدید درخواستی Scheduler اشتباه گرفته نمی‌شود. تراکنش طولانی Reconciliation در پایان، Lease را دوباره اعتبارسنجی و در صورت زنده‌بودن تمدید می‌کند؛ اگر Lease در طول تراکنش منقضی شده باشد، کل Reconciliation Rollback می‌شود. Finalization نیز پیش از Commit در انتها دوباره اعتبارسنجی می‌شود.
- اتصال دقیق Recon به Attempt: ردیف Reconciliation شناسه Batch و Attempt را نگه می‌دارد و Composite Foreign Keyها مانع اتصال Run متعلق به Attempt دیگر می‌شوند. مرز مهم دامنه: تابع V8 که فراخوانی می‌شود همچنان کل جمعیت settled/in-transit در سطح Tenant/Product را اسکن می‌کند؛ لینک V11 انتساب حسابرسی به Attempt اجراکننده است، نه فیلتر کردن داده‌ها به تاریخ همان Batch منطقی.
- Migration پیش از Preflight/Backfill نسخه V10، قفل‌های تراکنشی `SHARE ROW EXCLUSIVE` را ابتدا روی `payout_recon_runs` و سپس روی `payout_batch_runs` می‌گیرد. این ترتیب، ترتیب قفل موجود Recon→Batch در V10 را حفظ می‌کند و مانع رقابت Mutationهای هم‌زمان ردیف‌های V10 با Snapshot می‌شود. این قفل‌ها جایگزین Drain کردن Workerها یا Fence کردن کار خارجی نیستند؛ توقف و Drain جداگانه همچنان الزامی است. Preflight برای Backfill نسخه V10، وجود چند Batch حل‌نشده در یک Lane یا Batch موفق پس از Batch حل‌نشده را رد می‌کند. ردیف قدیمی Running به‌صورت Attempt جاری با Lease منقضی و Token صفر بازنمایی می‌شود؛ اولین Claim نسخه V11 انقضا را ثبت و همان Batch منطقی را با Token یک بازیابی می‌کند. Workerهای قدیمی باید پیش از Migration متوقف و Drain شوند.
- هیچ مقدار پیش‌فرضی برای Lease درج نمی‌شود. Claim تا زمان ثبت پیکربندی صریح Lease برای Tenant/Product/Pipeline با Fail-Closed متوقف می‌ماند. تغییر پیکربندی روی همان ردیف Lane قفل و سریال می‌شود و هنگام Running یا Blocked بودن Lane رد می‌شود تا TTL در میانه Attempt تغییر نکند.
- Migration نسخه V11، توابع ورودی قدیمی V10 شامل start_payout_batch، finish_payout_batch و record_payout_recon_run را از PUBLIC و ledger_executor سلب دسترسی می‌کند. Finalizer دارای Definer در V11، Writer نهایی V10 را با هویت ledger_owner فراخوانی می‌کند؛ با این حال Workerهای قدیمی باید پیش از Migration متوقف و Drain شوند.
- **مرز اعتماد هویت Tenant:** توابع Definer در V11، Tenant/Product را از زمینه تراکنشی `app.tenant_id` و `app.product_id` در مسیر فعلی Trusted Backend Executor می‌خوانند. این هویت احرازشده‌ی دیتابیس نیست و مرز اعتماد شناخته‌شده‌ی Shared Executor/Custom GUC را نمی‌بندد. نقش‌های LOGIN مربوط به Tenant در V4 عمداً عضو نقش‌های Executor نیستند و Grant اجرای توابع V11 را دریافت نمی‌کنند؛ مسیر فعلی V11 فرض می‌کند فقط Backend مورداعتماد برنامه Credential مربوط به Executor را دارد. صدور Credential اختصاصی هر Tenant و Poolهای جداگانه، جریان کاری مستقلی است که همچنان نیازمند تصمیم مالک است. Credential مشترک Executor و این قابلیت‌های Definer نباید در اختیار Tenant قرار گیرند.

مواردی که صریحاً در این اسلایس پیاده‌سازی نشده‌اند:
- مجوزدهی Operator برای Retry/Waiver و گردش‌کار Audit آن. Batch ناموفق، Lane را Blocked نگه می‌دارد؛ هیچ مسیر دورزدن یا آزادسازی بی‌صدا وجود ندارد.
- PR دیتابیس به‌تنهایی اتصال TypeScript را شامل نمی‌شود؛ این بخش در اسلایس مستقل و اختیاری Runtime در بخش ۷.۲ آمده است. Entry Pointهای Batch در V10 توسط Migration لغو می‌شوند، اما Scheduler هنوز به V11 تغییر مسیر نداده است.
- اثبات هم‌زمانی Production با PostgreSQL، Cutover Runtime، Merge یا Deploy.

آزمون‌های Migration/State با PGlite و مجموعه آزمون دو Session واقعی PostgreSQL 18.7 اضافه شده‌اند. نتیجه فقط بر اساس Workflow اجراشده روی HEAD دقیق شاخه تعیین می‌شود؛ از روی بررسی Source، PASS فرض نمی‌شود. این پیش‌نویس تا زمان اتصال Runtime به Capabilityهای V11 در همان تراکنش هر اثر جانبی و غیرفعال‌سازی مسیر قدیمی بدون Fence در Cutover کنترل‌شده، نباید وارد Production شود.

## ۷.۲ اسلایس اتصال Runtime نسخه V11 — پیش‌نویس، اختیاری و غیرفعال

PR مستقل و متکی به دیتابیس شماره ۱۴۱، مسیر اجرای TypeScript را روی قرارداد دیتابیس V11 اضافه می‌کند:

- PayoutBatchV11Service یک Coordinator مستقل است که برای Composition مورداعتماد Backend Export شده است. این سرویس در Scheduler فعلی، Routeهای Server یا Process عملیاتی Worker نمونه‌سازی نشده است.
- PayoutService.payoutEventWithLease پیش از Transition پرداخت، Lane/Batch/Attempt/Worker/Token دقیق را اعتبارسنجی می‌کند و Lease را در انتهای همان تراکنشِ Transition و عملیات Journal/Outbox تمدید می‌کند. اگر Lease حین عملیات منقضی شود، کل تراکنش Rollback می‌شود.
- PayoutSweeper.sweepWithLease برای Cancel از مسیر Fenceشده استفاده می‌کند و در تراکنش Escalation نیز Assert و تمدید انجام می‌دهد. LeaseLost و سایر خطاهای کنترل Lease از هر دو Catch مربوط به آیتم عبور داده می‌شوند و به Skipped یا Escalation تبدیل نمی‌شوند.
- PayoutReconService.runReconciliationWithLease، Wrapper SQL نسخه V11 را فراخوانی می‌کند. Wrapper، Recon Run را به Attempt دقیق متصل می‌کند و پیش از Commit، Lease زنده را دوباره اعتبارسنجی و تمدید می‌کند.
- Coordinator از Heartbeat Interval برگرفته از دیتابیس استفاده می‌کند و تصمیم انقضا فقط با ساعت دیتابیس گرفته می‌شود. شناسه Worker از طریق Constructor تزریق می‌شود و باید هویت Process مورداعتماد Backend باشد، نه ورودی Client؛ روش تولید/ثبت هویت Worker در Composition عملیاتی هنوز تصمیم‌گیری نشده است.
- Fencing Token یک Capability داخلی است و در نتیجه Batch به Caller برگردانده نمی‌شود. پاسخ‌های Busy/Blocked نیز Attempt ID یا Token را افشا نمی‌کنند. نتیجه از runDate واقعی برگشتی دیتابیس استفاده می‌کند؛ حتی اگر هنگام درخواست تاریخ جدید، Batch قدیمی‌تری در حال Recovery باشد.
- خطای کنترل Lease، Coordinator را فوراً متوقف می‌کند. Attempt نهایی‌سازی نمی‌شود و Batch منطقی برای انقضا و بازیابی امن حل‌نشده باقی می‌ماند.

آزمون‌های Runtime با PGlite تکمیل موفق و Idempotency همان تاریخ، عدم افشای Capability در Busy، بازیابی همان Batch پس از انقضای Lease، مسدود ماندن Lane پس از شکست، توقف سخت روی LeaseLost و کنترل صفر بودن اثر Worker قدیمی بر وضعیت Payout، Journal، Outbox، Recon و Escalation را پوشش می‌دهند. مجموعه PostgreSQL واقعی 18.7 نیز تکمیل Runtime و اتصال Recon به Attempt دقیق را بررسی می‌کند؛ آزمون تکمیلی جاری، Cancel و مسیر Sweeper توسط Worker قدیمی را روی PostgreSQL واقعی با شمارش صفر اثر جانبی مالی/Outbox/Escalation بررسی می‌کند. نتیجه فقط پس از CI روی HEAD دقیق ثبت می‌شود.

موارد خارج از این اسلایس Runtime: فعال‌سازی Scheduler/Server، Provisioning هویت Worker عملیاتی، API مدیریت پیکربندی، مجوزدهی Retry/Waiver اپراتور، قرارداد تقویم کسب‌وکار/منطقه زمانی/Next Due Date، Fencing سمت Provider یا Idempotency Rail خارجی، اجرای Migration، Drain کردن Workerها، Merge یا Deploy. **محدودیت مهم سیاستی:** شرط فعلی SQL فقط `requested_run_date > last_resolved_run_date` را کنترل می‌کند و متوالی‌بودن تاریخ‌ها را الزام نمی‌کند؛ بنابراین اگر یک تاریخ بین دو اجرای موفق از دست برود، تاریخ بعدی فعلاً می‌تواند Claim شود. این رفتار با سیاست «عدم حذف بی‌صدای کار روز ازدست‌رفته» کافی نیست. تا زمان تصویب تقویم/Next Due Date و اعمال کنترل متناظر در دیتابیس، Scheduler نباید فعال شود. چون Migration نسخه V11 Entry Pointهای Batch در V10 را لغو می‌کند، تا زمانی که Workerهای V10 متوقف/Drain نشده‌اند و Composition نسخه V11 برای Cutover جداگانه تأیید نشده است، Migration نباید اجرا شود.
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
