# Metrics Endpoint و SLO پایه نسخهٔ ۱

**شناسه سند:** LOT-OPS-012 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۲ چک‌لیست استقرار Production Readiness Review (LOT-OPS-011): سطح metrics + خط پایهٔ SLO. پایهٔ پژوهش: *Zen of Prometheus* و شیوه‌های رسمی alerting (prometheus.io/docs/practices)، متد RED و قانون سه خروجی SRE (pages/tickets/logging).

## قرارداد

- **صفر وابستگی جدید:** registry نوع‌دار، فرمت متنی Prometheus (0.0.4) را با escaping درست رندر می‌کند — counter، gauge، histogram (`_bucket`/`_sum`/`_count`).
- **قانون counter ها:** فقط counter خام؛ Prometheus با `rate()` نرخ را مشتق می‌کند.
- **انضباط cardinality:** هر لیبل BOUNDED است — لیبل route همان الگوی route است (`routeOptions.url`)، هرگز مسیر خام (تست‌شده: مسیر خام هرگز به‌عنوان مقدار لیبل ظاهر نمی‌شود). بدون tenant id، بدون endpoint id، بدون URL.
- **امنیت:** `/metrics` بدون احراز هویت اما فقط-خواندنی است و بیرون از scope احراز هویت ثبت می‌شود (encapsulation حیطهٔ health، ADR-009)؛ هیچ شناسهٔ tenant و هیچ secret را expose نمی‌کند (تست‌شده).
- **collector هرگز scrape را نمی‌شکند:** هر منبع جداگانه try/catch شده؛ DB مرده gauge ها را تنزل می‌دهد، نه endpoint را.

## metric های expose شده

| Metric | نوع | لیبل‌ها | معنا |
|---|---|---|---|
| lottorito_build_info | gauge | version | build در حال اجرا |
| lottorito_http_requests_total | counter | method, route, code | RED در R/E |
| lottorito_http_request_duration_seconds | histogram | method, route | RED در D (۱۰ bucket، ۵ms..5s) |
| lottorito_outbox_pending / leased / published / dead | gauge | — | وضعیت تحویل V16 (عمق = context) |
| lottorito_outbox_oldest_pending_seconds / oldest_dead_seconds | gauge | — | سن = سیگنال page (doctrine لایهٔ LDR-103) |
| lottorito_rail_submitted_stale / in_transit_stale | gauge | — | payout های rail گذشته از window های stale/unknown-outcome |
| lottorito_identity_cache_size / hits / misses / stale_drops | gauge | — | رفتار cache لایهٔ LDR-138 |
| lottorito_tenant_pools_open | gauge | — | اندازهٔ pool registry |
| lottorito_relay_scheduler_up | gauge | loop, state | زنده‌بودن scheduler (outbox/rail) |

## خط پایهٔ SLO (alert روی burn، نه روی هر 500)

| SLI | هدف | سیگنال page |
|---|---|---|
| در دسترس‌بودن API (غیر 5xx) | ۹۹.۹٪ ماهانه | fast-burn یعنی ۱۴.۴× (۵ دقیقه) |
| تأخیر تحویل (قدیمی‌ترین pending) | < ۶۰ ثانیه | سن > ۳۰۰ ثانیه → page؛ ۶۰..۳۰۰ → ticket |
| جمعیت dead-letter | ۰ | غیرصفر ماندن پشت window تأیید → page (LDR-103) |
| نرخ رد شدن identity | < ۰.۱٪ | بالا ماندن پایدار → بررسی (ممکن است حمله باشد) |

alert های burn-rate طبق شیوهٔ Prometheus: page روی fast burn، ticket روی slow burn — gauge های عمق پنل dashboard اند، هرگز page نیستند.

## اتصال (Wiring)

`buildProductionServer({ metrics: true })` — registry را می‌سازد، hook های RED را به کل app وصل می‌کند، `/metrics` را بیرون از scope احراز هویت ثبت می‌کند و منابع runtime را تغذیه می‌کند (metrics fn مربوط به outbox relay، rail stale counts، stats مربوط به identity cache، اندازهٔ pool registry، زنده‌بودن scheduler).

## شواهد (G26، Fastify واقعی + PostgreSQL واقعی، 5/5)

- G26-01 فرمت متنی Prometheus با HELP/TYPE + build_info
- G26-02 counter/histogram ثبت‌شده روی درخواست‌های واقعی (مسیرهای 200 + 401)
- G26-03 gauge های runtime جمع‌آوری شدند (outbox/rail/identity/pools/زنده‌بودن scheduler)
- G26-04 cardinality: مسیر خام هرگز به لیبل ها نشت نمی‌کند
- G26-05 بدون tenant uuid/secret در خروجی؛ scrape بدون احراز هویت موفق
