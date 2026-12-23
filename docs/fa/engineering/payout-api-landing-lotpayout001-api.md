# LOT-PAYOUT-001-API — Payout HTTP Surface

**شناسه سند:** LOT-PAYOUT-001-API | **نسخه:** 1.0.0 | **وضعیت:** سطح HTTP payout فرود آمد (مجموعه ۱۱تستی، ۷۶/۷۶ کل) | **تاریخ:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-API را پوشش می‌دهد: سطح HTTP دامنه‌ی payout روی Fastify — هم‌قرارداد با اسکلت پلتفرم (tenant فقط از session راستی‌آزمایی‌شده، schema validation روی همه‌ی مسیرها، fail-closed)، با orchestration ژورنال اتمیک در سرویس.

### مبانی تحقیق (دیپ‌سرش، دسامبر ۲۰۲۶ — ادامه‌ی سری payout)
- **اتمیک بودن گذار + رویداد** (paymentsmastery 2026-12): «در همان تراکنش، ردیف تاریخچه و رویداد outbox نوشته می‌شوند» — تلاشِ هم‌زمان با conditional update؛ یک retry نباید اکشن بیزینسی را تکرار کند (کلید idempotency obligation-مشتق، نه per-request).
- **مدل obligation-instruction-outcome** (formance 2026-12): کلید idempotency از تعهد مشتق می‌شود؛ برگشت به‌عنوان تراکنش جدید کنار اصلی (تاریخچه immutable می‌ماند).
- **خطای uncertain submission** (guardian.security 2026-12 checklist): drill تایم‌اوت → lookup با مرجع نگه‌داشته‌شده، payouts حل‌نشده held، جلوگیری از اجرای دوباره.
- **الگوی pre-check + ON CONFLICT** (ادبیات idempotency 2026): INSERT شکست‌خورده تراکنش را abort می‌کند (25P02) پس SELECT بعد از شکست ناممکن است — کلید طبیعی pre-check و سپس INSERT اتمیک با ON CONFLICT DO NOTHING و حل مسابقه‌ی pre-check.

### آنچه فرود آمد
- **سرویس** (`platform/src/payout/service.ts`): تنها جایی که گذارهای lifecycle با ژورنال‌های پولی ترکیب می‌شوند — همه در **همان تراکنش**: hold در submit (Dr payable / Cr clearing — گیت V5 رد می‌کند و کل تراکنش rollback، پس payout هرگز بدون بودجه submitted نمی‌شود)، تسویه در settle (Dr clearing / Cr cash)، معکوس در fail (بازگرداندن دقیق تعهد)، باز-اعتبار در return (تراکنش جدید کنار اصلی). کلیدهای idempotency ژورنال از obligation مشتق می‌شوند (`payout:{id}:{phase}`). Product scope fail-closed (فقط affiliate_agent | lottery). createDestination/createPayout با pre-check + ON CONFLICT و حل مسابقه.
- **مسیرها** (`platform/src/payout/routes.ts`): POST `/payout/destinations` (201؛ تکرار مشابه → 200 duplicate)، POST `/payout/destinations/:id/events`، GET destinations/:id، POST `/payout/instructions`، POST `/payout/instructions/:id/events`، GET instructions/:id. actor = subject خام session (کلاینت نمی‌تواند actor دیگری بفرستد)؛ نگاشت خطای دامنه به 409/422/403 — هرگز 500 خام.
- **سرور** (`platform/src/server.ts`): گزینه‌ی `authenticatedPlugins` — contextهای محدود مسیرهایشان را **داخل scope احراز‌شده** ثبت می‌کنند (tenant hook + request.tenant اعمال می‌شود؛ ثبت سطح بالا که resolution فقط-session را دور می‌زد، مسدود).
- **مجموعه‌ی منفی** (`platform/test/payout.api.test.ts`) — ۱۱/۱۱: 401 بدون/با توکن نامعتبر؛ 403 برای scope پلتفرم؛ 201/200 duplicate مقصد؛ 409 تأیید قبل از verify؛ 201/200 duplicate instruction؛ **maker-checker روی HTTP (409)**؛ چرخه‌ی کامل با ترازنامه‌ی دقیق (ack ≠ paid: settle از submitted با 409 ماشین، settle بدون trace_ref با 422)؛ submit بدون بودجه → 422 و payout در approved می‌ماند (rollback اتمیک)؛ unknown-outcome بازگرداندن تعهد؛ return بعد از settle با revoke خودکار مقصد؛ 400 بدنه‌ی بد بدون تماس دامنه.

### شواهد
۱۱/۱۱ تست API روی app واقعی Fastify + توابع دامنه‌ی V6 روی PGlite. مجموعه‌ی کامل: **۷۶/۷۶ سبز** (۱۱ API + ۱۳ دامنه + ۵۲ قبلی) — بدون رگرسیون. عیوب در مسیر رفع شدند: ثبت مسیر خارج از scope احراز‌شده (کپسوله‌سازی Fastify)؛ abort تراکنش PGlite پس از unique-violation → الگوی pre-check + ON CONFLICT؛ نگاشت‌های وضعیت دقیق.

### باقی‌مانده (اسلایس بعدی)
- رویدادهای outbox اختصاصی payout برای consumerها؛ sweeper باز-ارسال submittedهای قدیمی؛ آشتی‌دهی سه‌سویه؛ محدودسازی scope-level (چه session‌هایی مجاز به رویدادهای checker هستند) به‌عنوان سخت‌سازی بعدی.

## English

### Scope (English)
The LOT-PAYOUT-001-API slice: the payout domain's HTTP surface on Fastify — contract-identical with the platform skeleton (tenant only from the verified session, schema validation on every route, fail-closed), with atomic journal orchestration in the service.

### Research basis (December 2026 — payout series continuation)
- **Transition + event atomicity** (paymentsmastery 2026-12): "in the same transaction, write the history row and the outbox event"; a retry must not repeat the business action (obligation-derived idempotency key).
- **Obligation-instruction-outcome model** (formance 2026-12): idempotency keys derive from the obligation; returns are new postings beside the original.
- **Uncertain submission handling** (guardian.security 2026-12): timeout drill → lookup by a retained reference, unresolved payouts held, duplicate execution prevented.
- **Pre-check + ON CONFLICT pattern** (2026 idempotency literature): a failed INSERT aborts the transaction (25P02), so a post-failure SELECT is impossible — pre-check the natural key, then INSERT atomically with ON CONFLICT DO NOTHING, resolving the pre-check race.

### What landed (English summary)
- **Service** (`platform/src/payout/service.ts`): the ONLY place lifecycle transitions compose with money journals — all in the SAME transaction: hold at submit (the V5 gate rejects and the whole transaction rolls back), settlement at settle, reversal at fail, re-credit at return. Journal idempotency keys derive from the obligation (`payout:{id}:{phase}`). Product scope fail-closed.
- **Routes** (`platform/src/payout/routes.ts`): destinations (create 201 / duplicate 200, events, read) and instructions (create 201 / duplicate 200, events, read). actor = the raw session subject; domain errors map to 409/422/403 — never a bare 500.
- **Server** (`platform/src/server.ts`): `authenticatedPlugins` — bounded contexts register routes INSIDE the authenticated scope; top-level registration bypassing session-only resolution is blocked.
- **Negative suite** — 11/11: 401 fail-closed; 403 platform scope; destination/instruction duplicates; 409 approve-before-verify; maker-checker over HTTP; full lifecycle with exact balances (ack ≠ paid); submit unfunded → 422 with atomic rollback; unknown-outcome restore; return auto-revoke; 400 bad body.

### Evidence (English)
11/11 API tests on the real Fastify app + the V6 domain functions on PGlite. Full suite: **76/76 green** (11 API + 13 domain + 52 prior) — no regression. In-flight fixes: route registration outside the authenticated scope (Fastify encapsulation); PGlite tx abort after unique-violation → pre-check + ON CONFLICT; precise status mappings.

### Remaining (English)
Dedicated payout outbox event types; sweeper for stale submitted payouts; three-way reconciliation; scope-level authorization (which sessions may act as checker) as the next hardening step.
