# LOT-PAYOUT-001-SWEEP — Payout Outbox Events + Sweeper

**شناسه سند:** LOT-PAYOUT-001-SWEEP | **نسخه:** 1.0.0 | **وضعیت:** رویدادهای outbox payout + sweeper فرود آمدند (مجموعه ۱۰تستی، ۸۶/۸۶ کل) | **تاریخ:** 2026-12-23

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

### Scope (English)
The LOT-PAYOUT-001-SWEEP slice: dedicated payout outbox events (inside the V6 transition functions) and a sweeper with per-state age policies and an escalation queue.

### Research basis (December 2026)
- **Transactional outbox** (2026 literature): the event is written in the SAME transaction as the state change — here inside the V6 transition functions; the payload is a contract, not a row dump (explicit event_version, minimal fields, no holder data, per-aggregate seq); delivery is at-least-once with consumer-side deduplication by event_id; delivery state lives in separate tables, never by mutating append-only rows.
- **Sweeper** (2026): "a state machine without timeouts isn't a state machine" — one job, per-state policy, written-down age thresholds, batched/bounded queries, re-read before act, never guess in the catch path, alert on the AGE of the oldest stuck item.
- **Payout policies** (asiackbone 2026-11): submitted-stale is safely cancellable pre-rail-release; in_transit-stale is UNKNOWN — escalation only; only reconciliation resolves unknowns (read-only).

### What landed (English summary)
- **V7**: `payout_outbox` append-only with versioned contract payloads and UNIQUE (tenant, product, aggregate, seq); events inserted inside the transition functions (same transaction); `payout_escalations` visible queue with one open row per payout (partial unique index), flagging via the GUC-tenant-confined SECURITY DEFINER `flag_payout_escalation` (executor SELECT-only); contract-identical ownership/RLS/grants.
- **Sweeper** (`platform/src/payout/sweeper.ts`): submitted-stale (10 min) → cancel with the atomic hold reversal; in_transit-stale (30 min) → escalation ONLY; `oldestStuck()` age-based alerting; batched, catch-per-item.
- **Service**: cancel from submitted now emits the hold-reversal journal; cancel from requested/approved posts nothing.

### Design finding (English)
Test 5's initial balance expectation was wrong — the reversal restores the obligation to its seeded value (−10000 raw sum), not zero; the suite was fixed, not the service. A cancel without a reversal journal would have stranded a hold — surfaced by the suite itself.

### Evidence (English)
10/10 sweep/events tests on PGlite: one versioned event per transition; refused transitions leave no event; contract payloads without holder data; monotone seq; **cancel of submitted-stale with the obligation restored exactly**; **in_transit-stale escalation-only with state untouched**; one open escalation per payout; bounded batch; age alerting. Full suite: **86/86 green** (10 + 11 API + 13 domain + 52 prior) — no regression.

### Remaining (English)
Scheduler integration + `oldestStuck()` as an alert metric; three-way reconciliation resolving unknowns (read-only); scope-level checker authorization; event relay to a broker (V3 contract).
