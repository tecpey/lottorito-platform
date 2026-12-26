# V25 — پیاده‌سازی صدور Credential برای Tenant

**شناسه سند:** LOT-SEC-V25-CRED-ISSUE-IMPL-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (اعتبارسنجی‌شده روی کلاستر واقعی PostgreSQL با SCRAM-sha-256)
**تکمیل‌کننده:** LOT-OPS-006 — broker اکنون credential های LOGIN را درون‌پلتفرمی صادر می‌کند (قبلاً خارج‌از-باند و owner-gated بود)

## ۱. قرارداد

| تابع | رفتار |
|---|---|
| `private_creds.issue_tenant_credential(tenant_id, product_id, password)` | Role ی provision شده (V4) را به LOGIN با رمز داده‌شده تبدیل می‌کند (verifier SCRAM درون تابع پین شده)، ردیف audit با FINGERPRINT رمز (هرگز plaintext) اضافه می‌کند و نام role را برمی‌گرداند. صدور مجدد = چرخش رمز. |
| `private_creds.revoke_tenant_credential(tenant_id, product_id)` | NOLOGIN — احراز هویت جدید با رمز قبلی بلافاصله متوقف می‌شود؛ نشست‌های باز تا پایان خودشان باقی می‌مانند (فراخواننده باید pool ها را ببندد). |

## ۲. قواعد امنیتی

- Role ها فقط توسط `creds_owner` اداره می‌شوند (scope گذاری CREATEROLE در PG16+ — خودش آن‌ها را ساخته است).
- EXECUTE روی هر دو تابع فقط به `lottorito_app` داده شده: فراخوانی issue/revoke توسط یک tenant role با `permission denied` شکست می‌خورد (تست گارد امتیاز).
- آنتروپی رمز مسئولیت فراخواننده است (لایه runtime: ۳۲ بایت تصادفی، base64url = ۴۳ کاراکتر)؛ DB حداقل ۴۳ کاراکتر را به‌عنوان پشتیبان اعمال می‌کند.
- `password_encryption = scram-sha-256` درون تابع پین شده — verifier ذخیره‌شده هرگز hash قدیمی نیست، فارغ از پیش‌فرض کلاستر.
- جدول audit یعنی `private_creds.credential_issuance` فقط-الحاق است، ستون plaintext ندارد، `session_user` ثبت می‌کند و فقط fingerprint را نگه می‌دارد.

## ۳. لایه runtime (`platform/src/tenants/credential-issuer.ts`)

- `generateCredentialSecret()` — ۳۲ بایت تصادفی از node:crypto، base64url.
- `issueTenantCredential()` — رمز را تولید می‌کند، تابع SECURITY DEFINER را روی اتصال MANAGEMENT صدا می‌زند (هرگز نه با tenant role)، برابر بودن نام role بازگشتی با `tenantRoleName` قطعی را بررسی می‌کند و رمز را فقط یک بار برمی‌گرداند (هرگز لاگ یا ذخیره نمی‌شود).
- `revokeTenantCredential()` — به NOLOGIN تبدیل می‌کند؛ فراخواننده باید نشست‌های pool شده با رمز لغوشده را ببندد.

## ۴. آنچه V25 تغییر نمی‌دهد

- semantics provisioning ی V4، policy های RLS، grant ها و قواعد هویتی دست‌نخورده‌اند — صدور فقط LOGIN را روی role ی provision شده فعال می‌کند.

## ۵. شواهد (کلاستر واقعی PostgreSQL با SCRAM)

- کل استک V1–V25 روی دیتابیس تازه بدون خطا اعمال می‌شود (characterization پایه‌ی P15B روی کلاستر یک‌بارمصرف SCRAM — PASS).
- `platform/test/credential.issuance.pg.test.ts` (skip-guarded با `TENANT_CRED_TEST_DATABASE_URL`):
  - P25-01 credential صادرشده با SCRAM واقعی احراز هویت می‌شود؛ `session_user` = tenant role؛ tenant فقط ردیف‌های خودش را می‌بیند؛ GUC جعلی هیچ بهره‌ای ندارد — PASS
  - P25-02 رمز اشتباه توسط سرور رد می‌شود — PASS
  - P25-03 چرخش: رمز قدیمی از کار می‌افتد، جدید کار می‌کند؛ fingerprint ی audit = sha256(جدید)؛ ستون plaintext وجود ندارد — PASS
  - P25-04 revoke → NOLOGIN؛ نشست باز تا پایان خودش باقی است؛ login جدید با رمز قدیمی شکست می‌خورد؛ audit دارای `revoke` — PASS
  - P25-05 گارد امتیاز: tenant role نه می‌تواند صادر کند نه لغو — PASS
  - P25-06 fail-closed: رمز کوتاه و binding ناشناخته رد می‌شوند — PASS
- رگرسیون: credential.broker ۸/۸، tenant.pool ۵/۵، PB ۱۴/۱۴، V23 با ۳/۳، V24 با ۴/۴، lane pg ۸/۸، batch-lease pg ۴/۴، سوئیت کامل PGlite صفر شکست.
