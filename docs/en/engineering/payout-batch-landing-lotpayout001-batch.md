# LOT-PAYOUT-001-BATCH — Daily Batch Coordinator with Freshness Alerts

**Document ID:** LOT-PAYOUT-001-BATCH | **Version:** 1.0.1 | **Status:** Daily batch coordinator landed (6-test suite, 125/125 total) | **Date:** 2026-12-23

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

## English (mirror summary)

### Scope (English)
V10 migration (`payout_batch_runs`), the nightly batch coordinator (sweep → recon → alerts), and the age-based alert metric on `oldestStuck()` — the recorded follow-up after RESOLVE-API.

### What landed (English summary)
- **V10**: `payout_batch_runs` with the (run_date, kind) unique idempotency key; a finish-only guard (running → succeeded/failed once; the operational no-op transition while running for the recon link; identity fields immutable); three SECURITY DEFINER functions owned by ledger_owner (the V7 FORCE RLS pattern): `start_payout_batch` (idempotent — a re-run reports the existing batch), `finish_payout_batch` (only from running), `record_payout_recon_run` (audit link); GUC-confined owner/executor policies + grants.
- **Service** (`batch.ts`): `runDailyBatch` — three fault-isolated stages: sweep → recon → alert evaluation on AGE (never fails the batch — it alerts); stages/counters/oldest_stuck and the recon link recorded in the same finishing transaction; bounded `recentRuns`.

### Evidence (English)
6/6 batch tests on PGlite: idempotent re-run, fresh batch with all three stages recorded, fault isolation (failed recon did not abort sweep/alerts; status='failed'), alert on age (a 40-minute stuck payout fired the alert while the batch stayed succeeded), recon audit link, recentRuns. Full suite **125/125 green** — no regression.

### Remaining (English)
Scope-level checker authorization; broker relay (V3 contract); batch HTTP routes (optional).


## V11 follow-up — 2026-12-23

V10 remains the historical baseline described above. The additive V11 runtime implementation is under Draft PR [#139](https://github.com/tecpey/lottorito-platform/pull/139), based on the V11 design in [LOT-PAYOUT-001-BATCH-V11](payout-batch-v11-lane-fencing.md). Exact-head CI [51351283739](https://github.com/tecpey/lottorito-platform/actions/runs/51351283739) passed: 131/131 platform tests and PostgreSQL 18.7 multi-session fencing proof. PR is unmerged; no production migration or scheduler activation has occurred. Operator retry/waiver resolution and formal TLA+ proof remain open.
