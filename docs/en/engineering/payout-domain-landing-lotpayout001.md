# LOT-PAYOUT-001 Payout Domain — Baseline

**Document ID:** LOT-PAYOUT-001-IMPL | **Version:** 1.0.0 | **Status:** Payout domain baseline landed (V6 + 13-test suite) | **Date:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001 را پوشش می‌دهد: دامنه‌ی payout روی ابتدایی‌های لجر (V2/V5) — مدل سه‌شیءای تعهد/دستور/نتیجه، ماشین حالت به‌عنوان داده، allowlist مقصد default-deny، maker-checker، binding مقصد، مدیریت unknown-outcome، و الزام سخت‌سازی V5.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **مدل سه‌شیءای** (Formance «Payout APIs — ledger-first design», 2026-12): payout سه شیء متمایز است — تعهد فروشنده (payable)، دستور payout (رزرو با یک مرجع که همه‌ی سیستم‌ها اکو می‌کنند)، نتیجه (settled/failed/returned). یکی‌کردن آن‌ها تفاوت «رزروشده» و «تسویه‌شده» را پنهان می‌کند. کلید idempotency از تعهد مشتق می‌شود، نه per-request.
- **جدول گذار payout** (paymentsmastery, 2026-12): جدول گذار هم‌زمان مشخصات، ورودی تست و مستندات است؛ هر گذار گارد و رویداد نام‌دار دارد؛ حالت‌های پایانی گذار خروجی ندارند مگر استثنای مستند؛ `paid` نهایی نیست (برگشت ACH بعد از موفق‌به‌نظررسیدن می‌رسد) پس `returned` از `settled` باید قابل‌دسترسی باشد؛ نتیجه‌ی نامعلوم وجوه را held نگه می‌دارد — هرگز failure نیست.
- **کنترل‌های برداشت** (guardian.security, 2026-11): maker-checker — سازنده‌ی payout نمی‌تواند تأییدکننده‌اش باشد؛ مقصد به تأیید bind می‌شود و هرگز دستوری که مقصدش با تأییدش فرق دارد اجرا نمی‌شود (SFC 10.10(f))؛ مسیرهایی که policy را دور می‌زنند وجود ندارند.
- **کنترل‌های تأیید** (lumx, 2026-11): تأیید باید منقضی شود؛ هر ویرایش بعدی درخواست را به حالت requested برمی‌گرداند؛ تغییر جزئیات گیرنده = گیرنده‌ی جدید با تأیید تازه (کنترل BEC)؛ تأیید «نتیجه» است نه کوتیشن.
- **allowlist** (stablerail, 2026-06): پیش‌فرض deny؛ مالکیت بیرون از درخواست پرداخت راستی‌آزمایی می‌شود؛ آدرس تأییدشده همیشه rescreen می‌شود؛ تأیید منقضی/بازبینی دوره‌ای.

### آنچه فرود آمد
- **مهاجرت V6** (`platform/db/migrations/V6__payout_domain_baseline.sql`) — هم‌قرارداد با V2/V5 (RLS با GUC، جدول گذار append-only با trigger تغییرناپذیری، NUMERIC(38,0)، outbox از طریق post_journal):
  - `ledger_accounts` قید سخت‌سازی: حساب‌های `PAYOUT*` هرگز با گیت باز (`allow_negative_balance=true`) ساخته نمی‌شوند — الزام ثبت‌شده‌ی LOT-OPS-008 اکنون در سطح DB قابل‌انکار نیست؛
  - `payout_destinations` + تاریخچه‌ی گذار append-only: allowlist default-deny با fingerprint SHA-256؛ verify → approve؛ تغییر جزئیات fingerprint را می‌چرخاند و به `pending_verification` برمی‌گرداند؛
  - `payout_instructions` (سه‌شیءای: تعهد در لجر، دستور در این جدول، نتیجه در گذارها) + `payout_approvals` (binding مقصد/مبلغ/ارز + expires_at)؛
  - جدول‌های قواعد گذار در `private` (ماشین به‌عنوان داده) برای instruction و destination؛ حالت‌های پایانی گذار خروجی ندارند مگر استثنای مستند `settled → returned`؛
  - `apply_payout_transition` (SECURITY DEFINER، مالک ledger_owner، توسط پالیسی‌های GUC-محور محدود به tenant): maker-checker (رد تأیید توسط requester)، binding مقصد در approve/submit/ack/settle، انقضای تأیید، settle نیازمند `trace_ref` (ack = paid نیست)، return نیازمند `return_ref` و مقصد را خودکار revoke می‌کند تا باز-راستی‌آزمایی شود؛
  - گارد insert مستقیم: executor فقط می‌تواند درخواست در `requested` بدون تأییدکننده بسازد و مقصد در `pending_verification` ثبت کند — هیچ دست‌کاری حالت اولیه‌ای ممکن نیست.
- **مجموعه‌ی منفی** (`platform/test/payout.domain.test.ts`) — ۱۳/۱۳: allowlist و رد تأیید بدون verify؛ رد رویدادهای خارج از جدول گذار؛ maker-checker؛ binding مقصد (تغییر BEC بعد از تأیید → همه‌ی مراحل پولی رد می‌شوند)؛ انقضای تأیید؛ submit بدون تأیید؛ مسیر کامل + حرکت لجر (hold در submit، settle با trace_ref؛ ack ≠ paid)؛ **گیت کفایت V5 روی تعهد** (hold بالای payable رد می‌شود — payout هرگز submitted نمی‌شود)؛ unknown-outcome (fail از in_transit → برگرداندن معکوس دقیق payable)؛ return بعد از settle (payable باز-اعتبار، مقصد خودکار revoked)؛ گذار هم‌روند روی یک payout (دقیقاً یک برنده)؛ بین‌tenant؛ قید سخت‌سازی PAYOUT*.

### یافته‌ی طراحی ثبت‌شده (صادقانه)
حساب in-transit باید credit-positive (`balance_sign = -1`) مدل شود — ژورنال hold موجودی clearing را به سمت credit می‌برد و گیت V5 (درست) ژورنال معکوس را می‌بندد. این ناسازگاری مدل asset-style در طراحی اولیه توسط خود مجموعه‌ی منفی آشکار شد — یعنی گیت دارد کار می‌کند. همچنین تعهد payable باید gate-protected باشد (`allow_negative=false`, sign −1): دقیقاً تعریف گیت کفایت payout در جهت بستانکار.

### شواهد
۱۳/۱۳ تست دامنه‌ی payout روی معناشناسی واقعی PostgreSQL (PGlite). مجموعه‌ی کامل: **۶۵/۶۵ سبز** (tsc strict + node --test). عیوب هارنس در مسیر رفع شدند: pgcrypto در PGlite نیست → sha256 هسته؛ `RETURNING destination_id` با `.id` ناهم‌ستون بود → تصحیح؛ `-0` در strict-equal نرمالیز شد.

### باقی‌مانده (اسلایس بعدی)
- رویدادهای outbox اختصاصی payout برای consumerها (فعلاً رویداد پول از post_journal می‌آید)؛
- ادغام sweeper با کارگر outbox موجود (باز-ارسال submittedهای قدیمی)؛
- آشتی‌دهی سه‌سویه (لجر/گزارش PSP/صورت بانک) به‌عنوان دامنه‌ی مستقل؛
- API سطح HTTP روی دامنه (Fastify routes) + تأیید نهایی مالک برای rails واقعی.

## English

### Scope
This record implements the engineering slice of the **LOT-PAYOUT-001** finance contract (`finance/payout-withdrawal-contract.md`, Proposed) — it does not supersede that contract and does not approve any provider, jurisdiction or real-money flow.

This record covers the LOT-PAYOUT-001 slice: the payout domain on the ledger primitives (V2/V5) — the obligation/instruction/outcome model, the machine-as-data state machine, a default-deny destination allowlist, maker-checker, destination binding, unknown-outcome handling, and the V5 hardening mandate.

### Research basis (deep search, December 2026)
- **Three-object model** (Formance "Payout APIs — ledger-first design", 2026-12): a payout is three distinct objects — the seller obligation (payable), the payout instruction (a reservation under one reference every downstream system echoes), and the outcome (settled/failed/returned). Collapsing them hides the difference between reserved and settled. Idempotency keys derive from the obligation, never per-request.
- **Payout transition table** (paymentsmastery, 2026-12): the transition table is the specification, the test input and the documentation; every transition has a guard and a named event; terminal states have no outgoing transitions except documented exceptions; `paid` is NOT final (ACH returns arrive after a payout looked successful) so `returned` must be reachable from `settled`; unknown outcome keeps funds held — never a failure.
- **Withdrawal controls** (guardian.security, 2026-11): maker-checker — whoever creates a payout cannot approve it; bind the destination to the approval and never execute an instruction whose destination differs from the approved one (SFC 10.10(f)); no path may bypass the policy.
- **Approval controls** (lumx, 2026-11): the approval must expire; any later edit sends the request back to requested; changed payee details = a new payee needing fresh approval (the BEC control); approve the outcome, not the quote.
- **Allowlist** (stablerail, 2026-06): default-deny; ownership verified outside the payment request; approved addresses still get rescreened; approvals expire / periodic review.

### What landed
- **V6 migration** (`platform/db/migrations/V6__payout_domain_baseline.sql`) — contract-identical with V2/V5 (GUC-scoped RLS, append-only transition tables with immutability triggers, NUMERIC(38,0), outbox via post_journal):
  - a `ledger_accounts` hardening constraint: `PAYOUT*` accounts can never be created gate-open (`allow_negative_balance=true`) — the LOT-OPS-008 recorded requirement is now DB-enforced;
  - `payout_destinations` + append-only transition history: default-deny allowlist with a SHA-256 fingerprint; verify → approve; detail changes rotate the fingerprint and return to `pending_verification`;
  - `payout_instructions` (three-object: obligation in the ledger, instruction in this table, outcome in the transitions) + `payout_approvals` (destination/amount/currency binding + expires_at);
  - transition-rule tables in `private` (machine as data) for both aggregates; terminal states have no outgoing transitions except the documented `settled → returned`;
  - `apply_payout_transition` (SECURITY DEFINER, owned by ledger_owner, tenant-confined by the GUC-scoped owner policies): maker-checker (requester cannot approve), destination binding on approve/submit/ack/settle, approval expiry, settle requires `trace_ref` (ack ≠ paid), return requires `return_ref` and auto-revokes the destination until re-verified;
  - a direct-insert guard: the executor can only create `requested` instructions with no approver and `pending_verification` destinations — no initial-state hand-picking.
- **Negative suite** (`platform/test/payout.domain.test.ts`) — 13/13: allowlist ordering and unverified-approval rejection; out-of-table event rejection; maker-checker; destination binding (a BEC-style post-approval change refuses every later money step); approval expiry; submit without approval; the full path + ledger movement (hold at submit, settle with trace_ref; ack ≠ paid); **the V5 sufficiency gate on the obligation** (a hold above the payable is rejected — the payout never enters submitted); unknown-outcome (fail from in_transit → the reversal restores the payable exactly); return after settle (payable re-credited, destination auto-revoked); concurrent transitions on one payout (exactly one winner); cross-tenant; the PAYOUT* hardening constraint.

### Design finding (recorded honestly)
The in-transit account must be modelled credit-positive (`balance_sign = -1`) — the hold journal takes the clearing balance to the credit side and the V5 gate (correctly) rejects the mirrored asset-style journal. The initial asset-style inconsistency was exposed by the negative suite itself — i.e. the gate works. Likewise the payable obligation must be gate-protected (`allow_negative=false`, sign −1): exactly the payout sufficiency gate on the credit side.

### Evidence
13/13 payout-domain tests on real PostgreSQL semantics (PGlite). Full suite: **65/65 green** (tsc strict + node --test). Harness defects fixed along the way: pgcrypto is unavailable in PGlite → core sha256; `RETURNING destination_id` read with the wrong column name → corrected; `-0` normalized for strict-equal.

### Remaining (next slice)
- dedicated payout outbox event types for consumers (money events already flow via post_journal);
- sweeper integration with the existing outbox worker (resubmit stale submitted payouts);
- three-way reconciliation (ledger / PSP reports / bank lines) as its own domain;
- an HTTP API surface over the domain (Fastify routes) + owner sign-off for real rails.
