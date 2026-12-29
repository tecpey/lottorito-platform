<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/wordmark-dark.svg">
    <img src="assets/logo/wordmark.svg" alt="Lottorito" width="300">
  </picture>
</p>

<h1 align="center">Lottorito Platform</h1>
<p align="center">
  <strong>Independent product domains. Shared platform foundations. Evidence-led engineering.</strong><br>
  <strong>دامنه‌های محصول مستقل؛ زیرساخت مشترک؛ مهندسی مبتنی بر شواهد</strong>
</p>

<p align="center">
  <a href="https://github.com/tecpey/lottorito-platform/actions/workflows/pb-real-postgres.yml"><img alt="Real PostgreSQL CI" src="https://img.shields.io/github/actions/workflow/status/tecpey/lottorito-platform/pb-real-postgres.yml?branch=main&label=PostgreSQL%20CI"></a>
  <a href="https://github.com/tecpey/lottorito-platform/actions/workflows/docs-governance.yml"><img alt="Documentation governance CI" src="https://img.shields.io/github/actions/workflow/status/tecpey/lottorito-platform/docs-governance.yml?branch=main&label=Docs%20governance"></a>
  <a href="https://github.com/tecpey/lottorito-platform/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/tecpey/lottorito-platform/main"></a>
  <a href="https://github.com/tecpey/lottorito-platform/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/tecpey/lottorito-platform"></a>
</p>

<p align="center">
  <a href="#english">English</a> · <a href="#فارسی">فارسی</a> ·
  <a href="docs/en/README.md">English documentation</a> ·
  <a href="docs/fa/README.md">مستندات فارسی</a>
</p>

---

<a id="english"></a>

## English

### Overview

Lottorito is a partner-neutral, API-first platform foundation for building and operating independent Lottery and Affiliate & Agent products. Its architectural direction is a modular, multi-tenant platform in which product domains can be adopted separately or connected through explicit, versioned and governed contracts.

The repository currently contains a **working backend platform implementation and its engineering controls**, alongside product specifications and governance material. It is not a claim that every target product, user interface, provider integration, payment rail or market launch is complete.

### Product domains

| Domain | Intended responsibility | Current maturity |
|---|---|---|
| **Affiliate & Agent** | Partner programs, publisher/creator/agent networks, campaign and referral tracking, attribution, commission policies, statements and reporting | Backend capabilities are under active implementation, including commission and payout-related components. Partner-specific commercial rules, attribution policy and external partner integration remain separately gated. |
| **Lottery** | Provider-neutral catalog, draw and ticket lifecycle, result verification, prize claims, settlement and reconciliation | Product and integration direction is documented. A complete Lottery runtime and approved provider integration are not established by this repository snapshot. |
| **Shared platform** | Identity, tenant boundaries, authorization, APIs, event delivery, financial records, audit, observability and operations | Several backend foundations are implemented and tested; important security, lifecycle and operational proof gates remain open. |

The intended adoption models include Affiliate-only, Lottery-only, combined products, API-based integration, white-label and embedded experiences. These are architectural/commercial directions, not a statement that every model is currently available.

### Engineering status — evidence, not marketing claims

The table describes the state visible in the repository at the reviewed baseline, not a production-readiness certification.

| Area | Repository evidence | Qualification / remaining boundary |
|---|---|---|
| Backend foundation | TypeScript, Fastify 5, strict TypeScript configuration, modular/plugin-oriented server composition | The package still identifies itself as a platform skeleton; the runtime is a backend foundation, not a complete customer-facing product. |
| Tenant context | Session-derived tenant context, AsyncLocalStorage binding, tenant-scoped PostgreSQL transaction helper and RLS-oriented migrations/tests | The end-to-end database principal / executor trust boundary must be proven for every real login and worker path. Do not infer complete isolation from application context or a test harness alone. |
| Identity and membership | Session verification hooks, optional global-identity resolver, tenant membership and administration components | The global identity resolver is optional in the server composition contract. Production wiring and the complete route-to-database actor boundary require explicit verification. |
| Ledger and finance | Versioned PostgreSQL migrations, ledger services, posting/reconciliation components and integration tests | Accounting policy, all product-specific financial rules, provider settlement and authority to custody or disburse funds are separate decisions and approvals. |
| Commission | Commission engine, governance and bridge components with automated tests | Commercial definitions such as NGR, attribution, rates, reversals and partner-specific terms must be approved and versioned; code does not decide those policies. |
| Payout | Payout APIs/services, batch and rail-related components, fencing work and maker-checker controls | Due-occurrence scheduling, retry/waiver authority, worker identity and complete provider-side outcome reconciliation remain explicit gates. Do not activate a scheduler or infer payout authorization from code presence. |
| Events and webhooks | Transactional outbox foundations, endpoint registry, relay/delivery controls, signing and circuit-breaker components | Delivery is not the same as partner acceptance. Requeue authorization, operational ownership and end-to-end partner contract tests still require evidence. |
| Observability and operations | Health/readiness and metrics integration, operational runbooks, backup/recovery and load-test assets | SLOs and recovery results must be tied to the exact environment, workload, commit and retained artifacts before being used as release evidence. |
| Formal methods | TLA+ models, bounded/negative-control material and projection/refinement research under formal/ | A model or a passing negative control is not automatically a proof of the complete runtime. State-space completion, refinement and action-family assumptions must be reported precisely. |
| Documentation governance | Persian/English documentation trees and an automated structural/link validator | The validator does not establish semantic translation equivalence. Human review remains mandatory; version/status parity is tracked separately. |
| Product experience | Product requirements and architecture for operator, partner and customer surfaces | Complete production UI journeys and accessibility acceptance are not established by the backend repository. |

### Architecture

The current implementation direction is a **modular monolith**, not a premature microservice fleet. Domain boundaries are kept explicit inside a deployable backend; extraction into separate services should follow measured isolation, scaling or operational requirements and a reviewed ADR.

~~~mermaid
flowchart TB
    CLIENT[Trusted clients and integrations] --> HTTP[Fastify HTTP boundary]
    HTTP --> AUTH[Session verification]
    AUTH --> TENANT[Authenticated tenant context]
    TENANT --> MODULES
    subgraph MODULES[Bounded backend modules]
      ID[Identity and membership]
      LEDGER[Ledger and financial posting]
      COMM[Commission]
      PAY[Payout and batch lifecycle]
      OUT[Outbox and webhook delivery]
      OPS[Health and observability]
    end
    MODULES --> PG[(PostgreSQL)]
    PG --> RLS[Transaction-scoped context and RLS controls]
    OUT --> EXT[External webhook consumers]
    OPS --> MON[Metrics and operational tooling]
~~~

This is a repository-level logical view. It is not a deployment topology, a complete threat model, or proof that every module is mounted in a production composition.

### Technology baseline

| Concern | Current repository baseline |
|---|---|
| Runtime | Node.js; CI workflow uses Node.js 22 |
| Language | TypeScript with strict compiler options |
| HTTP | Fastify 5 |
| Persistence | PostgreSQL with versioned SQL migrations |
| Database access | node-postgres (pg); PGlite for selected isolated tests |
| Quality controls | Node test runner, real-PostgreSQL integration workflows, documentation governance, contract validation and formal-model workflows |
| API / event contracts | Versioned OpenAPI and AsyncAPI artifacts |

Technology versions and workflow definitions are the source of truth. Do not treat this summary as a substitute for lockfiles, migration history or the relevant ADRs.

### Quick start

Requirements: Node.js 22 or a compatible supported release, npm, and Git. PostgreSQL is required for the real-database integration suites.

~~~bash
git clone https://github.com/tecpey/lottorito-platform.git
cd lottorito-platform/platform

npm ci
npm run build
npm test
~~~

Run the complete PostgreSQL-backed regression runner only against a **disposable test PostgreSQL instance**. It creates and drops per-suite databases:

~~~bash
cd ..
TENANT_CRED_TEST_DATABASE_URL='postgresql://<user>:<password>@localhost:5432/postgres' \
  ./scripts/run-regression.sh
~~~

The repository's CI and scripts define the authoritative test matrix. A local build or unit-test pass does not replace the real-PostgreSQL security and concurrency suites.

### Repository map

| Path | Responsibility |
|---|---|
| platform/src/ | Backend modules and server composition |
| platform/db/migrations/ | Versioned PostgreSQL schema and privilege changes |
| platform/test/ | Unit, integration, negative-control and concurrency tests |
| platform/bench/ | Performance/load-test assets |
| contracts/ | Versioned OpenAPI, AsyncAPI and validation artifacts |
| formal/ | TLA+ models and formal-analysis artifacts |
| scripts/ | Documentation, contract and regression tooling |
| .github/workflows/ | CI, database, contract, documentation and formal workflows |
| docs/en/ | Authoritative English documentation |
| docs/fa/ | Authoritative Persian documentation |
| ops/ | Operational and recovery assets |
| AGENTS.md | Mandatory repository operating guide |
| SECURITY.md | Security reporting policy (review before relying on its current contents) |

### Documentation

- [English documentation index](docs/en/README.md)
- [Persian documentation index](docs/fa/README.md)
- [Verified project status and continuation ledger](docs/en/engineering/project-status.md)
- [Architecture documentation](docs/en/architecture/)
- [Decision register](docs/en/engineering/decision-register.md)
- [Engineering and operations documentation](docs/en/engineering/)
- [Agent operating guide](AGENTS.md)
- [Security policy](SECURITY.md)

Persian and English documents are equally authoritative. Every material documentation change must update both language versions in the same branch and pull request. Structural CI checks are necessary but do not replace semantic review.

### Engineering and contribution rules

1. Read AGENTS.md, the current project-status document and the relevant decision register before changing code or architecture.
2. Inspect the current main, active issues, pull requests, migrations and existing tests before starting work. Do not recreate an existing capability or duplicate an issue.
3. Keep changes narrowly scoped. Use a dedicated branch and a reviewable pull request.
4. Treat tenant identity, authorization, financial posting, idempotency, concurrency and audit history as security/integrity boundaries—not merely application conventions.
5. Add negative and adversarial tests for denied paths, cross-tenant access, replay, races, rollback and partial failure where applicable.
6. Keep migrations additive where possible; review privilege changes, rollback/recovery behavior and compatibility with already-running workers.
7. Preserve formal-model assumptions and negative controls. Never weaken a proof or CI gate merely to obtain a green check.
8. Record exact commit, environment, commands, results and retained artifacts for every verification claim.
9. Never commit credentials, private keys, production data or customer/partner secrets.
10. Do not merge, deploy, activate production migrations/schedulers, or change repository settings without explicit owner authorization.

### Current non-claims

The presence of source code, a migration, a workflow, a model or a document does not by itself establish production readiness. This repository does not, by itself, prove:

- a complete customer-facing Affiliate or Lottery product;
- a finished operator, affiliate/agent or customer UI;
- a live, authorized external partner/provider sandbox;
- approval to custody, hold, convert or disburse customer funds;
- permission to operate in any particular jurisdiction;
- production deployment, production credentials, an approved SLO or a launch decision.

The repository's open issues and decision register remain authoritative for unresolved gates. Reassess them against the exact current main commit before each release decision.

---

<a id="فارسی"></a>

## فارسی

### معرفی

لوتوریتو یک زیرساخت پلتفرمی مستقل از ارائه‌دهنده و API-first برای ساخت و اداره محصولات مستقل Lottery و Affiliate & Agent است. جهت‌گیری معماری آن، پلتفرمی ماژولار و چندمستاجری است که دامنه‌های محصول بتوانند جداگانه استفاده شوند یا از طریق قراردادهای صریح، نسخه‌بندی‌شده و تحت حاکمیت مشخص به یکدیگر متصل شوند.

این مخزن در وضعیت فعلی شامل **پیاده‌سازی اجرایی هسته بک‌اند و کنترل‌های مهندسی آن** در کنار مشخصات محصول و مستندات حاکمیتی است. این موضوع به‌معنای تکمیل همه محصولات هدف، رابط‌های کاربری، اتصال ارائه‌دهندگان، مسیرهای پرداخت یا مجوز عرضه در بازارها نیست.

### دامنه‌های محصول

| دامنه | مسئولیت موردنظر | بلوغ فعلی |
|---|---|---|
| **Affiliate و Agent** | برنامه‌های همکاری، شبکه ناشر/تولیدکننده محتوا/ایجنت، رهگیری کمپین و معرفی، Attribution، سیاست کمیسیون، صورت‌حساب و گزارش | قابلیت‌های بک‌اند در حال پیاده‌سازی فعال‌اند؛ از جمله اجزای کمیسیون و پرداخت. قواعد تجاری مختص هر شریک، سیاست Attribution و اتصال واقعی شریک خارجی همچنان Gateهای مستقل دارند. |
| **Lottery** | کاتالوگ مستقل از ارائه‌دهنده، چرخه قرعه‌کشی و بلیت، راستی‌آزمایی نتیجه، مطالبه جایزه، تسویه و تطبیق | جهت‌گیری محصول و یکپارچه‌سازی مستند شده است. وجود Runtime کامل Lottery یا اتصال تأییدشده به ارائه‌دهنده از این Snapshot مخزن اثبات نمی‌شود. |
| **زیرساخت مشترک** | هویت، مرز Tenant، مجوزدهی، API، تحویل رویداد، سوابق مالی، ممیزی، مشاهده‌پذیری و عملیات | چندین پایه بک‌اند پیاده‌سازی و آزموده شده‌اند؛ با این حال Gateهای مهم امنیتی، چرخه عمر و عملیاتی هنوز باز هستند. |

مدل‌های هدف عرضه شامل Affiliate-only، Lottery-only، ترکیبی، یکپارچه‌سازی API، White-label و تجربه‌های Embedded هستند. این‌ها جهت‌گیری معماری و تجاری‌اند، نه ادعای فعال و آماده بودن همه مدل‌ها.

### وضعیت مهندسی — شواهد به‌جای ادعا

جدول زیر وضعیت قابل مشاهده در خط مبنای بازبینی‌شده مخزن را نشان می‌دهد؛ این جدول گواهی آمادگی Production نیست.

| حوزه | شواهد موجود در مخزن | قیدها و مرزهای باقی‌مانده |
|---|---|---|
| پایه بک‌اند | TypeScript، Fastify 5، پیکربندی سخت‌گیرانه TypeScript و ترکیب سرور ماژولار مبتنی بر Plugin | Package هنوز خود را Platform Skeleton معرفی می‌کند؛ Runtime موجود یک پایه بک‌اند است، نه محصول کامل قابل استفاده مشتری. |
| زمینه Tenant | استخراج Tenant از Session، اتصال AsyncLocalStorage، Helper تراکنش PostgreSQL با Scope مربوط به Tenant و Migration/Testهای مبتنی بر RLS | مرز اعتماد Principal دیتابیس و Executor باید برای تمام Loginها و مسیرهای واقعی Worker به‌صورت سرتاسری اثبات شود. از Context برنامه یا Harness تست به‌تنهایی نمی‌توان جداسازی کامل را نتیجه گرفت. |
| هویت و عضویت | Hookهای اعتبارسنجی Session، Resolver اختیاری هویت سراسری، اجزای عضویت و مدیریت Tenant | Resolver هویت سراسری در قرارداد ترکیب سرور اختیاری است. اتصال Production و مرز کامل Actor از Route تا دیتابیس نیازمند راستی‌آزمایی مستقل است. |
| دفترکل و امور مالی | Migrationهای نسخه‌بندی‌شده PostgreSQL، سرویس‌های Ledger، اجزای ثبت مالی و تطبیق و تست‌های Integration | سیاست حسابداری، قواعد مالی اختصاصی هر محصول، تسویه ارائه‌دهنده و اختیار نگهداری یا پرداخت وجوه نیازمند تصمیم و مجوز مستقل‌اند. |
| کمیسیون | موتور کمیسیون، اجزای Governance و Bridge همراه با تست خودکار | تعریف‌های تجاری مانند NGR، Attribution، نرخ‌ها، برگشت‌ها و شرایط اختصاصی شرکا باید تصویب و نسخه‌بندی شوند؛ وجود کد جایگزین تصمیم تجاری نیست. |
| پرداخت | API و سرویس‌های Payout، اجزای Batch و Rail، کار روی Fencing و کنترل‌های Maker-Checker | زمان‌بندی Due Occurrence، اختیار Retry/Waiver، هویت Worker و تطبیق کامل نتیجه سمت ارائه‌دهنده همچنان Gateهای صریح هستند. وجود کد به‌معنای مجوز فعال‌سازی Scheduler یا مجوز پرداخت نیست. |
| رویداد و Webhook | پایه Outbox تراکنشی، Registry مقصدها، Relay و کنترل تحویل، امضا و Circuit Breaker | تحویل رویداد معادل پذیرش آن توسط شریک نیست. مجوز Requeue، مالکیت عملیاتی و تست قرارداد سرتاسری با شریک هنوز به شواهد نیاز دارند. |
| مشاهده‌پذیری و عملیات | اتصال Health/Readiness و Metrics، Runbookهای عملیاتی، دارایی‌های Backup/Recovery و تست بار | SLO و نتایج بازیابی باید به محیط، بارکاری، Commit و Artifact نگهداری‌شده دقیق متصل باشند تا بتوان از آن‌ها به‌عنوان شاهد انتشار استفاده کرد. |
| روش‌های صوری | مدل‌های TLA+، مواد Bounded/Negative-Control و پژوهش Projection/Refinement در پوشه formal/ | وجود مدل یا موفقیت Negative Control به‌تنهایی اثبات Runtime کامل نیست. تکمیل State Space، Refinement و فرض‌های Action Family باید دقیق گزارش شوند. |
| حاکمیت مستندات | درخت‌های مستندات فارسی/انگلیسی و Validator خودکار ساختار و لینک | Validator برابری معنایی ترجمه را اثبات نمی‌کند. بازبینی انسانی الزامی است و هم‌ترازی Version/Status نیز جداگانه پیگیری می‌شود. |
| تجربه محصول | نیازمندی‌ها و معماری سطوح اپراتور، شریک و مشتری | مسیرهای کامل UI و پذیرش دسترس‌پذیری Production از مخزن بک‌اند اثبات نمی‌شوند. |

### معماری

جهت‌گیری پیاده‌سازی فعلی **Modular Monolith** است، نه مجموعه‌ای از Microserviceهای زودهنگام. مرزهای دامنه درون یک بک‌اند قابل استقرار حفظ می‌شوند؛ استخراج سرویس مستقل باید بر اساس نیاز اندازه‌گیری‌شده مقیاس، جداسازی یا عملیات و با ADR بازبینی‌شده انجام شود.

~~~mermaid
flowchart TB
    CLIENT[کلاینت‌ها و اتصال‌های مورداعتماد] --> HTTP[مرز HTTP مبتنی بر Fastify]
    HTTP --> AUTH[اعتبارسنجی Session]
    AUTH --> TENANT[زمینه Tenant احرازشده]
    TENANT --> MODULES
    subgraph MODULES[ماژول‌های مستقل بک‌اند]
      ID[هویت و عضویت]
      LEDGER[دفترکل و ثبت مالی]
      COMM[کمیسیون]
      PAY[پرداخت و چرخه Batch]
      OUT[Outbox و تحویل Webhook]
      OPS[سلامت و مشاهده‌پذیری]
    end
    MODULES --> PG[(PostgreSQL)]
    PG --> RLS[Context تراکنشی و کنترل‌های RLS]
    OUT --> EXT[مصرف‌کنندگان خارجی Webhook]
    OPS --> MON[Metrics و ابزارهای عملیات]
~~~

این نمودار یک نمای منطقی از مخزن است؛ نه توپولوژی استقرار، مدل تهدید کامل یا اثبات اتصال همه ماژول‌ها در ترکیب Production.

### خط مبنای فناوری

| موضوع | خط مبنای فعلی مخزن |
|---|---|
| Runtime | Node.js؛ Workflowهای CI از Node.js 22 استفاده می‌کنند |
| زبان | TypeScript با تنظیمات Strict |
| HTTP | Fastify 5 |
| ذخیره‌سازی | PostgreSQL با Migrationهای SQL نسخه‌بندی‌شده |
| دسترسی دیتابیس | node-postgres با نام پکیج pg؛ استفاده از PGlite در برخی تست‌های ایزوله |
| کنترل کیفیت | Node Test Runner، Workflowهای Integration روی PostgreSQL واقعی، حاکمیت مستندات، اعتبارسنجی قراردادها و Workflowهای مدل صوری |
| قرارداد API و رویداد | آثار نسخه‌بندی‌شده OpenAPI و AsyncAPI |

نسخه‌های فناوری و تعریف Workflowها مرجع نهایی‌اند. این خلاصه جایگزین Lockfile، تاریخچه Migration یا ADR مرتبط نیست.

### شروع سریع

پیش‌نیازها: Node.js نسخه 22 یا نسخه سازگار پشتیبانی‌شده، npm و Git. برای سوئیت‌های Integration با دیتابیس واقعی به PostgreSQL نیاز است.

~~~bash
git clone https://github.com/tecpey/lottorito-platform.git
cd lottorito-platform/platform

npm ci
npm run build
npm test
~~~

Runner کامل Regression مبتنی بر PostgreSQL را فقط روی یک **نمونه دیتابیس آزمایشی و دورریختنی** اجرا کنید. این Runner برای هر سوئیت دیتابیس جداگانه ایجاد و حذف می‌کند:

~~~bash
cd ..
TENANT_CRED_TEST_DATABASE_URL='postgresql://<user>:<password>@localhost:5432/postgres' \
  ./scripts/run-regression.sh
~~~

ماتریس تست معتبر را CI و Scriptهای مخزن تعیین می‌کنند. موفقیت Build یا Unit Test محلی جایگزین سوئیت‌های امنیتی و هم‌زمانی روی PostgreSQL واقعی نیست.

### نقشه مخزن

| مسیر | مسئولیت |
|---|---|
| platform/src/ | ماژول‌های بک‌اند و ترکیب سرور |
| platform/db/migrations/ | تغییرات نسخه‌بندی‌شده Schema و Privilegeهای PostgreSQL |
| platform/test/ | تست‌های Unit، Integration، Negative-Control و Concurrency |
| platform/bench/ | دارایی‌های تست عملکرد و بار |
| contracts/ | قراردادهای نسخه‌بندی‌شده OpenAPI، AsyncAPI و اعتبارسنجی |
| formal/ | مدل‌های TLA+ و آثار تحلیل صوری |
| scripts/ | ابزارهای مستندات، قراردادها و Regression |
| .github/workflows/ | CI، دیتابیس، قرارداد، مستندات و Workflowهای صوری |
| docs/en/ | مستندات مرجع انگلیسی |
| docs/fa/ | مستندات مرجع فارسی |
| ops/ | دارایی‌های عملیات و بازیابی |
| AGENTS.md | راهنمای الزامی فعالیت در مخزن |
| SECURITY.md | سیاست گزارش آسیب‌پذیری؛ پیش از اتکا به محتوای فعلی آن را بررسی کنید |

### مستندات

- [فهرست مستندات فارسی](docs/fa/README.md)
- [فهرست مستندات انگلیسی](docs/en/README.md)
- [وضعیت تأییدشده پروژه و نقطه ادامه](docs/fa/engineering/project-status.md)
- [مستندات معماری](docs/fa/architecture/)
- [دفتر ثبت تصمیم‌ها](docs/fa/engineering/decision-register.md)
- [مستندات مهندسی و عملیات](docs/fa/engineering/)
- [راهنمای فعالیت Agentها](AGENTS.md)
- [سیاست امنیتی](SECURITY.md)

مستندات فارسی و انگلیسی از اعتبار یکسان برخوردارند. هر تغییر معنادار مستنداتی باید در همان شاخه و Pull Request در هر دو زبان اعمال شود. کنترل ساختاری CI لازم است، اما جایگزین بازبینی معنایی نیست.

### قواعد مهندسی و مشارکت

۱. پیش از تغییر کد یا معماری، AGENTS.md، سند وضعیت جاری پروژه و دفتر تصمیم‌های مرتبط را بخوانید.

۲. پیش از شروع کار، main، Issueها، Pull Requestها، Migrationها و تست‌های موجود را بررسی کنید. قابلیت موجود را دوباره نسازید و Issue تکراری ایجاد نکنید.

۳. تغییرات را محدود و مستقل نگه دارید؛ از شاخه اختصاصی و Pull Request قابل‌بازبینی استفاده کنید.

۴. هویت Tenant، مجوزدهی، ثبت مالی، Idempotency، هم‌زمانی و تاریخچه Audit را مرز امنیتی و یکپارچگی بدانید، نه صرفاً قراردادهای برنامه.

۵. در مسیرهای مرتبط، تست منفی و خصمانه برای رد دسترسی، دسترسی بین Tenantها، Replay، Race، Rollback و شکست جزئی اضافه کنید.

۶. تا حد امکان Migrationها را افزایشی نگه دارید؛ تغییرات Privilege، رفتار Rollback/Recovery و سازگاری با Workerهای در حال اجرا را بازبینی کنید.

۷. فرض‌های مدل صوری و Negative Controlها را حفظ کنید. برای سبز کردن CI، اثبات یا Gate را تضعیف نکنید.

۸. برای هر ادعای راستی‌آزمایی، Commit، محیط، فرمان‌ها، نتیجه و Artifact نگهداری‌شده را دقیق ثبت کنید.

۹. اعتبارنامه، کلید خصوصی، داده Production یا Secret مشتری و شریک را Commit نکنید.

۱۰. بدون مجوز صریح مالک، Merge، Deploy، فعال‌سازی Migration/Scheduler در Production یا تغییر تنظیمات مخزن انجام ندهید.

### مواردی که نباید ادعا شوند

وجود Source Code، Migration، Workflow، Model یا سند به‌تنهایی آمادگی Production را ثابت نمی‌کند. این مخزن به‌تنهایی موارد زیر را اثبات نمی‌کند:

- تکمیل محصول مشتری‌محور Affiliate یا Lottery؛
- تکمیل UI اپراتور، Affiliate/Agent یا مشتری؛
- وجود Sandbox زنده، مجاز و تأییدشده شریک یا ارائه‌دهنده خارجی؛
- مجوز نگهداری، مسدودسازی، تبدیل یا پرداخت وجوه مشتری؛
- مجاز بودن فعالیت در حوزه قضایی مشخص؛
- استقرار Production، اعتبارنامه Production، SLO مصوب یا تصمیم Go-Live.

Issueهای باز و Decision Register مرجع Gateهای حل‌نشده هستند. پیش از هر تصمیم انتشار، آن‌ها را در برابر Commit دقیق و جاری main دوباره ارزیابی کنید.

---

<p align="center">
  <sub>Lottorito · TecPey · Evidence-led platform engineering · مهندسی پلتفرم مبتنی بر شواهد</sub>
</p>
