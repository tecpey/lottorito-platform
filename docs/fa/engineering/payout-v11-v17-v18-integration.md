# یکپارچه‌سازی Payout V11/V17/V18 — قرارداد Migration و راستی‌آزمایی

**شناسه سند:** LOT-PAYOUT-INT-001  
**نسخه:** ۰.۱.۱  
**وضعیت:** Candidate پیش‌نویس؛ CI روی SHA دقیق موفق؛ تأیید یکپارچه‌سازی و Release همچنان باز است  
**مبنای شاخه:** `main` با SHA برابر `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**شاخه:** `integration/payout-v11-v17-v18`  
**تاریخ:** ۲۰۲۶-۱۲-۲۵

## ۱. هدف و محدوده

این Candidate، طراحی نوار اجرای V11 را با خط مبنای فعلی دیتابیس Main (نسخه‌های V1 تا V10 و V12 تا V16)، Fencing اتمیک Batch در V17، حفظ سوابق حسابرسی Reconciliation در V18 و یافته ACL یازده تابعی P-12 تطبیق می‌دهد.

این یک Migration یکپارچه و رو به جلو است؛ نه پیاده‌سازی دوباره مدل Lane/Attempt و نه Cutover عملیاتی. Migration مستقل V11 و Candidateهای مستقل V17/V18 فقط ورودی طراحی باقی می‌مانند و ادغام نشده‌اند. این شاخه یک Migration بعدی با نام `V17__payout_execution_lane_integration.sql` اضافه می‌کند، زیرا Main فعلی تا V16 پیش رفته و V11، V17 و V18 را در خود ندارد.

این Candidate مجوز اتصال Scheduler، صدور اعتبارنامه Worker، پرداخت واقعی، Deploy یا Merge نیست.

## ۲. ترتیب Migration

تست یکپارچه، مجموعه Migrationهای واقعی Main را به این ترتیب اجرا می‌کند:

۱. V1 تا V10.  
۲. V12 تا V16، از جمله Epoch موجود `payout_batch_runs.attempt` در V14.  
۳. `V17__payout_execution_lane_integration.sql`.

Migration یکپارچه V17، Schema مربوط به Lane، Attempt، رویدادها، RLS و Capabilityهای V11 را روی همین خط مبنا نصب می‌کند؛ سپس Finalizer اجباری V17 را همراه با حفظ Audit در V18 نصب و سطح ACL شناسایی‌شده در P-12 را محدود می‌کند.

در ترتیب Migration این Candidate، فایل مستقل V11 وجود ندارد. این کار مانع اجرای Revoke قدیمی V11 روی Schema نسخه V14 می‌شود؛ زیرا در آن نسخه، تابع Finish پنج‌پارامتری قبلاً جای خود را به نسخه جدید داده است.

## ۳. سه مقدار مستقل Epoch

این مقادیر مالکیت و معنای متفاوت دارند و نباید به‌جای یکدیگر استفاده شوند:

| مقدار | مالک | معنا |
|---|---|---|
| `payout_batch_runs.attempt` | ردیف Batch در V14/V17 | Epoch عددصحیح اجباری برای Finalizer اتمیک Batch |
| `payout_batch_attempts.attempt_no` | V11 | شماره ترتیبی/حسابرسی هر بار تصاحب همان Batch منطقی توسط Worker |
| `payout_execution_lanes.fencing_token` | Lane در V11 | قابلیت Fencing یکنواخت ۶۴بیتی برای مالک فعلی Lane |

در هر Recovery مربوط به یک Batch منطقی در وضعیت Running، تراکنش ابتدا Lane و Batch را قفل می‌کند، Attempt قبلی V11 را منقضی ثبت می‌کند، Epoch عددصحیح V14/V17 را دقیقاً یک‌بار افزایش می‌دهد، Attempt بعدی V11 را می‌سازد، Fencing Token مربوط به Lane را جلو می‌برد و رویداد Recovery را ثبت می‌کند. تمام این تغییرات با هم Commit یا Rollback می‌شوند.

در Backfill مربوط به V10، اولین Attempt حسابرسی V11 با `attempt_no=1` ایجاد می‌شود و این مقدار مستقل از Epoch قبلی V14/V17 مربوط به Batch است؛ این دو شمارنده لازم نیست برابر باشند. Batch منطقی جدید با مقدار پیش‌فرض ۱ در V14، مقدار `attempt_no=1` در V11 و Token بعدی Lane شروع می‌شود. Recovery هر دو شمارنده مستقل و Fencing Token مربوط به Lane را طبق حوزه معنایی خود جلو می‌برد.

Wrapper نهایی‌سازی V11، Epoch عددصحیح فعلی Batch را در حالی می‌خواند که ردیف Batch قفل است و همان مقدار را به Finalizer نسخه V17 می‌دهد. این مقدار از `attempt_no` یا Token شصت‌وچهاربیتی Fencing استخراج نمی‌شود.

## ۴. نهایی‌سازی اتمیک و حفظ Audit

قرارداد یکپارچه `private.finish_payout_batch`:

- مقدار عددصحیح مثبت و غیرتهی `p_attempt` را اجباری می‌کند؛
- پیش از مقایسه Epoch، ردیف Batch منطقی را قفل می‌کند؛
- Epoch قدیمی را با SQLSTATE برابر `40001` رد می‌کند؛
- فقط زمانی به‌روزرسانی می‌کند که ردیف هنوز `running` و مقدار `attempt = p_attempt` باشد؛
- دقیقاً یک ردیف به‌روزرسانی‌شده را الزامی می‌کند؛
- کلیدهای Audit قبلی Reconciliation را با عبارت `COALESCE(p_stages, '{}'::jsonb) || v_row.stages` حفظ می‌کند؛ در برخورد کلیدها مقدار ثبت‌شده قبلی اولویت دارد.

Wrapper مربوط به V11 به‌طور مستقل Lane، UUID تلاش، Worker ID، Token شصت‌وچهاربیتی و Lease معتبر را پیش و پس از نوشتن خلاصه Batch بررسی می‌کند. Fencing مربوط به Lane و Epoch عددصحیح Batch دو کنترل جداگانه در یک تراکنش هستند.

## ۵. بستن سطح ACL در P-12

Migration، یازده نام تابع خصوصی Payout شناسایی‌شده در ممیزی P-12 **به‌علاوه پنج تابع جدید Capability مربوط به Lane در V11** را پیدا می‌کند و مجوز اجرا را برای هر شانزده تابع از `PUBLIC`، `lottorito_app` و `outbox_executor` می‌گیرد.

سپس:
- مجوز `ledger_executor` برای مسیرهای Legacy و بدون Fencing در شروع Batch، پایان Batch و ثبت پیوند Reconciliation را لغو می‌کند؛
- Grantهای صریح موجود `ledger_executor` برای هشت قابلیت دامنه‌ای کنترل‌شده Payout را حفظ می‌کند؛
- فقط پنج قابلیت Lane در V11 را به `ledger_executor` می‌دهد؛
- هیچ Capability مربوط به Payout را به `outbox_executor` نمی‌دهد.

تست باید هم Privilegeهای Catalog و هم امکان فراخوانی واقعی تابع را بررسی کند. داشتن `USAGE` روی Schema به‌تنهایی اثبات مجوز EXECUTE نیست؛ در مقابل، ترکیب EXECUTE عمومی با USAGE روی Schema یک مسیر فراخوانی واقعی ایجاد می‌کند.

## ۶. شواهد الزامی PostgreSQL

Workflow یکپارچه برای Node.js نسخه 26.13 و PostgreSQL نسخه 18.7 طراحی شده است. اجرا باید روی SHA دقیق Candidate انجام شود و Log و Manifest آن به‌عنوان Artifact نگهداری شود.

Assertionهای لازم:

۱. نصب تازه کل مجموعه Migrationهای فعلی Main به‌همراه V17 یکپارچه.  
۲. Backfill یک Batch قدیمی Running و بازیابی همان Batch منطقی.  
۳. افزایش دقیق Epoch عددصحیح V14/V17 در هر Recovery مربوط به V11.  
۴. رد مستقل Epoch عددصحیح قدیمی، حتی جدا از Fencing مربوط به Lane در V11.  
۵. رد Capabilityهای قدیمی Attempt/Worker/Token در V11.  
۶. سریال‌سازی Claim اولیه و Recovery هم‌زمان در Sessionهای مستقل PostgreSQL.  
۷. تکمیل موفق Runtime نسخه V11 و اتصال دقیق Recon به Attempt.  
۸. حفظ Metadata حسابرسی قبلی طبق V18، همراه با نگهداری نتیجه Stageهای فعلی.  
۹. کنترل ACL در P-12 برای هر یازده تابع، از جمله رد مؤثر `outbox_executor`.  
۱۰. جلوگیری از عبور Principalهای Tenant/Application/Broker از مرز Capabilityهای Payout با جعل Custom GUC.  
۱۱. نبود مسیر نوشتن مستقیم `ledger_executor` روی جداول Lane/Attempt نسخه V11.  
۱۲. Build کامل TypeScript، تست‌های موجود PGlite و Regressionهای واحد V11.

تست PostgreSQL که Skip شده باشد، نتیجه صرفاً PGlite یا Parse موفق Migration، برای الزامات PostgreSQL واقعی Pass محسوب نمی‌شود.

## ۷. موارد خارج از دامنه و گیت‌های باز

این Candidate موارد زیر را اثبات یا تأیید نمی‌کند:

- هویت واقعی Worker در Production، اعتبارنامه LOGIN، صدور Credential Broker یا جداسازی Pool؛

**محدودیت Executor مشترک:** هشت تابع دامنه‌ای موجود Payout برای عملیات فعلی API همچنان Grant صریح `ledger_executor` دارند. بنابراین این Migration، Worker را در سطح Principal دیتابیس از آن عملیات دامنه‌ای جدا نمی‌کند. هر فرایندی که اعتبارنامه مشترک `ledger_executor` را داشته باشد می‌تواند بدون عبور از Wrapperهای V11 آن عملیات را فراخوانی کند. این Candidate ثابت می‌کند مسیر Runtime جدید V11 از Fenceهای Lane/Attempt/Batch استفاده می‌کند؛ اما اثبات نمی‌کند هویت دیتابیسی Worker جداگانه احراز می‌شود یا از نظر فنی قادر به دور زدن آن مسیر نیست. پیش از صدور اعتبارنامه Worker یا فعال‌سازی Scheduler باید Issue #144 بسته شود.
- اتصال Scheduler/Server، مقادیر عملیاتی Lease یا Cutover Production؛
- اختیار Retry/Waiver، هویت Maker-Checker یا احراز هویت Actor؛
- پیوستگی Due Occurrence برای تاریخ‌های ازدست‌رفته؛
- اجرای Provider، Custody، پرداخت واقعی، صلاحیت قانونی یا حوزه قضایی.

Issueهای باز:
- [#142 پیوستگی Due Occurrence](https://github.com/tecpey/lottorito-platform/issues/142)
- [#144 هویت معتبر Worker](https://github.com/tecpey/lottorito-platform/issues/144)
- [#145 اختیار Retry/Waiver](https://github.com/tecpey/lottorito-platform/issues/145)

پیش از اعمال Migration باید تمام Workerهای قدیمی V10 به‌شکل کنترل‌شده متوقف و Drain شوند. سبز شدن CI مربوط به Candidate مجوز اعمال آن روی دیتابیس Production نیست.

## ۸. کنترل تغییر

این فقط یک Candidate برای Draft PR است. Main بدون تغییر باقی می‌ماند. PRهای #140، #143، #156 و #157 در این شاخه Merge یا ویرایش نشده‌اند. Merge، Migration در Production، فعال‌سازی Scheduler و اجرای پرداخت هرکدام به مجوز صریح و جداگانه نیاز دارند.
