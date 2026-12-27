# موتور کمیسیون — اسلایس پیاده‌سازی ۱ (g10)

**شناسه سند:** LOT-ENG-COMM-002 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۵/۵ e2e + ۴/۴ تست مصرف‌کننده، کلاستر SCRAM ی واقعی)
**پیاده‌سازی:** LOT-ENG-COMM-001 نسخه ۱ (قرارداد طراحی) — D1 تا D8

## ۱. مؤلفه‌ها

| مؤلفه | فایل | نقش |
|---|---|---|
| Migration ی V33 | `platform/db/migrations/V33__commission_engine.sql` | جداول (رویدادهای append-only، audit ی transitions، قواعد نسخه‌دار)، RLS (هویت-نشست، شکل V32)، `private_commission.set_status` با گارد بین‌tenant، توسعه‌ی provision |
| سرویس | `platform/src/commission/service.ts` | Ingest (خواندن-و-نگه‌داشتن)، earned/applied/clawback، apply یعنی تغییر وضعیت + ژورنال متوازن در یک تراکنش |
| Routes | `platform/src/commission/routes.ts` | `/commission/events`، `/commission/events/:id/{earned,apply,clawback}`، `/commission/convert`، GET با id |
| مصرف‌کننده | `platform/src/commission/consumer.ts` | مسیر ingest ی outbox با همان شکل کلید idempotency ی D3 |

## ۲. تصمیم‌های طراحی پیاده‌شده (شواهد)

- **D2/D7 (append-only):** UPDATE با تریگر invoker-rights رد می‌شود (`append-only`)، DELETE با fail-closed ی امتیاز مسدود است (نقش‌های tenant هیچ grant ی DELETE ندارند). اثبات با پروب در G10-03.
- **D3 (DB داور):** کلید idempotency ی UNIQUE = sha256(tenant|product|attribution|rule_version|period|payee)؛ ingest ی تکراری همان event_id را برمی‌گرداند (G10-01، CX-01)؛ fee ی یکسان در دوره‌ی متفاوت رویداد متفاوت است (G10-01، CX-02)؛ شکل کلید بین‌ماژولی یکسان (CX-03).
- **D6 (ledger-first):** apply وضعیت را می‌چرخاند و ژورنال متوازن را در یک تراکنش ثبت می‌کند؛ توازن با ledger اثبات شد (G10-02)؛ apply ی مجدد ۴۰۹ است.
- **گارد بین‌tenant (سخت‌سازی پروب-محور):** `set_status` از نوع SECURITY DEFINER است (مالک RLS را دور می‌زند)، پس `private_creds.resolve_tenant_id()/resolve_product_id()` را با مالک رویداد تطبیق می‌دهد — درس V32 درباره‌ی GUC جعلی، این‌بار درون مسیر دامنه. G10-05 اثبات می‌کند B نمی‌تواند رویدادهای A را بخواند یا transition دهد (۴۰۴) و خواندن با GUC جعلی ۰ ردیف برمی‌گرداند.
- **audit ی actor ی نشست:** transitions هم actor ی ادعاشده و هم `session_user` ی واقعی را در ستون‌های جدا ثبت می‌کنند (الگوی V23)، یک ردیف به‌ازای هر transition.

## ۳. نقص‌های یافت‌شده و اصلاح‌شده در طول اسلایس (اثبات با پروب)

۱. تریگرِ SECURITY DEFINER هرگز برای نقش‌های tenant نمی‌گرفت (current_user همیشه ledger_owner) → invoker-rights.
۲. نبودِ ENABLE ی RLS روی جداول جدید → اصلاح شد (ENABLE بدون FORCE — الگوی مالک V18).
۳. تابع دامنه‌ی SECURITY DEFINER، transition ی بین‌tenant را از RLS عبور می‌داد → گارد صریح هویت اضافه شد.
۴. ردیف‌های transition ی تکراری → ردیف واحد با ستون اختصاصی `session_actor`.

## ۴. شواهد رگرسیون (همه روی DB های تازه‌ی SCRAM ی واقعی)

payout e2e ۵/۵ · membership e2e ۵/۵ · credential pool ۵/۵ · ledger e2e ۴/۴ · commission e2e ۵/۵ · مصرف‌کننده ۴/۴. V33 روی دیتابیس staging اعمال شد (مجموعاً ۲۸ migration).
