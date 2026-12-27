# آمادگی استقرار و Runbook — پلتفرم Lottorito

**شناسه سند:** LOT-OPS-DEPLOY-001 | **نسخه:** ۱.۰.۰ | **وضعیت:** زیرساخت پیاده‌سازی‌شده + چک‌لیست اپراتور
**همراه:** LOT-OPS-006 (چرخه‌ی credential)، نکات پیاده‌سازی V25 تا V31، LDR-114

## ۱. وضعیت فعلی (مبتنی بر شواهد)

| لایه | وضعیت |
|---|---|
| مهاجرت روت‌ها | **تکمیل** — ledger، payout، membership همه روی مسیر احرازشده‌ی tenant اجرا می‌شوند (V28 تا V31)؛ TenantPool ی مشترک فقط برای کانتکست‌های سیستمی باقی است (scheduler، sweeper، relay) |
| هویت tenant | نقش‌های SCRAM ی per-tenant (`lot_<tenant>_<product>`)، دو گارد هویتی به‌ازای هر اتصال، GUC های دوگانه، RLS ی fail-closed |
| Credential ها | صدور V25 (رمز فقط یک‌بار برگردانده می‌شود، audit فقط SHA-256 fingerprint) + ابطال V19 با معناشناسی مستند close() |
| CI | پاریتی دوزبانه + pb-real-postgres روی PG 16.16 و 18.7، سبز روی هر merge |
| Branch protection | **خاموش — اقدام مالک لازم است (بخش ۴)** |

## ۲. مدیریت credential در تولید (تنها الگوی پشتیبانی‌شده)

runtime هرگز plaintext ی رمزهای tenant را ذخیره نمی‌کند. توالی پشتیبانی‌شده:

۱. **صدور:** فراخوانی issuer ی V25؛ رمز base64url فقط یک‌بار برگردانده می‌شود و فقط SHA-256 fingerprint آن در جدول audit ثبت می‌شود.
۲. **تحویل:** رمزِ برگردانده‌شده به secret manager شما سپرده می‌شود (Vault، AWS Secrets Manager، K8s Secret + KMS یا معادل) — هرگز به env file، ریپو یا چت نه.
۳. **چرخش:** رمز جدید صادر کنید، secret manager را به‌روز کنید، سپس قدیمی را فقط بعد از تخلیه‌ی pool ها `revoke` کنید (معناشناسی `closeTenantDbs(app)`، V19/V26).
۴. **بازیابی پس از ابطال:** پس از revoke، اتصالات pool شده در گارد بعدی می‌میرند — بازیابیِ مستند، بستن pool + invalidate با `reissue:true` در registry است.

## ۳. متغیرهای محیطی لازم برای تولید

| متغیر | هدف |
|---|---|
| `DATABASE_URL` (مدیریتی) | اتصال مدیریتی مورد استفاده‌ی tenant pool registry (V27/V28) |
| `LDR_SESSION_SECRET` یا پیکربندی session store شما | تأیید session/token (هر چه `verifySession` به آن وصل است) |
| اتصال secret manager برای credential های tenant | به‌ازای هر tenant صادر و هنگام bootstrap ی pool-registry دریافت می‌شود |

هیچ plaintext ی credential ی tenant هرگز به‌عنوان env var ست نمی‌شود.

## ۴. چک‌لیست مالک — branch protection (فقط UI؛ توکن ۴۰۳ می‌دهد)

در GitHub → Settings → Branches → افزودن rule برای `main`:
- الزام PR قبل از merge؛ چک‌های الزامی: **Bilingual structure and local links**، **pb-real-postgres (16.16)**، **pb-real-postgres (18.7)**
- الزام به رفع conversation ها؛ شامل administrators؛ بدون force-push

## ۵. ترتیب پیشنهادی استقرار در تولید

۱. مالک branch protection را فعال می‌کند (بخش ۴).
۲. PostgreSQL ی تولید فراهم می‌شود (verifier ی رمز SCRAM، `password_encryption = scram-sha-256`).
۳. Migration های V1 تا V31 به‌ترتیب اعمال می‌شوند؛ چک‌های marker/policy ی V30/V31 تأیید می‌شوند.
۴. Bootstrap ی اولین tenant: provision → issue (رمز → secret manager) → seed ی اولین عضویت admin.
۵. scheduler/sweeper/relay در کانتکست سیستمی فعال می‌شوند (pool مشترک، نقش executor).
۶. بنچمارک بار: اجرای مجدد `pool.bench.pg` روی داده‌ی با شکل تولید.

## بخش ۶. زنجیره‌ی formal verification — یادداشت وضعیت

۲۴ PR پژوهشی باز (#79 تا #111) یک زنجیره‌ی عمیق متودولوژی TLA+/TLC روی مدل claim-event ی G09 M3 هستند: ablation فضای حالت، اثبات‌های projection congruence، هارنس حساسیت جهش، cross-check ی Apalache. همه از مالک‌اند، draft و روی هم سوار (stacked). **این runbook آگاهانه آن‌ها را merge، close یا rebase نمی‌کند** — طبق قاعده‌ی حفاظت از formal verification، سرنوشت آن‌ها فقط با مالک است؛ کار runtime بالا به مدل‌های Canonical TLA+ دست نمی‌زند.
