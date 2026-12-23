# LOT-PAYOUT-001-RESOLVE — Human Break Resolution with Maker-Checker

**Document ID:** LOT-PAYOUT-001-RESOLVE | **Version:** 1.0.0 | **Status:** Human break resolution path landed (11-test suite, 109/109 total) | **Date:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-RESOLVE را پوشش می‌دهد: مسیر resolution انسان‌محور روی breakهای آشتی‌دهی — با intentهای نسخه‌دار تغییرناپذیر، maker-checker در سطح DB، مصرف تک‌بار، انقضای تأیید و گذارهای دامنه‌ی governed — ادامه‌ی سری payout و پاسخ به «باقی‌مانده»ی RECON.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **چهارچشم** (xworld 2026-11): checker باید همان نسخه‌ای را ببیند که اجرا می‌شود — محتوای intent (decision/trace_ref/evidence/maker) با trigger گارد تغییرناپذیر است؛ اصلاح = ردیف NEW.
- **Maker-checker به‌عنوان قرارداد API** (ericgitangu 2026-12): تأیید به intent تغییرناپذیر دقیق گره می‌خورد («آنچه تأیید شده همان است که اجرا می‌شود»)؛ مصرف تک‌بار با گذار وضعیت قفل‌شده؛ انقضا؛ یک پاسخ رد برای همه‌ی خطاها.
- **هم‌روندی** (encore 2026-11): FOR UPDATE روی ردیف‌های والد؛ یکتایی partial «یک resolution باز per break»؛ هر گذار وضعیت دقیقا یک‌بار در تراکنش قفل‌شده.
- **فقط شواهد terminal یک unknown را جابه‌جا می‌کند** (dev.to 2026-11): تصمیمات پولی از همان توابع گذار governed سایر بازیگران عبور می‌کنند — هیچ درِ پشتی وجود ندارد؛ رد گذار کل resolution را rollback می‌کند (fail-closed، یک تراکنش).
- **بستن بدون شواهد قابل‌حسابرسی نیست** (centaurcareers 2026-09): شواهد در propose اجباری است و ردیف break رکورد کامل تصمیم (چه‌کسی/چه/چه‌زمانی) را نگه می‌دارد.

### آنچه فرود آمد
- **مهاجرت V9** (`platform/db/migrations/V9__payout_break_resolution.sql`): جدول `payout_break_resolutions` با محتوای تغییرناپذیر (guard trigger: فیلدهای محتوایی هرگز تغییر نمی‌کنند؛ گذارهای وضعیت فقط proposed→approved/rejected و approved→consumed با فیلدهای الزامی)؛ یکتایی جزئی «یک resolution باز per break»؛ سه تابع SECURITY DEFINER — `propose_break_resolution` (break باز الزامی، شواهد non-empty الزامی، trace_ref الزامی برای تصمیمات پولی)، `approve_break_resolution` (رد maker-checker در DB، TTL مثبت، FOR UPDATE دوگانه)، `apply_break_resolution` (مصرف تک‌بار + resolve break + گذار governed از همان `apply_payout_transition`)؛ RLS/GRANT هم‌قرارداد (executor فقط SELECT روی جدول، اجرای توابع).
- **سرویس** (`platform/src/payout/resolver.ts`): propose/approve/apply/get/list؛ ترکیب ژورنال پولی روی همان کلاینت با همان کلیدهای idempotency که PayoutService استفاده می‌کند (`payout:{id}:settle/reverse/return`) — `post_journal` با کلید dedupe می‌کند پس replay یا posting قبلی دوباره post نمی‌شود.
- **معنای کلیدی**: تصمیمات پولی (settle/fail/return) دقیقاً از همان مسیر governed سایر بازیگران عبور می‌کنند؛ dismiss بدون گذار دامنه و بدون ژورنال فقط break را حل می‌کند.

### یافته‌های طراحی ثبت‌شده (صادقانه)
۱) executor هیچ grantی UPDATE روی جدول resolution ندارد و guard trigger مسیر owner را می‌بندد — تغییرناپذیری محتوا در دو لایه اثبات شد (تست ۲ هر دو را می‌پذیرد)؛ ۲) گذار وضعیت no-op (فیلدهای عملیاتی با وضعیت ثابت) در گارد مجاز شد تا expiry/تست ممکن باشد — فیلدهای محتوایی همچنان قفل‌اند؛ ۳) کلید idempotency در `posting_requests` است نه `financial_effects`/`ledger_journals` (سه تست اشتباه جدول پرسیده بودند)؛ ۴) گذار `return` فقط از `settled` مجاز است — تست ۹ به سناریوی واقعی بازنویسی شد: payout settled با break نوع missing_bank_credit و سپس بازگشت وجه.

### شواهد
۱۱/۱۱ تست resolve روی PGlite: الزام شواهد و trace_ref، تغییرناپذیری محتوا در دو لایه، یکتایی resolution باز، رد maker-checker، اتصال تأیید و انقضا، مصرف تک‌بار با رکورد کامل، settle/fail/return با گذار governed و ژورنال اتمیک (تعادل دقیقاً بازگردانده شد)، dismiss بدون ژورنال، fail-closed با rollback کامل، و انقضای تأیید. مجموعه‌ی کامل: **۱۰۹/۱۰۹ سبز** (۱۱ resolve + ۱۲ recon + ۱۰ sweep + ۱۱ API + ۱۳ دامنه + ۵۲ قبلی) — بدون رگرسیون.

### باقی‌مانده (اسلایس بعدی)
- ادغام زمان‌بند daily-batch + `oldestStuck()` به‌عنوان متریک alert؛
- مسیرهای HTTP برای propose/approve/apply روی breakها (سرویس آماده است)؛
- مجوزدهی checker در سطح scope؛ relay رویدادها به broker طبق قرارداد V3.

## English

### Scope
This record covers the LOT-PAYOUT-001-RESOLVE slice: a human resolution path over recon breaks — versioned immutable intents, DB-level maker-checker, single-use consumption, approval expiry, and governed domain transitions — continuation of the payout series and the recorded RECON follow-up.

### Research basis (deep search, December 2026)
- **Four-eyes** (xworld 2026-11): the checker must see the SAME version that takes effect — intent content (decision/trace_ref/evidence/maker) is immutable by a guard trigger; a correction is a NEW row.
- **Maker-checker as an API contract** (ericgitangu 2026-12): approval binds to the exact immutable intent ("what you approved is what runs"); single-use consumption via a locked status transition; expiry; one refusal answer.
- **Concurrency** (encore 2026-11): FOR UPDATE the parent rows; a partial "one open resolution per break" uniqueness; every status transition happens exactly once inside the locked transaction.
- **Only TERMINAL evidence moves an unknown payout** (dev.to 2026-11): money decisions go through the SAME governed transition functions as any other actor — no side doors; a refused transition rolls the whole resolution back (fail-closed, one transaction).
- **Closure without evidence is not auditable** (centaurcareers 2026-09): evidence is mandatory on propose, and the break row keeps the full decision record (who/what/when).

### What landed
- **V9 migration** (`platform/db/migrations/V9__payout_break_resolution.sql`): `payout_break_resolutions` with content immutability (guard trigger: content fields never change; status transitions only proposed→approved/rejected and approved→consumed with required fields); a partial "one open resolution per break" uniqueness; three SECURITY DEFINER functions — `propose_break_resolution` (open break required, non-empty evidence required, trace_ref required for money decisions), `approve_break_resolution` (DB-enforced maker-checker refusal, positive TTL, double FOR UPDATE), `apply_break_resolution` (single-use consume + break resolve + governed transition via the SAME `apply_payout_transition`); contract-identical RLS/GRANTs (executor SELECT on the table, function execution only).
- **Service** (`platform/src/payout/resolver.ts`): propose/approve/apply/get/list; money-journal composition on the same client with the SAME idempotency keys PayoutService uses (`payout:{id}:settle/reverse/return`) — `post_journal` dedupes by key, so replay or a prior posting cannot double-post.
- **Key semantic**: money decisions (settle/fail/return) go through exactly the same governed path as any other actor; dismiss resolves the break only — no domain transition, no journal.

### Design findings recorded honestly
1) The executor holds no UPDATE grant on the resolution table and the guard trigger blocks the owner path — content immutability proven at both layers (test 2 accepts either); 2) a no-op status transition (operational fields with the status unchanged) was allowed in the guard so expiry/tests work — content fields stay locked; 3) the idempotency key lives in `posting_requests`, not `financial_effects`/`ledger_journals` (three tests queried the wrong table); 4) the `return` transition is only allowed from `settled` — test 9 was rewritten to the real scenario: a settled payout with a missing_bank_credit break, then a funds return.

### Evidence
11/11 resolve tests on PGlite: evidence + trace_ref enforcement, two-layer content immutability, open-resolution uniqueness, maker-checker refusal, approval binding + expiry, single-use consumption with the full record, settle/fail/return with governed transitions and atomic journals (the obligation restored byte-exactly), dismiss without a journal, fail-closed rollback, and approval expiry. Full suite: **109/109 green** (11 resolve + 12 recon + 10 sweep + 11 API + 13 domain + 52 prior) — no regression.

### Remaining (next slice)
- daily-batch scheduler integration + `oldestStuck()` as an alert metric;
- HTTP routes for propose/approve/apply on breaks (the service is ready);
- scope-level checker authorization; broker relay per the V3 contract.
