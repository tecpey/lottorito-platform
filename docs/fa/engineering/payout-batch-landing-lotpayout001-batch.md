# LOT-PAYOUT-001-BATCH — Daily Batch Coordinator with Freshness Alerts

**شناسه سند:** LOT-PAYOUT-001-BATCH | **نسخه:** 1.0.1 | **وضعیت:** هماهنگ‌کننده‌ی batch شبانه فرود آمد (مجموعه ۶تستی، ۱۲۵/۱۲۵ کل) | **تاریخ:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-BATCH را پوشش می‌دهد: مهاجرت V10 (`payout_batch_runs`)، هماهنگ‌کننده‌ی batch شبانه (sweep → recon → alerts) و متریک alert بر اساس سن (`oldestStuck`) — گام ثبت‌شده‌ی بعد از RESOLVE-API.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **Batch idempotent** (narcismiclaus 2026-01): اجرای دوباره‌ی همان job باید همان وضعیت پایانی را تولید کند؛ هویت run شامل (pipeline، interval منطقی، attempt) است — تلاش‌های مجدد از همان هویت استفاده می‌کنند. کلید یگانه‌ی (run_date, kind) اجرای مجدد را no-op می‌کند.
- **ثبت run با ورودی‌ها، پیامدها و شمارنده‌ها** (oneuptime 2026-01): هر run با stages/counters/oldest_stuck ثبت می‌شود.
- **Alert روی داده نه فقط وضعیت job** (aicassindra 2026-10): مهم‌ترین سیگنال freshness است — batch موفق با داده‌ی کهنه هنوز alert می‌دهد؛ «a successful job that published incomplete or duplicate data is the more dangerous incident».
- **جداسازی خطا per-stage** (spring batch skipLimit؛ oneuptime 2026-01): شکست یک مرحله بقیه را abort نمی‌کند؛ batch با status='failed' تمام می‌شود اما همه‌ی مراحل اجرا شده‌اند.

### آنچه فرود آمد
- **مهاجرت V10** (`platform/db/migrations/V10__payout_batch_runs.sql`): جدول `payout_batch_runs` با کلید یگانه‌ی (run_date, kind) برای idempotency؛ گارد finish-only (running → succeeded/failed یک‌بار؛ گذار no-op حین running برای لینک عملیاتی recon؛ فیلدهای هویتی تغییرناپذیر)؛ سه تابع SECURITY DEFINER با مالک ledger_owner (الگوی FORCE RLS از V7): `start_payout_batch` (idempotent — اجرای مجدد همان batch موجود را گزارش می‌کند)، `finish_payout_batch` (فقط از running، پیامدها پس از نوشتن اول تغییرناپذیر)، `record_payout_recon_run` (لینک recon برای حسابرسی)؛ پالیسی‌های GUC-محور owner/executor و GRANTها.
- **سرویس** (`platform/src/payout/batch.ts`): `runDailyBatch` — سه مرحله‌ی fault-isolated: sweep (پالیسی‌های per-state، هرگز گمان نمی‌کند) → recon (مقایسه می‌کند؛ تصمیم نمی‌گیرد) → ارزیابی alert بر اساس سن (هرگز batch را fail نمی‌کند — alert می‌دهد)؛ ثبت stages/counters/oldest_stuck و لینک recon در همان تراکنش finish؛ `recentRuns` خواندنی bounded.
- **آستانه‌های alert**: submitted ۱۰ دقیقه، in_transit ۳۰ دقیقه (هم‌تراز پالیسی‌های sweeper).

### یافته‌های طراحی ثبت‌شده (صادقانه)
۱) FORCE RLS مالک جدول را هم می‌پوشاند — توابع definer باید با `ALTER FUNCTION ... OWNER TO ledger_owner` به ledger_owner تغییر مالک دهند تا پالیسی GUC-محور owner رویشان اعمال شود (پس از دو دیباگ، الگوی V7 یادآوری شد)؛ ۲) گارد جدول ابتدا آپدیت no-op حین running را رد می‌کرد — الگوی گذار no-op از V9 به‌کار رفت تا لینک recon حین running مجاز شود؛ ۳) ترتیب عملیات در هماهنگ‌کننده حیاتی است: لینک recon باید قبل از finish اجرا شود (در همان تراکنش، همه-یا-هیچ)؛ ۴) کلید بازگشتی تابع start با camelCase است (batchId نه batch_id)؛ ۵) تست alert به backdate نیاز داشت — executor آپدیت نمی‌کند، پس backdate به‌صورت superuser انجام شد.

### شواهد
۶/۶ تست batch روی PGlite: idempotent re-run (اجرای مجدد همان batch را گزارش می‌کند، فقط یک ردیف)، batch تازه با سه مرحله و ثبت counters/oldest_stuck/finished_at، جداسازی خطا (recon شکست‌خورده، sweep و alerts اجرا شدند، status='failed')، alert بر اساس سن (payout گیرکرده‌ی ۴۰ دقیقه‌ای با آستانه‌ی پیش‌فرض alert داد ولی batch succeeded ماند)، لینک recon برای حسابرسی، و recentRuns. مجموعه‌ی کامل: **۱۲۵/۱۲۵ سبز** — بدون رگرسیون.

### باقی‌مانده (اسلایس بعدی)
- مجوزدهی checker در سطح scope؛ relay رویدادها به broker طبق قرارداد V3؛ مسیرهای HTTP برای batch (اختیاری).

## English

### Scope (English)
The nightly batch coordinator: sweep -> reconcile -> age-based alerts, with an idempotent run record. Direct continuation of LOT-PAYOUT-001-RESOLVE-API and its recorded follow-up.

### What landed (English summary)
- **V10**: `payout_batch_runs` — (run_date, kind) UNIQUE makes a re-run a no-op that reports the existing batch (narcismiclaus 2026-01: idempotent batch); a finish-only guard (running -> succeeded/failed once; the operational no-op transition while running for the recon link; identity fields immutable); three SECURITY DEFINER functions owned by ledger_owner (the V7 FORCE-RLS pattern); GUC-confined owner/executor policies + grants.
- **Service** (`batch.ts`): `runDailyBatch` with three fault-isolated stages (spring-batch skipLimit pattern; oneuptime 2026-01) — sweep (per-state policies, never guesses) -> recon (compares; does not decide) -> alert evaluation on the AGE of the oldest stuck item (aicassindra 2026-10: alert on data freshness, not only job status) — alerts never fail the batch; stages/counters/oldest_stuck recorded and the recon run linked in the same finishing transaction; bounded `recentRuns`.

### Design findings recorded honestly (English)
FORCE RLS covers the table owner, so the definer functions needed ALTER FUNCTION ... OWNER TO ledger_owner (the V7 pattern); the guard first refused the running->running no-op (the V9 no-op-transition pattern was applied); the recon link must run BEFORE finish in the same transaction; the start function returns camelCase keys; the alert test needed a superuser backdate (the executor has no UPDATE grant by design).

### Evidence (English)
6/6 batch tests on PGlite; full suite **125/125 green** — no regression. Governance: 122 bilingual pairs PASS.

### Remaining (English)
Scope-level checker authorization; broker relay per the V3 contract; batch HTTP routes (optional).


## ادامه V11 — ۲۰۲۶-۱۲-۲۳

V10 همچنان خط مبنای تاریخی توصیف‌شده در بالا است. پیاده‌سازی افزایشی Runtime در PR پیش‌نویس [#139](https://github.com/tecpey/lottorito-platform/pull/139) و بر اساس سند [LOT-PAYOUT-001-BATCH-V11](payout-batch-v11-lane-fencing.md) در حال بازبینی است. CI روی SHA دقیق [51351283739](https://github.com/tecpey/lottorito-platform/actions/runs/51351283739) موفق شد: ۱۳۱/۱۳۱ تست پلتفرم و اثبات چندنشستی Fencing روی PostgreSQL 18.7. PR هنوز Merge نشده؛ Migration Production یا فعال‌سازی Scheduler انجام نشده است. تعیین‌تکلیف اپراتوری Retry/Waiver و اثبات رسمی TLA+ همچنان باز هستند.
