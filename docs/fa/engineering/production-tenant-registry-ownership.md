# مالکیت Registry مستأجر در محیط Production

**شناسه سند:** LOT-OPS-016 | **نسخه:** ۰.۱.۰ | **وضعیت:** نامزد پیاده‌سازی؛ راستی‌آزمایی در انتظار | **بازبینی:** ۲۰۲۶-۱۲-۳۰

## هدف

آداپتور دیتابیس Tenant در مسیر HTTP، زمان‌بند Payout Rail و Relay مربوط به Outbox باید در Composition Root محیط Production از یک نمونه مشترک و سطح‌فرایندی `TenantPoolRegistry` استفاده کنند.

## دلیل اهمیت مالکیت یکتا

هر Registry هنگام استفاده اولیه، نقش دیتابیس متناظر با Tenant/Product را resolve می‌کند، اعتبارنامه ورود آن را صادر می‌کند و Poolای می‌سازد که همان اعتبارنامه را نگه می‌دارد. صدور اعتبارنامه یک عملیات چرخش رمز است. بنابراین دو Registry مستقل برای یک Tenant/Product ممکن است رمزهای متفاوتی برای یک نقش PostgreSQL صادر کنند؛ صدور دوم می‌تواند اتصال‌های ساخته‌شده یا نگهداری‌شده توسط Pool اول را نامعتبر کند.

این ناوردا صرفاً به‌منظور استفاده مجدد از Pool و بهبود کارایی نیست؛ مسئله مالکیت Credential و سازگاری چرخه‌عمر آن است.

## ترکیب‌بندی الزامی

- `buildProductionServer` دقیقاً یک `TenantPoolRegistry` می‌سازد.
- همان شیء به Plugin دیتابیس Tenant در مسیر HTTP تزریق می‌شود.
- آداپتورهای Scheduler مربوط به Rail و Outbox از همان شیء استفاده می‌کنند.
- هنگام Shutdown، Registry مشترک دقیقاً یک‌بار تخلیه می‌شود.
- استفاده مستقل از Plugin دیتابیس Tenant، در صورت عدم تزریق نمونه مشترک، همچنان می‌تواند Registry خصوصی خود را بسازد.

## راستی‌آزمایی

تست یکپارچه‌سازی Production Wiring روی PostgreSQL باید یکسان‌بودن هویت شیء Registry برگشتی از `buildProductionServer` و Registry متصل‌شده به Plugin دیتابیس HTTP را بررسی کند. این کنترل، یک محافظ ساختاری در برابر بازگشت خطاست. تست کامل PostgreSQL واقعی باید علاوه بر آن، صدور و استفاده مجدد از Credential را در مسیرهای HTTP و Scheduler اجرا کند و صدور دقیقاً یک‌باره را در اولین استفاده هم‌زمان اثبات کند.

## مرزهای امنیتی و عملیاتی

- در این تست هرگز اعتبارنامه Tenantهای Production را Rotate نکنید.
- از Tenant و Credential ساختگی روی PostgreSQL دورریختنی نسخه‌های ۱۶ و ۱۸ استفاده شود.
- کنترل‌های `session_user` و اتصال Tenant/Product حفظ شوند.
- عملیات Revoke باید احراز هویت اتصال‌های جدید را متوقف و تمام اتصال‌های Pool مشترک را تخلیه کند.
- صدور مجدد صریح، عملیاتی تحت کنترل اپراتور است و نباید بازیابی خودکار هنگام فقدان Pool تلقی شود.
- این سند به‌معنای استقرار Production، آمادگی مدیریت Credential یا Certification امنیتی نیست.

## کارهای مرتبط

- Issue شمارهٔ ۲۲۷ — ریسک Registry تکراری و چرخش Credential.
- PR شمارهٔ ۱۸۱ — Primitive اولیه TenantPoolRegistry.
- LOT-OPS-009 / LDR-136 — ترکیب‌بندی Production.

## دروازه CI

فایل `.github/workflows/production-wiring-postgres.yml` پلتفرم را Build می‌کند و تست `production.wiring.e2e.pg.test.ts` را روی PostgreSQL نسخه‌های ۱۶.۱۶ و ۱۸.۷ اجرا می‌کند. Workflow شواهد نسخه Runtime را ثبت و خروجی TAP را به‌عنوان Artifact بارگذاری می‌کند. اجرای موفق، Assertion ساختاری Registry مشترک و سناریوهای موجود Production Wiring را اعتبارسنجی می‌کند؛ اما مرز Credential واقعی Production یا رفتار Secret Manager خارجی را اثبات نمی‌کند.
