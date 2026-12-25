# طرح سخت‌سازی چرخهٔ Membership در V18

**شناسه سند:** LOT-SEC-V18-HARDENING-001 | **نسخه:** ۰.۱.۵ | **وضعیت:** پیشنهاد طراحی؛ تصویب‌نشده  
**Baseline:** `main` در SHA `96e62dc7cab08725eb49808cff8737fce0a4bb60`  
**مرتبط:** PR #169، Issue #170، Issue #171، Issue #144

## ۱. هدف و مرز

این سند طرح اصلاح چرخهٔ Membership را تعریف می‌کند؛ هنوز Migration، Runtime، ACL یا رفتار Production را تغییر نمی‌دهد. هدف‌ها:

1. جلوگیری قطعی از ردکردن درخواست توسط پیشنهاددهندهٔ همان درخواست.
2. حفظ invariant حداقل یک Admin فعال در هر Tenant/Product زیر رقابت هم‌زمان.
3. تفکیک هویت Actor در API از هویت Principal دیتابیس و اثبات مرز دسترسی Executor.
4. هماهنگ‌کردن قرارداد لغو با پیاده‌سازی واقعی.
5. حفظ audit append-only، tenant isolation، maker-checker و semantics تراکنش.

## ۲. واقعیت‌های تأییدشده در Main

### ۲.۱ Four-Eyes در Reject ناقص است

در `private.reject_member_change`، مقدار `proposed_by` خوانده می‌شود، اما با `p_actor` مقایسه نمی‌شود. تست P13-01 این رفتار را روی PostgreSQL واقعی بازتولید کرده است.

### ۲.۲ Lockout Guard زیر رقابت اتمیک نیست

در `private.apply_member_change` شمارش Adminهای فعال بدون قفل مشترک Tenant/Product انجام می‌شود. دو تراکنش می‌توانند هر دو Admin فعال دیگر را مشاهده کنند و سپس ردیف‌های متفاوت را لغو کنند. P13-03 این وضعیت را با دو Connection واقعی و Barrier مخصوص تست بازتولید کرده است.

### ۲.۳ Actor در API از Session معتبر می‌آید؛ Binding دیتابیس هنوز اثبات نشده است

- `tenantFromSession`، مقدار `TenantContext.subject` را از Claim تأییدشدهٔ `sub` می‌سازد.
- Routeهای Membership، Actor را از `request.tenant.subject` می‌گیرند و Schema بدنه، فیلد Actor اضافی را نمی‌پذیرد.
- اما توابع V18 پارامتر متنی Actor می‌پذیرند و عضویت همان Subject را بررسی می‌کنند؛ خود تابع اثبات نمی‌کند Subject ارسالی همان Principal احراز‌شدهٔ دیتابیس است.
- `ledger_executor` در V2 از نوع NOLOGIN است؛ V2 به آن USAGE روی Schema خصوصی `private` می‌دهد و V18 توابع مدیریت Membership را به آن GRANT می‌کند. در تمام ۱۸ Migration موجود در Main (V1–V10 و V12–V19؛ V11 در Main وجود ندارد)، هیچ `GRANT ledger_executor TO ...` برای Login واقعی پیدا نشد. این بررسی، Grantهای خارج از Migration را رد نمی‌کند.
- P13-02 فقط نشان می‌دهد Login مصنوعی که در دیتابیس ایزوله به `ledger_executor` عضویت داده شده، قادر به ارسال Actor متفاوت است. این تست، دسترسی Production را اثبات نمی‌کند.
- مسیر واقعی Runner، Credential و Mount شدن Route در Composition Root هنوز اثبات نشده است.

### ۲.۴ قرارداد Cancel با پیاده‌سازی ناسازگار است

Header در V18، لغو توسط پیشنهاددهنده پیش از Approval را ذکر می‌کند؛ اما تابع، Service، Route و تستی برای Cancel وجود ندارد. این مورد در Issue #171 جداگانه ثبت شده است.

### ۲.۵ مسیر Runner و Composition Root هنوز اثبات نشده است

بازبینی کد Main این شواهد را نشان می‌دهد:

- `MembershipAdminService` یک `MembershipRunner` تزریق‌شده می‌پذیرد؛ خود سرویس Runner تولیدی نمی‌سازد. `setScope` فقط `app.product_id` را تنظیم می‌کند و صریحاً Tenant GUC و DB Role را مسئولیت Runner می‌داند.
- `TenantPool.withTenantTransaction` تراکنش READ COMMITTED باز می‌کند و `app.tenant_id` را با `SET LOCAL` تنظیم می‌کند؛ در پیاده‌سازی فعلی، `SET ROLE ledger_executor` یا اتصال به `resolveTenantRole`/Credential Broker دیده نمی‌شود.
- Credential Broker در V4 نقش Tenant را با `NOLOGIN` می‌سازد؛ صدور Password را صریحاً به Secret Manager خارج از این Slice موکول می‌کند. کد `credential-broker.ts` نقش را resolve می‌کند، اما خودش Password یا Login قابل‌استفاده در Pool صادر نمی‌کند.
- `platform/src/server.ts` فقط `buildServer` را export می‌کند. Mount کردن Routeها از طریق آرایهٔ اختیاری `authenticatedPlugins` انجام می‌شود؛ خود این فایل `membershipRoutes` را mount نمی‌کند. علاوه بر این، `platform/tsconfig.json` مقدار `rootDir` را `.` و `outDir` را `dist` قرار داده و فقط `src/**/*.ts` و `test/**/*.ts` را کامپایل می‌کند؛ بنابراین `src/server.ts` به `dist/src/server.js` خروجی می‌دهد، نه `dist/server.js`. در مخزن، `platform/server.ts` یا Entry Point ریشه‌ای متناظر پیدا نشد، درحالی‌که `platform/package.json` فرمان `start` را به `node dist/server.js` متصل کرده است. این یک ناسازگاری قابل‌اثبات میان Script و مسیر خروجی TypeScript است؛ مسیر اعلام‌شدهٔ Start با فایل Server بررسی‌شده منطبق نیست.
- تست Membership، Runner مصنوعی PGlite را می‌سازد و در آن `SET LOCAL ROLE ledger_executor` و GUCها را تنظیم می‌کند. این شاهد رفتار تستی است، نه اثبات Login، Role Membership، Secret، Pool یا Route wiring در Production.
- در نتیجه، از سورس بررسی‌شده هنوز نمی‌توان تعیین کرد کدام Login واقعی به Membership Executor دسترسی خواهد داشت، چه کسی مجاز به Assume کردن آن است، یا درخواست HTTP چگونه به همان Runner متصل می‌شود.

این یافته **اثبات Exploit یا اثبات نبودن هرگونه Deployment خارجی نیست**؛ یک شکاف شواهدی در مخزن فعلی است. پیش از تصویب فنی ACL و قبل از فعال‌سازی، باید Composition Root، Listener، Route mount، Runner واقعی، Pool/Connection factory، Login و زنجیرهٔ Role Membership با یک تست یکپارچهٔ واقعی اثبات شوند.

### ۲.۶ ACL و SECURITY DEFINER

V18 توابع SECURITY DEFINER را به `ledger_executor` می‌دهد. PostgreSQL به‌طور پیش‌فرض EXECUTE را به PUBLIC اعطا می‌کند، ولی در این Migration، Schema خصوصی از PUBLIC سلب دسترسی شده و USAGE فقط به Executor داده شده است؛ بنابراین نباید از PUBLIC EXECUTE به‌تنهایی نتیجهٔ دسترسی‌پذیری مستقیم گرفت. با این حال، سخت‌سازی باید ACL را صریح و حداقلی کند.

V17 و V18 از `search_path = public, private` استفاده می‌کنند. V2، CREATE در public را از PUBLIC می‌گیرد و private متعلق به `ledger_owner` است؛ این موضوع ریسک را محدود می‌کند، اما الگوی پیشنهادی PostgreSQL برای SECURITY DEFINER، محدودکردن مسیر به Schemaهای مورداعتماد و قرار دادن `pg_temp` در انتهای مسیر است. در اصلاح، ارجاع‌ها باید schema-qualified بمانند و search_path به مسیر حداقلی و قابل‌ممیزی تغییر کند.

## ۳. طرح پیشنهادی

### ۳.۱ Four-Eyes در Reject

در تابع Reject، پس از قفل‌کردن تغییر و خواندن ردیف:

- اگر `p_actor` با `proposed_by` برابر باشد، عملیات باید با خطای قابل‌تشخیص و بدون تغییر State یا Audit رد شود.
- Actor همچنان باید Admin فعال در همان Tenant/Product باشد.
- Reason اجباری باقی بماند.
- یک Admin مستقل مجاز بتواند درخواست در وضعیت‌های مجاز را Reject کند.
- این کنترل در DB transition باشد؛ کنترل API به‌تنهایی کافی نیست.

### ۳.۲ Serialization در سطح Tenant/Product

**گزینهٔ ترجیحی پس از بازبینی اولیه:** یک Guard Row پایدار برای هر زوج `(tenant_id, product_id)` در Schema خصوصی.

ساختار مفهومی:

```sql
CREATE TABLE private.membership_scope_guard (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id)
);
```

تابع داخلی قفل‌گذاری در همان Transaction:

```sql
INSERT INTO private.membership_scope_guard (tenant_id, product_id)
VALUES (p_tenant_id, p_product_id)
ON CONFLICT DO NOTHING;

PERFORM 1
FROM private.membership_scope_guard
WHERE tenant_id = p_tenant_id
  AND product_id = p_product_id
FOR UPDATE;
```

این قطعه فقط طرح مفهومی است؛ Migration نهایی نیست. Unique Constraint، ایجاد هم‌زمان اولین Guard Row را هماهنگ می‌کند و `SELECT ... FOR UPDATE` تراکنش‌ها را روی همان Scope سریال می‌کند. Guard Row برای هر Tenant/Product باقی می‌ماند؛ حذف آن فقط در چرخهٔ حذف Tenant/Product و پس از اطمینان از نبود تراکنش فعال مجاز است. جدول باید مالک `ledger_owner` داشته باشد و هیچ دسترسی مستقیم به Executorها یا PUBLIC ندهد؛ فقط توابع SECURITY DEFINER مالک جدول آن را لمس کنند.

قواعد الزامی:

1. قفل Row در همان Transaction نگه داشته شود و در Commit/Rollback آزاد شود.
2. تمام توابع تغییردهندهٔ State عضویت، قفل همان Tenant/Product را بگیرند: حداقل propose، approve، apply، reject و در صورت تصویب cancel.
3. Guard Row باید پیش از هر `FOR UPDATE` روی Change Row و پیش از بررسی نقش Actor قفل شود؛ سپس Actor در همان Scope دوباره اعتبارسنجی شود.
4. در Apply، پس از گرفتن قفل: Actor فعال بررسی شود، Change Row قفل شود، Approval/TTL بررسی شود، شمارش Admin فعال انجام شود، سپس تغییر Membership و Audit در همان Transaction ثبت شود.
5. در Propose نیز قفل پیش از شمارش اولیه و ثبت درخواست گرفته شود تا پیشنهادهای ناسازگار تولید نشوند.
6. Tenant/Productهای متفاوت Guard Row متفاوت دارند و نباید به‌صورت سراسری یکدیگر را متوقف کنند.
7. Guard Row نباید با `SKIP LOCKED` خوانده شود؛ عملیات Membership نیازمند انتظار و سپس ارزیابی State جدید است، نه عبور از Scope قفل‌شده.

**گزینهٔ جایگزین:** Transaction-level Advisory Lock با کلید Namespaced و قطعی برای زوج Tenant/Product. این گزینه جدول دائمی نمی‌خواهد، اما کلید Hash می‌تواند Collision داشته باشد (که باید فقط Serialization اضافی ایجاد کند) و رعایت آن کاملاً به تمام Call Pathها وابسته است. PostgreSQL Advisory Lock را به‌عنوان قفل Application-defined تعریف می‌کند و خود دیتابیس تضمین نمی‌کند همهٔ مسیرها آن را بگیرند. انتخاب نهایی فقط پس از Prototype و تست دو Session واقعی انجام شود.

### ۳.۳ ترتیب قفل و مجوز

ترتیب پیشنهادی برای تمام Mutationها:

`Tenant/Product scope lock → Actor authorization → membership change row lock → invariant checks → state mutation → append-only audit`

این ترتیب باید با تمام توابع Membership و Lockهای Payout بررسی شود. هیچ مسیر Mutation نباید قبل از گرفتن Scope Lock، Change Row را قفل کند.

### ۳.۴ تفکیک Executor

**گزینهٔ طراحی برای بررسی:** Role مستقل `membership_executor` با NOLOGIN و حداقل Capability:

- فقط USAGE روی Schema خصوصی؛
- فقط EXECUTE روی توابع عمومی چرخهٔ Membership؛
- بدون DML مستقیم روی جدول‌های Membership؛
- بدون Capabilityهای مالی و Payout که متعلق به `ledger_executor` هستند.

سپس یک Login مورداعتماد Backend، فقط از طریق مسیر Credential و Role Membership ممیزی‌شده، بتواند این Role را Assume کند. قبل از انتخاب این مدل باید مشخص شود Runner واقعی با کدام Login متصل می‌شود و زنجیرهٔ عضویت Roleها و SET Optionها چیست. به هیچ Tenant Login نباید این Capability داده شود.

این طرح جایگزین اثبات مسیر Production نیست. اگر معماری Shared Backend انتخاب شود، اعتماد به API باید صریحاً در Threat Model ثبت و دسترسی مستقیم به Executor از کلاینت غیرقابل‌دسترسی اثبات شود. GUC قابل‌تغییر به‌تنهایی اثبات هویت Actor نیست.

### ۳.۵ ACL و search_path

- EXECUTE پیش‌فرض PUBLIC برای توابع SECURITY DEFINER چرخهٔ Membership صریحاً REVOKE شود.
- فقط Role اختصاصی تأییدشده، مجوز EXECUTE بگیرد.
- اگر `ledger_executor` دیگر مصرف‌کنندهٔ مجاز توابع مدیریت Membership نیست، Grant فعلی آن پس از بررسی همهٔ Call Siteها حذف شود.
- search_path به Schemaهای مورداعتماد محدود شود؛ ترجیحاً `pg_catalog, pg_temp` و تمام اشیای اپلیکیشن به‌صورت schema-qualified ارجاع شوند.
- ACL مؤثر، Schema USAGE، Function EXECUTE، Role Membershipهای مستقیم و انتقالی، SET Optionها و Default Privileges در PostgreSQL واقعی 16 و 18 آزمایش شوند.

### ۳.۶ تصمیم قطعی محصول درباره Cancel

**تصمیم مالک محصول: تأیید شد.** قرارداد Cancel برای این چرخه به‌صورت زیر قطعی است:

- فقط Actor اصلی ثبت‌شده در `proposed_by` می‌تواند درخواست را لغو کند.
- فقط وقتی State دقیقاً `proposed` است و پیش از Approval.
- Cancel پس از Approval، Apply/Consumption، Reject یا Cancel قبلی مجاز نیست.
- عملیات باید در محدودهٔ همان Tenant/Product و در یک Transaction انجام شود؛ Scope Guard قبل از Change Row lock گرفته شود و سپس Actor و State دوباره اعتبارسنجی شوند.
- تغییر State و ثبت یک رویداد `cancelled` در Audit append-only باید اتمیک باشند.
- Replay همان درخواست نباید State یا Audit event جدید بسازد؛ رفتار پاسخ تکراری باید صریح و پایدار باشد. Actor متفاوت، Scope نادرست و State نامعتبر باید بدون تغییر داده fail-closed شوند.
- Cancel جایگزین Reject نیست و نباید پس از Approval مسیر Four-Eyes را دور بزند.

این تصمیم، semantics محصول را تصویب می‌کند؛ **مجوز پیاده‌سازی، Migration، تغییر Runtime، Merge یا Deployment نیست**. جزئیات شناسهٔ idempotency و پاسخ Replay باید در قرارداد API و DB پیش از پیاده‌سازی مشخص شوند.

## ۴. تست‌های پذیرش لازم

تمام تست‌های بحرانی روی PostgreSQL واقعی 16 و 18 اجرا شوند؛ PGlite فقط مکمل است.

1. Proposer نتواند درخواست خودش را Reject کند.
2. Admin مستقل با Reason اجباری بتواند Reject کند.
3. دو Session هم‌زمان نتوانند آخرین دو Admin را حذف کنند؛ State نهایی حداقل یک Admin فعال داشته باشد.
4. Grant/Revoke هم‌زمان، Revoke/Revoke، Retry و درخواست تکراری رفتار مشخص و پایدار داشته باشند.
5. دو Tenant مستقل، قفل Membership یکدیگر را بی‌دلیل نگیرند.
6. Actor جعلی از API، Query، Header و Body پذیرفته نشود.
7. Login عادی Tenant نتواند Role مدیریتی Membership یا Payout Executor را Assume کند.
8. Login مورداعتماد Backend فقط Capability موردنیاز خود را داشته باشد.
9. Wrong Tenant/Product، Wrong Role، Approval منقضی، Replay و Rollback fail-closed باشند.
10. Audit کامل، append-only و با ترتیب صحیح رویدادها بازسازی‌پذیر باشد.
11. Cancel طبق تصمیم مصوب: فقط Proposer و فقط در Proposed؛ Actor متفاوت، Scope نادرست و تمام Stateهای دیگر رد شوند.
13. Replay با همان Idempotency Identity نباید Audit event یا State transition تکراری بسازد؛ همان کلید با محتوای متفاوت باید Conflict بدهد.
14. Cancel و Apply/Approve هم‌زمان با Scope Guard و دو Session واقعی بررسی شوند؛ دقیقاً یک برندهٔ معتبر و Audit سازگار باقی بماند.
15. تست یکپارچهٔ واقعی از HTTP route تا Composition Root، Runner، Pool و PostgreSQL با Login و Role Membership واقعی اجرا شود؛ مسیر Secret/credential و Route mount نیز قابل‌ردیابی باشد.
12. تست Race با Barrier قطعی و دو Connection مستقل باشد؛ `Promise.all` ساده یا Sleep به‌تنهایی شاهد کافی نیست.

## ۵. ترتیب Migration و وابستگی‌ها

- این طرح هنوز شماره Migration نهایی ندارد.
- V17، V18 و V19 باید بدون حذف یا بازنویسی تاریخچه حفظ شوند.
- PR #164 برای Payout Lane/Attempt از Base قدیمی آمده و V17 آن با V17 فعلی Main تعارض نسخه‌ای دارد.
- اگر Membership Hardening به Migration بعدی نیاز داشته باشد، Lane Integration باید بعد از بازبینی مجدد روی نسخهٔ بعدی قرار گیرد؛ تعیین V20/V21 تا زمان طرح ادغام کامل، قطعی نیست.
- هیچ Migration یا Runtime تا تصویب طرح و اجازهٔ صریح اجرا نمی‌شود.

## ۶. وضعیت و محدودیت

تصمیم محصولی Cancel در بند ۳.۶ تصویب شده است؛ سایر اجزای این سند همچنان پیشنهاد طراحی‌اند و تا بازبینی و تصویب فنی، ADR نهایی محسوب نمی‌شوند. این سند مجوز پیاده‌سازی نیست. PR #169 صرفاً شاهد تشخیصی باقی می‌ماند و نباید به‌عنوان اصلاح امنیتی Merge شود. Issue #144 برای اثبات هویت Executor و مسیر Production باز است.

## ۷. منابع رسمی

- PostgreSQL 18 — Row-Level Locks / SELECT FOR UPDATE: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — SELECT locking clause: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18 — Advisory Locks (alternative): https://www.postgresql.org/docs/18/functions-admin.html
- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — session_user/current_user: https://www.postgresql.org/docs/18/functions-info.html
