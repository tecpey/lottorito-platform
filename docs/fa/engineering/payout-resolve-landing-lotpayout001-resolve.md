# LOT-PAYOUT-001-RESOLVE — Human Break Resolution with Maker-Checker

**شناسه سند:** LOT-PAYOUT-001-RESOLVE | **نسخه:** 1.0.0 | **وضعیت:** مسیر resolution انسان‌محور فرود آمد (مجموعه ۱۱تستی، ۱۰۹/۱۰۹ کل) | **تاریخ:** 2026-12-23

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

## English (mirror summary)

### Scope (English)
Human resolution over recon breaks: versioned immutable intents, DB-enforced maker-checker, single-use consumption, approval expiry, governed domain transitions — money decisions use the same governed path as any other actor, with journals composed atomically on the same transaction using identical idempotency keys.

### What landed (English summary)
- **V9**: `payout_break_resolutions` (content-immutable guard trigger, status machine proposed→approved/rejected→consumed, partial open-per-break uniqueness); three SECURITY DEFINER functions (propose / approve / apply); executor SELECT + function grants; owner policies.
- **Service** (`resolver.ts`): propose/approve/apply/get/list + money-journal composition with identical idempotency keys (`payout:{id}:settle/reverse/return`) — post_journal dedupes.

### Evidence (English)
11/11 resolve tests on PGlite; full suite **109/109 green** — no regression. Governance: 120 bilingual pairs PASS.

### Remaining (English)
Daily-batch scheduler + oldestStuck alert metric; HTTP routes for resolutions; scope-level checker authorization; broker relay (V3 contract).
