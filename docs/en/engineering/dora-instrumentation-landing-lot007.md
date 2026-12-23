# LOT-007 Delivery Instrumentation — DORA Metrics Stage 1 (ADR-005)

**Document ID:** LOT-OPS-007 | **Version:** 1.0.0 | **Status:** DORA stage-1 instrumentation landed with a live repo report | **Date:** 2026-12-23

## English

### Scope
This record covers the LOT-007 slice: the ADR-005 delivery instrumentation, **stage 1** — the DORA five-metric computation layer plus a read-only GitHub collector, verified against the real repository records.

### Research basis (deep search, December 2026)
- **Current DORA model (dora.dev, updated 2026-01): five metrics, two factors** — throughput: change lead time, deployment frequency, failed deployment recovery time; instability: change failure rate, deployment rework rate (added 2024).
- **2023 redefinition**: MTTR became *Failed Deployment Recovery Time* — only deployment-caused failures count; external outages are excluded (dora.dev metrics history).
- **2024**: recovery time moved to the throughput side; rework rate added as the fifth metric (IBM, dora.dev).
- **2025**: the fixed Elite/High/Medium/Low tiers were retired in favour of response distributions (2025 State of DevOps/AI report: best ranges — DF on demand 16.2%, lead time <1 h 9.4%, recovery <1 h 21.3%, CFR 0–2% 8.5%, rework 0–2% 6.9%). This module therefore reports each metric's position against published ranges instead of assigning a tier.
- **Formulas** (groundcover, 2026-12): medians for lead time and recovery time to reduce extreme-value influence; count deployments reaching production including hotfixes/rollbacks; exclude pipeline failures that never reach production.
- **Measurement discipline** (stephane-robert.info, 2026-10): each metric alone is gameable; diagnostic value comes from reading all five together; collect 2–4 weeks of baseline before acting.
- **Stage-2 runtime OTel** (base14 docs 2026-12, @fastify/otel 1.0.3, OpenTelemetry SDK 3): `@fastify/otel` is the maintained Fastify instrumentation (the generic one is deprecated); requires Node ≥22.15, API 1.10.x; ~1–3 ms latency and 2–5% CPU overhead; sampling + BatchSpanProcessor for production. **Deliberately gated**: runtime instrumentation without a chosen observability backend is wasted scope — the vendor/region decision is owner-gated per ADR-004, so stage 2 waits for it (revisit trigger recorded).

### What landed
- **`platform/src/dora/metrics.ts`** — pure computation layer: the five metrics with median-based time metrics, unmeasurable-accounting (data quality is a first-class output: PRs without commits/merge timestamps and incidents without restoration are counted, never silently dropped), negative lead times treated as clock skew and excluded, `days` validation, and 2025-range positioning.
- **`platform/src/dora/collector.ts`** — read-only GitHub REST collector (Node built-in fetch, no runtime dependencies beyond optional `undici`): merged PRs over the look-back window are the stage-1 deployment proxy (merge to main = one production deployment), PR labels `dora:failed` / `dora:rework` carry the CFR/rework signals, per-PR commit timestamps feed lead time, graceful degradation counts unmeasurable instead of failing, optional corporate-proxy support via undici's fetch+ProxyAgent pair (mixing a standalone ProxyAgent with global fetch breaks on version drift — recorded as a defect found).
- **Stage-1 tagging convention** (recorded, to be used from now on): PRs that cause a production incident get `dora:failed`; incident-driven unplanned deployments get `dora:rework`.

### Live evidence — first real DORA report computed from this repository (2026-12-23, 30-day window)
```json
{
  "deploymentFrequencyPerDay": 0.43,
  "changeLeadTimeMedianHours": 0.03,
  "failedDeploymentRecoveryMedianHours": null,
  "changeFailureRatePercent": 0,
  "deploymentReworkRatePercent": 0,
  "dataQuality": { "deployments": 13, "mergedPulls": 13, "unmeasurableLeadTime": 0, "unmeasurableRecovery": 0 },
  "positioning": { "deployment-frequency": "below best range", "change-lead-time": "best range (< 1 h)",
                   "failed-deployment-recovery-time": "no data", "change-failure-rate": "best band (0-2%)",
                   "deployment-rework-rate": "best band (0-2%)" }
}
```
Reading (per the measurement discipline): 13 merges in 30 days (~0.43/day — weekly-ish cadence), median lead time ~2 minutes (merge-time only; commit-to-merge median inside the window), zero failures/rework so far. Honest caveat: with only 13 deployments and no recorded incidents yet, CFR/rework/recovery carry little signal — the baseline window to watch is the next 2–4 weeks, and recovery time stays "no data" until stage 2 incident timestamps exist.

### Evidence — tests
7/7 DORA tests (pure computation invariants: DF per-day math, median with odd samples + unmeasurable accounting + skew exclusion, CFR label-based merged-only, rework share, recovery over restored incidents only, end-to-end report with positioning and data quality, empty-data NaN + "no data" behaviour). Full suite: **43/43 green** (`tsc` strict + `node --test`).

### Defects found during the build — fixed and recorded
1. Mixing a standalone `undici.ProxyAgent` with the global `fetch` fails (`invalid onRequestStart method` — version drift between undici copies) → the collector now uses undici's own `fetch` + `ProxyAgent` as a pair when a proxy is configured.
2. Node's built-in `fetch` ignores proxy environment variables (DNS `EAI_AGAIN` in proxied networks) → motivated the proxy support above; in unproxied environments the direct path is used.

### Evidence discipline
The live collector ran read-only against the public GitHub API of this repository. No production system, real partner, real money flow, deployment or external database was accessed. All test fixtures are synthetic.

### Remaining (recorded order)
- **Stage 2 (owner-gated)**: runtime OTel via `@fastify/otel` + SDK 3, incident restoration timestamps, and a metrics destination — blocked on the observability vendor/region decision per ADR-004.
- **Next slice**: withdrawal-path negative tests (LOT-PAYOUT-001 precondition).

## فارسی

### دامنه
این سجل اسلایس LOT-007 را پوشش می‌دهد: ابزارسنجی تحویل ADR-005، **مرحله‌ی ۱** — لایه‌ی محاسبات پنج‌معیاری DORA به‌علاوه‌ی یک collector فقط-خواندنی گیت‌هاب، راستی‌آزمایی‌شده روی رکوردهای واقعی همین ریپو.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **مدل فعلی DORA (dora.dev، به‌روزرسانی 2026-01): پنج معیار، دو عامل** — throughput: change lead time، deployment frequency، failed deployment recovery time؛ instability: change failure rate، deployment rework rate (افزوده‌شده در ۲۰۲۴).
- **بازتعریف ۲۰۲۳**: MTTR به *Failed Deployment Recovery Time* تبدیل شد — فقط خرابی‌های ناشی از استقرار شمرده می‌شوند؛ خاموشی‌های بیرونی مستثنی‌اند (تاریخچه‌ی معیارهای dora.dev).
- **۲۰۲۴**: زمان بازیابی به سمت throughput منتقل شد؛ rework rate به‌عنوان معیار پنجم اضافه شد (IBM، dora.dev).
- **۲۰۲۵**: دسته‌های ثابت Elite/High/Medium/Low کنار گذاشته شدند و جای خود را به توزیع پاسخ‌ها دادند (گزارش ۲۰۲۵: بهترین بازه‌ها — DF on-demand ۱۶٫۲٪، lead time <1h ۹٫۴٪، بازیابی <1h ۲۱٫۳٪، CFR 0–2٪ ۸٫۵٪، rework 0–2٪ ۶٫۹٪). بنابراین این ماژول موقعیت هر معیار را نسبت به بازه‌های منتشرشده گزارش می‌کند نه تخصیص دسته.
- **فرمول‌ها** (groundcover، 2026-12): میانه برای lead time و recovery time برای کاهش اثر مقادیر پرت؛ شمارش استقرارهای رسیده به تولید شامل hotfix/rollback؛ حذف شکست‌های pipeline که هرگز به تولید نمی‌رسند.
- **انضباط اندازه‌گیری** (stephane-robert.info، 2026-10): هر معیار به‌تنهایی قابل‌بازی است؛ ارزش تشخیصی از خواندن هر پنج معیار با هم می‌آید؛ قبل از اقدام ۲ تا ۴ هفته baseline جمع کنید.
- **OTel زمان‌اجرا مرحله‌ی ۲** (مستندات base14 2026-12، @fastify/otel 1.0.3، SDK 3): `@fastify/otel` ابزارسنج نگه‌داشته‌شده‌ی Fastify است (نسخه‌ی عمومی deprecated)؛ نیازمند Node ≥22.15، API 1.10.x؛ سربار ~۱–۳ms تأخیر و ۲–۵٪ CPU؛ sampling + BatchSpanProcessor برای تولید. **آگاهانه gated شده**: ابزارسنجی زمان‌اجرا بدون backend انتخاب‌شده‌ی observability اتلاف دامنه است — تصمیم وندر/ناحیه gated مالک طبق ADR-004 است، پس مرحله‌ی ۲ منتظر آن می‌ماند (محرک بازنگری ثبت شده).

### آنچه فرود آمد
- **`platform/src/dora/metrics.ts`** — لایه‌ی محاسبات خالص: پنج معیار با معیارهای زمانی میانه‌محور، حساب‌کردن unmeasurable (کیفیت داده خروجی درجه‌یک است: PRهای بدون کامیت/زمان مرج و incidentهای بدون بازیابی شمرده می‌شوند، هرگز بی‌صدا حذف نمی‌شوند)، lead time منفی به‌عنوان انحراف ساعت excluded، اعتبارسنجی `days`، و positioning بازه‌های ۲۰۲۵.
- **`platform/src/dora/collector.ts`** — collector فقط-خواندنی GitHub REST (fetch داخلی Node، بدون وابستگی زمان‌اجرا جز `undici` اختیاری): PRهای مرج‌شده در بازه‌ی look-back پروکسی استقرار مرحله-۱ هستند (هر مرج به main = یک استقرار تولید)، برچسب‌های PR یعنی `dora:failed` / `dora:rework` سیگنال‌های CFR/rework را حمل می‌کنند، timestampهای کامیت هر PR خوراک lead time هستند، degrade شدن با لطف به‌جای شکست، پشتیبانی اختیاری از پروکسی سازمانی از طریق جفت fetch+ProxyAgent خود undici (ترکیب ProxyAgent مستقل با fetch گلوبال روی ناسازگاری نسخه می‌شکند — به‌عنوان عیب یافت‌شده ثبت شد).
- **قرارداد برچسب‌گذاری مرحله-۱** (ثبت‌شده، از این پس به کار می‌رود): PRهایی که incident تولیدی می‌سازند `dora:failed` می‌گیرند؛ استقرارهای برنامه‌ریزی‌نشده‌ی ناشی از incident `dora:rework` می‌گیرند.

### شواهد زنده — اولین گزارش واقعی DORA محاسبه‌شده از این ریپو (2026-12-23، بازه‌ی ۳۰ روزه)
```json
{
  "deploymentFrequencyPerDay": 0.43,
  "changeLeadTimeMedianHours": 0.03,
  "failedDeploymentRecoveryMedianHours": null,
  "changeFailureRatePercent": 0,
  "deploymentReworkRatePercent": 0,
  "dataQuality": { "deployments": 13, "mergedPulls": 13, "unmeasurableLeadTime": 0, "unmeasurableRecovery": 0 },
  "positioning": { "deployment-frequency": "below best range", "change-lead-time": "best range (< 1 h)",
                   "failed-deployment-recovery-time": "no data", "change-failure-rate": "best band (0-2%)",
                   "deployment-rework-rate": "best band (0-2%)" }
}
```
خوانش (طبق انضباط اندازه‌گیری): ۱۳ مرج در ۳۰ روز (~۰٫۴۳ در روز — ضرب‌آهنگ هفته‌ای)، میانه‌ی lead time حدود ۲ دقیقه، صفر شکست/rework تاکنون. هشدار صادقانه: با فقط ۱۳ استقرار و هیچ incident ثبت‌نشده، CFR/rework/recovery هنوز سیگنال کمی دارند — بازه‌ی baseline قابل‌مشاهده ۲ تا ۴ هفته‌ی آینده است و recovery time تا وجود timestampهای incident در مرحله‌ی ۲ «no data» می‌ماند.

### شواهد — تست‌ها
۷/۷ تست DORA (اوراق محاسبات خالص: ریاضی DF روزانه، میانه با نمونه‌های فرد + حساب unmeasurable + حذف skew، CFR فقط-مرج مبتنی بر برچسب، سهم rework، بازیابی فقط روی incidentهای بازیابی‌شده، گزارش سرتاسری با positioning و کیفیت داده، رفتار NaN و «no data» با داده‌ی خالی). مجموعه‌ی کامل: **۴۳/۴۳ سبز** (`tsc` strict + `node --test`).

### عیوب یافت‌شده در ساخت — رفع و ثبت‌شده
1. ترکیب `undici.ProxyAgent` مستقل با `fetch` گلوبال می‌شکند (`invalid onRequestStart method` — ناسازگاری نسخه بین کپی‌های undici) → collector اکنون هنگام تنظیم پروکسی از جفت `fetch` + `ProxyAgent` خود undici استفاده می‌کند.
2. `fetch` داخلی Node متغیرهای محیطی پروکسی را نادیده می‌گیرد (DNS `EAI_AGAIN` در شبکه‌های پراکسی‌دار) → انگیزه‌ی پشتیبانی پروکسی بالا؛ در محیط‌های بدون پروکسی مسیر مستقیم استفاده می‌شود.

### انضباط شواهد
collector زنده فقط-خواندنی روی API عمومی گیت‌هاب همین ریپو اجرا شد. هیچ سیستم تولیدی، شریک واقعی، جریان پول واقعی، استقرار یا دیتابیس بیرونی در دسترس یا استفاده نبوده. همه‌ی fixtureهای تست سنتتیک‌اند.

### باقی‌مانده (ترتیب ثبت‌شده)
- **مرحله‌ی ۲ (gated مالک)**: OTel زمان‌اجرا با `@fastify/otel` + SDK 3، timestampهای بازیابی incident، و مقصد متریک‌ها — منوط به تصمیم وندر/ناحیه‌ی observability طبق ADR-004.
- **اسلایس بعدی**: تست‌های منفی مسیر برداشت (پیش‌نیاز LOT-PAYOUT-001).
