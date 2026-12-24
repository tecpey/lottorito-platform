# وضعیت واقعی پروژه و نقطه ادامه کار

**شناسه:** LOT-OPS-001 | **نسخه:** ۱.۱۸۷.۶ | **وضعیت:** خط مبنای راستی‌آزمایی‌شده و در حال نگهداری | **بازبینی:** ۲۰۲۶-۱۲-۲۴


## پیگیری فعلی — حفظ منشأ حسابرسی Reconciliation در نهایی‌سازی Batch (۲۰۲۶-۱۲-۲۴)

- بازبینی مستقل Issue #135 یافته B1 را تأیید کرد: تابع `record_payout_recon_run` شناسه `recon_run_id`، نسخه `recon_rule_version` و شمارنده‌های Reconciliation را به `stages` مربوط به Batch در حال اجرا اضافه می‌کند؛ سپس Finalizer نسخه V17 مقدار JSONB را با خروجی Stageها جایگزین و این منشأ حسابرسی را حذف می‌کرد.
- PR پیش‌نویس شماره ۱۵۷ که به PR شماره ۱۵۶ متصل است، Migration نسخه V18 را اضافه می‌کند. این Migration قفل ردیف و Fencing دقیق Attempt در V17 را حفظ می‌کند و خروجی نهایی Stageها را با Metadata حسابرسیِ از قبل ثبت‌شده ترکیب می‌کند؛ در برخورد کلیدها، مقدار حسابرسی قبلی اولویت دارد.
- Runtime اکنون `ruleVersion` و `pending` را نیز در جزئیات Stage مربوط به Reconciliation ثبت می‌کند. تست Coordinator شناسه دقیق Recon، نسخه Rule، شمارنده‌های scoped/matched/pending/break و شکل UUID ذخیره‌شده را بررسی می‌کند؛ دیگر شمارش عمومی کلیدهای JSON را مدرک کافی نمی‌داند.
- هر سه Fixture مرتبط، V18 را پس از V17 اجرا می‌کنند و Workflow متمرکز با تغییر Migration V18 نیز فعال می‌شود. Head دقیق کد/تست `c4238b3f07761889412ee85d09116ca523843948` در PostgreSQL Integration با Run شماره `51592317517` و Documentation Governance با Run شماره `51592317362` موفق شد. Workflow، Merge Checkout برابر `83cbd0537cab3722a5a35b01ca9cea2f03416c4e` را با والدهای Base برابر `28d037b3aca6f7e9d468e347b8abf2d5b185de35` و Candidate برابر `c4238b3f07761889412ee85d09116ca523843948` اجرا کرد. محیط Node.js 26.13 / PostgreSQL 18.7؛ Build موفق؛ PGlite مربوط به Lease برابر ۸/۸، PGlite مربوط به Batch Coordinator برابر ۶/۶ و رقابت‌های چندنشستی PostgreSQL واقعی برابر ۳/۳؛ بدون شکست و Skip. Artifact با نام `platform-payout-v14-lease-51592317517-1` و SHA-256 برابر `f9537f86a4e5ebdcc61b83c40349072ec99a8739b7bdaedd0ba2c003f8685d86`.
- این شاخه بر PR شماره ۱۵۶ و Head برابر `28d037b3aca6f7e9d468e347b8abf2d5b185de35` بنا شده و `main` را تغییر نمی‌دهد. بخش بازیابی Batch رهاشده در Issue #135 با V14/V17 پوشش داده شده است؛ بخش پیوند Audit تا زمان تأیید مستقل V18 باز می‌ماند.
- هیچ Merge، Deploy، اجرای Migration در Production، فعال‌سازی Scheduler یا ادعای آمادگی Production مجاز یا اعلام نشده است.

## ادامه‌ی تأییدشده‌ی فعلی — نرده‌گذاری اتمیک Attempt در V14 (۲۰۲۶-۱۲-۲۴)

- خط مبنای بازبینی‌شده: شاخه `main` روی `f9cc3886979385bf4adfdb7adf820a17b1fe5676`؛ این شاخه از main جداست.
- بازبینی Stage 9 یافته‌های حل‌نشده V14 در PR شماره ۱۵۰ را تأیید کرد: Runtime واقعی تابع finish را با پنج آرگومان فراخوانی می‌کرد (پس Attempt برابر NULL بود)؛ finish ردیف را بدون قفل بررسی و سپس فقط با batch_id به‌روزرسانی می‌کرد؛ Takeoverهای منقضی هم‌زمان Compare-and-Set نداشتند.
- Migration افزایشی `platform/db/migrations/V17__payout_batch_atomic_fencing.sql` تاریخچه V14 را حفظ می‌کند. این Migration پیش از ارزیابی Lease ردیف Batch منطقی را قفل می‌کند، وضعیت/Attempt/started_at را در UPDATE مربوط به Takeover دوباره می‌سنجد، Attempt جاری را در همه پاسخ‌ها برمی‌گرداند، مسیر finish با توکن nullable/default را حذف می‌کند، پیش از اعتبارسنجی finish قفل می‌گیرد و فقط Attempt جاری در وضعیت running را تغییر می‌دهد.
- فایل `platform/src/payout/batch.ts` اکنون Attempt برگشتی را اعتبارسنجی و به‌عنوان آرگومان ششم به finish منتقل می‌کند. سوئیت متمرکز PGlite تست انتقال توکن از Runtime و رد فراخوانی قدیمی پنج‌آرگومانه را اضافه می‌کند.
- سوئیت چندنشستی PostgreSQL 18.7 سه رقابت واقعی را می‌آزماید: دو Takeover منقضی هم‌زمان فقط یک نجات‌دهنده می‌پذیرند؛ finish قدیمی پشت Takeover منتظر می‌ماند و سپس رد می‌شود؛ Takeover منتظر پشت finisher جاری نمی‌تواند Batch terminal را دوباره باز کند.
- Workflow با مسیر `.github/workflows/platform-payout-v14-lease.yml` بیلد پلتفرم، سوئیت متمرکز Lease نسخه V14، سوئیت رگرسیون موجود Batch Coordinator و رقابت‌های چندنشستی PostgreSQL واقعی را اجرا می‌کند. CI روی Candidate کد/تست موفق است.
- Candidate دقیق کد/تست `79d58724c23c3e3251e82de954db5c87075ed601` در PostgreSQL Integration با Run شماره `51591302959` و Documentation Governance با Run شماره `51591302996` موفق شد. Merge Checkout برابر `06e9e524c430816289bd5f61d82e47d9494767f1` با والدهای main برابر `f9cc3886979385bf4adfdb7adf820a17b1fe5676` و Candidate کد/تست برابر `79d58724c23c3e3251e82de954db5c87075ed601`. محیط Node.js 26.13 / PostgreSQL 18.7؛ Build موفق؛ PGlite مربوط به Lease نسخه V14 برابر ۸/۸؛ PGlite مربوط به Batch Coordinator موجود برابر ۶/۶؛ PostgreSQL واقعی چندنشستی ۳/۳؛ بدون شکست و Skip. Artifact با نام `platform-payout-v14-lease-51591302959-1` و Digest برابر `sha256:a522539b6a8bbae21bbdbb929bcfde3876475039f82615eb4f1eb8dc2719ada3`. یافته بازبینی مستقل درباره Fixture جاافتاده با اجرای Migrationهای V14/V17 در `payout.batch.test.ts` و افزودن همان سوئیت به Workflow اصلاح شد.
- محدودیت‌های باقی‌مانده V14: Lease ثابت ۱۵ دقیقه‌ای است و Heartbeat/Renewal ندارد؛ مدل قدیمی V14 فقط نهایی‌سازی را Fence می‌کند، نه Side Effectهای Sweep/Reconciliation را. اجرای V17 مستلزم Drain کردن Workerهای قدیمی است، زیرا فراخوانی پنج‌آرگومانه finish از آن پس Fail-closed رد می‌شود.
- Lane fencing نسخه V11 هنوز در PR پیش‌نویس منسوخ/قدیمی شماره ۱۴۳ است و روی main قرار ندارد. پیوستگی Due Occurrence (#142)، هویت دیتابیسی Worker پرداخت (#144)، Retry/Waiver اپراتور (#145)، Metric سن رویداد Outbox (#153) و احراز هویت Actor برای Requeue آوتباکس (#154) همچنان باز هستند.
- هیچ Merge، Deploy، فعال‌سازی Migration یا Scheduler یا ادعای آمادگی Production انجام نشده است. main همچنان روی `f9cc3886979385bf4adfdb7adf820a17b1fe5676` است.

## ادامه‌ی جاری — فرود لجر LOT-005 و اسکلت پلتفرم (2026-12-23)

- تصمیم‌های فناوری به‌صورت قبول‌شده فرود آمد (LOT-TECH-ADR-002 از طریق PR #118، رجیستر LDR-081، v2.10.0): مونولیت ماژولار + workerها؛ PostgreSQL 18.x مرجع حقیقت با RLS دفاع در عمق؛ فقط مرحله‌ی A با outbox تراکنشی؛ پایلوت کانتینر مدیریت‌شده بدون Kubernetes؛ Fastify v5 + TypeScript روی Node.js LTS (ماتریس وزن‌دار 4.55 در برابر NestJS 4.20). LOT-003 با شواهد بسته شد.
- اسکلت پلتفرم از طریق PR #119 فرود آمد (`platform/`): بیلد strict تایپ‌اسکریپت، حل tenant فقط از session (AsyncLocalStorage)، استخر تراکنشی tenant-scoped با زمینه‌ی RLS با `SET LOCAL` در هر تراکنش، مجموعه‌ی تست منفی بین‌tenant (۱۰ تست).
- اسلایس اول LOT-005 از طریق PR #120 فرود آمد: استخراج برنامه‌ریزی‌شده‌ی P-02 به `platform/` — بازیابی V1 (در فرود #119 جا افتاده بود، صادقانه ثبت شد)، baseline لجر در V2 (واحد خرد `NUMERIC(38,0)`، توازن ارزی، idempotency دومرحله‌ای، outbox تراکنشی، triggerهای تغییرناپذیری، FORCE RLS، نقش‌های NOLOGIN غیر-BYPASSRLS؛ انحراف هویتی مبتنی بر GUC مستند)، wrapper تایپ‌اسکریپت LedgerService (پول به‌صورت string) و ۱۸/۱۸ تست محلی شامل ۸ تست یکپارچگی لجر روی معناشناسی واقعی PostgreSQL با PGlite. سجل فرود: `docs/fa/engineering/ledger-landing-lot005.md` (LOT-OPS-005).
- worker تحویل outbox از طریق PR #122 فرود آمد (V3 migration + worker تایپ‌اسکریپت OutboxRelay؛ lease + fencing token + dead-letter + idempotency consumer-inbox استخراج‌شده از P-03D؛ ۲۸/۲۸ تست محلی با PGlite). مرحله‌ی A در ADR-003 اکنون سرتاسری کامل است؛ broker/موتور workflow همچنان صراحتاً انتخاب نشده‌اند. سجل LOT-OPS-005 v1.1.0 در این PR فرود می‌آید چون به‌اشتباه از #121 جا افتاده بود (honest-fix در سجل ثبت شده).
- برورکر اعتبارنامه از طریق این PR فرود آمد (LOT-OPS-006 v1.0.0): مهاجرت V4 نقش‌های DB per-tenant کلید‌شده بر session_user با resolverهای STABLE SECURITY DEFINER اضافه می‌کند — هویت احرازشده‌ی دیتابیس جایگزین برچسب GUC مشترک برای دسترسی رو-به-tenant می‌شود (گیت سخت‌سازی P-01). ۸/۸ تست برورکر شامل منفی‌های جعل-GUC، SET ROLE بین‌tenant، محافظت دستکاری و WITH CHECK؛ مجموعه‌ی کامل ۳۶/۳۶ سبز با PGlite. صدور اعتبارنامه‌ی تولیدی و استخرهای PgBouncer per-tenant gated مالک‌اند.
- ابزارسنجی مرحله-۱ DORA از طریق این PR فرود آمد (LOT-OPS-007 v1.0.0): لایه‌ی محاسبات پنج‌معیاری (مدل ۲۰۲۴/۲۰۲۵ — زمان بازیابی در سمت throughput، inclusion رework rate، positioning بازه‌های ۲۰۲۵ به‌جای دسته‌های ثابت) + collector فقط-خواندنی گیت‌هاب؛ اولین گزارش زنده از همین ریپو محاسبه شد (۱۳ استقرار/۳۰روز، میانه lead time ~۲ دقیقه، CFR/rework صفر — هشدار نمونه‌ی کوچک ثبت شده). ۷/۷ تست DORA، مجموعه‌ی کامل ۴۳/۴۳ سبز. مرحله‌ی ۲ (OTel زمان‌اجرا) gated مالک روی تصمیم وندر observability طبق ADR-004 است.
- مجموعه‌ی منفی مسیر برداشت + گیت کفایت V5 از طریق این PR فرود آمد (LOT-OPS-008 v1.0.0، پیش‌نیاز LOT-PAYOUT-001): ماتریس حمله آشکار کرد که post_journal هیچ گیت کفایت موجودی ندارد (overdraft منفرد و double-spend هم‌روند هر دو ممکن بودند) — در سطح دیتابیس با trigger advisory-lock سطح statement بسته شد (ترتیب قفل قطعی سراسری، نامنفی مشتق، opt-in با allow_negative_balance تا جریان‌های موجود بایت‌به‌بایت یکسان بمانند؛ LOT-PAYOUT-001 الزام می‌کند حساب‌های payout با FALSE ساخته شوند). ۹/۹ تست منفی شامل double-spend هم‌روند با دقیقاً یک برنده؛ مجموعه‌ی کامل ۵۲/۵۲ سبز با PGlite.
- مجموعه‌ی منفی مسیر برداشت + گیت کفایت V5 از طریق این PR فرود آمد (LOT-OPS-008 v1.0.0، پیش‌نیاز LOT-PAYOUT-001): ماتریس حمله آشکار کرد که post_journal هیچ گیت کفایت موجودی ندارد (overdraft منفرد و double-spend هم‌روند هر دو ممکن بودند) — در سطح دیتابیس با trigger advisory-lock سطح statement بسته شد (ترتیب قفل قطعی سراسری، نامنفی مشتق، opt-in با allow_negative_balance تا جریان‌های موجود بایت‌به‌بایت یکسان بمانند؛ LOT-PAYOUT-001 الزام می‌کند حساب‌های payout با FALSE ساخته شوند). ۹/۹ تست منفی شامل double-spend هم‌روند با دقیقاً یک برنده؛ مجموعه‌ی کامل ۵۲/۵۲ سبز با PGlite.
- خط پایه‌ی دامنه‌ی payout از طریق این PR فرود آمد (LOT-PAYOUT-001-IMPL v1.0.0): مدل سه‌شیءای تعهد/دستور/نتیجه روی ابتدایی‌های لجر — V6 شامل allowlist مقصد (default-deny، fingerprint SHA-256، verify->approve)، دستورهای payout + تأییدهای bindشده (مقصد/مبلغ/ارز + انقضا) و قواعد گذار ماشین-به-عنوان-داده با تابع اعمال SECURITY DEFINER (maker-checker، binding مقصد در approve/submit/ack/settle، settle نیازمند trace_ref — ack != paid، استثنای مستند settled->returned، return مقصد را خودکار revoke می‌کند)؛ قید سخت‌سازی ساخت حساب PAYOUT* با گیت باز را غیرممکن می‌کند؛ ۱۳/۱۳ تست منفی دامنه شامل رد hold بالای تعهد توسط گیت کفایت V5 و گذار هم‌روند با دقیقاً یک برنده؛ مجموعه‌ی کامل ۶۵/۶۵ سبز با PGlite.
- سطح HTTP payout از طریق این PR فرود آمد (LOT-PAYOUT-001-API v1.0.0): سرویس تنها جایی است که گذارهای lifecycle با ژورنال‌های پولی ترکیب می‌شوند — ژورنال‌های hold در submit/settle/fail/return در همان تراکنش گذار V6 اجرا می‌شوند (payout هرگز بدون بودجه submitted نمی‌شود؛ unknown-outcome تعهد را دقیقاً برمی‌گرداند؛ return تراکنش جدید کنار اصلی است)، کلیدهای idempotency ژورنال از تعهد مشتق می‌شوند (payout:{id}:{phase})، product scope fail-closed؛ مسیرها خطاهای دامنه را به 409/422/403 نگاشت می‌کنند و actor سمت سرور به subject session bind می‌شود؛ سرور گزینه‌ی authenticatedPlugins می‌گیرد تا contextهای محدود داخل scope احراز‌شده ثبت شوند؛ ۱۱/۱۱ تست API شامل maker-checker روی HTTP و submit-بدون-بودجه با 422 و rollback اتمیک؛ مجموعه‌ی کامل ۷۶/۷۶ سبز با PGlite.
- رویدادهای outbox payout + sweeper از طریق این PR فرود آمدند (LOT-PAYOUT-001-SWEEP v1.0.0): رویدادهای قراردادی نسخه‌دار داخل توابع گذار V6 درج می‌شوند (همان تراکنش — گذار ردشده رویداد به‌جا نمی‌گذارد؛ payload حداقلی بدون داده‌ی گیرنده؛ seq مونوتون per aggregate زیر index جزئی unique)، صف مرئی payout_escalations (یک ردیف باز per payout، ثبت از طریق تابع SECURITY DEFINER محدود به GUC-tenant، executor فقط SELECT)، و sweeper تک-شغلی با سیاست‌های سنی per-state (submitted-stale ۱۰دقیقه -> cancel با معکوس اتمیک hold؛ in_transit-stale ۳۰دقیقه -> فقط escalation، هرگز گمان نمی‌کند — rail ممکن است پرداخته باشد؛ هشدار سنی oldestStuck())؛ ۱۰/۱۰ تست sweep؛ مجموعه‌ی کامل ۸۶/۸۶ سبز با PGlite.
- آشتی‌دهی سه‌سویه فقط-خواندنی payout از طریق این PR فرود آمد (LOT-PAYOUT-001-RECON v1.0.0): ingestion هش-محور idempotent statementها با کنترل‌توتال معتبر پیش از match؛ تابع run از نوع SECURITY DEFINER که روی دامنه‌ی payout فقط SELECT دارد و فقط در جداول recon خودش می‌نویسد (statements/entries/runs/breaks)؛ taxonomy متناهی پنج‌علتی break با یکتایی جزئی open per payout+reason (replay idempotent، resolution ردیف NEW می‌سازد)؛ rule_version روی هر run و break ثبت می‌شود؛ معادله‌ی خودچک (matched + pending + breaks = scoped) ذخیره و اثبات می‌شود؛ in_transit + شواهد بانکی به‌عنوان شواهد status_mismatch برای تصمیم انسان ثبت می‌شود — هرگز خودکار حل نمی‌شود؛ پالیسی‌های owner لحاظ شد (درس FORCE RLS)؛ ۱۲/۱۲ تست recon؛ مجموعه‌ی کامل ۹۸/۹۸ سبز با PGlite.
- مسیر resolution انسان‌محور با maker-checker از طریق این PR فرود آمد (LOT-PAYOUT-001-RESOLVE v1.0.0): intentهای resolution با محتوای تغییرناپذیر (trigger گارد؛ اصلاح = ردیف NEW — checker چهارچشم همان نسخه‌ای را می‌بیند که اجرا می‌شود)، رد maker-checker در سطح DB، مصرف تک‌بار (approved -> consumed داخل تراکنش قفل‌شده)، انقضای تأیید (TTL مثبت)، و یکتایی جزئی «یک resolution باز per break»؛ تصمیمات پولی (settle/fail/return) از همان apply_payout_transition governed سایر بازیگران عبور می‌کنند — هیچ درِ پشتی نیست؛ رد گذار کل resolution را rollback می‌کند (fail-closed)؛ ژورنال‌ها روی همان تراکنش با کلیدهای idempotency یکسان ترکیب می‌شوند (posting_requests dedupe می‌کند)؛ dismiss فقط break را حل می‌کند؛ شواهد در propose الزامی است؛ ردیف break رکورد کامل تصمیم را نگه می‌دارد (maker/checker/operator)؛ ۱۱/۱۱ تست resolve؛ مجموعه‌ی کامل ۱۰۹/۱۰۹ سبز با PGlite.
- مسیرهای HTTP resolution از طریق این PR فرود آمد (LOT-PAYOUT-001-RESOLVE-API v1.0.0): پنج مسیر (propose/approve/apply/get/list) با schema کامل، هویت actor متصل به session (maker/checker/operator فقط از session تأییدشده — فیلدهای کلاینت نادیده گرفته می‌شوند)، header location روی propose، و نگاشت خطای دقیق 4xx (نقض گذار وضعیت/maker-checker/یکتایی -> 409؛ قواعد معنایی -> 422؛ scope -> 403؛ schema -> 400 توسط فریم‌ورک)؛ هم‌قرارداد با مسیرهای payout: همان runner تراکنشی، همان الزامات scope؛ ۱۰/۱۰ تست HTTP روی PGlite با اپ واقعی Fastify؛ مجموعه‌ی کامل ۱۱۹/۱۱۹ سبز.
- هماهنگ‌کننده‌ی batch شبانه با alertهای freshness از طریق این PR فرود آمد (LOT-PAYOUT-001-BATCH v1.0.0): V10 `payout_batch_runs` با کلید یگانه‌ی idempotency (run_date, kind) (اجرای مجدد همان batch موجود را گزارش می‌کند و کاری نمی‌کند)، گارد finish-only (running -> succeeded/failed یک‌بار؛ گذار no-op عملیاتی حین running برای لینک recon؛ فیلدهای هویتی تغییرناپذیر)، و سه تابع SECURITY DEFINER با مالک ledger_owner (الگوی FORCE-RLS از V7)؛ هماهنگ‌کننده سه مرحله‌ی fault-isolated اجرا می‌کند (sweep -> recon -> ارزیابی alert بر اساس سن قدیمی‌ترین آیتم گیرکرده) — شکست یک مرحله بقیه را abort نمی‌کند، batch فقط وقتی مرحله‌ی الزامی شکست خورد 'failed' تمام می‌شود و alertها هرگز batch را fail نمی‌کنند؛ stages/counters/oldest_stuck ثبت و run مربوط به recon در همان تراکنش finish لینک می‌شود؛ ۶/۶ تست batch؛ مجموعه‌ی کامل ۱۲۵/۱۲۵ سبز با PGlite.
- همه‌ی شواهد فقط سنتتیک است؛ هیچ دسترسی تولیدی، جریان پول واقعی یا استقرار رخ نداده. اسلایس‌های بعدی ثبت‌شده: worker outbox (الگوی P-03C/D)، credential broker (گیت سخت‌سازی P-01)، ابزارسنجی DORA/OTel (ADR-005).

> یادداشت فرود (۱۴۰۴/۱۰/۰۲): شش بخش ادامه‌ی Live Chat زیر در شجره‌نامه‌ی زنجیره‌ی مستندات (PRهای #84–#89، مورخ ۲۰۲۶-۱۲-۰۲) تدوین شده و هم‌زمان با فرود آن زنجیره به‌عنوان وضعیت تاریخی ضمیمه شده‌اند؛ شناسه‌های LDR شماره‌گذاری مجدد شدند (044→078، 045→079، 046→080).

## وضعیت تألیف متن مبدأ Localeهای Live Chat — ۲۰۲۶-۱۲-۰۲
- سند LOT-CHAT-LOCALE-AUTHORING-001 به فارسی و انگلیسی، Registry ماشین‌خوان ۱۲ Locale و اسکریپت `scripts/check_chat_translation_locale_authoring.py` اضافه شدند.
- بسته الزام می‌کند صورت‌بندی مبدأ برای en، zh-Hans، es، hi، ru، ar، fr، pt-BR، ja، de، fa و tr مستقلاً و بر اساس قصد معنایی ایجاد شود؛ Seed انگلیسی متن طلایی نیست.
- کفایت مبدأ پیش از کفایت ترجمه مقصد، دروازه‌ای مستقل است. منشأ، گونه Locale، مرجع صلاحیت نویسنده/بازبین، نسخه‌ها و گذار وضعیت‌ها تعریف شده‌اند.
- خط مبنا: مشخصات ساختاری ۱۲ از ۱۲ Locale موجود است؛ صفر از ۱۲ صورت‌بندی بومی مبدأ، تأیید بومی، مرجع طلایی یا نتیجه کالیبراسیون ادعا می‌شود. تألیف/بازبینی NOT_STARTED و تأیید NOT_APPROVED است.
- Validator جدید به Documentation Governance متصل شده است. وضعیت CI باید برای Head دقیق PR جداگانه بررسی شود؛ اتصال Validator به‌تنهایی شاهد اجرای موفق نیست.
- هیچ Runtime، Provider، انتخاب بازار/گویش، فعال‌سازی جفت‌زبان یا Deploy تصویب نشده است.



## احراز صلاحیت نویسندگان و بازبین‌های Live Chat — ۲۰۲۶-۱۲-۰۲
- سند LOT-CHAT-AUTHOR-QUALIFICATION-001 به فارسی و انگلیسی، ماتریس ماشین‌خوان نقش/شایستگی و `scripts/check_chat_translation_author_qualification.py` اضافه شدند.
- چهار نقش تفکیک شده‌اند: نویسنده مبدأ بومی (LSA)، بازبین کفایت مبدأ (SAR)، ارزیاب کیفیت ترجمه (TQE) و داور (ADJ). استقلال نویسنده/بازبین/داور در سطح هر مورد الزامی است.
- صلاحیت به Locale/گونه، نقش و دامنه محدود است؛ پرونده شواهد، نمونه‌کار مصنوعی کور، ارزیابی مستقل، پایلوت تحت نظارت، دروازه بحرانی غیرقابل جبران و پایش تعریف شده‌اند.
- آستانه امتیاز عمومی پیش از شواهد پایلوت و تحلیل عدم قطعیت تعیین نمی‌شود. مادری‌بودن زبان، مدرک، گواهی یا امتیاز LLM به‌تنهایی صلاحیت نمی‌آورد.
- خط مبنا: صفر ارزیابی نامزد، صفر نیروی واجد صلاحیت مستند و صفر اجرای کالیبراسیون؛ هیچ Localeای برای تولید متن مبدأ یا انتشار تأیید نشده است. این سند گواهی یا مدرک انطباق ISO/EMT/ATA نیست.
- Validator به Documentation Governance متصل شده است؛ CI برای Head دقیق باید جداگانه بررسی شود. هیچ فردی ارزیابی نشده و دامنه Runtime/Provider/Deploy تغییر نکرده است.



## بسته ارزیابی احراز صلاحیت Live Chat — ۲۰۲۶-۱۲-۰۲
- بسته LOT-CHAT-QUALIFICATION-ASSESSMENT-001 به فارسی/انگلیسی، Blueprint ماشین‌خوان نقش/تکلیف و `scripts/check_chat_translation_qualification_assessment.py` اضافه شدند؛ LDR-043 طراحی پیشنهادی ارزیابی را ثبت می‌کند.
- چهار ابزار عملکردی مستقل برای LSA، SAR، TQE و ADJ با پوشش سازه، اجرای آزمون، Rubric پایلوت رفتارمحور، نمره‌دهی مستقل، دروازه‌های بحرانی غیرقابل جبران، داوری، انصاف و تحلیل اندازه‌گیری تعریف شده‌اند.
- اعتبار، پایایی و انصاف به‌عنوان ادعاهای نیازمند شواهد در نظر گرفته شده‌اند. نمره قبولی، حداقل حجم نمونه یا آستانه پایایی پیش از داده پایلوت و تحلیل عدم قطعیت تصویب نشده است.
- مخزن عمومی است؛ سؤال نمره‌دار امن، کلید پاسخ، Mutantهای Seedشده، پاسخ نامزد، یادداشت خصوصی ارزیاب و پرونده شخصی در فایل عمومی قرار نمی‌گیرند. سامانه خصوصی بانک سؤال عملیاتی هنوز انتخاب یا ایجاد نشده است.
- خط مبنا: فقط Blueprint؛ هیچ فرم آزمونی اجرا نشده، بانک امن ایجاد نشده، کالیبراسیون ارزیاب/پایلوت/مطالعه اندازه‌گیری انجام نشده؛ صفر نامزد ارزیابی‌شده و صفر فرد واجد صلاحیت مستند؛ هیچ Locale تأیید نشده است. Validator صرفاً ساختاری است و CI روی Head دقیق باید جداگانه بررسی شود.



## موتور ترجمه هوشمند Live Chat — LDR-0078

- سند دوزبانه پیشنهادی LOT-CHAT-AI-ENGINE-001 و برنامه Benchmark اضافه شد.
- OpenAI Responses API فقط گزینه ارزیابی است؛ هیچ Provider/مدل/Region/قراردادی انتخاب نشده است.
- Snapshot کاتالوگ عمومی (۲ دسامبر ۲۰۲۶): GPT-6 Luna، GPT-6.1 Terra/Sol و GPT-6.2 Sol/Astra کاندید Benchmark هستند؛ GPT-4.2 فهرست نشده و تأییدنشده است؛ GPT-4.1/mini و GPT-4o/mini Deprecated نمایش داده شده‌اند.
- آزمون دسترسی مدل API: صفر؛ Benchmark: صفر؛ جهت احراز‌شده: صفر از ۱۳۲؛ Runtime: پیاده‌سازی نشده؛ پردازش داده واقعی مشتری: مجاز نشده است.
- شش جهت fa/tr/ar/en فقط Tranche اول ارزیابی‌اند. کمک AI در Assessment جایگزین نویسنده، بازبین یا داور انسانی واجدصلاحیت نمی‌شود.
- Validator ساختاری: `scripts/check_chat_ai_translation_engine.py`؛ موفقیت ساختاری مدرک کیفیت یا Runtime نیست.




## پروتکل Benchmark مدل‌های ترجمه Live Chat — LDR-0079

- سند دوزبانه LOT-CHAT-MODEL-BENCHMARK-001 به‌عنوان پروتکل پیشنهادی و اجرا‌نشده اضافه شد.
- پنج شناسه کاندید کاتالوگ عمومی هنوز Benchmark نشده‌اند؛ GPT-4.2 تأییدنشده است.
- Challenge Suite ثابت ۴۸ موردی فقط تشخیصی است؛ Representative Corpus به چارچوب نمونه‌گیری مستقل و توجیه‌شده و Authoring بومی Locale نیاز دارد.
- شش جهت اولیه فقط دامنه غربالگری‌اند؛ جهت احراز‌شده: صفر از ۱۳۲.
- آزمون صلاحیت API و اجرای Benchmark: صفر؛ Threshold/حجم نمونه/انتخاب مدل یا Provider تصویب نشده؛ داده Production، Runtime، Shadow یا Canary مجاز نشده است.
- Validator ساختاری: scripts/check_chat_model_benchmark.py؛ ادعای CI Pass یا مدرک کیفیت نداریم.



## Harness آفلاین Benchmark — LDR-0080

- سند LOT-CHAT-BENCHMARK-HARNESS-001 به دو زبان همراه MockProviderAdapter محلی اضافه شد.
- Fixture مصنوعی پنج مورد دارد: موفقیت، Retry گذرا، خطای احراز هویت غیرقابل Retry، رد Protected Token و رد پاسخ خالی.
- Runner آفلاین، JSON Schema ورودی، نویسنده Manifest/JSONL، Unit Test و Validator ساختاری اضافه شدند.
- هیچ Adapter شبکه/API خارجی، فراخوانی زنده API، داده مشتری یا ارزیابی معنایی ترجمه وجود ندارد.
- خط مبنای کیفیت تغییر نکرده است: صفر اجرای Benchmark مدل؛ صفر از ۱۳۲ جهت احراز‌شده؛ هیچ مدل/Provider انتخاب نشده است.
- پیش از ادعای موفقیت تست، CI روی Head دقیق باید بررسی شود.

## نقطه ادامه جاری — فرود زنجیره P-01→P-10F روی main و اجرای پیراسته‌سازی مخزن (۲۰۲۶-۱۲-۲۳)

- PR یکپارچه #112 (شاخه `integration/p01-p10f-landing` از `spike/p10f-operational-readiness-verification`) با تفویض صریح مالک ثبت‌شده در بدنه PR (2026-12-22) به‌عنوان Commit `da1e143dc541135f6eb901e8d86a75fb5d6e89c6` به `main` مرج شد. این مرج کل زنجیره پروتوتایپ (۱۳ پروتوتایپ اجرایی در `prototypes/` با Node.js + PostgreSQL + Docker Compose و تست یکپارچگی)، مجموعه قراردادهای دوزبانه (مدل دامنه/ERD، کیف پول، ارکستراسیون پرداخت، تسویه، قرارداد قابلیت/wire API افیلیت، ویجت چت، PRD مصرف‌کننده، ارزیابی ارائه‌دهنده، ویژگی‌های کیفیت، بومی‌سازی ۱۲زبانه) و سری آمادگی P-10A–P-10F را — در مجموع ۱,۴۰۷ کامیت کار انبارش‌شده قبلی — به `main` رساند.
- شواهد رفع تضاد مرج: فقط `docs/{en,fa}/engineering/decision-register.md` تضاد داشت. نسخه رجیستر زنجیره پروتوتایپ (شامل LDR-045 که همین سند به آن ارجاع می‌دهد) مبنا ماند؛ رکوردهای LDR-046…LDR-056 سمت main با شماره‌های LDR-057…LDR-067 ضمیمه شدند (ایمنی راستی‌آزمایی شد: هیچ ارجاع بیرونی به شناسه‌های قدیمی روی `main` خارج از رجیستر وجود ندارد). پاریتی شناسه‌ها به‌صورت برنامه‌ای تأیید شد: ۵۷ شناسه یکسان در هر زبان. نسخه رجیستر به 2.9.0 ارتقا یافت.
- شواهد CI: نخستین اجرای CI روی PR #112 در gate فای «Documentation Governance» به‌دلیل لینک محلی شکسته fail شد — `adr-002-atomic-ingress-acceptance-reconciliation.md` به `affiliate-g09-a11-adr002-adversarial-review.md` ارجاع می‌داد که Commitهای سخت‌سازی main (22c3660b، b45d2c81) لینک کرده بودند ولی فایل را هرگز اضافه نکرده بودند. سند دوزبانه بازبینی A11 (LOT-AFFILIATE-G09-A11-001 نسخه ۰.۱.۰، یکسانی محتوا بین دو شاخه مبدأ تأیید شد) در همان PR بازگردانده شد؛ پس از اصلاح هر ۱۴ اجرای Check سبز شدند و مرج انجام گرفت.
- بهداشت مخزن در همان روز اجرا شد (متود گزارش triage LOT-OPS-002): ۵۶ PR جایگزین‌شده زنجیره (#17، #19–#75) با کامنت دوزبانه قابل‌حسابرسی «جایگزین‌شده با #112» بسته و شاخه Head آن‌ها حذف شد (۵۶/۵۶ موفق، صفر خطا)؛ ۳۰ PR Draft پژوهش صوری عمداً به‌عنوان پژوهش فعال باز ماندند؛ Issue ردیابی #113 برنامه مرج ترتیبی و نگرانی بودجه CI (غلبه ~۳۰ workflow صوری بر ۶,۱۷۶ اجرای ثبت‌شده) را ثبت می‌کند. Issueهای LOT-001، LOT-002 و LOT-004 با شواهد پیوندی به‌عنوان «تکمیل‌شده» بسته شدند. فعال‌سازی `delete_branch_on_merge` و Branch Protection نیازمند مجوز مدیریتی مخزن است که به توکن Fine-grained فعلی داده نشده (خطای 403)؛ هر دو اقدام بازِ مالک باقی می‌مانند.
- وضعیت راستی‌آزمایی‌شده پس از فرود: Head `main` روی `da1e143d` چک‌های خود را می‌گذراند؛ شاخه‌های باقی‌مانده عبارت‌اند از `main`، شاخه یکپارچه، یک شاخه PR برند (#95) و شاخه‌های پژوهش صوری/مستندات نگه‌داشته‌شده برای مسیر پژوهش.
- زنجیره پروتوتایپ همچنان شواهد صرفاً سنتتیک است: هیچ سیستم Production، پارتنر واقعی، دیتابیس منبع واقعی، حضانت دارایی، جریان پول واقعی یا Deploy انجام نشده است. اجرای P-10B، ADR فناوری LDR-009 و LOT-003 نقاط ادامه بعدی gated مالک هستند.

## نقطه ادامه جاری — Commit اصلاحات P-10 و یافته CI در G09 M3 (۲۰۲۶-۱۱-۳۰)

- Commit اصلاحات `5897d14597c7da56841110f8bd56862f1cab1c3b` بدون force به شاخه `spike/p10f-operational-readiness-verification` ارسال شد. این Commit جداسازی تراکنش Inventory در P-10B را شفاف می‌کند (`REPEATABLE READ READ ONLY` همراه ثبت محدودیت‌های MVCC Snapshot و DDL هم‌زمان برای DBA)، ردیف‌های C5 Freeze/Fence و C6 Promote در P-10C را دقیق می‌کند (مرجعیت مبدأ در Freeze، تنها Delta Applier مجاز، انتقال اتمیک مرجعیت، راستی‌آزمایی جلوگیری از نوشتن Writer قدیمی) و Header سند LOT-OPS-001 را در هر دو زبان بازسازی می‌کند. بررسی‌های محلی `git diff --check` و `python3 scripts/check_docs.py` با ۶۴ جفت Markdown دوزبانه و ۱۵۰ لینک موفق شدند. Documentation Governance روی Head دقیق جدید در [اجرای 46300439712](https://github.com/tecpey/lottorito-platform/actions/runs/46300439712) موفق شد. PR #74 روی همین Head باز، Draft و Mergeنشده باقی می‌ماند.
- یافته CI در G09 M3: روی Head `97ce1249` شاخه PR #76، ریشه چک قرمز تاریخی به Commit `72560c0a` می‌رسد که تعریف `ApplyProtectedTransition`/`RejectProtectedTransition` را حذف کرد ولی ارجاع `Next` به آن‌ها باقی ماند (خطای TLC با پیام Unknown Operator)؛ Commit بعدی `97ce1249` هر دو تعریف را بازگرداند، پس Head فعلی از نظر معنایی سالم است. اجرای مجدد با workflow_dispatch ([اجرای 46496949944](https://github.com/tecpey/lottorito-platform/actions/runs/46496949944)) به‌دلیل `timeout-minutes` سمت ۲۰ دقیقه‌ای خود Job، هنگام درگیری با همان Case اول TLC (`baseline` با انتظار PASS) لغو شد؛ هیچ خطای Semantic گزارش نشد. همه اجراهای اخیر Workflow M3 یا لغوشده (۳۵) یا شکست‌خورده (۵) هستند و هیچ Success ثبت نشده؛ مدل M3 هنوز در بودجه ۲۰ دقیقه‌ای Job کامل نشده است. حل این موضوع نیازمند تصمیم مالک میان افزایش بودجه Job با شواهد اندازه‌گیری State Space یا کوچک‌سازی دامنه مدل است؛ در وضعیت فعلی مخزن هیچ تغییری در مدل یا Workflow انجام نشد.
- تمرین آمادگی محلی P-10B (۲۰۲۶-۱۱-۳۰): یک نمونه PostgreSQL 19.0 جاسازی‌شده (npm `embedded-postgres` نسخه ۱۹.۰.۰-beta.20، darwin-arm64، مسیر داده در `/tmp`، پورت ۵۵۴۳۲، persistent=false) با داده‌های ترکیبی `ledger.entries`/`ledger.accounts` راه‌اندازی شد. قالب Query فقط‌متادیتای بخش ۴ داخل تراکنش `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` اجرا شد: نسخه سرور، حجم دیتابیس، کاتالوگ روابط (`pg_class` همراه تخمین حجم/مالک)، `information_schema.columns` (۹ ستون)، `pg_constraint` (۱۲ قید) و `pg_extension` همگی موفق پاسخ دادند. خروجی صراحتاً با برچسب `synthetic-local-embedded; estimates only; no business rows read` ثبت شده است. این تمرین فقط صحت سینتکس Query و حصارکشی Snapshot را نشان می‌دهد؛ اجرای Inventory واقعی P-10B محسوب نمی‌شود و همچنان نیازمند محیط منبع مشخص و مجوز فقط‌خواندنی محدود است. هیچ Endpoint واقعی تماس گرفته نشد.
- هیچ Inventory از منبع واقعی، هیچ اتصال دیتابیس بیرونی، هیچ Merge، Deploy یا دسترسی Production انجام نشده است. اجرای P-10B تا معرفی محیط منبع مشخص و مجوز فقط‌خواندنی محدود مسدود است.

## نقطه ادامه قبلی — چارچوب آمادگی عملیاتی و Verification در P-10F (۲۰۲۶-۱۱-۲۶)

- P-10F چارچوب اطمینان دوزبانه و مستقل از منبع را در شاخه spike/p10f-operational-readiness-verification و روی Head مربوط به P-10E با شناسه 33274ea5b8e48d861167d27474b074b4d206738c تعریف می‌کند. این چارچوب Evidence طراحی، پیاده‌سازی، تست خودکار، محیط، عملیات Production و ارزیابی مستقل را تفکیک می‌کند؛ وضعیت بلوغ کنترل، رکورد Evidence، نگاشت چارچوب‌ها، Gateهای انتشار G0 تا G6، پذیرش دامنه‌های پرریسک، Exception، RACI و مشاهده پس از انتشار را مشخص می‌کند.
- هیچ پیاده‌سازی، کنترل Production، Gate انتشار، ادعای Compliance یا Certification تأیید نشده است. به هیچ سیستم Production، داده مشتری/بازیکن/پرداخت، Credential، Pipeline انتشار یا Evidence عملیاتی زنده دسترسی نشده است. Test، Scan، Deploy، Migration یا عملیات Production اجرا نشده است.
- مرز شواهد P-10A تا P-10E بدون تغییر باقی است. P-10F روش Verification ادعاهای آینده را تعریف می‌کند؛ Blockerهای پیاده‌سازی قبلی را نمی‌بندد و مجوز انتشار Production نیست.

## نقطه ادامه جاری — معماری قابلیت اطمینان و بازیابی بحران P-10E (۲۰۲۶-۱۱-۲۶)

- P-10E خط مبنای طراحی دوزبانه و مستقل از منبع Reliability/Resilience/DR را در شاخه spike/p10e-reliability-dr-architecture و مستقیماً روی Head مربوط به PR شماره ۷۲ از P-10D با شناسه f183e8838474ffc53fee448044e1fc0dab48f5d6 اضافه می‌کند. سند RTO/RPO تحت مالکیت کسب‌وکار (همه مقادیر TBD)، مرجعیت/قابلیت بازیابی داده، حفاظت Backup، PITR/WAL در PostgreSQL، دوام Redis/Queue، سازگاری بین‌سیستمی، Fencing بازیابی مالی، Tenant Restore، Failover/Failback، SLI/SLO، ظرفیت، تمرین DR و شواهد پذیرش را تعریف می‌کند.
- فقط طراحی است: هیچ Backup زنده، توپولوژی Production، تنظیم Database/Redis/Queue/Object/KMS، Restore، Failover، تمرین DR یا داده Production بررسی/دسترسی نشده است. هیچ RTO/RPO تصویب نشده، Vendor/Topology انتخاب نشده و Merge، Deploy یا عملیات Production مجاز نیست.
- P-10B پروتکل Inventory منبعِ اجرا‌نشده؛ P-10C معماری مهاجرت مستقل از منبع؛ P-10D خط مبنای امنیت/حاکمیت مستقل از منبع است. P-10E بازیابی مالی یا Migration را تصویب نمی‌کند.

## نقطه ادامه جاری — معماری امنیت و حاکمیت P-10D (۲۰۲۶-۱۱-۲۶)

- معماری امنیت/حاکمیت دوزبانه و مستقل از منبع P-10D در شاخه spike/p10d-security-governance اضافه شد. این سند Zero Trust، Authorization ترکیبی و Scopeدار RBAC/ABAC/Object، جداسازی Tenant در همه Data Planeها، کنترل‌های RLS/Role/Pool، هویت انسانی و Workload، چرخه عمر Secret/Key، Audit، Privacy، Threat Model، Gateهای Verification و حاکمیت Incident را تعریف می‌کند.
- P-10B همچنان پروتکل Inventory فقط‌خواندنیِ اجرا‌نشده است؛ هیچ Endpoint یا دیتابیس منبعی بررسی نشده است. P-10C چارچوب مهاجرت مستقل از منبع باقی می‌ماند. هیچ سیستم Production، Credential یا داده شخصی بررسی نشده است.
- پیاده‌سازی Authentication/Authorization/RLS/KMS، دسترسی Production، DDL/DML، Migration، Penetration Test، بررسی حقوقی، Certification، Merge یا Deploy انجام نشده است.
- حوزه قضایی، شمول حقوقی، قرارداد Provider، Vendor مربوط به KMS، IAM/RLS مستقر، طبقه‌بندی داده و Ownerهای عملیاتی تأیید نشده‌اند؛ این موارد Blocker پیاده‌سازی‌اند و فرض محسوب نمی‌شوند.

## نقطه ادامه جاری — چارچوب معماری مهاجرت P-10C (۲۰۲۶-۱۱-۲۶)

- خط مبنای P-10A همچنان در PR شماره ۶۹ و پروتکل Inventory فقط‌خواندنی P-10B در PR شماره ۷۰ قرار دارد؛ هر دو باز، Draft و Mergeنشده‌اند. P-10B هنوز صرفاً پروتکل است: هیچ Endpoint یا دیتابیس منبعی بررسی نشده و ادعای اجرای Inventory وجود ندارد.
- P-10C در این شاخه به‌صورت چارچوب معماری دوزبانه و مستقل از منبع اضافه شده است. این سند الگوهای کاندید مهاجرت، همزیستی با Writer یکتا، Expand/Backfill/Validate/Cutover/Contract، Backfill قابل‌ادامه و Idempotent، تطبیق مالی، Fencing، Rollback وابسته به وضعیت و Forward-fix، کنترل‌های امنیتی و Gateهای تصویب مختص منبع را تعریف می‌کند.
- هیچ فناوری مبدأ/مقصد، Schema عملیاتی، RPO/RTO، حجم، هدف Downtime، Dual-write، پیاده‌سازی CDC یا سیاست حسابداری انتخاب نشده است. دسترسی Production، DDL/DML، Backfill، Replication، Merge یا Deploy انجام نشده است.
- P-10C دروازه اجرای P-10B را حذف نمی‌کند. برای اجرای Inventory همچنان محیط مشخص و مجوز صریح و محدود فقط‌خواندنی از مالک لازم است. برنامه مهاجرت مختص منبع تا زمان وجود شواهد P-10B و داوری مالک مسدود است.


## نقطه ادامه جاری — خط مبنای راستی‌آزمایی‌شده P-10A (۲۰۲۶-۱۱-۲۶)

- آخرین Commit مشاهده‌شده شاخه پیش‌فرض `main`: [94999b9](https://github.com/tecpey/lottorito-platform/commit/94999b9890581f56995c1e7050f02974522f0871). این شاخه Candidate یکپارچه‌سازی نیست.
- PR شماره ۶۷ همچنان باز، Draft و Mergeنشده است؛ شاخه Candidate آن `integration/p03d-p04-p08-candidate` روی Commit `c7f9ffa1f499fbd34d260b2aa6d3122d32e1ac7f` قرار دارد.
- PR شماره ۶۸ همچنان باز، Draft و Mergeنشده و روی PR شماره ۶۷ قرار دارد. Head دقیق فعلی آن `cd3ce2862868ac340e65562e5146449663a1fb16` است؛ GitHub وضعیت Mergeable گزارش کرد، اما هیچ مجوز Merge صادر نشده است. هر ۱۰ Workflow مرتبط روی همین Head دقیق موفق شدند: P-02، P-03C/P-03D، P-04، P-05، P-05C، P-06، P-07B، P-08، P-09 و Documentation Governance. به [ماتریس شواهد P-10A](prototypes/p10a-production-readiness-baseline.md) مراجعه شود.
- کار P-10 روی شاخه `spike/p10-production-migration-readiness` انجام می‌شود که از Head دقیق PR شماره ۶۸ ساخته شده تا Ancestry زنجیره حفظ شود. گزارش دوزبانه خط مبنای Repository در P-10A اضافه شده است؛ P-10B تا زمان تصویب صریح محیط منبع مشخص، مجوز Read-only و کنترل‌های حداقل‌سازی داده، تمرین روی داده Production نیست.
- Workstreamهای حاکمیتی موجود حفظ می‌شوند: [LOT-011 برای SRE و آمادگی عملیاتی (#14)](https://github.com/tecpey/lottorito-platform/issues/14) و [LOT-009 برای Threat Model و Data Governance (#12)](https://github.com/tecpey/lottorito-platform/issues/12). Issue تکراری ایجاد نشده است.
- P-01 همچنان Partial/Inconclusive است؛ شواهد P-02 تا P-09 ساختگی هستند. هیچ Application عملیاتی، Schema فیزیکی Production، اتصال Provider، سامانه عملیاتی Secret/Key، RPO/RTO عملیاتی یا Deployment Production راستی‌آزمایی نشده است. مالکیت تاریخی `shared` حل‌نشده است و نباید خودکار به Affiliate یا Lottery نگاشت شود.
- هیچ PRی Merge نشده، شاخه پیش‌فرض تغییر نکرده، داده Production خوانده نشده و هیچ Migration یا Deploymentی اجرا نشده است.

## توالی بعدی — P-10
۱. P-10B: پروتکل Inventory برای یک محیط منبع مشخص را تعریف و تصویب کنید؛ کار را Read-only آغاز کنید، شواهد را حداقل‌سازی کنید و ابهام Tenant/Product/Legacy را بدون کپی داده حساس Row-level به Git یا CI طبقه‌بندی کنید.
۲. P-10C: فقط پس از Inventory و داوری مالک، طرح Migration مرحله‌ای و سازگاری را طراحی کنید؛ Backfill قطعی و Idempotent، Reconciliation مالی، بودجه Lock/Replication، Cutover و راهبرد Forward-fix/Restore را پوشش دهید.
۳. P-10D: شکاف‌های Trust Boundary عملیاتی، Workload Identity، RLS/BYPASSRLS، Secret/Key، Retention و Audit را با بازبینی امنیت/حریم خصوصی/حقوقی ببندید.
۴. P-10E: پروفایل بار را تعریف و SLO/RPO/RTO را پیشنهاد کنید؛ Backup، Restore، Alert و Runbook رخداد را اعتبارسنجی کنید. اهداف عددی به تأیید مالک پاسخ‌گو و شواهد اندازه‌گیری‌شده نیاز دارند.
۵. P-10F: یک Rehearsal کنترل‌شده در محیط غیرعملیاتی انجام دهید و Risk Register و Evidence Bundle برای تصمیم Go/No-Go مالک تهیه کنید.
۶. زنجیره PRهای Stacked (شماره ۶۷ ← ۶۸ ← P-10) را بدون تغییر Base یا Merge، تا زمان راستی‌آزمایی وابستگی‌ها، بازبینی و CI روی Head دقیق، منسجم نگه دارید.





## نقطه ادامه جاری — پروتکل P-10B آماده؛ دسترسی به منبع مجاز نشده است (۲۰۲۶-۱۱-۲۶)

- خط مبنای Repository در P-10A در [PR شماره ۶۹](https://github.com/tecpey/lottorito-platform/pull/69) نگهداری می‌شود؛ باز، Draft و Mergeنشده و روی PR شماره ۶۸ قرار دارد. Documentation Governance روی Head دقیق آن در [اجرای 45868466680](https://github.com/tecpey/lottorito-platform/actions/runs/45868466680) موفق شد: ۵۹ جفت دوزبانه و ۱۴۰ لینک داخلی.
- پروتکل Inventory فقط‌خواندنی منابع و داده Legacy در P-10B در [PR شماره ۷۰](https://github.com/tecpey/lottorito-platform/pull/70) نگهداری می‌شود؛ باز، Draft و Mergeنشده و روی شاخه P-10A قرار دارد. این سند مجوز منبع، Queryهای Catalog-only در PostgreSQL، Registerهای Lineage/Ambiguity، Inventory مالی/Event و شرایط توقف را تعریف می‌کند. SQL صرفاً Template است و روی هیچ منبعی اجرا نشده است.
- Documentation Governance روی Head اولیه PR شماره ۷۰ در [اجرای 45868720755](https://github.com/tecpey/lottorito-platform/actions/runs/45868720755) موفق شد: ۶۰ جفت دوزبانه و ۱۴۲ لینک داخلی. پس از هر Commit جدید، Head زنده PR و CI دوباره دریافت شود.
- هیچ Endpoint منبع، دیتابیس Production، Partner Sandbox، Credential، داده Row-level یا Export عملیاتی بررسی نشده است. اجرای P-10B تا زمان معرفی محیط منبع توسط مالک و مجوز صریح Inventory محدود و فقط‌خواندنی، همراه با مالک/DBA پاسخ‌گو و روش نگهداری شواهد مصوب، مسدود است.
- هیچ DDL/DML، Backfill، تعمیر داده، Merge، تغییر شاخه پیش‌فرض یا Deploy انجام نشده است. هویت تاریخی `shared` و سایر موارد مبهم حل‌نشده و در قرنطینه باقی می‌مانند؛ هیچ نگاشت خودکاری مجاز نیست.

## اقدام بعدی — دروازه اجرای P-10B
یک محیط منبع مشخص و مجوز صریح مالک برای Inventory فقط‌خواندنی دریافت شود. اگر چنین مجوزی وجود ندارد، P-10B در سطح آمادگی پروتکل باقی بماند و فقط پرسش‌های طراحی مستقل از منبع ادامه یابد؛ Schema منبع حدس زده یا شواهد Inventory جعل نشود.


## اعتبارسنجی P-08 — ۲۰۲۶-۱۱-۲۵

- P-08 با PR شماره [۵۹](https://github.com/tecpey/lottorito-platform/pull/59) به‌صورت Draft روی شاخه `spike/p08-deployment-health-rollback` باز است و روی P-07C PR شماره ۵۸ قرار دارد. Base آن `7d349789ae8e57225dd67eaa8685685e71577fb8` است؛ PRهای ۵۸ و ۵۹ هنوز Merge نشده‌اند.
- Commit پیاده‌سازی و تست فعلی: `ac85d7389f5638c80d3ec4db582bb0d4d15eb0ee`. اصلاحات معماری Artifact Store در Commitهای `bb6347b1ad078283beac12d1eee28480cccb749a` و `08f9ec4f2956954302d3a46f8df118280e41ba39` بررسی شدند.
- Integration روی Commit فوق با اجرای [45603600162](https://github.com/tecpey/lottorito-platform/actions/runs/45603600162) موفق شد: Compile، Double-build قطعی با مقایسه بایت‌به‌بایت و ۴۸ از ۴۸ تست؛ صفر شکست و صفر Skip. Documentation Governance با اجرای [45603600069](https://github.com/tecpey/lottorito-platform/actions/runs/45603600069) نیز موفق شد.
- پوشش منع Production اکنون هر چهار عملیات تغییردهنده وضعیت را صریحاً می‌آزماید: Promotion، Rollback، بازنشست‌سازی Rollback Target و Schema Migration. هر چهار عملیات باید رد شوند و Release Pointerها، وضعیت Schema، فعال‌بودن Traffic/Worker و Audit بدون تغییر بمانند.
- هر دو Build مستقل SHA-256 یکسان `f02fe8ad957ab9cf6b19c64d7f57cdac66edc86744b01dd9c5c2384c3c1c076c` تولید کردند. هم‌ارزی معنایی Scope، معیارهای پذیرش از جمله P08-15 و محدودیت‌های اسناد فارسی/انگلیسی بازبینی شد.
- این نتیجه فقط پذیرش Fixture ساختگی P-08 را تأیید می‌کند. Artifact Store و Deployment State در حافظه‌اند؛ Provenance امضانشده است؛ Migration و Fingerprint مالی واقعی نیستند. هیچ فناوری Production انتخاب نشده و هیچ Merge یا Deploy انجام نشده است. PR #59 به‌دلیل وابستگی به P-07C همچنان Draft/باز باقی می‌ماند.

## اعتبارسنجی اولیه P-07C — ۲۰۲۶-۱۱-۲۵

- P-07C با PR شماره [۵۸](https://github.com/tecpey/lottorito-platform/pull/58) به‌صورت Draft باز است و روی P-07B PR شماره ۵۷ قرار دارد. Merge نشده است.
- Head دقیق اعتبارسنجی‌شده P-07C: `f488f34c69af115ca1b4ed23e799a25732ccafb7`.
- Integration مربوط به P-07C با شناسه [45571477383](https://github.com/tecpey/lottorito-platform/actions/runs/45571477383) موفق شد؛ هر ۴۱ تست، اعتبارسنجی JSON Registry و بررسی Syntax پایتون قبول شدند.
- Documentation Governance با شناسه [45571477357](https://github.com/tecpey/lottorito-platform/actions/runs/45571477357) روی همان Head PR موفق شد.
- Fixture، فعال/غیرفعال‌سازی مستقل محصول در سطح Tenant بدون تغییر وضعیت محصول خواهر یا سرویس مشترک، حفظ رکوردها و شمارنده Ledger، Namespace مستقل Configuration محصول/Tenant و الزام Secret Reference، مرز منطقی Migration متعلق به محصول، کنترل Expand/Contract نسبت به Release فعال و Rollback، سازگاری فیلدهای Provenance، Promotion با Compare-and-Swap، Rollback مستقل، محدودیت Staging و ردیابی Metadata-only برای White-label را اثبات می‌کند.
- این‌ها انتقال وضعیت ساختگی در حافظه هستند. Migration دیتابیس واقعی، Deployment، Secret Manager، بررسی امضای Provenance، Rollback Production، RLS یا Audit تغییرناپذیر اثبات نشده است.
- **اصلاح شاخه پیش‌فرض:** Commit [52c672e](https://github.com/tecpey/lottorito-platform/commit/52c672e6e4b3d6b8faae709218c5d247a935d7d8) به‌دلیل جاافتادن پارامتر شاخه مقصد، به‌اشتباه فایل Source مربوط به P-07C را روی شاخه پیش‌فرض اضافه کرد. Commit بعدی [94999b9](https://github.com/tecpey/lottorito-platform/commit/94999b9890581f56995c1e7050f02974522f0871) آن فایل را حذف کرد. Head فعلی شاخه پیش‌فرض `94999b9890581f56995c1e7050f02974522f0871` است؛ Tree مخزن بررسی شد و فایل Source مربوط به P-07C در آن وجود ندارد. هر دو Commit در تاریخچه Git باقی مانده‌اند. هیچ فایل دیگری در این اصلاح تغییر نکرد و Merge یا Deploy انجام نشد.
- هیچ معماری Production، توپولوژی فیزیکی دیتابیس یا Vendor انتشار تصویب نشده است.

## اعتبارسنجی اولیه P-07B — ۲۰۲۶-۱۱-۲۵

- P-07B با PR شماره [۵۷](https://github.com/tecpey/lottorito-platform/pull/57) به‌صورت Draft باز است و روی P-07A PR شماره ۵۶ قرار دارد. Merge نشده است.
- Head دقیق اعتبارسنجی‌شده P-07B: `42083a21b8d9df3b125dee30e141e298adb15158`.
- Integration مربوط به P-07B با شناسه [45570485750](https://github.com/tecpey/lottorito-platform/actions/runs/45570055150) روی Head دقیق PR موفق شد؛ اعتبارسنجی JSON Registry، بررسی Syntax پایتون و هر ۳۳ تست موفق بودند. اجرای Push با شناسه [45570037120](https://github.com/tecpey/lottorito-platform/actions/runs/45570037120) نیز موفق شد.
- Documentation Governance با شناسه [45570485718](https://github.com/tecpey/lottorito-platform/actions/runs/45570055148) روی همان Head PR موفق شد.
- Fixture مالکیت و مجوزهای سطح عملیات برای قابلیت‌های مشترک Identity، Tenant، Finance، Notifications و Audit را اثبات می‌کند؛ همچنین جداسازی منابع متعلق به محصول، بررسی مستقل Service-to-Tenant Scope و Product Entitlement، تصمیم‌های Deny-by-Default/Fail-Closed، تطبیق هویت Producer و Source، قرارداد صریح Consumer، بررسی پروفایل CloudEvents و dataschema، طبقه‌بندی رویداد، رد کلید/Extension حساس و حذف Credential از Audit را آزمایش می‌کند.
- رویداد بین Affiliate و Lottery صرفاً آزمایشی و ساختگی است. هیچ یکپارچگی Production تصویب نشده است. Tokenهای ثابت، Registryهای JSON، توابع محلی PDP/PEP و فهرست Audit در حافظه کنترل Production نیستند.
- هویت رمزنگاری‌شده، OAuth/OIDC، پروتکل AuthZEN، Event Broker، تضمین تحویل/Replay، دیتابیس/RLS، جداسازی واقعی Tenant، Audit تغییرناپذیر، Merge یا Deploy اثبات/انجام نشده‌اند.

## اعتبارسنجی اولیه P-07A — ۲۰۲۶-۱۱-۲۵

- P-07A با PR شماره [۵۶](https://github.com/tecpey/lottorito-platform/pull/56) به‌صورت Draft باز است و روی P-06 PR شماره ۵۵ قرار دارد. Merge نشده است. PR شماره ۵۵ و زنجیره قبلی P-04/P-05 نیز Merge نشده‌اند.
- Head دقیق اعتبارسنجی‌شده P-07A: `3932c1fa44fed1a5f48e1a10805bb7527b0c533b`.
- Integration مربوط به P-07A با شناسه [45569616972](https://github.com/tecpey/lottorito-platform/actions/runs/45569336694) روی همین Head دقیق PR موفق شد. بررسی Syntax پایتون موفق بود و هر ۱۱ تست قبول شدند.
- Documentation Governance با شناسه [45569616782](https://github.com/tecpey/lottorito-platform/actions/runs/45569336699) نیز روی همان Head PR موفق شد.
- Fixture ساختگی، Artifactهای Affiliate & Agent و Lottery را مستقل Build کرد و در فرایندهای تازه اجرا کرد. هر Artifact فقط شامل Entry Point محصول منتخب، Port ساختگی پلتفرم مشترک، Manifest و Runner بود. تست‌های منفی Import مستقیم، Package-qualified، نسبی و Dynamic محصول خواهر را رد کردند؛ Manifest وابستگی محصولی را رد کرد؛ پوشه خروجی قدیمی/غیرخالی رد شد؛ انتساب Audit ساختگی در محدوده محصول باقی ماند.
- این نتیجه فقط ترکیب، Build و Runtime در Fixture مربوط به P-07A را اثبات می‌کند. مسیرهای واقعی Referral/Commission در Affiliate، جریان‌های Ticket/Draw/Prize در Lottery، مجوزدهی قابلیت‌های مشترک، Tenant RLS، Event Contract، غیرفعال‌سازی محصول، Migration/Deployment مستقل یا آمادگی Production اثبات نشده‌اند. Portهای هویت/Tenant/Audit مشترک، Stub ساختگی هستند.
- در زمان Snapshot اولیه اعتبارسنجی P-07A، P-07B و P-07C هنوز پیاده‌سازی نشده بودند؛ بخش‌های اعتبارسنجی بعدی P-07B و P-07C در بالای این سند، آن وضعیت تاریخی را جایگزین می‌کنند.
- هیچ Merge، Deploy، داده Production، Credential واقعی یا وجه واقعی استفاده نشد. هیچ معماری Production یا توپولوژی Microservice/Database تصویب نشده است.

## به‌روزرسانی نهایی اعتبارسنجی P-06 — ۲۰۲۶-۱۱-۲۵

- P-06 PR شماره ۵۵ همچنان باز، Draft و Mergeنشده است و روی P-05C PR شماره ۵۴ قرار دارد. PRهای P-05C شماره ۵۴، P-05B شماره ۵۳، P-05A شماره ۵۲ و P-04 شماره ۵۱ نیز باز، Draft و Mergeنشده هستند.
- Integration مربوط به P-06 با شناسه [45535315659](https://github.com/tecpey/lottorito-platform/actions/runs/45535315659) و Documentation Governance با شناسه [45535315503](https://github.com/tecpey/lottorito-platform/actions/runs/45535315503) روی Head PR با شناسه 9f30a2966ce77aca8a7df6acf8e803733bd723dd موفق شدند.
- اجرا یک Journal متوازن واقعی و ساختگی P-02 ثبت و آن را از طریق نه Span از Ingress شریک تا Reconciliation متصل کرد. ۵۰۰ ارجاع یکتای Tenant ساختگی تولید شد، در حالی که فقط چهار Metric Series محدود باقی ماند.
- نبود Secret/PII Canary، فیلتر Baggage حساس، نرمال‌سازی Event Name حاوی CR/LF، RLS مربوط به Tenant، دسترسی ممیزی‌شده به Mapping Forensic، Least Privilege، Audit فقط‌افزودنی، Cardinality محدود Metric و Assertionهای Owner/Severity/Runbook مربوط به Alert همگی موفق شدند.
- یک Assertion اولیه Harness خروجی Boolean متنی PostgreSQL یعنی false را با شکل نمایشی psql یعنی f مقایسه می‌کرد؛ مقایسه اصلاح شد و Integration نهایی PR موفق شد.
- این نتیجه همچنان Fixture سیاست/Schema است، نه اتصال سرتاسری OpenTelemetry SDK/Collector به برنامه یا مجوزدهی Telemetry در Production. Retention، Encryption، Residency، Sampling، تحویل Alert، تصویب حقوقی/حریم خصوصی یا آمادگی Production اثبات نشده‌اند. Telemetry دفترکل نیست.
- هیچ Merge، Deploy، داده Production، Credential زنده یا وجه واقعی استفاده نشد.



## آخرین به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵ (P-06)

- P-06 در PR شماره ۵۵ به‌صورت Draft و روی P-05C PR شماره ۵۴ Stacked شده است. باز و Mergeنشده است. PRهای P-05C شماره ۵۴، P-05B شماره ۵۳، P-05A شماره ۵۲ و P-04 شماره ۵۱ نیز باز، Draft و Mergeنشده هستند.
- P-06 از Schema موجود دفترکل P-02 استفاده می‌کند و یک Journal ساختگی واقعی و متوازن را با Role اجرایی Tenant A ثبت می‌کند. نه Span مرتبط و سازگار با W3C Trace Context، Ingress شریک، احراز اصالت، Inbox، Attribution، کمیسیون، Outbox، Worker، Ledger و Reconciliation را به هم متصل می‌کنند.
- این آزمایش ارجاع‌های مبهم HMAC، RLS محدود به Tenant برای Span/Log، دسترسی Forensic ممیزی‌شده به Mapping خام، Privileged Audit فقط‌افزودنی، اسکن Secret/PII Canary، خنثی‌سازی Log Injection از نوع CR/LF، رد Baggage حساس، Metric محدود روی ۵۰۰ Tenant ساختگی و بررسی Owner/Severity/Runbook برای Alert را اضافه می‌کند.
- CI اولیه P-06 یک اشکال Assertion در Harness را آشکار کرد: خروجی تبدیل Boolean به Text در PostgreSQL برابر "false" است، نه شکل نمایشی psql یعنی "f". Assertion اصلاح شد. Integration و Documentation Governance روی Head نهایی مستندات باید پیش از بستن فاز موفق شوند.
- Harness، OpenTelemetry SDK/Collector را متصل نمی‌کند و Retention، Encryption، Residency، Sampling، تحویل Alert، انطباق حقوقی/حریم خصوصی یا مجوزدهی Production را اثبات نمی‌کند. Telemetry دفترکل نیست.
- هیچ داده Production، Credential واقعی، وجه واقعی، Merge یا Deploy استفاده نمی‌شود. هیچ Instrumentation یا فروشنده Production تصویب نشده است.



## به‌روزرسانی نهایی اعتبارسنجی P-05C — ۲۰۲۶-۱۱-۲۵

- P-05C PR شماره ۵۴ همچنان باز، Draft و Mergeنشده است و روی P-05B PR شماره ۵۳ قرار دارد. PRهای P-05B شماره ۵۳، P-05A شماره ۵۲ و P-04 شماره ۵۱ نیز باز، Draft و Mergeنشده هستند.
- Integration مربوط به P-05C با شناسه [45533992674](https://github.com/tecpey/lottorito-platform/actions/runs/45533992674)، Integration بازگشتی P-05B با شناسه [45533992779](https://github.com/tecpey/lottorito-platform/actions/runs/45533992779) و Documentation Governance با شناسه [45533992863](https://github.com/tecpey/lottorito-platform/actions/runs/45533992863) روی Head PR با شناسه 194c565c1471474a1d908efb3dfda89035d9d4cc موفق شدند.
- P-05C دو Timeline واقعاً واگرا را اثبات کرد. pg_rewind در Rejoin پس از Failover، ۳۵ مگابایت و در Failback کنترل‌شده، ۶۷ مگابایت کپی کرد. هر دو Tail ساختگیِ عمداً Replicateنشده پس از Promotion گره دریافت‌کننده غایب بودند؛ Epoch نهایی شماره ۴ و Active Writer برابر Node A روی هر دو گره تأیید شد.
- P-05C همچنان Fencing در Production، رفتار Quorum، ایمنی در Network Partition، Watchdog، Failover منطقه‌ای یا RPO/RTO را اثبات نمی‌کند. توقف فرایند، شبیه‌سازی Local CI و مرجع Epoch/Lease یک ردیف دیتابیس Replicateشده است، نه DCS مستقل مبتنی بر Consensus. RPO/RTO همچنان TBD هستند.
- هیچ Merge، Deploy، داده Production، Credential زنده یا وجه واقعی استفاده نشد. PRها تا تأیید صریح مالک برای اقدام بعدی Draft باقی می‌مانند.



## آخرین به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵ (اجرای P-05C)

- P-05C همچنان PR شماره ۵۴، باز و Draft است و روی P-05B PR شماره ۵۳ قرار دارد؛ Merge نشده است. PR شماره ۵۳ روی شماره ۵۲ و PR شماره ۵۲ روی شماره ۵۱ Stacked شده‌اند. هیچ‌یک از PRهای این زنجیره بازیابی Merge نشده‌اند.
- Integration اجرایی P-05C در اجرای شاخه با شناسه [45533778752](https://github.com/tecpey/lottorito-platform/actions/runs/45533778752) روی Head کد اجرایی 4884a3c38d2da8ea9ab9961dc095eb0ddd469f4d موفق شد.
- آزمایش دو Cluster PostgreSQL 18.7، Physical Streaming Replication، رد Promotion در زمان فعال بودن Primary قدیمی، Process Fencing محلی، Epoch از ۱ به ۲، رد Writer قدیمی، رد Lease منقضی و Compare-and-Swap هم‌زمان Epoch شماره ۳ با دقیقاً یک برنده را اجرا کرد.
- pg_rewind واقعی اول ۳۵ مگابایت کپی کرد و Primary قبلی را به‌عنوان Standby فقط‌خواندنی برگرداند؛ Tail اول که عمداً Replicate نشده بود غایب بود.
- Failback کنترل‌شده یک Tail ساختگی دوم و Replicateنشده ایجاد کرد، گره بازگشته را Promote کرد و pg_rewind واقعی دوم با کپی ۶۷ مگابایت انجام شد. Tail دوم غایب، Marker مربوط به Failback حاضر و Epoch شماره ۴/Active Writer برابر Node A روی هر دو گره تأیید شد.
- Integration روی Head نهایی PR و Documentation Governance برای Commit نهایی مستندات هنوز باید بررسی شوند تا P-05C بسته اعلام شود. این آزمایش اثبات Fencing در Production نیست: توقف فرایند فقط شبیه‌سازی Local CI است و ردیف Epoch، DCS مستقل با Quorum نیست. هر دو Tail عمداً Replicateنشده، ریسک فقدان داده در Replication غیرهم‌زمان را نشان می‌دهند؛ RPO/RTO همچنان TBD هستند.
- هیچ داده Production، Credential واقعی، وجه واقعی، منبع Cloud، Merge یا Deploy استفاده نشد. هیچ فروشنده HA، توپولوژی یا آمادگی Production تصویب نشده است.



## آخرین به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵ (P-05C)

- P-05C با PR شماره ۵۴ به‌صورت Draft باز شده و روی P-05B PR شماره ۵۳ Stacked است. هنوز Merge نشده است. PRهای P-05B شماره ۵۳، P-05A شماره ۵۲ و P-04 شماره ۵۱ نیز باز، Draft و Mergeنشده هستند.
- آزمایش ساختگی جدید دو Cluster PostgreSQL 18.7 ایجاد می‌کند و Physical Streaming Replication، رد Promotion در زمان فعال بودن Primary قدیمی، Process Fencing محلی، رد نوشتن با Epoch/Lease نامعتبر، رقابت Compare-and-Swap برای Promotion، pg_rewind و Switchover کنترل‌شده به گره اولیه را می‌آزماید.
- Fixture عمداً یک Event ساختگی را هنگامی که Standby قطع است روی Primary قدیمی Commit می‌کند و سپس بدون آن Event Failover می‌کند. نبود آن Event مورد انتظار است و پنجره فقدان داده در Replication غیرهم‌زمان را نشان می‌دهد؛ این Assertion به معنی RPO صفر نیست.
- P-05C صریحاً اثبات Fencing در Production نیست: توقف فرایند فقط شبیه‌سازی Local CI است و وضعیت Epoch/Lease داده برنامه‌ای Replicateشده PostgreSQL است، نه DCS مستقل با Quorum. Primary قدیمیِ جداافتاده از شبکه، بدون Fencing خارجی همچنان ممکن است نوشتن محلی بپذیرد.
- اعتبارسنجی CI روی Head فعلی P-05C در انتظار است. هیچ داده Production، Credential زنده، وجه، منبع Cloud، Merge یا Deploy استفاده نمی‌شود. RPO/RTO همچنان TBD است.
- معیارهای Pass در P-05C شامل یک گره Writable، رد Writer قدیمی و Lease منقضی، دقیقاً یک Claimant برنده Epoch، Rewind/Join گره Primary قبلی، Failback کنترل‌شده و توپولوژی نهایی تک-Writer است. هر شکست پیش از اعلام تکمیل فاز، بررسی ریشه‌ای و اصلاح خواهد شد.



## آخرین به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵ (آزمون‌های منفی P-05A و P-05B)
- مسیر مثبت PITR اکنون پیش از Assertionهای مالی/RLS نوشتنی، تا بازگشت `pg_is_in_recovery()` به مقدار `false` صبر می‌کند. این اصلاح Race در CI را برطرف کرد: `pg_ctl` زمانی Ready شده بود که PostgreSQL هنوز فقط اتصال Read-only در حالت Recovery می‌پذیرفت؛ آن اجرای قبلی به‌عنوان موفقیت RLS شمرده نشد. آزمون WAL مفقود نیز هر راه‌اندازی Writable پیش از Target درخواستی را رد می‌کند.

- P-05B همچنان PR شماره ۵۳، باز، Draft و Mergeنشده است و روی PR شماره ۵۲ مربوط به P-05A قرار دارد؛ P-05A نیز روی PR شماره ۵۱ مربوط به P-04، باز، Draft و Mergeنشده است. Head اعتبارسنجی‌شده کد اجرایی آزمون‌های بازیابی ترکیبی 146a9bc635e3b03db568c423fb0958b62bc31c7b است. پیش از اتکا به Head فعلی مستندات، Metadata زنده PR را دوباره دریافت کن.
- Integration نهایی ترکیبی P-05A/P-05B با شناسه [45532825694](https://github.com/tecpey/lottorito-platform/actions/runs/45532825694) و Documentation Governance با شناسه [45532825916](https://github.com/tecpey/lottorito-platform/actions/runs/45532825916) روی Head کد اجرایی 146a9bc635e3b03db568c423fb0958b62bc31c7b موفق شدند.
- مسیر مثبت P-05A شامل Backup فیزیکی PostgreSQL 18.7، Verification و رد Manifest دست‌کاری‌شده، Restore Point نام‌گذاری‌شده، Assertionهای قبل/بعد Target، RLS مربوط به Tenant و تطبیق مالی Source/Ledger موفق شد.
- آزمون‌های منفی P-05A موفق شدند: Staging ناقص Restore توسط pg_verifybackup و راه‌اندازی PostgreSQL رد شد؛ Segment دقیق WAL هدف از کپی‌های ایزوله Archive و Base Backup حذف شد و سرور بازیابی در Target درخواستی Ready نشد. Segment مفقود در Recovery Log پیدا شد. این فقط آزمایش ساختگی Staging ناقص/WAL مفقود است، نه قطع فرایند Restore زنده Production.
- P-05B یک Object ساختگی ۴٬۴۰۹ بایتی را بازیابی کرد و SHA-256 برابر 2db4a9b021abba0ce01480ceda665284f023310ce909c0b0b9bcb084f771eaca را با مرجع PostgreSQL بازیابی‌شده تطبیق داد. نبود کلید، Ciphertext خراب و DEK بسته‌بندی‌شده خراب Fail-closed شدند. Replay مرتب، ادغام Duplicate، توقف در شکاف Sequence، Rollback/Retry اتمیک، دقیقاً دو اثر متوازن، No-op بودن Replay، تطبیق Source-to-Ledger و جداسازی Tenant موفق شدند.
- موارد اثبات‌نشده: KMS/HSM و Custody/Rotation کلید Production، بازیابی Object Store/Broker/Provider خارجی، نگهداری Immutable/Off-site، بازیابی منطقه‌ای، رفتار هم‌زمانی بالا، RPO/RTO و Failover/Writer Fencing/Failback در P-05C. RPO/RTO همچنان TBD است؛ هیچ داده Production، Secret زنده، وجه واقعی، Merge یا Deploy استفاده نشد.
- آزمایش پیشنهادی بعدی P-05C است: Writer Epoch Fencing صریح، انقضای Lease، رد Writer قدیمی، Fault Injection برای Split-brain، Promotion کنترل‌شده و Failback. این کار باید ساختگی بماند و بدون تأیید مالک/متخصص دامنه، RPO/RTO یا انتخاب فروشنده Production را تعریف نکند.
- این به‌روزرسانی در صورت تعارض، اظهارات قدیمی‌تر P-04/P-05 در ادامه را جایگزین می‌کند؛ موارد قدیمی‌تر Snapshot تاریخی باقی می‌مانند. بدون تأیید صریح مالک Merge یا Deploy انجام نشود.



## به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵

- PR شماره ۵۱ مربوط به P-04 همچنان باز، Draft و Mergeنشده است؛ Head آن d143c213a4c3cedcf64fcbe2edb17f21ad2b3a85 است. اجرای Integration با شناسه [45523886859](https://github.com/tecpey/lottorito-platform/actions/runs/45523886859) و Documentation Governance با شناسه [45523886920](https://github.com/tecpey/lottorito-platform/actions/runs/45523886920) موفق شدند.
- PR شماره ۵۲ مربوط به P-05A باز، Draft و Mergeنشده و روی P-04 قرار دارد؛ Head آن f2303a647aefd5bd8d48ba9d2e1830c881f60041 است. اجرای Integration با شناسه [45524388676](https://github.com/tecpey/lottorito-platform/actions/runs/45524388676) و Documentation Governance با شناسه [45524388734](https://github.com/tecpey/lottorito-platform/actions/runs/45524388734) موفق شدند.
- P-05A از Container دورریختنی PostgreSQL 18.7 استفاده کرد. تست Physical Base Backup، pg_verifybackup، رد Manifest دست‌کاری‌شده، WAL آرشیوشده، PITR نام‌گذاری‌شده با Assertion قبل/بعد از Target، جداسازی خواندن/نوشتن Tenant با RLS و تطبیق ساختگی Journal/Source را بررسی کرد. زمان مشاهده‌شده Backup به‌همراه Verification در CI برابر ۱۲ تا ۱۳ ثانیه (اجرای نهایی روی Head فعلی: ۱۳ ثانیه) و راه‌اندازی Restore برابر ۱ ثانیه بود؛ این‌ها هدف عملیاتی RPO/RTO نیستند.
- P-05A هنوز آزمون منفی WAL مفقود/Restore قطع‌شده، بازیابی بایت Object/کلید، Replay رویداد، بازیابی منطقه‌ای، Failover، Split-brain Fencing یا Failback را پوشش نمی‌دهد. P-05B/P-05C اجرا نشده‌اند. RPO/RTO همچنان TBD است؛ هیچ داده، Credential یا وجه Production استفاده و هیچ Deploy یا Merge انجام نشده است.
- موارد قدیمی‌تر وضعیت پروژه در ادامه، Snapshotهای تاریخی هستند؛ این به‌روزرسانی در صورت تعارض، وضعیت P-04/P-05 را جایگزین می‌کند. پیش از هر تصمیم Merge، Metadata زنده PR و Runها دوباره دریافت شود.

## به‌روزرسانی نقطه ادامه — ۲۰۲۶-۱۱-۲۵ (P-05B)

- PR شماره ۵۳ مربوط به P-05B باز، Draft و Mergeنشده است و به‌صورت Stacked روی PR شماره ۵۲ مربوط به P-05A قرار دارد. شاخه پس از Head آزموده‌شده کد اجرایی، Commitهای دوزبانه صرفاً مستنداتی و شواهدی بیشتری دارد؛ برای SHA فعلی، Metadata زنده PR/شاخه دریافت شود. Head اعتبارسنجی‌شده فعلی شاخه `e4820884194ecf1ab3acd539d77145904f14ab73` است؛ اجرای Integration ترکیبی P-05A و P-05B با شناسه [45526975173](https://github.com/tecpey/lottorito-platform/actions/runs/45526975173) و Documentation Governance با شناسه [45526975222](https://github.com/tecpey/lottorito-platform/actions/runs/45526975222) روی همان Head موفق شدند.
- آخرین اجرای موفق Integration ترکیبی P-05A/P-05B در Pull Request با شناسه [45526975173](https://github.com/tecpey/lottorito-platform/actions/runs/45526975173) و Documentation Governance با شناسه [45526975222](https://github.com/tecpey/lottorito-platform/actions/runs/45526975222) روی Head اعتبارسنجی‌شده شاخه ثبت شده است.
- Job یکپارچه CI دورریختنی ابتدا Base Backup، بررسی Manifest، PITR نام‌گذاری‌شده، RLS و Assertionهای مالی PostgreSQL 18.7 در P-05A را دوباره اجرا کرد و سپس P-05B را روی دیتابیس بازیابی‌شده اجرا کرد. بازیابی Object، ۴٬۴۰۹ بایت را برگرداند و SHA-256 برابر `2db4a9b021abba0ce01480ceda665284f023310ce909c0b0b9bcb084f771eaca` را با مرجع دیتابیس تطبیق داد. نبود کلید، Ciphertext خراب و DEK بسته‌بندی‌شده خراب رد شدند؛ جداسازی Object بین Tenantها موفق بود.
- Replay رویداد، Sequence شماره ۲ را پیش از ۱ تحویل داد، شکاف Sequence، تحویل تکراری Source Event و Economic Effect ID تکراری را آزمود، پیش از Commit خطای تراکنش تزریق کرد، Rollback کامل Journal/Inbox/Cursor را بررسی کرد، دو اثر متوازن را Retry و مجموع Source را با Cash در Ledger تطبیق داد، No-op بودن Replay بعدی را اثبات و خواندن/نوشتن Inbox بین Tenantها را رد کرد.
- آزمون‌های منفی WAL مفقود/Restore قطع‌شده در P-05A همچنان باز هستند. KMS/HSM زنده، Custody/Rotation کلید Production، بازیابی Object Store/Broker/Provider خارجی، بازیابی منطقه‌ای و Failover/Fencing/Failback در P-05C هنوز آزموده نشده‌اند. RPO/RTO همچنان TBD است. هیچ داده Production، Credential زنده، Provider، وجه واقعی، Merge یا Deploy استفاده نشد.
- این به‌روزرسانی در صورت تعارض، اظهارات قدیمی‌تر وضعیت P-05 در ادامه را جایگزین می‌کند؛ موارد قدیمی‌تر Snapshotهای تاریخی باقی می‌مانند. پیش از هر تصمیم Merge، Metadata زنده PR و Runها دوباره دریافت شود.

- مخزن tecpey/lottorito-platform؛ شاخه پیش‌فرض main؛ سطح دسترسی Public طبق تصمیم مالک.
- در تاریخ ۲۰۲۶-۱۱-۲۴، PRهای ۱۹ تا ۲۵، ۲۷ تا ۳۶، ۳۹، ۴۲، ۴۵ و ۴۶ به‌صورت تغییرات Open/Draft هستند. PR شماره ۴۵ نسخه بازسازی‌شده آزمایش Credential/Pool هر Tenant بر مبنای آخرین Head مربوط به PR شماره ۴۲ است؛ PR شماره ۴۳ بدون Merge بسته شده است. PR شماره ۴۲ برای جداسازی Data Planeهای ثانویه روی PR شماره ۳۹ قرار دارد؛ PR شماره ۳۹ برای Support روی PR شماره ۳۶ قرار دارد. PR شماره ۳۷ پس از انشعاب تاریخچه شاخه Support به‌عنوان مورد جایگزین‌شده بسته شد؛ PR شماره ۳۹ از آخرین Head مربوط به PR شماره ۳۶ دوباره ساخته شده و آزمایش فعال Support است. زنجیره مستندات/محصول موردنظر چنین است: ۱۹ ← ۲۰ ← ۲۱ ← ۲۲ ← ۲۳ ← ۲۴ ← ۲۵ ← ۲۷ ← ۲۸ ← ۲۹ ← ۳۰ ← ۳۱ ← ۳۲ ← ۳۳ ← ۳۴ ← ۳۵ ← ۳۶ ← ۳۹ ← ۴۲ ← ۴۵ ← ۴۶. PR شماره ۲۶ یک شاخه مستقل Open/Draft بر مبنای main است و با فایل‌های حاکمیتی مشترک هم‌پوشانی دارد؛ پیش از ادغام باید با زنجیره اصلی تطبیق داده شود. هیچ‌یک از PRهای این زنجیره Merge نشده‌اند.
- PR شماره ۲۵ شش Commit از آخرین Head مربوط به PR شماره ۲۴ عقب است؛ PRهای ۲۷ تا ۳۵ این ancestry قدیمی را به ارث می‌برند. PR شماره ۲۸ پیشنهادهای B2B2C، IAM و داشبورد، PR شماره ۲۹ LOT-WALLET-001، PR شماره ۳۰ LOT-PAYMENT-001، PR شماره ۳۱ LOT-PAYOUT-001، PR شماره ۳۲ LOT-B2C-PRD-001 و PR شماره ۳۳ LOT-API-PLATFORM-001 را بر مبنای زنجیره قبلی اضافه می‌کنند؛ PR شماره ۳۴ LOT-AFFILIATE-API-001 را بر مبنای #۳۳ و PR شماره ۳۵ LOT-CUSTOMER-PILOT-001 را بر مبنای #۳۴ اضافه می‌کند؛ PR شماره ۳۵ محدوده مشتری RaidenBet را به دو ماژول Advanced Affiliate & Agent و Live Chat Widget محدود می‌کند. پیش از بررسی Merge، زنجیره بالادستی باید همگام و CI دوباره اجرا شود. این Snapshot تاریخ‌دار است؛ Metadata زنده PR مرجع نهایی است.
- هیچ برنامه Runtime عملیاتی، Schema/Migration فیزیکی Production، اتصال Provider، Certification سندباکس، محاسبه کمیسیون، ثبت مالی/پرداخت با پول واقعی، تست نفوذ یا Deploy Production تأیید نشده است. P-01/P-02/P-03 آزمایش‌های ساختگی‌اند و فقط شواهد CI مشخص‌شده در ادامه را دارند؛ این‌ها قابلیت Production نیستند. P-04 تا زمان CI تأییدنشده باقی می‌ماند.
- فایل scripts/check_docs.py و Workflow با مسیر .github/workflows/docs-governance.yml برای کنترل ساختاری جفت فایل‌های دوزبانه/شناسه‌ها، عنوان سطح اول، Metadata نسخه/وضعیت و لینک‌های محلی اضافه شده‌اند. اجرای اول تفاوت معتبر پسوند EN/FA در شناسه دو فهرست را آشکار کرد؛ نرمال‌سازی اضافه شد و Workflow حاکمیت مستندات روی Head شماره 78e47168e67b14ccc2be9df7ceae79fbf56eb59e با موفقیت گذشت (Run شماره 45345429559). این نتیجه فقط ساختار و لینک‌های محلی را اعتبارسنجی می‌کند، نه هم‌ارزی معنایی ترجمه.
- Workflow حاکمیت مستندات روی Head شماره 71b527be77f8df03cb179c378a020c58716c4e7c موفق شده است (Run شماره 45347911477): تعداد ۲۱ جفت Markdown و ۴۷ لینک محلی، همراه با کنترل عنوان و Metadata نسخه/وضعیت، بررسی شدند. این اعتبارسنجی ساختاری است؛ هم‌ارزی معنایی فارسی و انگلیسی همچنان به بازبینی انسانی نیاز دارد.

## خط مبنای مستندات
شاخه docs/agent-ready-foundation-v1 مراجع دوزبانه پیشنهادی زیر را دارد:
- LOT-AGENT-001: راهنمای عملیاتی کم‌Context برای ایجنت‌ها.
- LOT-ADR-REG-001: دفتر مرجع اختیار تصمیم و تصمیم‌های حل‌نشده.
- LOT-LOTTERY-001 و LOT-LOTINT-001: PRD کشف Lottery و قرارداد چرخه عمر مستقل از Provider.
- LOT-DOM-001، LOT-TEN-001 و LOT-EVENT-001: مدل دامنه، جداسازی Tenant و قرارداد رویداد canonical.
- LOT-FIN-POST-001: ثبت مالی، مالکیت حساب، معنای وضعیت‌های موجودی و تطبیق پیشنهادی.
- LOT-SEC-TM-001: مدل تهدید سامانه و ماتریس حداقل راستی‌آزمایی امنیت.
- LOT-API-001: قرارداد پیشنهادی Resource، مجوزدهی، خطا، Pagination، Idempotency و Webhook.
- LOT-TECH-ADR-001: چارچوب پیشنهادی تصمیم فناوری، استقرار، قابلیت اطمینان، Observability و چرخه داده؛ بدون تصویب Stack/Provider.
- LOT-QA-001: سناریوهای کیفی قابل‌اندازه‌گیری، ناورداهای سراسری، راهبرد شواهد و دروازه انتشار پیشنهادی؛ آستانه‌های عددی تعیین‌نشده‌اند.
- LOT-PROT-001: برنامه پیشنهادی هشت Prototype همراه معیار Pass/Fail و قالب شواهد؛ اجرای هیچ Prototype تأیید نشده است.
- LOT-I18N-001: هدف عرضه ۱۲زبانه به دستور مالک (فهرست ده‌زبانه پیشنهادی) با دروازه کیفیت برابر محصول/محتوا/پشتیبانی؛ پیاده‌سازی Locale تأیید نشده است.
- LOT-COMMS-001: معماری پیشنهادی Live Chat و ارتباط چندزبانه با مشتری؛ Provider/Runtime تأیید نشده است.
- LOT-GROWTH-001: گردش پیشنهادی محتوای چندزبانه، SEO/GEO/AEO و اتوماسیون کانال؛ اتصال انتشار تأیید نشده است.
- LOT-NOTIF-001: معماری پیشنهادی اعلان هوشمند تحت Policy؛ Runtime/Provider اعلان تأیید نشده است. Source اعلان TecPey به‌عنوان مرجع بررسی شد: ایجاد تحت Policy، Outbox تراکنشی، محافظت Replay و ایمنی متن Runtime الگوهای مفیدی‌اند؛ Pilot آن با محدودیت in-app، فقط fa/en، تک‌مستاجری و شمارش صرفاً تحویل‌شده برای Lottorito آماده نیست.
- LOT-PROVIDER-EVAL-001: استاندارد پیشنهادی بین‌محصولی برای ارزیابی Provider، شواهد، RFI، دروازه‌های سخت، تست کنترل‌شده و ثبت تأیید؛ هیچ Providerی با آن انتخاب یا تأیید نشده است.

اسناد مالی، امنیت، API و فناوری/استقرار پیشنهادند؛ سیاست مصوب یا کنترل پیاده‌سازی‌شده نیستند. LOT-TECH-ADR-001 معماری، دیتابیس، صف/Workflow، میزبانی، Observability، بازیابی، امنیت و معیارهای Residency را مقایسه می‌کند. این سند هیچ Stack یا Vendor را تصویب نمی‌کند.

- **LOT-PLATFORM-001:** معماری پیشنهادی یکپارچه B2B2C شامل Tenant اختصاصی B2C، Operator، White-Label، Affiliate/Agent، داشبوردهای نقش‌محور، Wallet/Ledger، واریز/برداشت، Adapter پرداخت، Chat/Widget، امنیت و بسته‌های کاری؛ هیچ‌کدام به‌عنوان Runtime پیاده‌سازی‌شده تأیید نشده‌اند.

- **LOT-IAM-TENANT-001:** قرارداد پیشنهادی Tenant/هویت/Membership/مجوزدهی با ۱۷ بخش، ماتریس دسترسی نقش/Workspace، چرخه عمر، اصول جداسازی و ۱۲ سناریوی تهدید/تست؛ نه سرویس IAM یا جداسازی Tenant پیاده‌سازی‌شده.

- **LOT-DASH-001:** طرح پیشنهادی Workspaceهای نقش‌محور با ۱۲ بخش، تجربه‌های تفصیلی Platform/Tenant/White-Label/Affiliate/پشتیبانی/مالی/انطباق/B2C، حاکمیت KPI و ۱۲ تست پذیرش؛ هیچ پیاده‌سازی داشبوردی ادعا نمی‌شود.
- **LOT-WALLET-001:** قرارداد پیشنهادی دامنه Wallet شامل مالکیت/کلاس‌ها، واحدهای نوع‌دار، Projection موجودی، Hold، انتقال، مرز دفترکل، مجوزدهی و ۱۵ سناریوی تست خصمانه؛ Custody، Stored Value، پرداخت، انتقال، برداشت یا Runtime کیف پول را تصویب نمی‌کند.
- **LOT-PAYMENT-001:** قرارداد پیشنهادی ارکستراسیون پرداخت مستقل از Provider شامل Intent/Attempt، جداسازی Merchant و Tenant، Adapter، اعتماد Webhook، Idempotency، Routing، Refund، Settlement و Reconciliation؛ هیچ Provider، حساب Merchant، مجوز، Runtime پرداخت یا جریان پول واقعی تصویب نشده است.
- **LOT-PAYOUT-001:** قرارداد پیشنهادی پرداخت خروجی که برداشت مشتری، پرداخت کمیسیون Affiliate/Agent، پرداخت جایزه Lottery و حرکت خزانه را جدا می‌کند؛ Verification ذی‌نفع، Reservation، Maker-checker، اجرای Provider، نتیجه مبهم، Return و Reconciliation را پوشش می‌دهد؛ Custody، بانکداری، Runtime پرداخت خروجی یا پرداخت پول واقعی تصویب نشده است.
- **LOT-B2C-PRD-001:** نیازمندی‌های محصول پیشنهادی برای Tenant اختصاصی First-Party B2C با مصرف ماژول‌های مشترک تأییدشده از طریق قراردادهای یکسان؛ شامل گردش مشتری، Gateهای Entitlement/حوزه قضایی، Wallet، Payment، Payout، Chat، پشتیبانی، اعلان، بومی‌سازی، حریم خصوصی، دسترس‌پذیری و ۲۰ سناریوی پذیرش. هیچ Launch یا Runtime اپ B2C ادعا نمی‌شود.
- **LOT-API-PLATFORM-001:** قرارداد پیشنهادی API Platform و تجربه توسعه‌دهنده که LOT-API-001/LOT-EVENT-001 را با Control/Data Plane، ثبت App/Client، کاتالوگ Entitlement، چرخه Credential، Webhook Subscription، تولید SDK، Developer Portal، Sandbox ایزوله، Metering/Quota و حاکمیت چرخه عمر گسترش می‌دهد. هیچ Gateway، Portal، SDK، Sandbox یا دسترسی API Production ادعا نمی‌شود.
- **LOT-CUSTOMER-PILOT-001:** محدوده مشتری اولیه RaidenBet به دستور مالک و برنامه پیشنهادی تحویل/پذیرش Advanced Affiliate & Agent به‌همراه Live Chat Widget؛ بازبینی مشتری پیش از اتصال کنترل‌شده API را تعریف می‌کند و قرارداد، API مشتری، Sandbox، پیاده‌سازی یا تأیید Production را اثبات نمی‌کند.
- **LOT-AFFILIATE-API-001:** فهرست قابلیت API پیشنهادی و مستقل از Provider برای Program، Membership، سلسله‌مراتب، Campaign، Referral Link، Attribution، دریافت Event شریک، Statement کمیسیون و گزارش Affiliate/Agent. تغییرات مالی در دامنه Wallet/Ledger/Payment/Payout باقی می‌مانند؛ هیچ شریک، فرمول تجاری، Endpoint یا اتصالی تصویب نشده است.

## محدوده مشتری اولیه به دستور مالک

- **RaidenBet مشتری اولیه** دقیقاً برای دو ماژول Advanced Affiliate & Agent و Live Chat Widget است. این توضیح مالک، عبارت تاریخی LDR-014 را که RaidenBet را صرفاً شریک احتمالی Affiliate می‌دانست، جایگزین می‌کند؛ مرجع فعلی LDR-045 است.
- مشتری فقط دو ماژول تأییدشده را دریافت می‌کند، نه کل پلتفرم Lottorito یا Lottery/Casino/Sportsbook/E-Gaming. اسکریپت موجود مشتری تحت کنترل خود او باقی می‌ماند و قرار است پس از بازبینی و تأیید صریح قرارداد تحویل توسط تیم فنی/پشتیبانی، از طریق API نسخه‌بندی‌شده و کنترل‌شده متصل شود.
- LOT-CUSTOMER-PILOT-001 محدوده مشتری و برنامه پیشنهادی بازبینی، بسته تحویل API/Widget، Sandbox، پذیرش و دروازه Production را ثبت می‌کند. API مشتری، شخصیت حقوقی، حوزه قضایی، Sandbox، Credential، قرارداد تجاری و سازگاری فنی هنوز راستی‌آزمایی نشده‌اند. دسترسی به دیتابیس/کد منبع فرض نشده است.
- این مورد دستور مالک و خط مبنای برنامه‌ریزی است؛ نه مدرک شرایط تجاری امضاشده، پیاده‌سازی، پذیرش مشتری یا مجوز Production.

## آزمایش اجرایی جاری
- PR شماره ۳۶، [آزمایش جداسازی Tenant در P-01](https://github.com/tecpey/lottorito-platform/pull/36)، یک Draft باز است که مستقیماً روی PR شماره ۳۵ قرار گرفته است. شاخه: spike/p01-tenant-isolation. برای SHA معتبر، Metadata زنده PR را دوباره بخوانید.
- یک برش آزمایشی و دورریختنی با HTTP در Node.js و PostgreSQL RLS وجود دارد که شامل Tenantهای ساختگی، Principal آزمایشی با Context سمت سرور، Context تراکنش‌محور، Role اجرایی با حداقل مجوز و تست‌های یکپارچه‌سازی برای جعل Tenant، دسترسی بین Tenantها و استفاده مجدد از Connection Pool است.
- نسخه‌های کاندید آزمایش Node.js 26.13.0، PostgreSQL 18.7 و node-postgres 8.23.1 هستند؛ این نسخه‌ها ورودی آزمایش‌اند و تصمیم فناوری پذیرفته‌شده نیستند.
- اجرای GitHub Actions با شناسه [45412556456](https://github.com/tecpey/lottorito-platform/actions/runs/45412556456) روی Node.js 26.13.0 و PostgreSQL 18.7، با Lockfile ثبت‌شده و Actionهای Pin‌شده با SHA، موفق شد: ۲۰ تست موفق، صفر شکست و صفر تست Skip‌شده روی Head کد `f53caa4e801c9eeed94dfe706e03c6dfcf02a660`. علاوه بر تست‌های HTTP/RLS و Async Outbox/Dispatcher/Envelope امضاشده Ed25519، این برش Roleهای LOGIN مستقل Tenant متصل به `session_user` دیتابیس را برای Records، Membership و Jobs مقایسه می‌کند؛ جعل GUC، SET ROLE/SET SESSION AUTHORIZATION بین Tenantها، خواندن Identity Map و Write بین Tenantها در این مدل رد می‌شود. مالک NOLOGIN/غیر BYPASSRLS تابع SECURITY DEFINER و search_path ثابت نیز با تلاش Shadow کردن Temporary Schema بررسی شده‌اند؛ یک تست دو اتصالی Deterministic نیز اثبات می‌کند لغو Membership پشت قفل `FOR SHARE` درخواست در حال اجرا منتظر می‌ماند. اجرای محلی در این محیط انجام نشده است. تست Red-Team محدودیت اعتماد GUC در Role مشترک را صریحاً تأیید می‌کند؛ Credential Broker و مقیاس‌پذیری Poolهای مستقل هنوز آزمایش نشده‌اند.
- وضعیت کلی P-01 همچنان جزئی/نامعین است: PR شماره ۳۹ یک برش ساختگی برای Grant پشتیبانی فقط‌خواندنی و Audit فقط‌افزودنی اضافه می‌کند. آخرین اجرای CI با شناسه [45418177150](https://github.com/tecpey/lottorito-platform/actions/runs/45418177150) روی Head با شناسه `d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb`، ۲۶ تست موفق داشته و Subject/Tenant/Scope/Expiry/Revocation، ثبت Audit رد، مجوزهای Role، منع دسترسی به Payload و Serialization قفل ردیف Grant را بررسی می‌کند. Credential Broker امن و مقیاس Poolهای مستقل، آزمون Race در سطح Endpoint و تزریق خطا، حداقل‌سازی Metadata پشتیبانی، رفتار Provider واقعی برای Cache/Object/Search/Warehouse، Cache Invalidation/TTL، CDN/Signed URL، تحویل Export، Credential Broker عملیاتی و مقیاس Pool در سطح Fleet، Race/Failure Injection در سطح Endpoint، حداقل‌سازی Metadata پشتیبانی، رفتار Provider واقعی Cache/Object/Search/Warehouse، Cache Invalidation/TTL، CDN/Signed URL، تحویل Export، Credential Rotation، PgBouncer، سیاست TLS، بار، Failover و Recovery هنوز آزمایش نشده‌اند.

## موارد تأییدنشده
هیچ برنامه Production، Schema/Migration فیزیکی Production، اتصال API Provider، Certification سندباکس، Ledger عملیاتی، محاسبه کمیسیون، پرداخت، تست نفوذ یا Deploy عملیاتی تأیید نشده است. برش اجرایی موقت P-01 در PR شماره ۳۶، ۲۰ تست CI موفق داشته است. PR تکمیلی Support شماره ۳۹ در اجرای [45418177150](https://github.com/tecpey/lottorito-platform/actions/runs/45418177150) روی Head کد `d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb` تعداد ۲۶ تست موفق داشته است. PR شماره ۴۲ برای Data Planeهای ثانویه در اجرای [45422429667](https://github.com/tecpey/lottorito-platform/actions/runs/45422429667) روی Head با شناسه `82fda92768e2f57b987e5005d63fd56b3de10c91`، ۳۰ تست موفق، صفر شکست و صفر تست Skip‌شده داشته و قرارداد Cache/Object/Search و RLS گزارش‌گیری را بررسی می‌کند. اجرای Documentation Governance با شناسه [45422429766](https://github.com/tecpey/lottorito-platform/actions/runs/45422429766) نیز روی همین Head موفق بوده است. آزمایش تکمیلی Credential/Pool در PR شماره ۴۵ پس از بستن PR قدیمی شماره ۴۳ بدون Merge، بر مبنای آخرین Head مربوط به PR شماره ۴۲ بازسازی شد. اجرای Integration با شناسه [45424792886](https://github.com/tecpey/lottorito-platform/actions/runs/45424792886) روی Head کد `153fc8974c9c620acd8d509afdea0341669e5c` با ۴۰ تست موفق، صفر شکست و صفر Skip همراه بود؛ اجرای Documentation Governance با شناسه [45424793114](https://github.com/tecpey/lottorito-platform/actions/runs/45424793114) نیز موفق شد. PR همچنان Draft و Mergeنشده است. این‌ها آزمایش‌های ساختگی‌اند، نه نرم‌افزار Production؛ محدوده کامل P-01 همچنان جزئی/نامعین است. آزمایش ثبت Ledger در P-02 و PR شماره ۴۶ در اجرای [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) روی Head کد `76d1f421ecdf8e921c7e8a116e2c23dcdaef4b7b` با ۲۵ تست موفق، صفر شکست و صفر Skip همراه بود؛ اجرای Documentation Governance با شناسه [45466918755](https://github.com/tecpey/lottorito-platform/actions/runs/45466918755) نیز موفق شد. Job مربوط به P-02 از PostgreSQL 18.7، Node.js 26.13.0 و `npm ci` با Lockfile ثبت‌شده استفاده کرد؛ Log اجرای CI موفقیت هر ۲۵ تست Integration نام‌گذاری‌شده را نشان می‌دهد. PR همچنان Draft، باز و Mergeنشده است. این برش ساختگی، Effect مالی تغییرناپذیر را از Aliasهای تغییرناپذیر Request Key جدا می‌کند، استفاده مجدد Alias پذیرفته‌شده برای Effect دیگر را رد می‌کند، effect_id را در Outbox منتشر می‌کند و همگرایی Duplicate هم‌زمان، Rollback محتوای ناسازگار، RLS و کنترل مالکیت/Search Path/مجوزهای SECURITY DEFINER را آزمایش می‌کند. P-02 همچنان فقط Invariantهای ثبت Journal ساختگی را آزمایش می‌کند و سیاست کمیسیون/NGR، Wallet، Reversal، پرداخت، تبدیل FX، تطبیق بیرونی یا صحت حسابداری Production را اثبات نمی‌کند. Documentation Governance CI وجود دارد و روی برخی Headهای PR کنترل ساختاری موفق داشته است؛ این کنترل هم‌ارزی معنایی فارسی/انگلیسی، رفتار Runtime، صلاحیت قانونی یا امنیت را اثبات نمی‌کند.

PR شماره ۵۰ مربوط به تحویل Outbox در P-03، به‌صورت Draft و روی PR شماره ۴۶ مربوط به P-02 قرار دارد. برش ساختگی فعلی، رویداد منبع تغییرناپذیر را از وضعیت تحویل تغییرپذیر جدا می‌کند؛ از توابع SECURITY DEFINER محدود به Tenant و FORCE RLS استفاده می‌کند؛ Claim را با SKIP LOCKED و Lease Token منقضی‌شونده انجام می‌دهد؛ تأیید Worker قدیمی را Fence می‌کند؛ Retry محدود و Dead-letter دارد؛ و Inbox تغییرناپذیر Consumer را با Deduplication اتمیک اثر ساختگی به‌کار می‌گیرد. معنای تحویل عمداً At-least-once و پنجره Crash بین Publish و Ack است؛ هیچ ادعای Exactly-once یا دوام Broker واقعی مطرح نیست. اجرای Integration در P-03 با شناسه [45468686909](https://github.com/tecpey/lottorito-platform/actions/runs/45468686909) روی Head کد `a52e8c248e4a2dbc7e9e88eeb6f71b96ec3f8b02`، ۱۰ تست موفق، صفر شکست و صفر Skip داشت؛ اجرای Documentation Governance با شناسه [45468686901](https://github.com/tecpey/lottorito-platform/actions/runs/45468686901) نیز روی همان Head موفق شد. Workflow از PostgreSQL 18.7، Node.js 26.13.0 و npm ci با Lockfile ثبت‌شده استفاده کرد. PR شماره ۵۰ همچنان Draft، باز و Mergeنشده است. Broker بیرونی، Provider، اختیار Relay سراسری بین Tenantها، Retention/Replay عملیاتی یا SLO Production تصویب نشده است.

## قواعد ادامه کار
۱. AGENTS.md و این سند را بخوان.
۲. نسخه فارسی و انگلیسی اسناد canonical مرتبط را بخوان.
۳. پیش از تغییر، Head جاری PR، فایل‌های تغییرکرده، ancestry شاخه، وضعیت‌ها و درخت مخزن را بررسی کن.
۴. پیش از ساخت فایل یا Issue، کار موجود را جست‌وجو کن.
۵. پیشنهاد، دستور مالک، تصمیم، پیاده‌سازی و شواهد را از هم جدا نگه دار.
۶. هر دو زبان را در یک تغییر به‌روزرسانی و لینک، شناسه، هم‌ارزی و محدوده را اعتبارسنجی کن.
۷. بدون مجوز صریح مالک Merge، Deploy، تغییر تنظیمات یا عملیات مخرب انجام نده.

## توالی تاریخی — جایگزین‌شده با P-10 در ۲۰۲۶-۱۱-۲۶
۱. آزمایش ساختگی P-03D برای اتصال Provider Inbox به Ledger را اجرا و سپس شکاف‌های باقی‌مانده P-01/P-02 را با شواهد پذیرش صریح ببند.
۲. ماتریس کامل شواهد P-01 تا P-08 را تطبیق بده؛ Ancestry شاخه‌های موازی (از جمله Export/Pool در P-01 و Provider/Outbox در P-03) را حل کن و LOT-QA-001 را با محصول، مهندسی/SRE، امنیت، مالی، حقوقی/حریم خصوصی و مالک بازبینی کن؛ پروفایل بار و آستانه‌ها فقط با مالک پاسخ‌گو تصویب شوند.
۳. خط مبنای مالی، مدل تهدید و API را با مالک و متخصصان دامنه بازبینی کن.
۴. LOT-TECH-ADR-001 و LOT-PROT-001 را بازبینی کن؛ تصمیم فناوری فقط پس از بسته‌شدن شکاف‌های P-01/P-02/P-03 و بازبینی ماتریس شواهد گرفته شود.
۵. کنترل مستندات را با اعتبارسنجی Metadata و بازبینی انسانی هم‌ارزی معنایی توسعه بده؛ CI فعلی فقط جفت مسیر، شناسه و لینک محلی را بررسی می‌کند.
۶. سبد ۱۲زبانه و گونه‌های Locale را بازبینی و تصویب کن؛ سپس پوشش بازبین بومی و دروازه‌های کیفیت را تعریف کن.
۷. Policyهای Live Chat، اتوماسیون محتوا/کانال و اعلان هوشمند را بازبینی کن؛ Provider و قراردادهای اتصال را بدون فعال‌سازی کمپین ارزیابی کن.
۸. LOT-PROVIDER-EVAL-001 را با مالک پاسخ‌گو و بازبینان حقوقی/انطباق، امنیت، مالی، محصول و مهندسی بازبینی و تصویب کن؛ وزن‌های پیشنهادی پیش از هر خرید الزام‌آور تأیید شوند.
۹. استاندارد را ابتدا برای یک واحد تصمیم مشخص پایلوت Affiliate و یک واحد تحقیق مستقل Lottery اعمال کن؛ پیش از RFI یا تست، حوزه قضایی و مدل عملیاتی روشن شود.
۱۰. LOT-GAMING-STRATEGY-001 را به‌عنوان افق آینده بازبینی کن؛ RFIهای Sportsbook، Live Casino و RNG/E-Gaming فقط پس از اولویت‌های Affiliate و Lottery و با دروازه‌های مستقل حوزه قضایی، Provider، مالی، امنیت و Certification اجرا شوند.
۱۱. معماری بین‌محصولی و دروازه‌های انتشار اختصاصی هر محصول را تکمیل کن.
۱۲. جهت Wallet را در LOT-WALLET-001 تفکیک کن؛ پیش از هر پیاده‌سازی، مالکیت، کلاس واحد، نگاشت حسابداری و رفتار حقوقی روشن شود.
۱۳. ارکستراسیون پرداخت (LOT-PAYMENT-001) و کنترل برداشت/پرداخت خروجی (LOT-PAYOUT-001) را به‌عنوان دامنه‌های مستقل و مستقل از Provider مشخص کن؛ Credit کیف پول، مجوز پرداخت، Settlement و Payout را در یک State Machine ادغام نکن.
۱۴. صلاحیت پرداخت هر محصول و کنترل خزانه/تأمین را از طریق LOT-PAYOUT-001 مشخص کن؛ برداشت یا پرداخت خروجی پیش از تأیید حوزه قضایی، بدهی، Provider، ذی‌نفع و منبع وجه فعال نشود.
۱۵. LOT-B2C-PRD-001 را با مالک/محصول/حقوقی/مالی/امنیت/حریم خصوصی/دسترس‌پذیری/عملیات بازبینی کن؛ Tenant اختصاصی، ماژول‌های واجد شرایط مرحله‌ای و گردش‌های مشتری پیش از پیاده‌سازی تصویب شوند.
۱۶. LOT-API-PLATFORM-001 را با معماری/امنیت/مالی/حقوقی/عملیات بازبینی کن؛ مخاطبان API، مدل App/Credential، Sandbox، Webhook و دروازه چرخه عمر پیش از ساخت Developer Portal یا انتشار API تصویب شوند.
۱۷. LOT-AFFILIATE-API-001 را با قرارداد و Sandbox واقعی شریک پایلوت تطبیق بده؛ Allowlist محدود Event/Resource و معنای Attribution/Commission پیش از پیاده‌سازی Adapter یا ارائه API Production تصویب شود.
۱۸. فقط پس از تصمیم‌ها، ایجاد اسکلت پلتفرم و پیاده‌سازی Vertical Sliceهای مستقل همراه تست.

## تصمیم‌های موردنیاز مالک
شخصیت حقوقی و مدل عملیاتی؛ حوزه قضایی اولیه؛ Provider و منبع حقیقت؛ اعتبار نمونه ۱۰۰ دلاری Agent؛ کمیسیون/NGR و پیشرفت شبکه؛ نگاشت حساب و تأمین/نگهداری وجه؛ مجوز پرداخت؛ انتخاب فناوری و استقرار؛ محل و مدت نگهداری داده؛ فایل رسمی لوگو.

## انضباط شواهد
این سند خلاصه بازبینی مخزن است، نه ممیزی بیرونی. پیش از اتکا به Head SHA یا وضعیت CI، Metadata و وضعیت Commit جاری را دوباره دریافت کن.


## Snapshot تاریخی نقطه ادامه — ۲۰۲۶-۱۱-۲۴ (با تطبیق ۲۰۲۶-۱۱-۲۵ جایگزین شده است)

زنجیره فنی تأییدشده فعلی P-01 PR شماره ۴۵ ← P-02 PR شماره ۴۶ ← P-03 PR شماره ۵۰ است. همه Draft، باز و Mergeنشده‌اند. اجرای P-01 با شناسه [45425284220](https://github.com/tecpey/lottorito-platform/actions/runs/45425284220) تعداد ۴۰ تست موفق؛ اجرای P-02 با شناسه [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) تعداد ۲۵ تست موفق؛ و اجرای P-03 با شناسه [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) تعداد ۱۰ تست موفق داشته است. Documentation Governance با شناسه [45469171778](https://github.com/tecpey/lottorito-platform/actions/runs/45469171778) روی Head مربوط به P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 موفق بوده است. P-04 به‌صورت PR شماره ۵۱ در وضعیت Draft روی شاخه spike/p04-schema-evolution و روی P-03 قرار دارد. اجرای Integration با شناسه [45471750215](https://github.com/tecpey/lottorito-platform/actions/runs/45471750215) روی Head کد 15c536e5be2f61b1805191f5977a46b17eaf1971، ۷ تست موفق، صفر شکست و صفر Skip داشته است؛ Documentation Governance با شناسه [45471750133](https://github.com/tecpey/lottorito-platform/actions/runs/45471750133) نیز روی همان Head موفق بوده است. PR همچنان باز، Mergeنشده و فقط آزمایش ساختگی است. بدون تأیید صریح مالک، Merge، Deploy، Migration مخرب Contract یا تغییر main انجام نشود. PRهای ۴۸ و ۴۹ همچنان کارهای جداگانه Export/Pool در P-01 هستند و پیش از ادغام به تطبیق Ancestry و CI نیاز دارند.

## نقطه ادامه و شواهد جاری — ۲۰۲۶-۱۱-۲۵

- PR شماره ۶۰ مربوط به P-03C همچنان Draft، باز و Mergeنشده و بر مبنای Head مربوط به PR شماره ۵۰ در P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 است؛ Head خود P-03C برابر 32b34f4c7c67b12874cdf6a14a2788d9a2f4c6dc است. Integration با شناسه [45576594884](https://github.com/tecpey/lottorito-platform/actions/runs/45576594884) تعداد ۱۵ تست موفق داشته و Documentation Governance با شناسه [45576594868](https://github.com/tecpey/lottorito-platform/actions/runs/45576594868) موفق شده است.
- PR شماره ۶۱ مربوط به P-03D روی PR شماره ۶۰ قرار دارد و همچنان Draft، باز و Mergeنشده است. Head دقیق فعلی: b75a2e128c4289f18366a52bbb50c07f6b62c136. اجرای P-02 با شناسه [45620428866](https://github.com/tecpey/lottorito-platform/actions/runs/45620428866) تعداد ۲۵ تست موفق؛ اجرای ترکیبی P-03C/P-03D با شناسه [45620428553](https://github.com/tecpey/lottorito-platform/actions/runs/45620428553) تعداد ۱۵ از ۱۵ تست P-03C و ۲۲ از ۲۲ تست P-03D را گذرانده است (۳۷ تست، صفر شکست و صفر Skip)؛ Documentation Governance با شناسه [45620428404](https://github.com/tecpey/lottorito-platform/actions/runs/45620428404) نیز روی همان Head دقیق موفق شده است.
- تست‌های Regression افزوده‌شده P-03D، Marker ناقص Processed، عبور Attempt Count از حد مجاز، Base64 غیر Canonical و پیکربندی نامعتبر Replay Window/Body Size را رد می‌کنند. Constraintهای دیتابیس اکنون الزام می‌کنند processed_at و journal_id فقط در وضعیت Processed هر دو مقدار داشته باشند و attempt_count از max_attempts بیشتر نشود.
- PR شماره ۵۱ مربوط به P-04 همچنان بر مبنای PR شماره ۵۰ در P-03 است، نه #۶۰/#۶۱. Head فعلی 016695c0b8b6f06fb91c563338f1e0fd6d928f72 است؛ Integration با شناسه [45620775017](https://github.com/tecpey/lottorito-platform/actions/runs/45620775017) هر ۸ تست را موفق گذرانده و Documentation Governance با شناسه [45620774995](https://github.com/tecpey/lottorito-platform/actions/runs/45620774995) موفق شده است.
- PRهای ۵۱ تا ۵۹ یک زنجیره مستقل P-04 تا P-08 تشکیل می‌دهند که از Head مشترک P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 از خانواده P-03C/P-03D منشعب شده‌اند. P-04 دیتابیس و Schema موقت مستقل خود را دارد و Schemaهای P-02/P-03 را Import نمی‌کند، اما فایل‌های حاکمیتی و وضعیت مشترک هم‌پوشانی دارند. Ancestry شاخه‌ها و مستندات مشترک را آگاهانه تطبیق بده؛ Base را کورکورانه تغییر نده و Rebase نکن. دروازه بعدی، اجرای Regression یکپارچه P-02/P-03C/P-03D/P-04 تا P-08 روی یک Candidate واحد است.
- PR شماره ۴۱ یک Fixture قدیمی Provider Event با مدل متفاوت P-02 است؛ فقط ورودی تحقیق است و نباید مدل Tenant/Product مبتنی بر GUC مشترک آن وارد مدل هویت فعلی مشتق‌شده از session_user شود.
- هیچ Merge، تغییر main، Provider عملیاتی، KMS، انتقال شبکه، سیاست حسابداری، Migration مخرب یا Deploy مجاز نیست. تمام شواهد بالا فقط مربوط به آزمایش‌های ساختگی‌اند.
- اصلاح LOT-P0 برای context مستاجر در همین PR فرود آمد (fix/p0-tenant-context-als، LDR-094): ممیزی مستقل P0 (LOT-P0-TENANT-CONTEXT-AUDIT) اثبات کرد که درز واقعی HTTP شکسته است — hook در onRequest فقط بدنه‌ی callback خودش را با AsyncLocalStorage می‌پوشاند و همه‌ی handlerها خارج از scope مستاجر اجرا می‌شدند و requireTenant() در زمان اجرا fail-closed می‌شد (پروب‌های P1/P2/P4/P6 همگی با «tenant context missing» شکست خوردند)؛ این شکست توسط runnerهای تستی که ALS را دستی دوباره بایند می‌کردند پنهان شده بود. اصلاح = بایند دومرحله‌ای: فاز ۱ (onRequest) session را وارسی و request.tenant را می‌نویسد؛ فاز ۲ (preHandler) به‌صورت سنکرون با bindTenantToScope() جدید (AsyncLocalStorage.enterWith) و بدون await قبلی دوباره بایند می‌کند — آزمایش میکرو اثبات کرد enterWith تک‌فازی بعد از await به handler نمی‌رسد. پوشش کاذب حذف شد (runner پول‌اوت‌API حالا requireTenant() را از hook واقعی می‌خواند؛ resolution-api برای seeding غیرHTTP از scopedRunner صریح استفاده می‌کند، معادل production بایند context در sweeper/batch). سوئیت رگرسیون ۸پروبی P0 دائمی است (handler سنکرون، await gap، زنجیره‌ی async عمیق، تسک پس‌زمینه، ایزولاسیون هم‌زمانی بین‌مستاجری، fail-closed خارج از context، S6 ادعای org خراب 401، S9 سرویس‌های هم‌زمان در یک درخواست). مجموعه‌ی کامل ۱۳۳/۱۳۳ سبز روی Fastify واقعی + PGlite.
- سخت‌سازی P1 برای TenantPool در همین PR فرود آمد (LOT-P1، LDR-095): ممیزی مستقل broker/RLS یافت که pool هیچ تستی ندارد (PB2) و کامنت هدرش ادعای assert-clean غیرموجود داشت (PB3)؛ زیرساخت تست جدید PGlite را روی سوکت با پروتکل واقعی PostgreSQL اجرا می‌کند (@electric-sql/pglite-socket) تا driver واقعی pg + پروتکل واقعی سیم درون‌پروسه‌ای آزموده شوند؛ ۵ تست pool اثبات می‌کنند: GUC داخل تراکنش + وضوح RLS با ledger_executor، مرگ SET LOCAL در استفاده‌ی مجدد از همان اتصال (بدون نشت)، ایزولاسیون هم‌زمانی A/B، rollback در شکست، fail-closed شناسه‌ی خراب پیش از هر SQL؛ کامنت pool.ts با رفتار اثبات‌شده هم‌تراز شد؛ قرارداد GUC ثبت شد (pool ست می‌کند app.tenant_id، سرویس ست می‌کند app.product_id). زمینه‌ی ممیزی: اتصال broker به runtime همچنان owner-gated است (PB1، LOT-OPS-006)؛ مسیر revocation (PB4) منتظر جهت‌گیری مالک؛ PR پیش‌نویس متضاد #134 به نفع #146 مرج‌شده بسته شد. مجموعه‌ی کامل ۱۳۸/۱۳۸ سبز.
- Fingerprint کانونیک مقصد در همین PR فرود آمد (LOT-P1 F-A/F-B، LDR-096): پروب‌ها اثبات کردند fingerprint قدیم شبکه/ارز/نوع متفاوت را همان مقصد می‌دانست (F-A) و ترتیب کلید JSON مؤثر بود (F-B)؛ fingerprint.ts جدید هویت نسخه‌دار جداشده‌ی دامنه‌ای را روی همه‌ی ویژگی‌های مؤثر با JSON کانونیک بازگشتی می‌سازد؛ migration V12 مقصدهای موجود را درون‌دیتابیسی با تابع بازگشتی canonical_json_text بازمحاسبه می‌کند (jsonb::text فشرده نیست — با C8 پین شد)، نگاشت قدیم→جدید ثبت و bindingهای instructions/approvals را بازنگاشت می‌کند؛ اصلاحات صادقانه: جدول transitions ستون fingerprint ندارد (طرح بازطراحی شد)، باگ دوپایپ TS توسط تست توافق C11 گرفته شد. مجموعه‌ی کامل: ۱۷ فایل / ۱۷۰ اجرای تست / ۰ شکست.
- اطلاعات کنترل مستقل آشتی‌دهی در همین PR فرود آمد (LOT-P1 RC1/RC2/RC3، LDR-097): پروب‌ها اثبات کردند کنترل‌توتال قدیم از ردیف‌های دریافتی محاسبه و با همان‌ها مقایسه می‌شد (ردیف حذف‌شده غیرقابل‌کشف — کد کامنت 'unreachable guard' داشت)، ارزهای مخلوط جمع کور می‌شدند و قید >= 0 صورت‌حساب منفیِ قانونی را رد می‌کرد؛ اصلاح، اطلاعات کنترل اعلامیِ مبدأ را معرفی می‌کند (declaredRowCount + declaredControlTotalMinor امضادار + currencyCode سطح فایل) که قبل از match/posting با مقادیر مشتق‌شده مقایسه می‌شود، قرارداد علامت credit_positive، فایل تک‌ارز، و checksum روی بلوک کنترل؛ V13 ستون‌های اعلامی را اضافه و قید >= 0 را حذف می‌کند. سوئیت منفی: ردیف حذف‌شده، مبلغ دست‌کاری‌شده، ارز مخلوط، منفی-خالص قانونی، تکرار با کنترل متفاوت رد می‌شود، مسابقه‌ی هم‌زمان — ۹ تست؛ مجموعه‌ی کامل ۱۹ فایل / ۱۶۲ اجرا / ۰ شکست.
- پس‌گرفتن lease دسته‌ای + نرده‌گذاری epoch در همین PR فرود آمد (LOT-P2 SB-1/SB-2، LDR-098): ممیزی مرحله ۶ اثبات کرد runtime هر پاسخ batch موجودِ غیرموفق را به 'failed' نگاشت می‌کرد (اجرای زنده شکست‌خورده گزارش می‌شد) و batch کرش‌کرده همه‌ی re-runهای تاریخ خود را برای همیشه مسدود می‌کرد (بدون مسیر بازیابی)؛ اصلاح، پنجره‌ی lease ۱۵ دقیقه با takeover در جا (همان batch_id، ثبت stage takeover، ریست شمارنده‌ها)، ستون epoch که فقط رو به جلو می‌رود، و finish نرده‌گذاری‌شده با توکن attempt را معرفی می‌کند (زامبی‌ها تمیز می‌بازند؛ امضای قدیمی تمیز حذف شد). سوئیت lease ۶تستی؛ مجموعه‌ی کامل ۱۹ فایل / ۱۶۸ اجرا / ۰ شکست.
- مسیر reject مصوب + یادداشت checker + هویت fail-closed در همین PR فرود آمد (LOT-P2 MC-1/2/3، LDR-099): ممیزی مرحله ۷ اثبات کرد وضعیت 'rejected' unreachable بود (پیشنهاد اشتباه break را برای همیشه قفل می‌کرد — تنها راه نجات، اجرای همان تصمیم اشتباه بود)، دلیل تصمیم checker هرگز ثبت نمی‌شد و هویت actor به 'unknown' برمی‌گشت؛ اصلاح، تابع reject مصوب را می‌افزاید (دلیل اجباری + actor + زمان، terminal هرگز rejectable نیست، ایندکس باز بدون اجرای تصمیم آزاد می‌شود)، checker_note غیرقابل‌تغییر پس از تأیید، و هویت fail-closed مبتنی بر requireTenant (403 قبل از هر فراخوانی DB). سوئیت MC ۶تستی؛ مجموعه‌ی کامل ۲۰ فایل / ۱۶۲ اجرا / ۰ شکست.
- Observability آوتباکس + requeue ممیزی‌شده‌ی dead-letter در همین PR فرود آمد (LOT-P2 OB-1/2/3، LDR-100): ممیزی مرحله ۸ اثبات کرد صف dead-letter نامرئی بود (بدون سطح metrics — اپراتور نه شمارش داشت نه age-alert) و رویداد dead هیچ مسیر replay نداشت (پیام سمی پس از رفع باگ مصرف‌کننده برای همیشه غیرقابل تحویل بود)؛ اصلاح، تابع metrics محصور-در-tenant (شمارش هر وضعیت + قدیمی‌ترین سن‌ها)، تابع requeue ممیزی‌شده (actor + note اجباری، جدول audit فقط-الحاقی immutable، فقط ردیف‌های dead) و قرارداد تحویل صادقانه در relay.ts را می‌افزاید (at-least-once + inbox idempotency، ordering تضمین نمی‌شود، صراحتاً NOT exactly-once). سوئیت OB ۶تستی؛ مجموعه‌ی کامل ۲۱ فایل / ۱۶۷ اجرا / ۰ شکست.

- حفظ پیوند حسابرسی Batch (PR #۱۵۷ / Issue #۱۳۵، مورد B1، LDR-102) روی Head دقیق کد/تست `e79d903078dc62634a59d9e0d442964b8a2248d4` اعتبارسنجی شد: PostgreSQL Integration شماره `51593559656` و Documentation Governance شماره `51593559645` هر دو موفق شدند. تست تقویت‌شده برخورد کلیدها/Takeover اولویت Metadata حسابرسی، شمارنده‌های reconciliation، منشأ takeover و خروجی Stageهای نهایی را بررسی می‌کند. Build/Compile، هر دو مرحله متمرکز PGlite و مرحله PostgreSQL چندنشستی واقعی تکمیل شدند؛ Artifact نگه‌داری‌شده برای PostgreSQL 18.7 موفقیت ۳/۳ تست واقعی DB با صفر شکست/Skip و SHA-256 برابر `b24e4a73567eee6f029d4987f0b449d5e82a33cbe4167b080a21fc47029ea9d9` را ثبت می‌کند. چون لاگ تفصیلی PGlite در Artifact نگه‌داری نشده، تعداد تست‌های PGlite عمداً اعلام نمی‌شود. PRهای #۱۵۶/#۱۵۷ همچنان Draft و Issue #۱۳۵ باز است؛ هیچ Merge یا اقدام Production انجام نشده است.

## آخرین اعتبارسنجی Head دقیق B1 — ۲۰۲۶-۱۲-۲۴

- Head دقیق کد/تست PR شماره ۱۵۷ برابر `839e32654dbce63c820f20dce87eb617682f213a` است: PostgreSQL Integration شماره `51636626498` موفق و Documentation Governance شماره `51636626235` موفق. Merge Checkout برابر `bf13aaf27b9c1dc982c8c205cfd54f7158cc4a8f` با والدهای شاخه پایه PR شماره ۱۵۶ برابر `4c51c9da9e5578a7e1a802e45efe9347d5193469` و Candidate PR شماره ۱۵۷ برابر `839e32654dbce63c820f20dce87eb617682f213a`.
- Node.js 26.13 / PostgreSQL 18.7؛ Build موفق؛ PGlite مربوط به Lease برابر ۸/۸؛ Batch Coordinator برابر ۶/۶؛ تست‌های چندنشستی PostgreSQL واقعی برابر ۴/۴؛ بدون شکست/Skip. تست PG4 به‌تازگی اولویت Metadata حسابرسی در برخورد کلیدهای V18 را روی PostgreSQL واقعی بررسی می‌کند. SHA-256 Artifact: `b48d62719d198727186d1fd84683d774d9437cb44bf7fd18519a7c76debbafbe`.
- حفظ Metadata حسابرسی B1 اکنون روی PostgreSQL 18.7 اعتبارسنجی شده است. این نتیجه B2 را نمی‌بندد: جلوگیری از Batch فعال در تاریخ‌های متفاوت، تاریخچه Immutable هر Attempt و نوشتن Reconciliation مقید به Attempt همچنان حل‌نشده‌اند. Issue #135 باز می‌ماند؛ هیچ Merge یا اقدام Production انجام نشده است.

## بازبینی انطباق سیاست B2 — ۲۰۲۶-۱۲-۲۴

- V14/V17 فقط Takeover همان‌تاریخ و نرده‌گذاری اتمیک Finalization را اثبات می‌کنند. شرط Start فقط `run_date` درخواستی را بررسی می‌کند؛ بنابراین Batch در حال اجرای روز D مانع شروع Batch با تاریخ متفاوت برای همان tenant/product/kind نمی‌شود. Takeover داده‌های Stage قبلی را جایگزین و Counterها را Reset می‌کند، بدون تاریخچه Immutable برای هر Attempt؛ نوشتن پیوند Reconciliation در V10 نیز به توکن Attempt مقید نیست.
- B2 باز می‌ماند. کار لازم: invariant برای حداکثر یک Batch فعال در تمام تاریخ‌ها؛ بازیابی/تطبیق یا حل صریح اجرای قبلی پیش از شروع تاریخ جدید؛ تاریخچه Immutable برای Attemptها؛ نوشتن Reconciliation مقید به Attempt؛ تست‌های خصمانه Cross-date و Stale-writer. Issue #135 باز است. هیچ Merge یا اقدام Production انجام نشده است.

## اعتبارسنجی Head دقیق LDR-102 پس از همگام‌سازی شاخه پایه — ۲۰۲۶-۱۲-۲۴

- Head دقیق Candidate در PR شماره ۱۵۷ برابر `86582cff844e103f3160308a9bd9fa73fd69cca0` است: PostgreSQL Integration شماره `51637478868` موفق و Documentation Governance شماره `51637479919` موفق. Merge Checkout برابر `6fd9f2403159634a86fc661678c509652ba16ef0` با والدهای آخرین Base مربوط به PR شماره ۱۵۶ برابر `379a77962b0a64048aa843be08518c5864f4f0e2` و Candidate برابر `86582cff844e103f3160308a9bd9fa73fd69cca0`.
- Node.js 26.13 / PostgreSQL 18.7؛ Build موفق؛ PGlite مربوط به Lease برابر ۸/۸؛ Batch Coordinator برابر ۶/۶؛ تست‌های PostgreSQL واقعی برابر ۴/۴؛ بدون شکست/Skip. تست PG4 اولویت Metadata حسابرسی V18 را روی PostgreSQL واقعی بررسی می‌کند. SHA-256 Artifact: `eb7bd926b180d48c28a088ddc282c456ea7d474e3058d05c00494592bf2eb908`.
- PR شماره ۱۵۷ با Base فعلی PR شماره ۱۵۶ همگام شده و GitHub آن را Mergeable گزارش می‌کند؛ همچنان Draft و ادغام‌نشده است. Issue #135 به‌دلیل کامل‌نبودن انطباق سیاست B2 باز می‌ماند. هیچ Merge، Migration در Production، فعال‌سازی Scheduler یا Deploy انجام نشده است.

