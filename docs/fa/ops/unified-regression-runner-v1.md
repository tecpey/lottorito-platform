# ی اجراکنندهٔ ی رگرسیون ی یکپارچه ی نسخهٔ ی ۱

**شناسه سند:** LOT-OPS-010 | **نسخه:** ی ۱.۰.۰ | **وضعیت:** ی پیاده‌سازی‌شده ی | **Migration:** ی ندارد

## هدف

ی گام ی ۹ ی نقشه ی راه (ی بخش ی ۱۳ ی پروتکل ی حاکمیتی ی — ی «Regression ی یکپارچه»): ی یک ی دستور ی همه ی سوئیت‌های ی تست ی پلتفرم ی را ی اجرا ی می‌کند، ی هر ی کدام ی روی ی پایگاه ی داده ی PostgreSQL ی تازه ی خودش (ی صفر ی وضعیت ی مشترک ی بین ی سوئیت‌ها)، ی و ی روی ی هر ی شکست ی با ی کد ی خروجی ی غیرصفر ی خارج ی می‌شود. ی `scripts/run-regression.sh` (LDR-140).

## قرارداد

- **ی DB ی تازه ی per ی سوئیت:** ی runner ی از ی `TENANT_CRED_TEST_DATABASE_URL` ی یک ی پایگاه ی داده ی per-suite ی می‌سازد، ی drop+create+run+drop — ی هیچ ی سوئیتی ی نمی‌تواند ی دیگری ی را ی آلوده ی کند (ی posture ی شواهد ی استاندارد ی همه ی اسلایس‌ها، ی اکنون ی اسکریپت‌شده).
- **ی سوئیت‌ها (۱۲):** ی ۱۰ ی سوئیت ی DB (ی webhook-endpoint-store، ی registry-publisher، ی identity-resolver-cache، ی production.wiring، ی outbox.scheduler، ی rail.scheduler، ی rail.relay، ی rail.wiring، ی identity.baseline.v39، ی identity.enforcement — ی زنجیرهٔ ی کامل ی migration ی V1..V41 ی روی ی هر ی DB ی تازه) + ی ۲ ی سوئیت ی بدون ی DB (ی outbox.relay ی PGlite، ی contract ی webhook-publisher).
- **ی جدول ی شواهد:** ی TESTS/PASS/FAIL/RESULT ی per ی سوئیت ی چاپ ی می‌شود — ی آمادهٔ ی چسباندن ی در ی شواهد ی PR؛ ی `PASS` ی فقط ی وقتی ی شمارندهٔ ی fail ی سوئیت ی صفر ی باشد (ی NOT y RUN/TIMEOUT ی به‌صورت ی FAIL ی ظاهر ی می‌شود، ی هرگز ی PASS ی نه).
- **ی کد ی خروجی:** ی ۰ ی فقط ی وقتی ی همه ی سوئیت‌ها ی سبز ی باشند (`REGRESSION: y ALL y GREEN`)؛ ی در ی غیر ی این ی صورت ی غیرصفر.
- **ی بدون ی kill-switch ی به ی طراحی:** ی رگرسیون ی ابزار ی CI/dev ی است؛ ی کلیدهای ی قطع ی runtime ی (RAIL_RELAY_DISABLED ی و ی غیره) ی آن ی را ی gate ی نمی‌کنند.

## ی استفاده

```bash
TENANT_CRED_TEST_DATABASE_URL=postgresql://user:pass@host:5432/throwaway \
  ./scripts/run-regression.sh
```

`PG_BIN` ی باینری ی psql ی را ی override ی می‌کند (ی پیش‌فرض ی sandbox: ی psql ی همراه ی pgserver).

## ی شواهد ی تأییدشده ی (۲۰۲۶-۱۲-۲۸، ی main ی همین ی مخزن)

هر ی ۱۲ ی سوئیت ی سبز — ی ۵۹ ی تست، ی ۰ ی شکست:

| سوئیت | تست‌ها | نتیجه |
|---|---|---|
| webhook-endpoint-store.pg | ۴ | PASS |
| registry-publisher.pg | ۲ | PASS |
| identity-resolver-cache.pg | ۴ | PASS |
| production.wiring.e2e.pg | ۲ | PASS |
| outbox.scheduler.e2e.pg | ۴ | PASS |
| payout.rail.scheduler.e2e.pg | ۵ | PASS |
| payout.rail.relay.e2e.pg | ۵ | PASS |
| payout.rail.wiring.e2e.pg | ۲ | PASS |
| identity.baseline.v39.pg | ۵ | PASS |
| identity.enforcement.e2e.pg | ۶ | PASS |
| outbox.relay (PGlite) | ۱۰ | PASS |
| webhook-publisher (contract) | ۶ | PASS |
