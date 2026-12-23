# LOT-PAYOUT-001-SWEEP — Payout Outbox Events + Sweeper

**Document ID:** LOT-PAYOUT-001-SWEEP | **Version:** 1.0.0 | **Status:** Payout outbox events + sweeper landed (10-test suite, 86/86 total) | **Date:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-SWEEP را پوشش می‌دهد: رویدادهای outbox اختصاصی payout (داخل توابع گذار V6) و sweeper با سیاست per-state با آستانه‌ی سنی و صف escalation — ادامه‌ی سری payout.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **Transactional outbox** (alekseialeinikov 2026-10، ferdousazad 2026-12، databaseinternalmechanism 2026-12، arc42): رویداد در همان تراکنش تغییر حالت نوشته می‌شود — اینجا داخل توابع گذار V6؛ «رویداد وجود دارد اگر و فقط اگر گذار commit شده باشد». payload یک **قرارداد** است نه dump جدول: event_version صریح، حداقل فیلدها (بدون جزئیات مقصد/داده‌ی گیرنده — fingerprint کافی است)، aggregate_seq صریح برای نادیده‌گرفتن رویدادهای قدیمی. تحویل at-least-once است: consumerها با event_id deduplicate می‌کنند (قرارداد consumer_inbox در V3 همین است)؛ وضعیت تحویل در جدول‌های جدا (الگوی V3)، هرگز با تغییر ردیف‌های append-only.
- **Sweeper** (feezankhattak 2026-09، faru.dev 2026-08): «ماشین حالت بدون timeout مجموعه‌ای از جاهای گم‌شدن است» — یک job با سیاست per-state، آستانه‌های سنی مکتوب، کوئری‌های batch و bounded، re-read قبل از act (توابع گذار همان re-read هستند)، هرگز در مسیر catch گمان نمی‌کنیم، و **alert روی AGE کهنه‌ترین مورد**.
- **سیاست‌های payout** (مطالعه‌ی موردی delayed-payout asiackbone 2026-11): submitted-قدیمی قبل از تحویل به rail به‌طور ایمنی قابل cancel است (وجوه برمی‌گردند)؛ in_transit-قدیمی **UNKNOWN** است — rail ممکن است پرداخته باشد — sweeper هرگز گمان نمی‌کند: فقط escalation ثبت می‌کند؛ فقط آشتی‌دهی (اسلایس بعدی) unknownها را حل می‌کند. «Reconciliation فقط می‌خواند»؛ replay همان‌کلید اقدام جداگانه‌ای است فقط با مستندسازی provider.

### آنچه فرود آمد
- **مهاجرت V7** (`platform/db/migrations/V7__payout_events_and_sweeper.sql`):
  - `payout_outbox` append-only با payload قراردادی نسخه‌دار (بدون داده‌ی حساس)، `UNIQUE (tenant, product, aggregate, seq)` (replay گذار نمی‌تواند دوباره emit کند)، trigger تغییرناپذیری؛ رویدادها **داخل** `apply_destination_transition` / `apply_payout_transition` بعد از ردیف تاریخچه درج می‌شوند — همان تراکنش؛
  - `payout_escalations`: صف escalation مرئی با `reason='in_transit_stale'`، یک ردیف باز per payout (index جزئی unique — تکرار sweepها no-op)؛ ردیف resolved تغییرناپذیر؛ flagging از طریق تابع SECURITY DEFINER محدود به GUC-tenant (`flag_payout_escalation`) — executor فقط SELECT دارد؛
  - مالکیت/RLS/grants هم‌قرارداد با V6 (پالیسی‌های GUC-محور برای owner و executor).
- **Sweeper** (`platform/src/payout/sweeper.ts`): یک job با سیاست per-state؛ submitted-stale (۱۰ دقیقه) → cancel با معکوس اتمیک hold (سرویس فقط وقتی از submitted است ژورنال معکوس ترکیب می‌کند)؛ در_transit-stale (۳۰ دقیقه) → **فقط escalation** (هرگز گمان نمی‌کند)؛ `oldestStuck()` برای alert روی سن؛ کوئری‌های batch/LIMIT؛ catch per-item.
- **سرویس**: گذار cancel از submitted اکنون ژورنال معکوس hold را صادر می‌کند (`payout:{id}:reverse`) — cancel از requested/approved هیچ ژورنالی نمی‌نویسد (گیت V5 آینه را درست رد می‌کند).

### یافته‌ی طراحی ثبت‌شده (صادقانه)
انتظار اولیه‌ی تست ۵ برای تعادل payable پس از sweep اشتباه بود: معکوس hold تعهد را به مقدار seed برمی‌گرداند (−۱۰۰۰۰ به‌صورت جمع خام debit−credit)، نه صفر — مجموعه اصلاح شد نه سرویس؛ و گذار cancel بدون ژورنال معکوس روی submitted سبب hold بجا‌مانده می‌شد که خودش یافته‌ای بود که مجموعه آشکار کرد.

### شواهد
۱۰/۱۰ تست sweep/events روی PGlite: یک رویداد نسخه‌دار per گذار، رد گذار بدون رویداد (rollback)، payload قراردادی بدون داده‌ی گیرنده، seq مونوتون per aggregate، رویدادهای مقصد، **cancel submitted-stale با بازگرداندن دقیق تعهد**، **in_transit-stale فقط escalation بدون تغییر حالت**، یک escalation باز per payout، batch محدود، alert روی سن. مجموعه‌ی کامل: **۸۶/۸۶ سبز** (۱۰ sweep + ۱۱ API + ۱۳ دامنه + ۵۲ قبلی) — بدون رگرسیون.

### باقی‌مانده (اسلایس بعدی)
- ادغام sweeper با زمان‌بند تولیدی + معرض‌سازی `oldestStuck()` به‌عنوان متریک alert؛
- آشتی‌دهی سه‌سویه (لجر/PSP/بانک) که unknownها را حل می‌کند (فقط می‌خواند)؛
- مجوزدهی checker در سطح scope؛ relay رویدادها به broker (الگوی V3 این قرارداد را دارد).

## English

### Scope
This record covers the LOT-PAYOUT-001-SWEEP slice: dedicated payout outbox events (inside the V6 transition functions) and a sweeper with per-state age policies and an escalation queue — continuation of the payout series.

### Research basis (deep search, December 2026)
- **Transactional outbox** (alekseialeinikov 2026-10, ferdousazad 2026-12, databaseinternalmechanism 2026-12, arc42): the event is written in the SAME transaction as the state change — here inside the V6 transition functions; "the event exists if and only if the change committed". The payload is a **contract**, not a row dump: explicit event_version, minimal fields (no destination details/holder data — the fingerprint suffices), per-aggregate seq so consumers can ignore stale events. Delivery is at-least-once: consumers deduplicate by event_id (the V3 consumer_inbox already provides that contract); delivery STATE lives in separate tables (V3 pattern), never by mutating the append-only rows.
- **Sweeper** (feezankhattak 2026-09, faru.dev 2026-08): "a state machine without timeouts isn't a state machine, it's a collection of places things can get lost" — one job with per-state policy, written-down age thresholds, batched and bounded queries, re-read before act (the transition functions ARE the re-read), never guess in the catch path, and ALERT ON THE AGE of the oldest stuck item.
- **Payout policies** (asiackbone 2026-11 delayed-payout case study): submitted-stale is safely cancellable BEFORE rail release (funds return); in_transit-stale is **UNKNOWN** — the rail may have paid — the sweeper must NEVER guess: it only flags an escalation; only reconciliation (a later slice) resolves unknowns. "Reconciliation only reads"; a same-key replay is a separate action only with provider documentation.

### What landed
- **V7 migration** (`platform/db/migrations/V7__payout_events_and_sweeper.sql`):
  - `payout_outbox` append-only with versioned contract payloads (no sensitive data), `UNIQUE (tenant, product, aggregate, seq)` (a replayed transition cannot double-emit), immutability trigger; events are inserted **inside** `apply_destination_transition` / `apply_payout_transition` after the history row — same transaction;
  - `payout_escalations`: a visible escalation queue with `reason='in_transit_stale'`, one open row per payout (partial unique index — repeat sweeps no-op); resolved rows immutable; flagging goes through a GUC-tenant-confined SECURITY DEFINER function (`flag_payout_escalation`) — the executor keeps SELECT-only access;
  - ownership/RLS/grants contract-identical with V6 (GUC-scoped owner and executor policies).
- **Sweeper** (`platform/src/payout/sweeper.ts`): one job with per-state policies; submitted-stale (10 min) → cancel with the atomic hold reversal (the service composes the reversal journal ONLY when transitioning from submitted); in_transit-stale (30 min) → **escalation ONLY** (never a guess); `oldestStuck()` for age-based alerting; batched/LIMIT-bounded queries; catch per item.
- **Service**: a cancel transition from submitted now emits the hold-reversal journal (`payout:{id}:reverse`) — cancel from requested/approved posts nothing (the V5 gate would rightly reject the mirror).

### Design finding recorded honestly
Test 5's initial payable-balance expectation after the sweep was wrong: the hold reversal restores the obligation to its seeded value (−10000 as the raw debit−credit sum), not zero — the suite was fixed, not the service; and a cancel transition without a reversal journal on submitted would have left a stranded hold, itself a finding the suite surfaced.

### Evidence
10/10 sweep/events tests on PGlite: one versioned event per transition, refused transitions leave no event (rollback), contract payloads without holder data, monotone per-aggregate seq, destination events, **cancel of submitted-stale with the obligation restored exactly**, **in_transit-stale escalation-only with state untouched**, one open escalation per payout, bounded batch, age-based alerting. Full suite: **86/86 green** (10 sweep + 11 API + 13 domain + 52 prior) — no regression.

### Remaining (next slice)
- production scheduler integration + exposing `oldestStuck()` as an alert metric;
- three-way reconciliation (ledger/PSP/bank) resolving unknowns (read-only);
- scope-level checker authorization; event relay to a broker (the V3 pattern provides the contract).
