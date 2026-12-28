# تست بار (Prod-Shaped، ۲× Peak) نسخهٔ ۱

**شناسه سند:** LOT-OPS-015 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۳ چک‌لیست استقرار Production Readiness Review (LOT-OPS-011). پایهٔ پژوهش: راهنمای API-performance ی ی navtutorial (ی percentiles + throughput + نرخ خطا ی ظرفیت را تعریف می‌کنند؛ «شکست را قبل از شروع تعریف کن»)، آموزش autocannon ی ی loadfocus (ی wrapper ی آستانه‌ای ی که اجرا را fail ی می‌کند)، doctrine ی ی OphirPay ی PERFORMANCE.md (ی workload ی mixed ی prod-shaped از طریق route handler های «واقعی»؛ آستانه‌ها به‌عنوان فایل policy ی دستی‌نگهداری‌شده؛ گیت developer-run ی اختیاری-CI).

## Harness (`platform/bench/loadtest.ts`)

- سرور production-shaped ی «واقعی» (ی buildProductionServer: ی هویت fail-closed، ی tenant pool registry، ی مسیرهای payout، ی metrics) روی PostgreSQL ی «واقعی» — هرگز mock ی نه.
- ترکیب مسیرهای prod-shaped ی از طریق handler های واقعی: `/healthz` ی (ی ساده)، ی `/metrics` ی (ی fan-out ی collector)، ی `/whoami` ی (ی auth + identity-cache + اتصال ALS ی tenant) — مسیر احرازشده «همان» مسیر tenant-resolution ی است.
- نردبان پله‌ای: baseline ی ۱۰c ی → ی peak ی ۵۰c ی → ی **۲× ی peak ی ۱۰۰c** ی (ی gated) ی → ی stress ی ۱۵۰c ی (ی فقط مشاهده، هرگز gated ی نه).
- بهترین از N نمونه (ی پیش‌فرض ۲) برای نویز shared-runner؛ آستانه‌های تأخیر با margin ی مستند اعمال می‌شوند (ی doctrine ی OphirPay)؛ **نرخ خطا «مطلق» است** (ی یک 5xx ی یگانه، آن سطح را fail ی می‌کند).
- فایل policy ی `platform/bench/baselines.json` ی «AUTHORITATIVE» ی است (ی بدون ادغام بی‌صدا با پیش‌فرض‌ها)؛ آستانه‌ها deliberate ی هستند، نه recorded.

## شواهد تأییدشده (ی ۲۰۲۶-۱۲-۲۸، ی PostgreSQL ی واقعی، ی best-of-2 ی × ی ۸ ثانیه)

```
healthz@100c  rps=1499 p95=122ms p99=161ms err=0%
metrics@100c  rps= 763 p95=319ms p99=512ms err=0%
whoami@100c   rps=2063 p95= 84ms p99= 90ms err=0%
LOAD TEST PASS — all SLO thresholds held through 2x peak
```

## یافتهٔ مهندسی که harness ی آن را برطرف کرد (LDR-148)

Harness ی یک نقص «واقعی» را آشکار کرد: `/metrics` ی حدود ۲۷ rps ی با p99 ی چندثانیه‌ای زیر بار بود — هر scrape ی برای هر منبع DB-backed ی اتصال‌های مدیریتی ی تازه باز می‌کرد. اصلاح: منابع DB-backed ی (ی سیگنال‌های سن ی outbox/rail) از مسیر scrape ی به `collectDbMetrics()` ی منتقل شدند که توسط حلقهٔ فاصله‌ای پس‌زمینه ی (ی `startDbMetricsLoop`، ی ۵ ثانیه، ی unref، ی متوقف ی در ی shutdown) ی رانده می‌شود؛ مسیر scrape ی فقط منابع in-memory ی را جمع می‌کند و render ی می‌کند — **/metrics: ی ۲۷ ی → ی ۷۶۳+ ی rps ی در ی ۱۰۰c**. ی G26 ی برای این تفکیک ی به‌روز ی شد (ی ۵/۵).

## قواعد عملیاتی

- گیت developer-run ی اختیاری-CI: قبل از merge ی تغییرات مسیرهای داغ ی (ی wiring ی سرور، ی metrics، ی هویت، ی pool y registry) ی اجرا ی شود؛ هرگز روی production ی یا شخص ثالث ی نه.
- `baselines.json` ی هنگام تغییر عمدی ی رفتار، ی عمداً ی به‌روز ی شود؛ سطح stress ی زانو ی (ی knee) ی را مستند ی می‌کند، ی gate ی نمی‌کند.
- خلاصهٔ ظرفیت برای برنامه‌ریزی: تا ۱۰۰ همزمان، ی ≥۷۶۳ rps ی روی ی بدترین ی مسیر ی با ی ۰ ی خطا ی در ی نردبان ی gated؛ ی knee ی برای ی اولین ی بار ی در ی stress ی ۱۵۰c ی (ی رشد ی tail ی p99) ی دیده ی شد.
