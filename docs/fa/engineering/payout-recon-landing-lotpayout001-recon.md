# LOT-PAYOUT-001-RECON — Read-Only Three-Way Payout Reconciliation

**شناسه سند:** LOT-PAYOUT-001-RECON | **نسخه:** 1.0.0 | **وضعیت:** آشتی‌دهی سه‌سویه فقط-خواندنی فرود آمد (مجموعه ۱۲تستی، ۹۸/۹۸ کل) | **تاریخ:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-RECON را پوشش می‌دهد: آشتی‌دهی سه‌سویه فقط-خواندنی نسبت به دامنه‌ی payout (لجر/PSP/بانک) برای حل unknownها به‌عنوان شواهد — ادامه‌ی سری payout و پاسخ به «باقی‌مانده‌ی» اسلایس SWEEP.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **«آشتی‌دهی مقایسه می‌کند؛ تصمیم نمی‌گیرد»** (orangepill 2026-10): این اسلایس هرگز `payout_instructions` را تغییر نمی‌دهد، ژورنال نمی‌نویسد و unknown را حل نمی‌کند — سه پا را می‌خواند، اختلاف‌ها را به‌عنوان شواهد ثبت می‌کند و هر تصمیم را به انسان در صف escalation می‌سپارد.
- **«آشتی‌دهی هرگز لجر را ویرایش نمی‌کند؛ هر ردیف یک ticket است که با ردیف/گذار NEW فیکس می‌شود»** (matthewswong 2026-10)؛ breaks append-only نسخه‌دار با taxonomy متناهی (rzifi 2026-05).
- **معناشناسی FULL OUTER JOIN** (datadank 2026-10): join داخلی دو شکست مهم را پنهان می‌کند («gี่abs در PSP/بانک» و «orphan») — تجمیع پاها per trace_ref در تابع run همین مقایسه را پیاده می‌کند؛ bank-only creditها هم break می‌گیرند.
- **UNKNOWN هرگز terminal نیست** (flominzo 2026-09، matthewswong 2026-10): payout در_transit با شواهد بانکی، باارزش‌ترین یافته است — به‌عنوان break ثبت می‌شود (شواهد پیدا شد، انسان تصمیم می‌گیرد)، هرگز با ارسال مجدد حل نمی‌شود.
- **قواعد match نسخه‌دار و ترتیبی** (datadank/arinits 2026): rule_version روی هر run و break ثبت می‌شود؛ replay نسخه‌ی جدید هرگز تاریخچه را بازنویسی نمی‌کند؛ idempotency replay: اجرای مجدد همان نسخه breakهای باز قبلی را می‌شناسد (یکتایی جزئی open per payout+reason + گارد ارجاع برای bank_only با payout_id NULL).
- **معادله‌ی خودچک** (datadank 2026): matched + pending + breaks باید برابر جمعیت scope باشد؛ پرچم equation_ok در ردیف run ذخیره می‌شود و سرویس آن را پس از هر run اثبات می‌کند.
- **ingestion هش-محور** (datadank/trio 2026): statementها با checksum محتوا dedupe می‌شوند — فایل دوباره‌ارسال‌شده دوباره شمرده نمی‌شود؛ مبلغ‌ها integer minor unit از سر تا ته.

### آنچه فرود آمد
- **مهاجرت V8** (`platform/db/migrations/V8__payout_reconciliation.sql`): چهار جدول append-only (`payout_recon_statements` با UNIQUE checksum، `payout_recon_entries`، `payout_recon_runs` با معادله، `payout_recon_breaks` با taxonomy پنج‌تایی متناهی و یکتایی جزئی open per payout+reason)؛ تابع SECURITY DEFINER فقط-خواندنی نسبت به دامنه (SELECT روی payouts، نوشتن فقط در جداول recon خودش)؛ مالکیت/RLS/grants هم‌قرارداد — **شامل پالیسی‌های owner** (درس V6: FORCE RLS مالک را هم می‌پوشاند).
- **سرویس** (`platform/src/payout/recon.ts`): `ingestStatement` با checksum SHA-256 روی سریال‌سازی canonical ردیف‌ها + کنترل‌توتال پیش از match؛ `runReconciliation` با فراخوانی تابع و اثبات معادله؛ `openBreaks`/`runs` به‌عنوان نمای فقط-خواندنی صف.
- **یکتایی replay به‌صورت open-scoped** (نه per-run): اجرای مجدد همان نسخه، breakهای باز قبلی را می‌شناسد؛ resolution روی run بعدی ردیف NEW می‌سازد — تاریخچه هرگز بازنویسی نمی‌شود.

### یافته‌های طراحی ثبت‌شده (صادقانه)
۱) قید یکتایی داخل CREATE TABLE با WHERE نامعتبر است — partial unique باید CREATE UNIQUE INDEX جدا باشد؛ ۲) کامنت‌های inline داخل لیست CHECK و کامای انتهایی بعد از PRIMARY KEY syntax error «at or near ")"» می‌دهند که پیامش جهت را نشان نمی‌دهد — تشخیص با اجرای segment-by-segment migration انجام شد؛ ۳) GRANTهای جداول جدید در نخستین نگارش جا افتاده بود و پالیسی‌های owner (درس FORCE RLS) در درست‌شدن بعدی لازم شدند — هر دو یافته به ثبت رسید تا در مهاجرت‌های آینده checklist باشند.

### شواهد
۱۲/۱۲ تست recon روی PGlite: dedupe checksum، کنترل‌توتال پیش از match، **فقط-خواندنی بودن run نسبت به حالت payout و لجر**، matched/missing_bank_credit/amount_mismatch/status_mismatch/pending/stale_unknown/bank_only، idempotency replay بدون تکرار break، معادله در همه‌ی runها، و اجرای executor زیر RLS. مجموعه‌ی کامل: **۹۸/۹۸ سبز** (۱۲ recon + ۱۰ sweep + ۱۱ API + ۱۳ دامنه + ۵۲ قبلی) — بدون رگرسیون.

### باقی‌مانده (اسلایس بعدی)
- مسیر resolution انسان‌محور روی breakها (با evidence و expectedVersion)؛
- ادغام زمان‌بند daily-batch + `oldestStuck()` به‌عنوان متریک alert؛
- مجوزدهی checker در سطح scope؛ relay رویدادها به broker طبق قرارداد V3.

## English (mirror summary)

### Scope (English)
Read-only three-way reconciliation over the payout domain: ingest checksummed PSP/bank statements, run a versioned ordered match, record every disagreement as an append-only break — never mutate payout state, never resolve an unknown automatically.

### What landed (English summary)
- **V8**: `payout_recon_statements` (checksum UNIQUE, control totals), `payout_recon_entries` (normalised per-leg rows), `payout_recon_runs` (rule_version + the self-check equation), `payout_recon_breaks` (finite five-reason taxonomy, partial open-per-payout+reason uniqueness, resolved rows immutable); SECURITY DEFINER `run_payout_reconciliation` — SELECT-only over payouts, writes only its own tables; owner policies included (FORCE RLS lesson).
- **Service** (`recon.ts`): idempotent ingestion by SHA-256 content checksum; run + equation proof; read-only queue views.

### Evidence (English)
12/12 recon tests on PGlite; full suite **98/98 green** — no regression. Governance: 119 bilingual pairs PASS.

### Remaining (English)
Human resolution path on breaks; daily-batch scheduler + oldestStuck alert metric; scope-level checker authorization; broker relay (V3 contract).
