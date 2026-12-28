# Delivery Guard: Circuit Breaker و Pacing سطح Endpoint نسخهٔ ۱

**شناسه سند:** LOT-ENG-OB-005 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۴ چک‌لیست استقرار / ردیف ریسک باقی‌ماندهٔ ۱ گزارش Production Readiness Review (LOT-OPS-011): محافظت تحویل per-tenant. پایهٔ پژوهش: راهنمای مقیاس‌پذیری webhook مربوط به Svix («توقف endpoint هایی که مدت کافی شکست خورده‌اند با circuit breaker — شکست آهسته را به شکست سریع تبدیل می‌کند»)، راهنمای جداسازی tenant مربوط به Hookdeck (breaker سه‌وضعیتی با cooldown و یک probe)، OWASP Webhook Security Cheat Sheet (حد تحویل per-subscriber؛ غیرفعال‌سازی endpoint هایی که مدام شکست می‌خورند)، طراحی تحویل tenant-safe مربوط به developers.dev (جداسازی بر اساس endpoint؛ redrive کنترل‌شده).

## Doctrine کدگذاری‌شده

- **جداسازی بر اساس endpoint:** وضعیت به‌ازای هر (tenant, product, endpoint) نگهداری می‌شود — یک receiver خراب هرگز نمی‌تواند دیگری را گرسنگی بدهد؛ هرگز breaker سراسری نه (تست‌شده: A باز → B عادی تحویل می‌دهد).
- **breaker سه‌وضعیتی** (ی closed → open → half-open → closed):
  - با شکست‌های متوالی باز می‌شود (پیش‌فرض ۵)، نه با هر شکست تکی؛
  - cooldown (پیش‌فرض ۳۰ ثانیه)، سپس transition تنبل open→half-open دقیقاً «یک» probe را می‌پذیرد؛
  - موفقیت probe می‌بندد و ردیف شکست را ریست می‌کند (قانون redrive کنترل‌شده)؛
  - شکست probe فوراً دوباره باز می‌کند.
- **Rate pacing سطح endpoint:** حداقل فاصلهٔ بین تلاش‌ها (به‌صورت پیش‌فرض خاموش؛ تنظیم tier به‌ازای هر endpoint) تا receiver در حال بازیابی جریانی «پخش‌شده» بگیرد، نه backlog همزمان‌شده (کنترل retry-storm).
- **معناشناسی wire-skip:** وقتی باز است، تلاش‌های تحویل «رد می‌شوند» — برنامهٔ retry/dead-letter مربوط به relay همچنان مالک backlog است؛ breaker از سیم محافظت می‌کند، نه از قرارداد. معناشناسی at-least-once بدون تغییر (وضعیت in-memory به‌صورت طراحی — «نه» ledger تحویل پایدار).
- **سطح Retry-After:** متد `canDeliver` cooldown باقی‌مانده را برمی‌گرداند تا transport ها بتوانند آن را رعایت کنند.

## اتصال (Wiring)

`new RegistryWebhookPublisher(store, publisherFactory, guard?)` — guard اختیاری است؛ بدون آن تحویل دقیقاً مثل قبل رفتار می‌کند. با آن، `publish` قبل از ساخت publisher، breaker را per endpoint بررسی می‌کند و endpoint های باز را رد می‌کند.

## شواهد (G27، store واقعی + publisher های واقعی، 6/6)

- G27-01 باز شدن پس از N شکست متوالی؛ رد شدن سیم وقتی باز است؛ سطح Retry-After
- G27-02 cooldown → half-open → یک probe → موفقیت probe می‌بندد؛ ریست ردیف شکست (۴ شکست < ۵ یعنی بسته می‌ماند)
- G27-03 شکست probe فوراً دوباره باز می‌کند
- G27-04 جداسازی endpoint از طریق publisher سیم‌کشی‌شده: A باز → صفر تلاش سیم برای A، B عادی تحویل می‌دهد (رجیستری PostgreSQL واقعی، RLS زنده)
- G27-05 pacing سطح endpoint (حداقل فاصله؛ endpoint دیگر pace نمی‌شود)
- G27-06 قابلیت مشاهدهٔ snapshot + admin reset
