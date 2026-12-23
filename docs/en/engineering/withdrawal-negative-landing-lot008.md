# LOT-008 Withdrawal-Path Negative Tests — Sufficiency Gate (LOT-PAYOUT-001 Precondition)

**Document ID:** LOT-OPS-008 | **Version:** 1.0.0 | **Status:** Withdrawal-path negative suite + DB-level sufficiency gate landed | **Date:** 2026-12-23

## English

### Scope
This record covers the LOT-008 slice: the LOT-PAYOUT-001 precondition — the withdrawal-path attack matrix proven negative on real PostgreSQL semantics, and the **V5 database-level sufficiency gate** that the attack matrix exposed as missing.

### The finding this slice closes (recorded honestly)
A code-level analysis of `post_journal` (V2) during test design found that it validates per-currency balancing, account availability, two-layer idempotency and immutability — but has **no balance-sufficiency gate**: a single withdrawal could overdraw an account outright, and two concurrent withdrawals against one balance could both succeed under READ COMMITTED (the classic double-spend race the research literature describes verbatim). This is precisely the finding class the repo governance exists to surface **before** payout-domain work, and it is now closed at the database level, not by an application check.

### Research basis (deep search, November–December 2026)
- **Attack matrix** (guardian.security withdrawal-pipeline review, 2026-11): test like an attacker — overdraw, parallel withdrawals against one balance, split-a-large-payout, destination change after approval, call-the-signer-directly; each stage must fail closed.
- **Conditional/serialized balance checks at the target** (errna CTO ledger guide, 2026-11): "reading a balance, comparing it in application code, then writing it back is not compare-and-swap"; two concurrent orders that both pass a check-then-act read are the root cause class; non-negative invariants belong to the data store.
- **Writer serialization with deterministic lock order** (harshmittal.dev, katinterview patterns, 2026): lock the debited account rows in a fixed id order so opposite transfers cannot deadlock; a database-level `CHECK (balance >= 0)`-equivalent is the final safety net.
- **Statement-level atomicity + replay semantics** (errna, sysdesignprep, majormatters 2026): a poisoned leg must roll back the whole statement; a genuine client replay resends the same logical identity (idempotency key + effect identity), and payload-hash binding rejects key reuse with changed content.
- **Unknown outcome ≠ failure** (errna lifecycle table): funds stay held; reconciliation resolves — recorded for the LOT-PAYOUT-001 domain design (out of scope for this slice).

### What landed
- **V5 migration** (`platform/db/migrations/V5__withdrawal_sufficiency_gate.sql`):
  - `ledger_accounts.allow_negative_balance` (default **TRUE** — the gate is opt-in/inert for accounts that do not opt in, so every landed test and flow stays byte-identical; **LOT-PAYOUT-001 requires payout-facing accounts to set FALSE** — recorded as a hardening requirement, not silently flipped) and `balance_sign` (+1 debit-positive asset-like, −1 credit-positive liability-like customer balances, CHECK-constrained);
  - a statement-level AFTER INSERT trigger on `ledger_lines` with a transition table: acquires transaction-scoped advisory locks per affected protected account **in one deterministic global order** (writers to the same account serialize; different accounts stay fully parallel), then re-derives each affected protected account's balance from the append-only lines and rejects the whole statement when `sign × derived < 0`;
  - SECURITY INVOKER (no privilege escalation), advisory locks need no table grants — executor privilege surface unchanged, verified by the negative suite; trigger owned by `ledger_owner`.
- **Negative suite** (`platform/test/withdrawal.negative.test.ts`) — the attack matrix, proven: (1) single overdraw rejected at DB level, balance untouched; (2) **concurrent double-spend: two parallel 80-vs-100 withdrawals → exactly one winner**, derived balance never negative; (3) an overdrawn leg poisons the whole statement (atomicity — both legs rolled back); (4) genuine replay (same key + same effect/source identity) returns the same journal with `duplicate: true`, no double-post; (5) same key with changed amount rejected (payload binding); (6) cross-tenant posting rejected; (7) opt-out accounts stay gate-inert (behaviour byte-identical to pre-V5); (8) liability-style accounts (sign −1) gate on the credit side; (9) per-currency balancing invariant intact.
- **Test-harness defect found and fixed**: manual `BEGIN/COMMIT` on one session interleaves statements and cannot model concurrent transactions — the suite now uses `db.transaction()` so concurrent posts serialize as real transactions; and a genuine replay resends the same effect/source identity (the fingerprint binds them).

### Evidence
9/9 withdrawal-negative tests on real PostgreSQL semantics via PGlite. Full suite: **52/52 green** (`tsc` strict + `node --test`). The live DORA collector and the credential-broker suite remain green (no behavioural change for opt-out accounts — by design).

### Evidence discipline
All evidence remains synthetic-only (PGlite and node:test). No production system, real partner, real money flow, deployment or external database was accessed.

### Remaining for LOT-PAYOUT-001 (the actual payout domain, next)
- Payout accounts MUST be provisioned with `allow_negative_balance = false` (V5 hardening requirement, now a domain prerequisite);
- clearing-account routing (available → held → clearing → settlement lifecycle), maker-checker approval, destination binding, unknown-outcome handling and three-way reconciliation — per the recorded research basis;
- `dora:failed`/`dora:rework` labels apply to payout PRs per the LOT-OPS-007 convention.

## فارسی

### دامنه
این سجل اسلایس LOT-008 را پوشش می‌دهد: پیش‌نیاز LOT-PAYOUT-001 — ماتریس حمله‌ی مسیر برداشت با معناشناسی واقعی PostgreSQL منفی اثبات شد، و **گیت کفایت در سطح دیتابیس (V5)** که ماتریس حمله غیابتش را آشکار کرد.

### یافته‌ای که این اسلایس می‌بندد (صادقانه ثبت‌شده)
تحلیل کد `post_journal` (V2) در حین طراحی تست‌ها نشان داد که توازن ارزی، موجودیت حساب، idempotency دومرحله‌ای و تغییرناپذیری را اعتبارسنجی می‌کند اما **هیچ گیت کفایت موجودی ندارد**: یک برداشت منفرد می‌توانست حساب را مستقیماً overdraft کند و دو برداشت هم‌روند علیه یک موجودی می‌توانستند هر دو موفق شوند در READ COMMITTED (مسابقه‌ی double-spend کلاسیک که ادبیات تحقیق عیناً توصیف می‌کند). این دقیقاً همان کلاس یافته‌ای است که حاکمیت ریپو برای آشکارسازی **قبل از** کار دامنه‌ی payout وجود دارد و اکنون در سطح دیتابیس بسته شده، نه با یک چک سطح اپلیکیشن.

### مبانی تحقیق (دیپ‌سرچ، نوامبر–دسامبر ۲۰۲۶)
- **ماتریس حمله** (بررسی pipeline برداشت guardian.security، 2026-11): مثل یک مهاجم تست کنید — overdraft، برداشت‌های موازی علیه یک موجودی، تقسیم پرداخت بزرگ، تغییر مقصد بعد از تأیید، فراخوانی مستقیم امضاکننده؛ هر مرحله باید fail-closed باشد.
- **چک‌های شرطی/سریالیز‌شده در هدف** (راهنمای CTO لجر errna، 2026-11): «خواندن موجودی، مقایسه در کد اپلیکیشن و نوشتن مجدد، compare-and-swap نیست»؛ دو سفارش هم‌روند که هر دو از یک خواندن check-then-act عبور کنند کلاس ریشه‌ای است؛ ناورنایی نامنفی متعلق به data store است.
- **سریالیزاسیون نویسنده با ترتیب قفل قطعی** (الگوهای harshmittal.dev و katinterview، ۲۰۲۶): قفل ردیف‌های حساب بدهکار با ترتیب id ثابت تا انتقال‌های مخالف deadlock نشوند؛ معادل `CHECK (balance >= 0)` در دیتابیس تور ایمنی نهایی است.
- **اتمیک بودن سطح statement + معناشناسی replay** (errna، sysdesignprep، majormatters ۲۰۲۶): یک leg آلوده باید کل statement را rollback کند؛ replay واقعیِ کلاینت همان هویت منطقی را دوباره می‌فرستد (کلید idempotency + هویت effect) و binding هش payload، reuse کلید با محتوای تغییر‌یافته را رد می‌کند.
- **نتیجه‌ی نامعلوم ≠ شکست** (جدول lifecycle سایکل errna): وجوه held می‌مانند؛ آشتی‌دهی حل می‌کند — برای طراحی دامنه‌ی LOT-PAYOUT-001 ثبت شد (خارج از دامنه‌ی این اسلایس).

### آنچه فرود آمد
- **مهاجرت V5** (`platform/db/migrations/V5__withdrawal_sufficiency_gate.sql`):
  - `ledger_accounts.allow_negative_balance` (پیش‌فرض **TRUE** — گیت opt-in است و برای حساب‌های بدون opt-in بی‌اثر، پس همه‌ی تست‌ها و جریان‌های فرود‌یافته بایت‌به‌بایت یکسان می‌مانند؛ **LOT-PAYOUT-001 الزام می‌کند حساب‌های رو-به-payout با FALSE ساخته شوند** — به‌عنوان الزام سخت‌سازی ثبت شد، نه تغییر بی‌صدا) و `balance_sign` (+1 بدهکار-مثبت asset-like، −1 بستانکار-مثبت موجودی مشتری liability-like، با CHECK)؛
  - trigger سطح statement روی `ledger_lines` با جدول transition: قفل‌های advisory مربوط به تراکنش به‌ازای هر حساب محافظت‌شده‌ی متأثر **در یک ترتیب قطعی سراسری** می‌گیرد (نویسنده‌های هم‌حساب سریالیز می‌شوند؛ حساب‌های متفاوت کاملاً موازی می‌مانند)، سپس موجودی هر حساب محافظت‌شده‌ی متأثر را از خطوط append-only بازمشتق می‌کند و کل statement را وقتی `sign × derived < 0` رد می‌کند؛
  - SECURITY INVOKER (بدون ارتقای دسترسی)، قفل‌های advisory به grant جدول نیاز ندارند — سطح دسترسی executor تغییر نکرده، با مجموعه‌ی منفی راستی‌آزمایی شد؛ trigger متعلق به `ledger_owner`.
- **مجموعه‌ی منفی** (`platform/test/withdrawal.negative.test.ts`) — ماتریس حمله، اثبات‌شده: (۱) overdraft منفرد در سطح DB رد می‌شود، موجودی دست‌نخورده؛ (۲) **double-spend هم‌روند: دو برداشت موازی ۸۰-در-برابر-۱۰۰ → دقیقاً یک برنده**، موجودی مشتق هرگز منفی نمی‌شود؛ (۳) leg آلوده کل statement را مسموم می‌کند (اتمیک بودن — هر دو leg rollback)؛ (۴) replay واقعی (همان کلید + همان هویت effect/source) همان ژورنال را با `duplicate: true` برمی‌گرداند، بدون پست دوباره؛ (۵) همان کلید با مبلغ تغییر‌یافته رد می‌شود (binding payload)؛ (۶) پست بین‌tenant رد می‌شود؛ (۷) حساب‌های opt-out بی‌اثر می‌مانند (رفتار بایت‌به‌بایت مثل pre-V5)؛ (۸) حساب‌های liability-style (sign −1) در سمت بستانکار گیت می‌خورند؛ (۹) ناورنایی توازن ارزی سالم.
- **عیب هارنس تست پیدا و رفع شد**: `BEGIN/COMMIT` دستی روی یک session جملات را درهم‌تنیده می‌کند و نمی‌تواند تراکنش‌های هم‌روند را مدل کند — مجموعه اکنون از `db.transaction()` استفاده می‌کند تا پست‌های هم‌روند به‌عنوان تراکنش واقعی سریالیز شوند؛ و replay واقعی همان هویت effect/source را دوباره می‌فرستد (fingerprint آن‌ها را می‌بندد).

### شواهد
۹/۹ تست منفی برداشت با معناشناسی واقعی PostgreSQL روی PGlite. مجموعه‌ی کامل: **۵۲/۵۲ سبز** (`tsc` strict + `node --test`). collector زنده‌ی DORA و مجموعه‌ی credential-broker سبز می‌مانند (بدون تغییر رفتاری برای حساب‌های opt-out — طبق طراحی).

### انضباط شواهد
همه‌ی شواهد فقط سنتتیک است (PGlite و node:test). هیچ سیستم تولیدی، شریک واقعی، جریان پول واقعی، استقرار یا دیتابیس بیرونی در دسترس یا استفاده نبوده.

### باقی‌مانده برای LOT-PAYOUT-001 (خود دامنه‌ی payout، بعدی)
- حساب‌های payout الزاماً با `allow_negative_balance = false` provision می‌شوند (الزام سخت‌سازی V5، اکنون پیش‌نیاز دامنه)؛
- مسیریابی حساب clearing (چرخه‌ی available → held → clearing → settlement)، تأیید maker-checker، binding مقصد، مدیریت unknown-outcome و آشتی‌دهی سه‌سویه — طبق مبانی تحقیق ثبت‌شده؛
- برچسب‌های `dora:failed`/`dora:rework` طبق قرارداد LOT-OPS-007 به PRهای payout اعمال می‌شوند.
