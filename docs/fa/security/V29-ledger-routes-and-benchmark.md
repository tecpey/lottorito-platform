# V29 — روت‌های Ledger روی مسیر احرازشده tenant + بنچمارک Pool

**شناسه سند:** LOT-SEC-V29-LEDGER-WIRE-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256، انتها-به-انتها از سطح HTTP)
**اولین خانواده‌ی روت مهاجرت‌کرده به:** request.tenantDb (سیم‌کشی V28)
**مرتبط:** baseline ی ledger ی V2، V25 تا V28، LOT-OPS-006

## ۱. روت‌ها

| روت | رفتار |
|---|---|
| `GET /ledger/accounts` | فهرست حساب‌های ledger ی tenant — فیلترشده با RLS بر اساس هویت نشستِ احرازشده |
| `POST /ledger/journals` | ثبت journal ی دوطرفه از طریق تابع SECURITY DEFINER ی `post_journal` ی V2؛ پخش مجدد idempotency-key با duplicate/409 پاسخ می‌دهد |

- اعتبارسنجی schema روی هر روت (fastify JSON-schema): پول `amount_minor` از نوع NUMERIC(38,0) ی رشته‌ای است (هرگز عدد JS)، `line_no` از ۱ تا ۱۰۰، ارز ISO-4217، کلید idempotency با الگوی `^[A-Za-z0-9._:-]{1,128}$`. ورودی بد پیش از هر دسترسی دیتابیس با ۴۰۰ رد می‌شود.
- نگاشت خطا: idempotency تکراری → ۴۰۹، نامتوازن → ۴۲۲، حساب ناشناخته → ۴۰۴.
- هویت tenant فقط از pool ی احرازشده می‌آید (`session_user` → `resolve_tenant_id`) — هرگز نه از بدنه.

## ۲. اصلاح همراه — GUC ی `app.product_id` (قرارداد دو-GUC)

`post_journal` (V2) هر دو `app.tenant_id` و `app.product_id` را می‌خواند؛ pool ی V26 فقط GUC ی tenant را ست می‌کرد و ثبت با ۴۲۵۰۱ شکست می‌خورد. اکنون `TenantCredentialPool.withTenantTransaction` هر دو GUC را از کانتکست نشستِ تأییدشده ست می‌کند (`productScope`):
`set_config('app.tenant_id', …) + set_config('app.product_id', …)`. این قرارداد دو-GUC ی V2 را برای مسیر احرازشده کامل می‌کند (مسیر مشترک TenantPool قبلاً هر دو را ست می‌کرد).

## ۳. بنچمارک — pool مشترک در برابر احرازشده (همان بار کاری، همان کلاستر)

`SELECT` درون تراکنش tenant؛ متوالی ۱۲۰ به‌ازای هر مسیر + هم‌زمان ۱۲ کارگر × ۱۰ عملیات:

| مسیر | p50 متوالی | p95 متوالی | p50 هم‌زمان | p95 هم‌زمان |
|---|---|---|---|---|
| TenantPool مشترک | ۳.۸۹ ms | ۱۱.۵۴ ms | ۴۹.۹۲ ms | ۲۸۶.۵ ms |
| TenantCredentialPool | ۷.۴۰ ms | ۱۵.۱۰ ms | ۵۳.۴۵ ms | ۵۱۲.۳۵ ms |

**سربار p50 ی هم‌زمان: ×۱.۰۷** — مسیر احرازشده (هویت SCRAM واقعی، دو گارد هویتی، GUC های دوگانه) در میانه و زیر هم‌زمانی حدود ۷٪ هزینه دارد. سربار p50 ی متوالی ×۱.۹ بازتاب پرس‌وجوهای گارد هویتیِ هر-اتصال است که زیر بار بهره‌برداری جبران می‌شوند. Artifact: `test/artifacts/bench-pool-*.json`.

## ۴. شواهد

- `platform/test/ledger.routes.e2e.pg.test.ts` (skip-guarded): P29-01 فهرست حساب ایزوله با RLS برای هر tenant — PASS · P29-02 journal ی متوازن ثبت می‌شود، پخش مجدد duplicate علامت می‌خورد — PASS · P29-03 نامتوازن → ۴۲۲ — PASS · P29-04 اعتبارسنجی schema → ۴۰۰ پیش از DB — PASS
- رگرسیون: pool.registry با ۴/۴، tenant.credential.pool با ۵/۵، e2e با ۴/۴ روی دیتابیس‌های تازه ی SCRAM؛ issuance با ۶/۶؛ PB suite صفر شکست.
