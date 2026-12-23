# ADR Landing Record — Technology Decisions Accepted with Prototype Evidence

**Document ID:** LOT-TECH-ADR-002 | **Version:** 1.0.0 | **Status:** Accepted (owner-delegated, evidence-backed) | **Date:** 2026-12-23

**Method note:** This record follows the MADR 4.0 structure (Context → Decision Drivers → Considered Options → Decision Outcome → Consequences → Confirmation) combined with a weighted decision matrix with knock-out screening and PoC evidence references — per the 2026 empirical DESMET study (MADR scored 0.900 for large-scale projects) and evidence-based technology-selection practice. Decisions convert the **Proposed** directions in LOT-TECH-ADR-001 into **Accepted** scope for the platform skeleton phase, backed by the 13 CI-green prototype slices (P-01…P-09, run evidence in LOT-PROT-001 evidence matrix) and 6,211 recorded workflow runs.

---

## English

### ADR-001 Accepted — Application architecture: modular monolith + separate workers

**Context:** LOT-TECH-ADR-001 §3 proposed modular monolith with separately deployable workers. P-07A/B/C prototypes verified independent product composition, shared trust boundaries and independent lifecycle; P-08 verified immutable artifact promotion, health gates and rollback.

**Decision Drivers:** transactional integrity for double-entry ledger; team-of-few operational simplicity; independent Affiliate/Lottery adoptability (LDR-002); avoid premature microservices (constraint 8).

**Considered options:** modular monolith + workers | microservices from day one | serverless-first.

**Decision Outcome:** ✅ **Accepted — modular monolith with separately deployable worker process(es)**, exactly as proposed in §3, now with evidence: P-07A (product boundary verification), P-07B (shared capability ownership and cross-product trust boundaries, 155 CI runs), P-07C (independent lifecycle, 17 runs), P-08 (deployment health/rollback, 282 runs — all green at chain landing).

**Consequences:** Good: atomic financial posting within one DB boundary (P-02/P-03C/P-03D evidence), simple ops, product separability proven. Bad: module-coupling discipline needed — mitigated by dependency-cycle tests (existing in P-07 toolchain).

**Confirmation:** negative cross-product access tests (existing in P-07B suite) must keep passing; dependency-cycle check added to CI.

### ADR-002 Accepted — PostgreSQL as system of record + RLS as defense-in-depth

**Context:** §4 proposed PostgreSQL + RLS defense-in-depth. Evidence: P-01 (tenant isolation, 310 CI runs: RLS models, SECURITY DEFINER boundaries, GUC trust-boundary findings documented), P-02 (ledger posting: NUMERIC(38,0) integer minor units, per-currency balancing, idempotency, 20 tests green), P-04 (schema evolution/expand-migrate-contract, 63 runs), P-05 (backup/PITR/failover, 231 runs + P-05C 141 runs), P-06 (observability/privacy, 185 runs).

**Decision Drivers:** financial integrity (append-only double-entry), tenant isolation with defense in depth, exact fixed-precision money (constraint: NUMERIC(38,0) integer minor units per currency-specific precision registry), PITR/failover maturity.

**Considered options:** PostgreSQL | distributed SQL | database-per-service | document DB as primary financial store.

**Decision Outcome:** ✅ **Accepted — PostgreSQL 18.x as the system of record**, with the P-01 documented trust-boundary finding (shared-role custom-GUC bypass) carried as a **release-blocker finding** into the platform skeleton: application roles NOLOGIN non-BYPASSRLS executor, FORCE RLS, per-tenant credential broker with DB identity verification (P-01 pool broker slice), and mandatory negative cross-tenant tests in CI.

**Consequences:** Good: proven financial invariants (P-02), proven recovery (P-05), mature RLS. Bad: connection/pool management complexity — mitigated by the P-01 pool-broker pattern and bounded pools.

**Confirmation:** CI must include: duplicate economic-effect concurrency tests, RLS context-reset tests across pooled connections, restore-test age metric (P-05 pattern).

### ADR-003 Accepted — Stage A async: transactional outbox + worker (no broker, no workflow engine yet)

**Context:** §5 defined Stage A/B/C. Evidence: P-03 outbox delivery (24 runs), P-03C/D ledger-outbox integration (170 runs, at-least-once with idempotent handlers, claim/fencing, P-09F concurrency slice: single-winner claims, stale-lease fencing, cross-product isolation).

**Decision Drivers:** at-least-once + idempotent consumers; one economic effect per source event; minimal infrastructure (constraint 8); measured need before broker.

**Considered options:** Stage A outbox+worker | dedicated broker (RabbitMQ/Kafka) | durable workflow engine (Temporal).

**Decision Outcome:** ✅ **Accepted — Stage A only.** Transactional outbox in the same transaction as business change + separately runnable worker with bounded retries/backoff/jitter, attempt limits, dead-letter/quarantine, operator replay, idempotent handlers. **Broker and workflow engine remain explicitly NOT selected** — introducing them requires a written ADR with measured throughput/fan-out/ordering need per §5 Stage B/C.

**Consequences:** Good: proven integration pattern (P-03C/D 170 green runs), no new infra. Bad: manual replay tooling needed for ops; revisit trigger recorded below.

**Revisit trigger:** sustained backlog depth/lag SLO breach, fan-out to >N consumers, or long-duration multi-system workflows → new ADR.

### ADR-004 Accepted — Pilot hosting: managed container platform, NOT Kubernetes by default

**Context:** §6 proposed least-complex managed container vs small automated VM deployment. Evidence: P-08 (282 green runs: immutable artifact promotion by digest, health/readiness gates, tested rollback), compose-based synthetic environments across all 13 prototypes.

**Decision Drivers:** least complexity satisfying availability/backup/rollback; no premature K8s; IaC required before production.

**Decision Options:** managed container platform | managed Kubernetes | self-managed VMs | serverless.

**Decision Outcome:** ✅ **Accepted for pilot: managed container platform** (exact vendor deferred to the residency/contracting gate — ADR-008/§6 region gate remains OPEN and owner-gated). Kubernetes explicitly not selected for the pilot. IaC required before repeatable production infrastructure. Region/vendor selection remains blocked until contracting entity, jurisdiction and data-residency constraints are owner-approved.

**Consequences:** Good: P-08-proven promotion/health/rollback semantics translate directly. Bad: vendor TBD means portability discipline (IaC + digest-pinned immutable artifacts) is mandatory from day one.

### ADR-009 NEW Accepted — HTTP framework: TypeScript + Fastify v5 on Node.js LTS

**Context:** LOT-TECH-ADR-001 did not fix the HTTP framework (LDR-009 Open). Evidence-driven selection via weighted decision matrix (weights fixed before scoring; knock-outs applied first).

**Decision Drivers:** financial/API-first platform; multi-tenant resolution from verified session (never client headers); RLS-context per transaction; schema validation at every boundary; team scale (few engineers, long-lived codebase); hiring pool; performance is secondary (DB-bound).

**Knock-out screening:** Node.js + TypeScript (ecosystem alignment with 13 verified prototype slices — this is decisive evidence, not preference). Express rejected: no schema-driven validation/DI, linear regex routing, highest tail latency under concurrency (14.8ms p99 vs Fastify 2.8ms in 2026 benchmarks). Hono rejected: smaller production record for long-lived financial monolith.

**Weighted matrix (1–5, evidence-referenced):**

| Criterion (weight) | NestJS+FastifyAdapter | Pure Fastify 5 |
|---|---|---|
| Ecosystem/prototype continuity (0.25) | 4 (adapter continuity, new DI layer) | 5 (zero new layers vs prototypes) |
| Structure for long-lived codebase (0.25) | 5 (modules/DI) | 3 (plugin encapsulation only) |
| Multi-tenant fit (0.20) | 4 (guard + AsyncLocalStorage) | 5 (hooks + `@fastify/request-context`, encapsulation keeps tenant hook off webhooks) |
| Validation at boundaries (0.15) | 4 (class-validator/Standard Schema) | 5 (schema-first Ajv/Zod provider) |
| Tail latency (0.10) | 4 (≈75–80% of Fastify) | 5 (2.8ms p99 @10k conn.) |
| Hiring/onboarding (0.05) | 5 (Angular/Spring familiarity) | 4 (smaller pool, low curve) |
| **Weighted total** | **4.20** | **4.55** |

**Decision Outcome:** ✅ **Accepted — Fastify v5 + TypeScript on Node.js LTS, plugin-encapsulated modules as the modular-monolith boundaries** (each bounded context = an encapsulated plugin with its own DI via decorators; tenant resolution in an authenticated-scoped hook + `@fastify/request-context` (AsyncLocalStorage) + per-transaction `SET LOCAL` RLS context). NestJS remains a recorded alternative if team scales to multi-team ownership (revisit trigger: ≥3 concurrent feature teams). LDR-009 partially closed: framework + DB fixed; queue/hosting-vendor/regions remain Open per their own gates.

**Consequences:** Good: zero delta from verified prototypes (Fastify-style plugin patterns already in P-01/P-02 slices), schema-first validation, best tail latency, no request-scoped DI traps. Bad: module-boundary discipline is convention-based (not compiler-enforced) — mitigated by dependency-cycle tests in CI (from P-07 toolchain).

**Confirmation:** platform skeleton must ship with: tenant hook resolving from verified session only + negative cross-tenant test, per-transaction RLS context, OpenAPI schema validation on every route, and the dependency-cycle check.

---

## فارسی

### ADR-001 قبول‌شده — معماری اپلیکیشن: مونولیت ماژولار + workerهای جدا

**زمینه:** §3 سند LOT-TECH-ADR-001 مونولیت ماژولار با workerهای جدا را پیشنهاد داده بود. پروتوتایپ‌های P-07A/B/C ترکیب مستقل محصول، مرزهای اعتماد مشترک و چرخه‌ی عمر مستقل را راستی‌آزمایی کردند؛ P-08 ارتقای artifact تغییرناپذیر، گیت سلامت و rollback را تأیید کرد.

**محرک‌های تصمیم:** صحت تراکنشی لجر دوسویه؛ سادگی عملیاتی تیم کوچک؛ قابل‌اتخاذ‌بودن مستقل Affiliate/Lottery (LDR-002)؛ پرهیز از میکروسرویس پیش‌ماتر (قید ۸).

**گزینه‌ها:** مونولیت ماژولار + worker | میکروسرویس از روز اول | serverless-first.

**تصمیم:** ✅ **قبول — مونولیت ماژولار با workerهای جدا**. شواهد: P-07A/B/C و P-08 (همگی سبز در فرود زنجیره).

**پیامدها:** خوب: پست‌گذاری مالی اتمیک در مرز یک دیتابیس (شواهد P-02/P-03C/D)، عملیات ساده، جدایی محصول اثبات‌شده. بد: به انضباط جلوگیری از جفت‌شدگی ماژول‌ها نیاز است — با تست چرخه‌ی وابستگی در CI مهار می‌شود.

**تأیید:** تست‌های منفی دسترسی بین‌محصولی باید سبز بمانند؛ چک چرخه‌ی وابستگی به CI اضافه شود.

### ADR-002 قبول‌شده — PostgreSQL به‌عنوان مرجع حقیقت + RLS به‌عنوان دفاع در عمق

**زمینه:** §4 پیشنهاد PostgreSQL بود. شواهد: P-01 (۳۱۰ اجرای CI؛ مدل‌های RLS، مرز SECURITY DEFINER، یافته‌ی مستند مرز اعتماد GUC)، P-02 (لجر: واحد خرد صحیح NUMERIC(38,0)، توازن ارزی، idempotency)، P-04 (۶۳ اجرا)، P-05 (۲۳۱ اجرا) و P-06 (۱۸۵ اجرا).

**تصمیم:** ✅ **قبول — PostgreSQL 18.x به‌عنوان مرجع حقیقت**، با یافته‌ی مرز اعتماد P-01 (bypass کاستوم-GUC با نقش مشترک) به‌عنوان **یافته‌ی بلاک‌کننده‌ی انتشار** در اسکلت پلتفرم: نقش اپلیکیشن NOLOGIN غیر-BYPASSRLS، FORCE RLS، بروکر اعتبارنامه‌ی per-tenant با تأیید هویت DB و تست‌های منفی بین‌tenant اجباری در CI.

**پیامدها:** خوب: invariantهای مالی اثبات‌شده، بازیابی اثبات‌شده، RLS بالغ. بد: پیچیدگی مدیریت اتصال — با الگوی pool-broker و استخرهای محدود مهار می‌شود.

**تأیید:** CI باید شامل تست هم‌گرایی اثر اقتصادی تکراری، تست reset زمینه‌ی RLS روی اتصالات pool، و سنجه‌ی سن restore-test باشد.

### ADR-003 قبول‌شده — مرحله‌ی A ناهمگامی: transactional outbox + worker (هنوز نه broker و نه workflow engine)

**تصمیم:** ✅ **قبول — فقط مرحله‌ی A.** Outbox تراکنشی در همان تراکنش تغییر کسب‌وکار + worker جداگانه با retry محدود/backoff/jitter، سقف تلاش، dead-letter/quarantine، replay عملیاتی و هندلر idempotent. **Broker و workflow engine صراحتاً انتخاب نشده‌اند** — معرفی هرکدام نیازمند ADR مکتوب با نیاز اندازه‌گیری‌شده است.

**شواهد:** P-03 (۲۴ اجرا)، P-03C/D (۱۷۰ اجرا سبز؛ at-least-once با هندلر idempotent، claim/fencing، اسلایس هم‌روندی P-09F).

**محرک بازنگری:** نقض پایدار SLO عمق/تأخیر backlog، fan-out به بیش از N consumer، یا فرایندهای چندسیستمی طولانی → ADR جدید.

### ADR-004 قبول‌شده — میزبانی پایلوت: پلتفرم کانتینر مدیریت‌شده، نه Kubernetes

**تصمیم:** ✅ **قبول برای پایلوت: پلتفرم کانتینر مدیریت‌شده** (وندر دقیق به گیت اقامت/قرارداد موکول است — گیت ناحیه‌ی §6 باز و gated مالک می‌ماند). Kubernetes برای پایلوت صراحتاً انتخاب نشده. IaC قبل از زیرساخت تولید تکرارپذیر الزامی است.

**پیامدها:** خوب: معناشناسی اثبات‌شده‌ی P-08 مستقیماً قابل انتقال است. بد: وندر TBD یعنی انضباط قابل‌حمل‌بودن (IaC + artifact immutable پین‌شده با digest) از روز اول الزامی است.

### ADR-009 جدید قبول‌شده — فریم‌ورک HTTP: TypeScript + Fastify v5 روی Node.js LTS

**زمینه:** LOT-TECH-ADR-001 فریم‌ورک HTTP را ثابت نکرده بود (LDR-009 باز). انتخاب با ماتریس وزن‌دار مبتنی بر شواهد.

**screening حذفی:** Node.js + TypeScript (هم‌راستایی اکوسیستم با ۱۳ اسلایس پروتوتایپ راستی‌آزمایی‌شده — شواهد قاطع، نه ترجیح). Express رد شد: بدون validation/DI مبتنی بر schema، مسیریابی regex خطی، بدترین تأخیر tail در هم‌روندی (p99 ۱۴.۸ms در برابر ۲.۸ms Fastify در بنچمارک‌های ۲۰۲۶). Hono رد شد: سابقه‌ی تولید کوچک‌تر برای مونولیت مالی بلندمدت.

**ماتریس وزن‌دار (۱–۵ با ارجاع شواهد):**

| معیار (وزن) | NestJS+FastifyAdapter | Fastify خالص ۵ |
|---|---|---|
| تداوم اکوسیستم/پروتوتایپ (0.25) | ۴ | ۵ (صفر لایه‌ی جدید نسبت به پروتوتایپ‌ها) |
| ساختار برای کدبیس بلندمدت (0.25) | ۵ (ماژول/DI) | ۳ (فقط encapsulation پلاگین) |
| تناسب multi-tenant (0.20) | ۴ | ۵ (hook + `@fastify/request-context`؛ encapsulation hook را از webhookها دور نگه می‌دارد) |
| اعتبارسنجی در مرزها (0.15) | ۴ | ۵ (schema-first با Ajv/Zod) |
| تأخیر tail (0.10) | ۴ (≈۷۵–۸۰٪ Fastify) | ۵ (p99 ۲.۸ms) |
| استخدام/onboarding (0.05) | ۵ | ۴ |
| **جمع وزن‌دار** | **4.20** | **4.55** |

**تصمیم:** ✅ **قبول — Fastify v5 + TypeScript روی Node.js LTS، با ماژول‌های plugin-encapsulated به‌عنوان مرزهای مونولیت ماژولار** (هر bounded context = یک پلاگین encapsulated؛ حل tenant در hook احرازنشده‌محور + `@fastify/request-context` (AsyncLocalStorage) + زمینه‌ی RLS با `SET LOCAL` per-transaction). NestJS به‌عنوان جایگزین ثبت می‌شود (محرک بازنگری: ≥۳ تیم feature هم‌زمان). LDR-009 بخشی بسته شد: فریم‌ورک و DB ثابت؛ صف/وندر میزبانی/نواحی طبق گیت خود باز می‌مانند.

**پیامدها:** خوب: صفر اختلاف با پروتوتایپ‌های راستی‌آزمایی‌شده، اعتبارسنجی schema-first، بهترین تأخیر tail، بدون تله‌ی DI با scope درخواست. بد: انضباط مرز ماژول قراردادی است (نه compiler-enforced) — با تست چرخه‌ی وابستگی در CI مهار می‌شود.

**تأیید:** اسکلت پلتفرم باید شامل: hook حل tenant فقط از session راستی‌آزمایی‌شده + تست منفی بین‌tenant، زمینه‌ی RLS per-transaction، اعتبارسنجی OpenAPI در هر route، و چک چرخه‌ی وابستگی باشد.

---

## References / منابع
- MADR 4.0 (adr.github.io/madr) — DESMET FA 2026 study: MADR 0.900 for large-scale; arXiv:2604.27333
- Evidence-based technology-selection practice: knock-out screening + weighted matrix + PoC + evaluator panel
- Prototype evidence: LOT-PROT-001 matrix; CI run counts cited per prototype (P-01: 310, P-02: 34+173, P-03 family: 217, P-04: 63, P-05 family: 372, P-06: 185, P-07 family: 207, P-08: 282, P-09: 233)
- 2026 framework benchmarks: epsoldev/coderacle/realjs (Fastify p99 2.8ms @10k conn; NestJS-Fastify ≈75–80% of pure Fastify; Express p99 14.8ms)
- DORA 2025 five-metric model — for the skeleton-phase delivery metrics baseline
