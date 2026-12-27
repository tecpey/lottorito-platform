# V32 — RLS ی مبتنی بر هویت نشست روی پالیسی‌های Payout/Membership

**شناسه سند:** LOT-SEC-V32-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده روی staging

## ۱. یافته

ممیزی مستقل bootstrap ی staging (2026-12-27) پروب ی GUC جعلیِ §۵.۳ runbook را با هویت SCRAM ی واقعی tenant اجرا کرد و نشت را نشان داد: پالیسی‌های V30/V31 بر GUC های خام نشست
(`current_setting('app.tenant_id'/'app.product_id')`) تکیه داشتند که هر نشستِ نقش-tenant می‌تواند آن‌ها را با `SET` به هر مقداری تغییر دهد.

پالیسی‌های ledger ی V4 هرگز این مشکل را نداشتند: آن‌ها tenant را از هویت نشست از طریق
`private_creds.resolve_tenant_id()` / `resolve_product_id()` حل می‌کنند (نقش ->
`tenant_role_map`؛ `session_user` توسط خود نشست قابل جعل نیست).

## ۲. اصلاح (V32)

V32 تمام هفت پالیسی V30/V31 را با شکل گزاره‌ی V4 بازسازی می‌کند
(`tenant_id = private_creds.resolve_tenant_id() AND product_id = private_creds.resolve_product_id()`).
رفتار اپلیکیشن تغییری نمی‌کند (pool ی GUC ها را ثبت می‌کند و نقش دقیقاً به یک tenant/product متصل است)، اما ریشه‌ی اعتماد از یک GUC ی قابل‌تنظیم-توسط-کلاینت به هویت نشست منتقل می‌شود. هیچ GRANT ی تغییر نمی‌کند؛ پالیسی‌های executor ی V6 و گاردهای V18/V23 دست‌نخورده‌اند.

## ۳. شواهد (staging، هویت SCRAM ی واقعی)

| پروب | قبل از V32 | بعد از V32 |
|---|---|---|
| خواندن ردیف‌های tenant دیگر با GUC جعلی | نشت | ۰ ردیف (مسدود) |
| نوشتن بین‌tenant با GUC جعلی | — | رد شد توسط WITH CHECK |
| ردیف‌های خودی زیر GUC جعلی | دیده می‌شد | همچنان دیده می‌شود (مبتنی بر هویت، مستقل از GUC) |
| رگرسیون: payout e2e ۵/۵، membership e2e (صفر شکست)، credential pool ۵/۵، ledger e2e ۴/۴ | — | همه سبز |
