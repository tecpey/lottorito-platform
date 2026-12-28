# API مدیریت Endpoint های Webhook نسخهٔ ۱

**شناسه سند:** LOT-ENG-OB-004 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد (بر پایهٔ V41)

## هدف

سطح مدیریت HTTP برای رجیستری endpoint های webhook per-tenant (V41 / LOT-ENG-OB-003). مسیرهای resource-oriented زیر scope احراز هویت‌شده؛ tenant + product همیشه از tenant context ناحیهٔ ALS (`requireTenant`) می‌آیند، هرگز از path یا body (ADR-002/ADR-009).

## جدول مسیرها (همه tenant-scoped)

| Method | Path | Success | توضیح |
|---|---|---|---|
| POST | /webhook-endpoints | 201 {endpoint, secret} | secret فقط یک‌بار نمایش داده می‌شود |
| GET | /webhook-endpoints | 200 {data:[…]} | بدون secret، بدون url_raw |
| GET | /webhook-endpoints/:id | 200 / 404 | بدون secret |
| POST | /webhook-endpoints/:id/rotate | 201 {endpoint, secret} | secret جدید فقط یک‌بار نمایش داده می‌شود؛ ردیف قدیمی → rotating (overlap) |
| POST | /webhook-endpoints/:id/suspend | 200 {endpoint} | 409 از وضعیت terminal |
| POST | /webhook-endpoints/:id/activate | 200 {endpoint} | 409 از rotating (سلامت overlap) |
| DELETE | /webhook-endpoints/:id | 200 {endpoint} | → revoked، TERMINAL (هر انتقال بعدی 409) |

## قرارداد امنیتی

- **401 fail-closed:** bearer ناموجود/نامعتبر، subject ناشناخته، identity غیرفعال — همه 401 یکسان (بدون oracle)، enforced در نقطهٔ ورود یگانهٔ authenticated-scope (server.ts).
- **بین‌tenant:** یک endpoint id خارجی همیشه 404 یکسان است — RLS پشت سطح HTTP + آرگومان‌های tenant فقط از context.
- **SSRF/https:** الزامات سطح store به API می‌رسند (URL های http و نامعتبر → 400).
- **Secret های show-once:** plaintext فقط در پاسخ create/rotate وجود دارد؛ list/get هرگز شامل آن نیست.
- **Revocation نهایی:** DELETE → revoked؛ هر انتقال بعدی 409.

## اتصال (Wiring)

`buildProductionServer({ webhookEndpoints: true, webhookSealKey, webhookAllowPrivateNetworks? })` — fail-closed: فعال‌سازی بدون `webhookSealKey` خطا می‌دهد. store روی مسیر credential خودِ tenant اجرا می‌شود (`acquireTenantClient` از pool registry)، پس هر دستور store با role خودِ tenant و با RLS زنده اجرا می‌شود. registry مشترک اکنون قبل از `buildServer` ساخته می‌شود تا plugin های احراز هویت‌شده (tenantDb + payout + مسیرهای webhook) همان مسیر credential را ببندند که relay استفاده می‌کند.

## شواهد (G24، Fastify واقعی + PostgreSQL واقعی، 7/7)

- G24-01: create + show-once + عدم نشت در list/get
- G24-02: سطح 401 fail-closed (بدون auth / token نامعتبر)
- G24-03: 404 یکسان بین‌tenant (بدون oracle)
- G24-04: rotate → secret جدید show-once که بعداً خواندنی نیست
- G24-05: suspend → activate → revoke نهایی؛ انتقال‌های پس از revoke برابر 409
- G24-06: body های URL نامعتبر/http → 400 (SSRF/https از طریق API)
- G24-07: id های ناشناخته → 404 یکسان روی rotate/suspend
