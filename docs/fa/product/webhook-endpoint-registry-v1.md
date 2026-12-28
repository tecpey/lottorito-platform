# رجیستری ی Endpoint ی Webhook ی Per-Tenant ی نسخهٔ ی ۱

**شناسه سند:** LOT-ENG-OB-003 | **نسخه:** ی ۱.۰.۰ | **وضعیت:** ی پیاده‌سازی‌شده ی | **Migration:** ی V41

## هدف

ی Publisher ی Standard y Webhooks (LOT-ENG-OB-002) ی secret ها ی را ی به‌صورت ی STATIC ی از ی deployment-config ی می‌گرفت. با ی رجیستری ی per-tenant، ی secret های ی امضا ی **per ی delivery** ی resolve ی می‌شوند: ی tenant ی endpoint های ی HTTPS ی خودش ی را ی ثبت ی می‌کند، ی هر ی endpoint ی secret ی خودش ی را ی دارد، ی و ی تحویل ی با ی رجیستری ی verify ی می‌شود — ی دکترین ی Svix: ی *ی tenant ی نه ی endpoint، ی واحد ی جداسازی ی است.*

## مبنای ی دیپ‌سرچ (ی پویش ی دی ی ۲۰۲۶)

- **ی راهنمای ی multi-tenant ی Svix:** ی مدل ی داده ی tenant-scoped؛ ی SSRF ی در ی زمان ی ثبت ی و ی زمان ی اتصال (ی DNS ی می‌تواند ی بعداً ی عوض ی شود)؛ ی rotation ی secret ی با ی پنجرهٔ ی overlap ی که ی هر ی دو ی secret ی verify ی می‌شوند.
- **ی معماری ی multi-tenant ی GetHook:** ی secret ی per-مشتری ی از ی نظر ی امنیتی ی حیاتی ی است (ی secret ی مشترک ی به ی هر ی مشتری ی اجازه ی جعل ی تحویل ی به ی بقیه ی را ی می‌دهد)؛ ی plaintext ی show-once (ی فقط ی یک ی بار ی در ی ساخت/rotation)؛ ی overlap ی rotation.
- **webhook-architecture.com:** ی subscription ی به‌عنوان ی resource ی first-class؛ ی الزام ی tenancy ی در ی لایهٔ ی STORAGE — ی «ی RLS ی Postgres ی یک ی WHERE ی فراموش‌شده ی را ی به ی query ی شکست‌خورده ی تبدیل ی می‌کند ی نه ی نشت ی بین‌tenant».

## Schema (V41 — public.webhook_endpoints)

- ی PK ی `(tenant_id, product_id, endpoint_id)`؛ ی `url` + ی `url_raw` (ی کپی ی audit ی از ی دقیقاً ی همان ی که ی tenant ی ثبت ی کرده)؛ ی آرایهٔ ی `event_types` (`'*'` ی = ی همه ی event ی types ی outbox)؛ ی `secret_sealed` ی bytea؛ ی state ی machine ی `active|rotating|suspended|revoked`؛ ی `overlap_until` + ی `replaced_by` ی برای ی rotation؛ ی CHECK ی constraint ها (ی فقط-https ی به‌جز ی شکل ی loopback ی تست؛ ی rotating ی ⇔ ی overlap_until؛ ی replaced_by ی ⇔ ی rotating).
- **RLS: ی keyed ی بر ی هویت ی session** (`resolve_tenant_id`/`resolve_product_id`) ی با ی `FORCE y ROW y LEVEL y SECURITY` — ی role ی tenant ی هرگز ی نمی‌تواند ی endpoint های ی tenant ی دیگر ی را ی بخواند، ی حتی ی به‌عنوان ی owner ی جدول. ی Scope ی مدیریت (`lottorito_app`) ی policy ی SELECT ی دارد.
- **ی زنجیرهٔ ی provisioning ی گسترش ی یافته (ی بازسازی ی از ی آخرین ی بدنهٔ ی V40 — ی درس ی LDR-135):** ی `provision_tenant_role` ی SELECT/INSERT/UPDATE ی روی ی جدول ی را ی grant ی می‌کند؛ ی block ی retroactive ی به ی role های ی موجود ی grant ی می‌دهد.

## Repository (`platform/src/outbox/webhook-endpoint-store.ts`)

- **ی چرخهٔ ی lifecycle ی secret:** ی تولید (`whsec_`، ی ۳۲ ی بایت) → ی seal ی AES-256-GCM (iv‖tag‖ct، ی کلید ی platform ی از ی secret ی manager) → ی ذخیرهٔ ی بایت‌های ی sealed. ی Plaintext ی فقط ی یک ی بار ی برمی‌گردد (`secret` ی در ی نتیجهٔ ی `create`/`rotate`)، ی هرگز ی unsealed ی ذخیره ی نمی‌شود؛ ی `list`/`get` ی هیچ ی فیلد ی secret ی ندارند؛ ی `secretFingerprint` ی = ی برچسب ی audit ی ۱۲-hex ی غیرقابل ی بازگشت.
- **ی Rotation ی با ی overlap (ی یک ی تراکنش، ی قفل ی FOR y UPDATE ی روی ی ردیف ی قدیمی):** ی درج ی successor (ی secret ی جدید، ی `active`)، ی flip ی ردیف ی قدیمی ی به ی `rotating` ی با ی `overlap_until = now()+overlap` ی و ی `replaced_by` ی = ی successor. ی دو ی rotation ی هم‌زمان ی روی ی قفل ی ردیف ی serialize ی می‌شوند.
- **ی resolve ی در ی زمان ی تحویل:** ی `resolveSigningSecrets(endpointId)` ی — ی secret ی خود ی endpoint + ی secret ی predecessor ی تا ی وقتی ی `overlap_until > now()`؛ ی suspended/revoked ی → ی خالی؛ ی ردیف ی rotating ی که ی overlap ی آن ی منقضی ی شده ی → ی خالی (ی fail-closed: ی هیچ ی چیزی ی امضا ی نمی‌شود، ی هیچ ی چیزی ی unsigned ی تحویل ی نمی‌شود).
- **ی SSRF ی در ی زمان ی ثبت:** ی فقط-https (ی استثنای ی loopback ی عیناً ی شکل ی contract-test ی قرارداد ی publisher)، ی رد ی literal ی خصوصی/رزرو، ی بازرسی ی DNS-resolve؛ ی publisher ی DNS ی را ی per ی attempt ی بازرسی ی می‌کند.
- **ی Quota:** ی `maxEndpointsPerScope` (ی پیش‌فرض ی ۲۰، ی clamp ی ۱..۱۰۰) ی داخل ی تراکنش ی INSERT ی اعمال ی می‌شود؛ ی `rotationOverlapSeconds` ی پیش‌فرض ی ۲۴ ی ساعت (ی clamp ی ۶۰..۶۰۴۸۰۰).

## ی پل ی تحویل (`registry-publisher.ts`)

`RegistryWebhookPublisher.bindScope(tenant, product)` ی یک ی `OutboxPublisher` ی scoped ی برای ی `makePublisher` ی per-tenant ی scheduler ی برمی‌گرداند: ی endpoint های ی ACTIVE ی مشترک‌شده ی در ی event ی type ی را ی list ی می‌کند، ی همه ی secret ها ی را ی per ی endpoint ی resolve ی می‌کند (ی multi-signature)، ی و ی یک ی attempt ی احراز-شده ی per ی endpoint ی تحویل ی می‌دهد. ی Suspended/revoked/منقضی ی → ی resolve ی خالی ی → ی skip (ی fail-closed). ی Event ی type ی ثبت‌نشده ی skip ی می‌شود (ی هیچ ی چیزی ی ثبت ی نشده ی = ی چیزی ی برای ی تحویل ی نیست، ی نه ی خطا).

## تست‌ها (G22 ی ۴/۴ + ی G23 ی ۲/۲ — ی PostgreSQL ی واقعی، ی زنجیرهٔ ی کامل ی V1..V41، ی receiver های ی loopback ی واقعی)

- **G22-01** ی جداسازی ی RLS: ی هر ی role ی tenant ی دقیقاً ی endpoint ی خودش ی را ی می‌بیند؛ ی read ی بین‌tenant ی ۰ ی ردیف؛ ی INSERT ی بین‌tenant ی با ی WITH y CHECK ی شکست ی می‌خورد؛ ی مدیریت ی scope ی خودش ی را ی می‌بیند.
- **G22-02** ی show-once + ی sealing: ی بایت‌های ی sealed ی ≠ ی plaintext؛ ی resolve ی دقیقاً ی به ی secret ی show-once ی برمی‌گردد؛ ی metadata ی هیچ ی secret ی ندارد.
- **G22-03** ی rotation: ی successor ی active، ی predecessor ی `rotating` ی با ی `overlap_until`/`replaced_by`؛ ی resolve ی in-window ی = ی [جدید، ی قدیمی]؛ ی post-overlap ی قدیمی ی → ی خالی، ی جدید ی = ی [جدید].
- **G22-04** ی suspended ی → ی خالی (ی fail-closed)؛ ی quota ی اعمال ی شده؛ ی ردهای ی SSRF/https ی در ی ثبت؛ ی حدود ی گزینه‌ها.
- **G23-01** ی رجیستری ی → ی receiver ی واقعی: ی یک ی تحویل ی به ی URL ی رجیستری، ی امضا ی با ی secret ی رجیستری ی verify ی می‌شود؛ ی scoping ی RLS ی بین ی دو ی tenant.
- **G23-02** ی rotation ی in-flight ی روی ی سیم: ی دو ی امضا ی در ی `webhook-signature`، ی receiver ی هر ی کدام ی را ی verify ی می‌کند؛ ی post-overlap ی فقط ی secret ی جدید ی امضا ی می‌کند ی و ی قدیمی ی verify ی نمی‌شود.
