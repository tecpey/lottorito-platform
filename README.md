<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/wordmark-dark.svg">
    <img src="assets/logo/wordmark.svg" alt="Lottorito" width="300">
  </picture>
</p>

<h1 align="center">Lottorito Platform</h1>

<p align="center"><b>Global, modular, API-first, multi-tenant infrastructure for Lottery & Affiliate products</b><br/>
زیرساخت جهانی، ماژولار، API-first و چندمستاجری برای محصولات Lottery و Affiliate</p>

<p align="center">
  <a href="https://github.com/tecpey/lottorito-platform/actions/workflows/pb-real-postgres.yml"><img alt="CI — real PostgreSQL" src="https://img.shields.io/badge/CI-real%20PostgreSQL%20%2816%20%2B%2018%29-2ea44f"></a>
  <a href="https://github.com/tecpey/lottorito-platform/actions/workflows/docs-governance.yml"><img alt="Docs governance" src="https://img.shields.io/badge/docs-bilingual%20parity%20checked-2ea44f"></a>
  <img alt="Tests" src="https://img.shields.io/badge/tests-81%20%2F%2017%20suites%20green-2ea44f">
  <img alt="Migrations" src="https://img.shields.io/badge/PostgreSQL%20migrations-37%20versioned-blue">
  <img alt="Formal" src="https://img.shields.io/badge/formal%20verification-TLA%2B%20%2B%20mutation%20models-8250df">
  <img alt="Decision register" src="https://img.shields.io/badge/ADRs%2FLDRs-LDR--149-blue">
</p>

<p align="center">
  <b><a href="#english">English</a></b> · <b><a href="#فارسی">فارسی</a></b>
</p>

---

<a id="english"></a>

## English

### What Lottorito is

Lottorito is a **partner-neutral platform foundation** for organizations that build, integrate and operate Lottery and Affiliate products. One platform core, two independent product domains (Affiliate & Agent, Lottery), explicitly governed integrations — adoptable Affiliate-only, Lottery-only, combined, API-only, white-label or embedded.

The repository hosts the **platform core** (verified, tested) and the **product governance layer** (contracts, decisions, formal models, documentation). Product domains are documented as scoped proposals — the platform never claims shipped features without evidence.

### Verified engineering status (evidence-based)

| Area | Status | Evidence |
|---|---|---|
| Multi-tenancy & isolation | **Implemented & verified** | ALS tenant context (P0-audited), fail-closed identity plane, per-tenant DB credentials (V40 hardening), PostgreSQL RLS, tenant pool registry |
| Financial integrity | **Implemented & verified** | Immutable double-entry ledger, atomic outbox transactions, destination maker-checker approval (V42), reconciliation control totals |
| Event/outbox pipeline | **Implemented & verified** | V16 outbox + relay, at-least-once semantics, Standard Webhooks signing, per-endpoint secret rotation with overlap, delivery circuit breaker |
| Observability & SRE | **Implemented & verified** | Prometheus `/metrics` (RED, bounded cardinality), SLO burn-rate alerts, on-call runbook (RB-1..RB-5), blameless postmortem protocol |
| Resilience & capacity | **Verified by drill/test** | Backup/PITR restore drill — **RTO 103 s (PASSED)**; prod-shaped load test — **all SLO thresholds held through 2× peak** |
| Formal verification | **Canonical models live** | TLA+ payout-lane fencing + mutation models + Projection-Congruence proofs (see `formal/`) |
| Engineering governance | **LDR-149 decisions logged** | Bilingual decision register; 170 doc pairs / 222 links machine-checked every PR |
| Product surfaces (UI) | **Proposal** | API-first; operator/affiliate/customer UX not started |

### Architecture (modular monolith, API-first)

```mermaid
flowchart TB
    subgraph HTTP[HTTP layer — Fastify]
        AUTH[Auth + fail-closed identity plane]
        TENANT[Tenant context — AsyncLocalStorage]
        API[Payout / Ledger / Webhook endpoints API]
    end
    subgraph CORE[Domain modules]
        PAYOUT[Payout — instructions, rail, maker-checker]
        LEDGER[Ledger — immutable double-entry]
        COMM[Commission engine]
    end
    subgraph DATA[Data & delivery]
        PG[(PostgreSQL — RLS, per-tenant roles)]
        OUTBOX[(Outbox — V16)]
        RELAY[Relay + delivery guard]
        WH[Standard Webhooks — signed]
    end
    subgraph OPS[Operations]
        METRICS[/metrics — Prometheus/]
        SCHED[Schedulers — lease + fencing]
        KMS[Seal-key provider — KMS envelope / env / file]
    end
    HTTP --> CORE --> DATA
    OPS -.-> HTTP
    RELAY --> WH
```

**Key guarantees**

- **Tenant isolation by design** — tenant context only from authenticated membership; isolation across APIs, background jobs, connections and caches; negative + concurrency tests prove it.
- **Financial integrity** — exact amounts/currencies, immutable postings, atomicity, idempotency, traceable reversals; unknown provider outcomes are never interpreted as success.
- **Fail-closed everywhere** — unknown identity, missing seal key, unwrapped KMS key, open breaker: every failure mode denies or skips, never silently proceeds.
- **Evidence over claims** — proposed / implemented / tested / verified are distinct states, enforced by the docs-governance check.

### Quick start

```bash
git clone https://github.com/tecpey/lottorito-platform.git
cd lottorito-platform/platform
npm install

# build + unit suites
npm run build && npm test

# full regression: 17 suites (14 on fresh per-suite PostgreSQL, chain V1..V42 applied)
TENANT_CRED_TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/regress \
PG_BIN=psql bash ../scripts/run-regression.sh
```

Requirements: Node 22+, PostgreSQL 14+ (16/18 in CI). The regression runner creates and drops its own throwaway databases.

### Repository map

| Path | Contents |
|---|---|
| `platform/src` | Domain modules: payout, ledger, commission, outbox, tenants, observability, health |
| `platform/db/migrations` | 37 versioned SQL migrations (V1..V42) |
| `platform/test` | 17 regression suites — 81 tests incl. negative, concurrency and RLS isolation suites |
| `platform/bench` | Prod-shaped load-test harness + SLO baseline policy |
| `formal` | TLA+ canonical models, mutation configs, Projection-Congruence proofs |
| `contracts` | Versioned API/event contracts |
| `docs/en` · `docs/fa` | Full bilingual documentation (governance-checked for parity) |
| `docs/{en,fa}/engineering/decision-register.md` | LDR decision register (LDR-149) |
| `ops` | Backup/PITR drill, operational scripts |
| `AGENTS.md` | Operating guide for AI development agents |

### Documentation

- English index: [docs/en/README.md](docs/en/README.md)
- Persian index: [docs/fa/README.md](docs/fa/README.md)
- Project status: [docs/en/engineering/project-status.md](docs/en/engineering/project-status.md)
- On-call runbook: [docs/en/ops/oncall-runbook-v1.md](docs/en/ops/oncall-runbook-v1.md)
- Load test & baselines: [docs/en/ops/load-test-v1.md](docs/en/ops/load-test-v1.md)
- Security policy: [SECURITY.md](SECURITY.md)

### Engineering practices

Every change lands via PR with three required checks (real PostgreSQL 16, real PostgreSQL 18, bilingual docs parity). Migrations are additive and reviewed for rollback safety. Formal models are protected: runtime changes may not weaken canonical proofs without owner approval. Load tests and PITR drills are developer-run gates, re-run before releases.

---

<a id="فارسی"></a>

## فارسی

### لوتوریتو چیست

لوتوریتو یک **بستر پلتفرمی بی‌طرف نسبت به شرکا** برای سازمان‌هایی است که محصولات Lottery و Affiliate را می‌سازند، یکپارچه می‌کنند و بهره‌برداری می‌کنند. یک هستهٔ پلتفرمی، دو دامنهٔ محصول مستقل (Affiliate و Agent، Lottery)، یکپارچه‌سازی‌های حاکمیت‌شدهٔ صریح — قابل پذیرش به‌صورت Affiliate-only، Lottery-only، ترکیبی، API-only، وایت‌لیبل یا embedded.

این مخزن میزبان **هستهٔ پلتفرم** (پیاده‌سازی‌شده و آزموده‌شده) و **لایهٔ حاکمیت محصول** (قراردادها، تصمیمات، مدل‌های صوری، مستندات) است. دامنه‌های محصول به‌صورت پیشنهاد دامنه‌دار مستند شده‌اند — پلتفرم هرگز بدون شواهد، قابلیت تحویل‌شده ادعا نمی‌کند.

### وضعیت مهندسی تأییدشده (مبتنی بر شواهد)

| حوزه | وضعیت | شواهد |
|---|---|---|
| چندمستاجری و جداسازی | **پیاده‌سازی‌شده و تأییدشده** | Context ی tenant با ALS (ممیزی P0)، صفحهٔ هویت fail-closed، اعتبارنامهٔ دیتابیسی per-tenant (سخت‌سازی V40)، RLS ی PostgreSQL، registry ی pool ی tenant |
| صحت مالی | **پیاده‌سازی‌شده و تأییدشده** | دفترکل دوطرفهٔ تغییرناپذیر، تراکنش‌های اتمیک outbox، تأیید maker-checker ی مقصد (V42)، کنترل‌توتال‌های reconciliation |
| خط لولهٔ رویداد/outbox | **پیاده‌سازی‌شده و تأییدشده** | outbox ی V16 + relay، معناشناسی at-least-once، امضای Standard Webhooks، چرخش راز per-endpoint با overlap، circuit breaker ی تحویل |
| قابلیت مشاهده و SRE | **پیاده‌سازی‌شده و تأییدشده** | Prometheus ی `/metrics` ی (ی RED، ی cardinality ی محدود)، alert های burn-rate ی SLO، ی runbook ی on-call ی (RB-1 تا RB-5)، پروتکل postmortem ی blameless |
| تاب‌آوری و ظرفیت | **تأییدشده با drill/تست** | drill ی بازیابی Backup/PITR — ی **RTO ی ۱۰۳ ثانیه (PASSED)**؛ تست بار prod-shaped — ی **تمام آستانه‌های SLO تا ۲× ی peak حفظ شدند** |
| راستی‌آزمایی صوری | **مدل‌های canonical ی زنده** | مدل‌های TLA+ ی fencing ی خط ی payout + مدل‌های جهش‌یافته + اثبات‌های Projection-Congruence (ی `formal/`) |
| حاکمیت مهندسی | **LDR-149 ی تصمیمات ثبت‌شده** | دفترچهٔ تصمیم دوزبانه؛ ۱۷۰ جفت سند / ۲۲۲ لینک با بررسی ماشینی در هر PR |
| سطوح محصول (UI) | **پیشنهاد** | API-first؛ ی UX ی اپراتور/همکار/مشتری آغاز نشده |

### معماری (Monolith ی ماژولار، ی API-first)

```mermaid
flowchart TB
    subgraph HTTP[لایهٔ HTTP — Fastify]
        AUTH[احراز هویت + صفحهٔ هویت fail-closed]
        TENANT[Context ی tenant — ی AsyncLocalStorage]
        API[API ی Payout / Ledger / Webhook endpoints]
    end
    subgraph CORE[ماژول‌های دامنه]
        PAYOUT[Payout — ی دستورالعمل‌ها، ی rail، ی maker-checker]
        LEDGER[دفترکل — ی دوطرفهٔ تغییرناپذیر]
        COMM[موتور Commission]
    end
    subgraph DATA[داده و تحویل]
        PG[(PostgreSQL — ی RLS، ی نقش‌های per-tenant)]
        OUTBOX[(Outbox — ی V16)]
        RELAY[Relay + delivery y guard]
        WH[Standard y Webhooks — ی امضاشده]
    end
    subgraph OPS[عملیات]
        METRICS[/metrics — ی Prometheus/]
        SCHED[زمان‌بندها — ی lease + fencing]
        KMS[Provider ی کلید ی seal — ی KMS ی envelope / env / file]
    end
    HTTP --> CORE --> DATA
    OPS -.-> HTTP
    RELAY --> WH
```

**تضمین‌های کلیدی**

- **جداسازی tenant ی از پایه** — ی context ی tenant ی فقط از عضویت احرازشده؛ ی جداسازی ی سراسر ی APIها، ی کارهای ی پس‌زمینه، ی اتصال‌ها و ی کش‌ها؛ ی تست‌های ی منفی ی و ی هم‌زمانی ی آن ی را ی اثبات ی می‌کنند.
- **صحت ی مالی** — ی مبالغ ی و ی ارزهای ی دقیق، ی ثبت‌های ی تغییرناپذیر، ی اتمی‌بودن، ی idempotency، ی برگشت‌های ی قابل ی ردیابی؛ ی نتیجهٔ ی نامشخص ی provider ی هرگز ی «موفقیت» ی تفسیر ی نمی‌شود.
- **Fail-closed ی در ی همه‌جا** — ی هویت ی ناشناس، ی کلید ی seal ی ناموجود، ی کلید ی KMS ی باز ی نشده، ی breaker ی باز: ی هر ی حالت ی خرابی ی رد ی می‌شود ی یا ی skip ی می‌شود، ی هرگز ی بی‌صدا ی ادامه ی نمی‌یابد.
- **شواهد ی به‌جای ی ادعا** — ی proposed / implemented / tested / verified ی وضعیت‌های ی متمایزی ی هستند ی و ی بررسی ی حاکمیت ی مستندات ی آن ی را ی الزامی ی می‌کند.

### شروع سریع

```bash
git clone https://github.com/tecpey/lottorito-platform.git
cd lottorito-platform/platform
npm install

# build + ی سوئیت‌های واحد
npm run build && npm test

# رگرسیون کامل: ی ۱۷ ی سوئیت ی (۱۴ ی سوئیت ی روی ی PostgreSQL ی تازه، ی زنجیرهٔ V1..V42)
TENANT_CRED_TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/regress \
PG_BIN=psql bash ../scripts/run-regression.sh
```

پیش‌نیازها: ی Node ی ۲۲+، ی PostgreSQL ی ۱۴+ ی (ی در ی CI ی نسخه‌های ی ۱۶/۱۸). ی runner ی رگرسیون ی دیتابیس‌های ی موقتی ی خودش ی را ی می‌سازد ی و ی پاک ی می‌کند.

### نقشهٔ مخزن

| مسیر | محتوا |
|---|---|
| `platform/src` | ی ماژول‌های ی دامنه: ی payout، ی ledger، ی commission، ی outbox، ی tenants، ی observability، ی health |
| `platform/db/migrations` | ی ۳۷ ی migration ی SQL ی نسخه‌دار ی (ی V1..V42) |
| `platform/test` | ی ۱۷ ی سوئیت ی رگرسیون — ی ۸۱ ی تست ی شامل ی سوئیت‌های ی منفی، ی هم‌زمانی ی و ی جداسازی ی RLS |
| `platform/bench` | ی harness ی تست ی بار ی prod-shaped + ی policy ی خط ی پایهٔ ی SLO |
| `formal` | ی مدل‌های ی canonical ی TLA+، ی پیکربندی‌های ی جهش، ی اثبات‌های ی Projection-Congruence |
| `contracts` | ی قراردادهای ی نسخه‌دار ی API/رویداد |
| `docs/fa` · `docs/en` | ی مستندات ی کامل ی دوزبانه ی (ی با ی بررسی ی ماشینی ی پاریتی) |
| `docs/{fa,en}/engineering/decision-register.md` | ی دفترچهٔ ی تصمیم ی LDR ی (ی LDR-149) |
| `ops` | ی drill ی Backup/PITR، ی اسکریپت‌های ی عملیاتی |
| `AGENTS.md` | ی راهنمای ی عملیاتی ی ایجنت‌های ی توسعه ی AI |

### مستندات

- ی فهرست ی فارسی: ی [docs/fa/README.md](docs/fa/README.md)
- ی فهرست ی انگلیسی: ی [docs/en/README.md](docs/en/README.md)
- ی وضعیت ی پروژه: ی [docs/fa/engineering/project-status.md](docs/fa/engineering/project-status.md)
- ی Runbook ی on-call: ی [docs/fa/ops/oncall-runbook-v1.md](docs/fa/ops/oncall-runbook-v1.md)
- ی تست ی بار ی و ی خطوط ی پایه: ی [docs/fa/ops/load-test-v1.md](docs/fa/ops/load-test-v1.md)
- ی سیاست ی امنیتی: ی [SECURITY.md](SECURITY.md)

### شیوه‌های مهندسی

هر ی تغییر ی با ی PR ی و ی سه ی چک ی الزامی ی فرود ی می‌آید ی (ی PostgreSQL ی واقعی ی ۱۶، ی PostgreSQL ی واقعی ی ۱۸، ی پاریتی ی مستندات ی دوزبانه). ی Migration ها ی additive ی هستند ی و ی از ی نظر ی ایمنی ی rollback ی بازبینی ی می‌شوند. ی مدل‌های ی صوری ی محافظت ی می‌شوند: ی تغییرات ی runtime ی بدون ی تأیید ی مالک ی نمی‌توانند ی اثبات‌های ی canonical ی را ی تضعیف ی کنند. ی تست‌های ی بار ی و ی drill های ی PITR ی گیت‌های ی developer-run ی هستند ی و ی پیش ی از ی release ی دوباره ی اجرا ی می‌شوند.

---

<p align="center">
  <sub>Lottorito™ — TecPey · Evidence-based engineering · مهندسی مبتنی بر شواهد</sub>
</p>
