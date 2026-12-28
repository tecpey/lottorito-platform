# قرارداد ی Publisher ی Outbox ی نسخهٔ ی ۱ (Standard y Webhooks)

**شناسه سند:** LOT-ENG-OB-002 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

رله ی outbox (LOT-ENG-OB-001) ی ایونت‌ها ی را ی **at-least-once** ی با ی lease/fencing ی و ی قرنطینه ی dead-letter ی تحویل ی می‌دهد (LDR-100). ی Publisher ی لبهٔ ی deployment-specific ی است: ی مالک ی یک ی تلاش ی HTTP ی احراز-شده ی با ی timeout ی سخت. ی نسخهٔ ی ۱ ی قرارداد ی یک ی publisher ی سازگار ی با ی **Standard y Webhooks ی v1.0.0** ی است (`platform/src/outbox/webhook-publisher.ts`)، ی به‌گونه‌ای ی که ی هم ی شیء ی publisher ی و ی هم ی تابع ی خام ی را ی می‌پذیرد (`asOutboxPublisher`) — ی wiring ی LDR-136 ی (`buildProductionServer`) ی هر ی دو ی شکل ی را ی برای ی `outboxPublisher` ی می‌پذیرد.

## قرارداد (Standard y Webhooks ی v1.0.0)

- **Payload:** ی بدنهٔ ی JSON ی `{"type","timestamp","data"}`؛ ی `type` ی = ی outbox ی `event_type`، ی `data` ی = ی outbox ی `payload`.
- **Headers:** ی `webhook-id` ی = ی event ی id ی outbox (ی کلید ی idempotency ی مصرف‌کننده)، ی `webhook-timestamp` ی = ی unix ی seconds ی تازه ی در ی هر ی تلاش، ی `webhook-signature` ی = ی `v1,<base64(hmac)>[ ی v1,...]` — ی یک ی امضا ی per ی secret ی فعال (ی rotation ی بدون ی توقف).
- **محتوای ی امضاشده:** ی `"msg_id.timestamp.payload"` ی روی ی بایت‌های ی دقیق ی ارسالی (ی بدون re-serialization — ی رایج‌ترین ی خطای ی یکپارچه‌سازی ی طبق ی spec).
- **Secret ها:** ی base64 ی با ی پیشوند ی `whsec_`، ی ۲۴..۶۴ ی بایت ی decode‌شده (`generateWebhookSecret()` ی ۳۲ ی بایت ی سازگار ی با ی spec ی می‌سازد)؛ ی هر ی secret ی فعال ی هر ی تلاش ی را ی امضا ی می‌کند؛ ی helper ی تست ی `verifyWebhookSignature` ی HMAC ی را ی در ی زمان ی ثابت ی بازمحاسبه ی می‌کند.
- **معناشناسی:** ی 2xx → ی resolve (ی relay ی زیر ی lease ی ack ی می‌کند)؛ ی non-2xx، ی timeout، ی خطای ی شبکه، ی رد ی SSRF ی یا ی سقف ی payload ی → ی throw → ی relay ی nack ی می‌کند → ی retry ی محدود → ی dead-letter. ی دقیقاً ی تقسیم ی مالکیت ی at-least-once ی که ی relay ی نیاز ی دارد.

## کنترل‌های ی امنیتی (OWASP ی Webhook y Security y Cheat y Sheet)

- **فقط-HTTPS** ی در ی زمان ی ثبت (ی http ی خام ی در ی ساخت ی رد ی می‌شود، ی مگر ی اینکه ی `allowPrivateNetworks` ی endpoint ی loopback ی خصوصی ی تست ی را ی پوشش ی دهد — ی فقط ی contract-test).
- **SSRF ی guard:** ی IP ی literal های ی خصوصی/رزرو ی در ی ساخت ی رد ی می‌شوند (ی RFC1918، ی loopback، ی link-local ی شامل ی metadata ی ابری ی 169.254.169.254، ی CGNAT ی 100.64/10، ی ULA، ی IPv4-mapped ی IPv6)؛ ی endpoint ی در ی هر ی تلاش ی DNS-resolve ی و ی هر ی آدرس ی خصوصی ی resolve‌شده ی تحویل ی را ی رد ی می‌کند (ی الزام ی OWASP ی در ی زمان ی اتصال). ی `allowPrivateNetworks` ی فقط ی برای ی سرورهای ی loopback ی contract-test ی است.
- **سقف ی payload:** ی ایونت‌هایی ی که ی بدنهٔ ی JSON ی آن‌ها ی از ی ۶۴ ی KiB ی بگذرد ی قبل ی از ی هر ی I/O ی شبکه ی رد ی می‌شوند (ی spec ی payload ی کوچک ی را ی توصیه ی می‌کند؛ ی ایونت‌های ی حجیم ی باید ی reference ی حمل ی کنند ی نه ی blob).
- **بهداشت ی secret:** ی خطاها ی فقط ی status ی HTTP ی را ی حمل ی می‌کنند — ی هرگز ی بدنهٔ ی response ی را ی نه؛ ی secret ها ی در ی استقرار ی در ی secrets ی manager ی زندگی ی می‌کنند (ی هرگز ی hard-code ی نه)؛ ی rotation ی = ی دادن ی هر ی دو ی secret، ی هر ی دو ی امضا ی ارسال ی می‌شوند.
- **Timeout:** ی سخت ی ۱۵ ی ثانیه ی پیش‌فرض (ی spec ی ۱۵–۳۰ ی ثانیه ی توصیه ی می‌کند)، ی clamp ی ۱..۶۰ ی ثانیه؛ ی `AbortSignal.timeout`.

## تست‌ها (G20-01..۰۶، ی ۶/۶ — ی سرور ی HTTP ی واقعی ی loopback)

- **G20-01** ی تحویل ی 2xx: ی headers ی spec، ی `webhook-id` ی = ی event ی id، ی timestamp ی تازه، ی HMAC ی روی ی بایت‌های ی خام ی verify ی می‌شود، ی شکل ی payload ی `{type,timestamp,data}`.
- **G20-02** ی rotation: ی دو ی secret ی فعال → ی دو ی امضا؛ ی هر ی کدام ی مستقلاً ی verify ی می‌شود.
- **G20-03** ی non-2xx ی throw ی با ی status ی only (ی بدون ی نشت ی body) → ی مسیر ی nack ی relay.
- **G20-04** ی timeout ی سخت ی در ی بودجه ی throw ی می‌شود (ی ۱ ی ثانیه ی تزریق‌شده).
- **G20-05** ی ردهای ی SSRF/https ی در ی زمان ی ثبت: ی http ی خام، ی literal ی خصوصی ی v4، ی metadata ی ابری، ی loopback ی IPv6.
- **G20-06** ی حدود ی طول ی secret، ی لیست ی خالی، ی رد ی body ی دستکاری‌شده ی / ی version ی غلط ی / ی secret ی غلط، ی رد ی سقف ی ۶۴ ی KiB ی قبل ی از ی I/O.

رگرسیون ی wiring: ی e2e ی wiring ی production ی G19-01..۰۲ ی با ی قرارداد ی publisher ی در ی جای ی خود ی همچنان ی ۲/۲ ی می‌ماند (ی هر ی دو ی شکل ی شیء ی و ی تابع ی خام ی پذیرفته ی می‌شوند).
