# Lottorito — استقرار Staging

**شناسه سند:** LOT-OPS-STAGING-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** عملیاتی (اعتبارسنجی‌شده انتها-به-انتها روی کلاستر واقعی PostgreSQL 16/18 با SCRAM)

**وضعیت:** عملیاتی (اعتبارسنجی‌شده انتها-به-انتها روی کلاستر واقعی PostgreSQL 16/18 با SCRAM)
**مرتبط:** LOT-OPS-DEPLOY-001 (runbook استقرار)، V25 تا V31

## ۱. محتوا

| فایل | هدف |
|---|---|
| `deploy/migrate.mjs` | اجراکننده‌ی migration ی idempotent (جدول marker ی `public.schema_migrations`، ترتیب عددی V، تراکنشی به‌ازای هر migration) |
| `deploy/docker-compose.staging.yml` | استک کامل staging: Postgres 16 (SCRAM) + کانتینر app، healthcheck ها، volume ی نام‌دار |
| `deploy/Dockerfile` | ایمیج Node 22 (فقط build + وابستگی‌های تولید) |
| `docs/{en,fa}/ops/staging-deployment.md` | Runbook دوزبانه‌ی staging |

## ۲. شواهد تأییدشده (کلاستر واقعی)

۱. `migrate.mjs` روی دیتابیس تازه **۲۶/۲۶ migration** را اعمال کرد؛ اجرای دوم: **۰ اعمال** (اثبات idempotency).
۲. Smoke test روی staging: provisioning ی نقش + صدور credential + لاگین SCRAM ی tenant (`session_user == current_user == lot_...`) + INSERT ی payout destination زیر RLS — **STAGING_SMOKE_PASS**.
۳. وضعیت کلاستر پس از bootstrap ی staging: ۱۴ نقش سیستم/tenant، ۶۳ پالیسی RLS.

## ۳. راه‌اندازی سریع staging

```bash
# یک دستور، کل استک را بالا می‌آورد: Postgres + migration ها + app
docker compose -f deploy/docker-compose.staging.yml up --build
```

فایل compose، `deploy/migrate.mjs` را به‌عنوان سرویس migration ی یک‌بارمصرف اجرا می‌کند و سپس app را بالا می‌آورد. SCRAM از طریق `POSTGRES_INITDB_ARGS` الزامی می‌شود.

## ۴. نکات

- `deploy/migrate.mjs` ماژول `pg` را از `platform/node_modules` resolve می‌کند — از ریشه‌ی ریپو یا از طریق سرویس migration ی compose اجرا شود.
- اجراکننده به‌طور ضمنی شماره‌های V تکراری را می‌پذیرد نه: migration ی متعارض شکست می‌خورد و اجرا متوقف می‌شود (تداخل نام V11 بین دو گونه‌ی آرشیوشده دقیقاً با همین چک شکار شد — نکته‌ی آرشیو در runbook).
- Secret ها هرگز در compose نیستند: کانتینر app در زمان اجرا `DATABASE_URL` و اتصال secret manager ی credential های tenant را می‌خواند (LOT-OPS-DEPLOY-001 §2).
