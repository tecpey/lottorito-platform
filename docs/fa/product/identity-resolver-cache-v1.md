# ی کش ی Resolver ی هویت ی و ی Pool ی مدیریت ی نسخهٔ ی ۱

**شناسه سند:** LOT-PROD-USERS-003 | **نسخه:** ی ۱.۰.۰ | **وضعیت:** ی پیاده‌سازی‌شده ی | **Migration:** ی ندارد (ی از ی سطح ی V39 ی استفاده ی می‌کند)

## هدف

`buildProductionServer` ی هویت ی را ی روی ی یک ی `Client` ی مدیریت ی تازه ی per ی request ی resolve ی می‌کرد — ی churn ی اتصال ی و ی head-of-line ی blocking ی زیر ی بار. این ی اسلایس ی `platform/src/outbox/identity-resolver-cache.ts` ی را ی معرفی ی می‌کند: ی **pool ی مدیریت ی محدود ی اختصاصی** + ی **کش ی TTL ی که ی بودجه ی ابطال ی مالک ی را ی پیاده ی می‌کند** (LDR-138).

## دکترین ی دیپ‌سرچ

طبق ی OWASP ی Authorization y Policy y and y Data y Distribution ی Cheat y Sheet ی و ی ادبیات ی revocation-as-latency-requirement (ی پویش ی دی ی ۲۰۲۶): ی **«ی deadline ی ابطال ی یک ی قرارداد ی امنیتی ی است؛ ی TTL ی کش ی فقط ی یک ی تنظیم ی پیاده‌سازی ی است.»** ی طراحی ی عیناً ی از ی آن ی پیروی ی می‌کند:

- ی TTL ی به‌عنوان ی **بودجه ی ابطال ی مالک** ی مستند ی شده (ی پیش‌فرض ی ۵ ی ثانیه، ی clamp ی ۱..۳۰۰ ی ثانیه) — ی نه ی «هر ی چیزی ی که ی کش ی انجام ی می‌دهد».
- **فقط ی ردیف‌های ی مثبت.** ی ردها ی (ی subject ی ناشناخته/غیرفعال) ی هرگز ی cache ی نمی‌شوند — ی هر ی miss ی مرجع ی را ی دوباره ی query ی می‌کند؛ ی پس ی posture ی fail-closed ی LDR-134 ی با ی کش ی دست‌نخورده ی می‌ماند.
- ی بدون ی refresh-ahead ی و ی بدون ی grace ی outage: ی کش ی هرگز ی freshness ی‌ای ی که ی مرجع ی اعطا ی نکرده ی نمی‌سازد؛ ی outage ی مرجع ی propagate ی می‌شود ی و ی upstream ی آن ی را ی به ی 401 ی opaque ی تبدیل ی می‌کند.
- Single-flight: ی lookup های ی هم‌زمان ی یکسان ی یک ی round-trip ی مرجع ی را ی به ی اشتراک ی می‌گذارند؛ ی miss ی در ی انتظار ی هرگز ی ردیف ی قدیمی‌تر ی سرو ی نمی‌کند.

## مکانیک

- `createManagementPool(url, {maxConnections=4 ی (1..32)})` — ی سهمیه ی اختصاصی، ی `application_name=lottorito_identity_pool`، ی timeout ی اتصال ی ۵ ی ثانیه.
- `IdentityResolverCache.resolve(subject)` — ی hit ی گرم ی در ی بازهٔ ی TTL ی ردیف ی کش‌شده ی را ی برمی‌گرداند؛ ی ردیف‌های ی stale ی drop ی و ی شمارش ی می‌شوند (ی staleDrops)؛ ی miss ها ی `private.resolve_user_subject` ی را ی روی ی pool ی اجرا ی و ی فقط ی ردیف‌های ی `status='active'` ی را ی با ی `observedAt` ی خود ی cache ی می‌کنند.
- `invalidateAll()` — ی کلید ی قطع ی ابطال ی اضطراری (ی حذف ی همه ی ورودی‌ها؛ ی lookup ی بعدی ی re-query ی می‌کند).
- `invalidate(subject)` — ی قلاب ی ابطال ی هدفمند ی برای ی رویدادهای ی ابطال ی آینده.
- `cache.stats` — ی observability ی hits/misses/staleDrops.

## سیم‌کشی ی Production (buildProductionServer)

- ی گزینه‌های ی `identityCacheTtlMs` ی / ی `identityMaxConnections` (ی پیش‌فرض‌های ی fail-closed).
- `result.identityResolver` ی handle ی را ی برای ی اپراتور ی آشکار ی می‌کند (ی کلید ی قطع + ی متریک‌ها).
- `shutdown()` ی pool ی identity ی را ی قبل ی از ی تخلیه ی pool های ی tenant ی می‌بندد.
- ی `Client` ی per-request ی v1 ی کاملاً ی جایگزین ی شده — ی رگرسیون ی wiring ی G19 ی همچنان ی ۲/۲.

## تست‌ها (G21-01..۰۴، ی ۴/۴، ی PostgreSQL ی واقعی ی با ی مرجع ی V39-shaped)

- **G21-01** ی کش + ی single-flight: ی ۱۰ ی lookup ی هم‌زمان ی یکسان ی = ی یک ی round-trip ی مرجع؛ ی hit ی گرم ی هیچ ی re-query ی نمی‌کند؛ ی مدل ی stats ی دقیق (ی ۱ ی miss ی / ی ۱ ی hit ی / ی ۰ ی staleDrops).
- **G21-02** ی بودجه ی ابطال: ی ردیف ی در ی TTL ی می‌میرد؛ ی disable ی در ی مرجع + ی `invalidateAll()` ی → ی رد ی فوری؛ ی دو ی lookup ی متوالی ی subject ی ناشناخته ی = ی دو ی round-trip ی مرجع (ی ردها ی هرگز ی cache ی نمی‌شوند).
- **G21-03** ی outage ی مرجع ی propagate ی می‌شود (ی resolve ی throw ی می‌کند → ی upstream ی 401)؛ ی هیچ ی چیزی ی cache ی نمی‌شود.
- **G21-04** ی اعتبارسنجی ی گزینه‌ها (ی حدود ی TTL/pool) + ی resolve ی end-to-end ی `createIdentityResolver` ی pooled ی از ی طریق ی مرجع ی واقعی.
