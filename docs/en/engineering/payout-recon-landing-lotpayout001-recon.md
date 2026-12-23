# LOT-PAYOUT-001-RECON — Read-Only Three-Way Payout Reconciliation

**Document ID:** LOT-PAYOUT-001-RECON | **Version:** 1.0.0 | **Status:** Read-only three-way reconciliation landed (12-test suite, 98/98 total) | **Date:** 2026-12-23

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

## English

### Scope
This record covers the LOT-PAYOUT-001-RECON slice: read-only three-way reconciliation over the payout domain (ledger/PSP/bank) that resolves unknowns into evidence — continuation of the payout series and the recorded SWEEP follow-up.

### Research basis (deep search, December 2026)
- **"Reconciliation compares; it does not decide"** (orangepill 2026-10): the slice never mutates `payout_instructions`, never posts journals, never resolves an unknown — it reads the three legs, records disagreements as evidence, and leaves every decision to a human via the escalation queue.
- **"Reconciliation never edits the ledger; each row is a ticket fixed by a NEW entry/transition"** (matthewswong 2026-10); append-only versioned breaks with a finite taxonomy (rzifi 2026-05).
- **FULL OUTER JOIN semantics** (datadank 2026-10): an inner join hides the two most important breaks (missing-at-PSP/bank and orphans) — per-trace_ref leg aggregation in the run function implements the same comparison; bank-only credits also break.
- **UNKNOWN is never terminal** (flominzo 2026-09, matthewswong 2026-10): an in_transit payout with bank evidence is the highest-value finding — recorded as a break (evidence found, human decides), never resolved by resending.
- **Versioned ordered matching rules** (datadank/arinits 2026): rule_version is recorded on every run and break; replaying a new version never rewrites history; replay idempotence — re-running the same version recognizes prior open breaks (partial open-per-payout+reason uniqueness + a reference guard for bank_only whose payout_id is NULL).
- **Self-check equation** (datadank 2026): matched + pending + breaks must equal the scoped population; equation_ok is stored on the run row and proven by the service after every run.
- **Hash-based ingestion** (datadank/trio 2026): statements dedupe by content checksum — a re-sent file cannot double-count; money is integer minor units end to end.

### What landed
- **V8 migration** (`platform/db/migrations/V8__payout_reconciliation.sql`): four append-only tables (`payout_recon_statements` with a checksum UNIQUE, `payout_recon_entries`, `payout_recon_runs` with the equation, `payout_recon_breaks` with a finite five-reason taxonomy and partial open-per-payout+reason uniqueness); a SECURITY DEFINER function that is read-only over the domain (SELECT on payouts, writes only its own recon tables); contract-identical ownership/RLS/grants — **including owner policies** (the V6 lesson: FORCE RLS covers the owner).
- **Service** (`platform/src/payout/recon.ts`): `ingestStatement` with a SHA-256 checksum over the canonical row serialization + control totals validated before matching; `runReconciliation` calling the function and proving the equation; `openBreaks`/`runs` as read-only queue views.
- **Replay uniqueness is open-scoped** (not per-run): re-running the same version recognizes prior open breaks; resolution creates a NEW row on a later run — history is never rewritten.

### Design findings recorded honestly
1) A uniqueness constraint inside CREATE TABLE with WHERE is invalid — partial unique must be a separate CREATE UNIQUE INDEX; 2) inline comments inside a CHECK list and a trailing comma after PRIMARY KEY produce an unhelpful "syntax error at or near )" — diagnosed by executing the migration segment-by-segment; 3) the new tables' GRANTs were missing in the first draft and the owner policies (the FORCE RLS lesson) were needed in the follow-up — both recorded as checklist items for future migrations.

### Evidence
12/12 recon tests on PGlite: checksum dedupe, control totals before matching, **the run is read-only over payout state and the ledger**, matched/missing_bank_credit/amount_mismatch/status_mismatch/pending/stale_unknown/bank_only, replay idempotence without duplicate breaks, the equation holds on every run, and executor execution under RLS. Full suite: **98/98 green** (12 recon + 10 sweep + 11 API + 13 domain + 52 prior) — no regression.

### Remaining (next slice)
- human resolution path on breaks (with evidence and expectedVersion);
- daily-batch scheduler integration + `oldestStuck()` as an alert metric;
- scope-level checker authorization; broker relay per the V3 contract.
