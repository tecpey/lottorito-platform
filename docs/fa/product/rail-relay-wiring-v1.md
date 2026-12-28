# سیم‌کشی رلهٔ rail نسخهٔ ۱ (چرخهٔ حیات شروع سرور)

**شناسه سند:** LOT-ENG-PAYOUT-023 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (PR در انتظار merge) | **Migration:** ندارد (فقط runtime)

## هدف

شکاف owner-gated ی LDR-130 را می‌بندد: ماژول زمان‌بند رلهٔ rail اکنون مسیر سیم‌کشی به چرخهٔ حیات سرور دارد. `wireRailRelayScheduler(app, opts)` زمان‌بند fan-out را با همان کارخانهٔ registry-backed که HTTP استفاده می‌کند راه می‌اندازد و آن را از طریق چرخهٔ خاموشی Fastify متوقف می‌کند.

## قرارداد (بر پایهٔ دیپ‌سرچ چرخهٔ خاموشی Fastify v5)

- **نقطهٔ فراخوانی:** باید بلافاصله پس از بازگشت `buildServer()` و پیش از اولین درخواست / `app.ready()` فراخوانی شود — Fastify پس از شروع، hookها را منجمد می‌کند (`FST_ERR_INSTANCE_ALREADY_LISTENING`) و سیم‌کشی دیرهنگام ساختاری ناممکن است. نقطهٔ طبیعی، بلافاصله قبل از `listen()` است.
- **خاموشی:** `close()` ی Fastify گوش دادن را متوقف می‌کند ← درخواست‌های در جریان تخلیه می‌شوند ← hookهای `onClose` اجرا می‌شوند — hook ی `onClose` سیم‌کشی، AbortSignal ی زمان‌بند را abort می‌کند؛ پس `app.close()` تنها مسیر خاموشی است. `handle.stop()` صریح نیز موجود است.
- **مدل اجرا:** به‌صورت in-process (امروز تک‌فرایندی). `RAIL_RELAY_DISABLED=1` کلید قطع اپراتوری بدون تغییر کد است. استقرارهای چندریلیک باید یک فرایند زمان‌بند-فعال per cell داشته باشند (الگوی external-runner به‌عنوان گام بعدی مستند شد).
- **کلیدهای env:** `RAIL_RELAY_DISABLED` (kill switch)، `RAIL_RELAY_INTERVAL_SECONDS` (بازتعریف interval؛ پیش‌فرض ماژول ۳۰ ثانیه، حداقل ۵).
- **مسیر داده:** بدون تغییر و ایمن — زمان‌بند همان `relayInboxBatch` را درون `runWithTenant` می‌راند؛ poolها از طریق registry با HTTP مشترک‌اند، credential دوباره mint نمی‌شود و revoke همچنان fail-closed است.

## API

| خروجی | توضیح |
|---|---|
| `wireRailRelayScheduler(app, opts)` | شروع + اتصال به چرخهٔ حیات؛ `{ started, stop }` برمی‌گرداند |
| `RailRelayWiringOptions` | `managementConnect`، `makeService`، `intervalSeconds`، `workerId`، `disabled`، `log` |

## تست‌ها (e2e روی PostgreSQL واقعی)

- **G16-01** زمان‌بند سیم‌کشی‌شده یک submit ی در انتظار را داخل یک نمونهٔ زندهٔ `buildServer` اعمال می‌کند (lease با workerId سیم‌کشی مهر می‌خورد)؛ `app.close()` آن را تمیز متوقف می‌کند
- **G16-02** فلگ `disabled` چیزی را راه نمی‌اندازد (`makeService` اگر ساخته می‌شد throw می‌کرد — مسیر kill-switch اثباتاً اجرا نمی‌شود)

رگرسیون با سیم‌کشی حاضر: relay ۵/۵، scheduler ۵/۵، identity ۵/۵ — ۱۵/۱۵ سبز.
