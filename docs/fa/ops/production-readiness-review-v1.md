# بررسی آمادگی production نسخهٔ ۱ (LOT-OPS-011، LDR-141)

**شناسه سند:** LOT-OPS-011 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

گام ۱۰ نقشه راه — بازبینی مستقل آمادگی قبل از pilot های بیرونی. بر پایهٔ چارچوب **Production Readiness Review (PRR)** گوگل SRE (sre.google، مدل Simple PRR: معماری، failure modes، monitoring، security review، capacity، processes/automation) و **Launch Coordination Checklist** (پیوست E). این سند با شواهد مخزن بیان می‌کند چه چیزی DONE است و چه چیزی قبل از اولین تلاش استقرار production باقی است.

## نتیجه per محور SRE

| محور | نتیجه | شواهد |
|---|---||
| جداسازی tenant | **قوی** | RLS keyed بر هویت session با FORCE RLS (V41)، resolver fail-closed (LDR-134)، role های DB per-tenant (زنجیره V4)، تست‌های منفی G شامل probe های بین‌tenant |
| صحت مالی | **قوی** | دفترکل دوبل، journal تغییرناپذیر، atomicity outbox، sufficiency gate (V5)، control totals recon |
| pipeline تحویل (outbox → webhook) | **قوی** | publisher Standard Webhooks v1.0.0 (LDR-137)، رجیستری endpoint (V41/LDR-139)، pool+cache هویت (LDR-138)، lease/fencing relay |
| auth/session | **خوب** | نقطهٔ ورود یگانهٔ authenticated-scope (server.ts)، الزام requireTenant در یک choke point |
| کلیدهای قطع | **جزئی** | OUTBOX_RELAY_DISABLED / RAIL_RELAY_DISABLED وجود دارند؛ **کلید قطع UI/API نداریم، circuit breaker per-tenant نداریم** |
| observability | **جزئی** | لاگ structured وجود دارد؛ **metrics endpoint نداریم، spec alerting نداریم، SLO نداریم** |
| capacity/کارایی | **آماده نیست** | load test نداریم، عدد capacity نداریم، load shedding نداریم |
| backup/DR | **آماده نیست** | روند backup/restore نداریم، PITR نداریم، شواهد drill DR نداریم |
| فرایند on-call/incident | **آماده نیست** | on-call rotation نداریم، runbook relay گیرکرده نداریم، template incident نداریم |
| formal verification | **حفظ‌شده** | مدل‌های canonical TLA+ طی ۵۱ مرحله دست‌نخورده (انطباق §9) |

## چک‌لیست استقرار (الزامی قبل از اولین deploy production)

۱. Backup/PITR: WAL archiving + drill restore آزموده‌شده (شواهد الزامی)
۲. Metrics endpoint + spec alerting (pages/tickets/logging طبق قانون سه خروجی SRE)
۳. Load test در ۲× peak مورد انتظار؛ ثبت اعداد capacity
۴. Rate limiting / circuit breaker per-tenant روی تحویل webhook
۵. Runbook on-call: relay گیرکرده، revocation credential، سوءاستفاده از rotation window
۶. Secrets به secret manager (AES seal key از KMS، نه فایل env)
۷. Regression runner (LOT-OPS-010) سبز روی SHA release + شواهد CI
۸. اجرای مجدد formal verification در SHA release (نسخه ابزار + SHA مدل ثبت‌شده)

## جمع‌بندی وضعیت امنیتی

- SSRF: دو لایه (literal + DNS per attempt)، https-only، سقف ۶۴ KiB، timeout سخت ۱۵ ثانیه
- Secrets: AES-256-GCM sealed، show-once، rotation با overlap، fingerprint audit
- تست منفی: سری G (۲۲ گروه، ۸۰+ تست) شامل GUC جعلی، دور زدن SET ROLE، probe های بین‌tenant
- تحویل multi-signature در window های overlap rotation

## ریسک‌های باقی‌مانده (پیگیری‌شده؛ مانع «سند» نیستند، مانع «استقرار» هستند)

- Rate limiting تحویل per-tenant هنوز نداریم → mitigation: quota رجیستری (۲۰/scope) + سقف‌های timeout
- فرض single-replica برای lease relay — multi-replica به fencing سطح DB (موجود) + انضباط ops نیاز دارد
- Platform seal key از env تا زمان انتقال به KMS
