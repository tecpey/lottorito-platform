# طرح سخت‌سازی چرخهٔ Membership در V18

**شناسه سند:** LOT-SEC-V18-HARDENING-001 | **نسخه:** ۰.۱.۶ | **وضعیت:** طرح پیشنهادی؛ قابلیت عبور بین Tenantها در Main فعلی بازتولید شده؛ اصلاح تصویب نشده است  
**Baseline:** `main` در SHA `daf0e5f91fd691ef55c0c3a740a708a815c65244`  
**مرتبط:** PR #225، PR #169، Issue #170، Issue #171، Issue #144

## ۱. هدف و مرز

این سند طرح اصلاح چرخهٔ Membership را تعریف می‌کند؛ هنوز Migration، Runtime، ACL یا رفتار Production را تغییر نمی‌دهد. هدف‌ها:

1. جلوگیری قطعی از ردکردن درخواست توسط پیشنهاددهندهٔ همان درخواست.
2. حفظ invariant حداقل یک Admin فعال در هر Tenant/Product زیر رقابت هم‌زمان.
3. تفکیک هویت Actor در API از هویت Principal دیتابیس و اثبات مرز دسترسی Executor.
4. هماهنگ‌کردن قرارداد لغو با پیاده‌سازی واقعی.
5. حفظ audit append-only، tenant isolation، maker-checker و semantics تراکنش.

## ۲. واقعیت‌های تأییدشده در Main

### ۲.۱ Four-Eyes و Serialization آخرین Admin: پیاده‌سازی جلو رفته، اما پوشش اثبات ناقص است

Migration نسخه V23 اکنون Guard جلوگیری از Reject توسط Proposer و Serialization تراکنشی در Scope مربوط به Tenant/Product را در چرخهٔ Membership دارد. فایل تست P23 سناریوهای Self-Reject، حفاظت هم‌زمان از آخرین Admin و ثبت session_user در Audit را پوشش می‌دهد.

بااین‌حال تست رقابت P23 از Promise.all و بدون Barrier قطعی استفاده می‌کند و برای تمام Interleavingها شاهد کافی نیست. مهم‌تر اینکه Workflow فعلی PB/P-13 همچنان Fixture تاریخی مبتنی بر V18 را اجرا می‌کند؛ نتیجهٔ ۱۴/۱۴ آن، توابع V23 را روی زنجیرهٔ کامل Migration فعلی اعتبارسنجی نمی‌کند. فایل تست V23 نیز در Unified Regression Runner یا Workflow مربوط به PB PostgreSQL واقعی وارد نشده است.

بنابراین پیاده‌سازی V23 در Source موجود است، اما Gate اثبات هم‌زمانی تا اجرای تست دو Session قطعی روی زنجیرهٔ کامل Migration باز می‌ماند.

### ۲.۲ Cancel: پیاده‌سازی V24 وجود دارد؛ قرارداد Idempotency کامل نیست

V24 اکنون تابع لغو دیتابیس، Service، Route و تست‌های PostgreSQL را اضافه کرده است. قاعدهٔ اجراشده این است که فقط Proposer و فقط در وضعیت proposed می‌تواند لغو کند؛ پس از Approval لغو رد می‌شود. این با semantics مصوب محصول منطبق است.

اما پیاده‌سازی هنوز Idempotency Identity پایدار را دریافت نمی‌کند و پاسخ Replay با همان کلید را به‌صورت پایدار تعریف نکرده است. تست P24-03 رقابت Cancel و Approve را با Promise.all و بدون Barrier قطعی اجرا می‌کند. Issue #171 باید تا تکمیل Replay، تعارض کلید یکسان با Payload متفاوت و اثبات Race قطعی باز بماند. Composition Root فعلی Production نیز Routeهای Membership را Mount نمی‌کند.

### ۲.۳ منشأ Actor: اعتبارسنجی API مرز اعتماد دیتابیس نیست

Route مربوط به Membership، Actor را از Subject نشست تأییدشده می‌گیرد و فیلد Actor ارسالی در Body را رد می‌کند. این کنترل API مفید است، اما پارامتر Actor در تابع دیتابیس را به Principal احرازشدهٔ دیتابیس متصل نمی‌کند.

V23 مقدار session_user را در جزئیات Audit ثبت می‌کند، اما اختلاف session_user و Actor ارسالی را رد نمی‌کند. V31 به Roleهای LOGIN هر Tenant مجوز EXECUTE توابع SECURITY DEFINER چرخهٔ Membership را می‌دهد. بنابراین دارندهٔ Login دیتابیس Tenant A می‌تواند مستقیماً توابع را فراخوانی کند و Subject مدیران Tenant B را به‌عنوان Actor اعلام کند، اگر Policyهای مالک Definer به GUC قابل‌تغییر اعتماد کنند.

PR #225 یک Characterization روی زنجیرهٔ کامل Migration را اضافه کرده است. در زنجیرهٔ فعلی Main، Login مربوط به Tenant A توانست Propose/Approve/Apply را با معرفی دو مدیر Tenant B به‌عنوان Actor تکمیل کند و یک عضویت Admin فعال در Tenant B بسازد. Audit، session_user متعلق به Tenant A را در کنار Actorهای ادعاشدهٔ Tenant B ثبت کرد. این یک قابلیت عبور بین Tenantها در سطح دیتابیس است که روی PostgreSQL واقعی بازتولید شده؛ پیش‌شرط آن در اختیار داشتن یا Compromise شدن Login اختصاصی Tenant است و به‌معنای اتصال مستقیم کاربر نهاییِ بدون احراز هویت به PostgreSQL نیست.

### ۲.۴ عبور GUC بین Tenantها: V30–V32 مسیر SECURITY DEFINER را نمی‌بندند

V30 به Roleهای ساخته‌شده برای Tenant مجوز EXECUTE توابع تغییر وضعیت مقصد پرداخت و دستور پرداخت می‌دهد. V31 همین دسترسی را برای توابع چرخهٔ Membership اضافه می‌کند. V32 سیاست‌های RLS سمت Tenant را به هویت مبتنی بر session_user متصل می‌کند، اما Policyهای قدیمی Owner در V6، V17 و V18 را حذف یا محدود نمی‌کند؛ این Policyها همچنان به GUCهای app.tenant_id و app.product_id متکی‌اند.

توابع مربوطه با SECURITY DEFINER و هویت ledger_owner اجرا می‌شوند. در PostgreSQL نوع پیش‌فرض Policy، permissive است و Policyهای permissive قابل‌اعمال با OR ترکیب می‌شوند؛ بنابراین Policy مبتنی بر session_user، Policy مالک مبتنی بر GUC را خنثی نمی‌کند. مستندات رسمی PostgreSQL 18 این رفتار را در CREATE POLICY و Row Security Policies توضیح می‌دهند.

تست زنجیرهٔ کامل Migration در PR #225 هر دو مسیر را روی PostgreSQL 16.16 و 18.7 بازتولید کرد:
- خواندن مستقیم مقصد پرداخت Tenant B از Tenant A همچنان پنهان ماند.
- همان Login متعلق به Tenant A با GUC جعلی Tenant B، تابع SECURITY DEFINER را فراخواند و مقصد Tenant B را Verify، Approve و Revoke کرد؛ سه رشتهٔ Actor متفاوت از همان Session دیتابیس ارائه شد.
- مسیر Propose/Approve/Apply مربوط به Membership نیز یک Admin فعال در Tenant B ساخت، درحالی‌که Audit، session_user متعلق به Tenant A را نشان می‌داد.

این یک شکست تأییدشده در مرز جداسازی Tenant دیتابیس در صورت Compromise/به‌دست‌آمدن Login یک Tenant است و Gate امنیتی انتشار محسوب می‌شود. PR #225 در وضعیت Draft است و فقط شامل تست تشخیصی، CI wiring و مستندات دوزبانه است؛ هیچ اصلاح Runtime یا Migration در آن پیاده‌سازی نشده است.

### ۲.۵ Composition فعلی Production و مرز Capability

Composition Root فعلی، TenantPoolRegistry را می‌سازد و Routeهای Payout را با Connectionهای Scope‌شده به Tenant Mount می‌کند. بنابراین Credentialهای اختصاصی هر Tenant بخشی از مسیر Payout شبیه Production هستند.

همین Composition Root، Routeهای Membership را Mount نمی‌کند و MembershipAdminService را نیز نمی‌سازد. توابع دیتابیس و Routeهای Membership در Source/Test وجود دارند، اما Capability مربوط به HTTP Membership در این Composition Root فعال نشده است.

تست عبور بین Tenantها به در اختیار داشتن Login اختصاصی دیتابیس Tenant نیاز دارد. این تست وجود Route عمومی برای اتصال مستقیم کاربر نهایی به PostgreSQL را نشان نمی‌دهد؛ اما نشان می‌دهد Credential افشاشده یا اجرای SQL دلخواه از طریق Connection یک Tenant می‌تواند با استفاده از توابع SECURITY DEFINER دارای مجوز، از مرز Tenant عبور کند. این پیش‌شرط باید در Threat Model صریح باشد.

### ۲.۶ ACL، ترکیب Policyها و SECURITY DEFINER

V30/V31 به Roleهای Tenant مجوز EXECUTE توابع حساس SECURITY DEFINER را می‌دهند. V32، Policyهای permissive مبتنی بر session_user می‌سازد، اما Policyهای قدیمی Owner مبتنی بر GUC را حذف یا محدود نمی‌کند. تحلیل ACL و RLS مؤثر باید مالک تابع، تمام Policyهای قابل‌اعمال، عضویت مستقیم و انتقالی Roleها، SET Optionها، Schema USAGE و همهٔ LOGINها را پوشش دهد؛ بررسی Grant مستقیم جدول کافی نیست.

مستندات PostgreSQL 18 تصریح می‌کند Policyهای permissive پیش‌فرض‌اند و با OR ترکیب می‌شوند؛ Policyهای restrictive با AND ترکیب می‌شوند. در SECURITY DEFINER، current_user به مالک تابع تغییر می‌کند، اما session_user همان کاربر آغازکنندهٔ اتصال باقی می‌ماند. منابع رسمی:
- https://www.postgresql.org/docs/18/sql-createpolicy.html
- https://www.postgresql.org/docs/18/ddl-rowsecurity.html
- https://www.postgresql.org/docs/18/functions-info.html
- https://www.postgresql.org/docs/18/sql-createfunction.html

search_path فعلی از public و private استفاده می‌کند. V2 مجوز CREATE در public را از PUBLIC می‌گیرد و private تحت کنترل ledger_owner است؛ این موضوع ریسک Search Path را کم می‌کند، اما بازبینی SECURITY DEFINER همچنان باید ارجاع‌های schema-qualified و search_path حداقلی و مورداعتماد را حفظ کند. این موضوع از دورزدن GUC/Policy که بازتولید شده، مستقل است.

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

### ۳.۴ تفکیک Executor و اتصال Tenant Context

Role مستقل NOLOGIN با نام membership_executor می‌تواند هم‌پوشانی Capabilityها را کم کند، اما **تفکیک Role به‌تنهایی مسیر عبور GUC بازتولیدشده را اصلاح نمی‌کند**.

پیش از تصویب طراحی Executor:
- هیچ Tenant LOGIN غیرمورداعتماد نباید EXECUTE توابع SECURITY DEFINER با قابلیت عبور بین Tenantها را داشته باشد.
- هر تابع باید Scope مؤثر Tenant/Product را به هویت دیتابیسی احرازشده و غیرقابل‌جعل یا Capability مستقل و قابل‌راستی‌آزمایی متصل کند. GUC قابل‌تغییر به‌تنهایی مدرک هویت نیست.
- Guard مبتنی بر session_user و از نوع restrictive ممکن است برای LOGIN اختصاصی هر Tenant مناسب باشد، اما باید در برابر تمام مسیرهای واقعی Executor مشترک و Worker زمان‌بندی‌شده بررسی شود. پیش از اثبات هویت Tenant در ledger_executor، کورکورانه AS RESTRICTIVE اضافه نکنید و Policyهای Owner را حذف نکنید.
- اگر Backend LOGIN مشترک حفظ می‌شود، Tenant Context باید به‌صورت رمزنگاری‌شده یا روش غیرقابل‌جعل به درخواست متصل و درون تابع دیتابیس اعتبارسنجی شود؛ Trust Root و چرخهٔ عمر کلید باید مشخص باشد.
- هویت Actor بُعد جداگانه‌ای است: session_user معمولاً Login دیتابیس Tenant را مشخص می‌کند، نه انسان را. Actor ارسالی باید به Claim نشست تأییدشده یا Capability امضاشده متصل شود، نه اینکه صرفاً در Audit ثبت شود.
- تمام LOGINها، عضویت مستقیم/انتقالی Roleها، ADMIN OPTION، SET Option، ACL توابع، مجوز Schema و مسیر صدور/ابطال Credential در PostgreSQL 16 و 18 فهرست شوند.

تصمیم هویت Worker پرداخت و ledger_executor را تا زمان ردیابی Scheduler واقعی و تمام Call Pathهای Production باز نگه دارید. اصلاح Membership و Payout باید از یک مدل منسجم Tenant Context استفاده کنند.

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

تمام تست‌های پذیرش امنیتی باید روی PostgreSQL 16 و 18 و با زنجیرهٔ کامل Migration فعلی اجرا شوند. PGlite فقط مکمل است.

۱. Tenant A با Login واقعی نتواند پس از جعل تمام GUCهای مرتبط، State مربوط به Payout، Membership، Ledger، Outbox، Reconciliation یا Batch در Tenant B را بخواند، درج کند، تغییر دهد یا حتی از آن استنتاج کند.

۲. Tenant A نتواند با فراخوانی توابع SECURITY DEFINER مربوط به Membership یا Payout، Tenant B را تغییر دهد؛ تست باید نبود هرگونه تغییر State، Audit، Outbox یا اثر مالی را ثابت کند.

۳. دسترسی مستقیم به جدول و دسترسی از مسیر SECURITY DEFINER برای هر جدول و تابع حساس جداگانه تست شود.

۴. Actor متفاوت از هویت درخواست مورداعتماد رد شود؛ یک Session دیتابیس نباید بتواند با ارائهٔ دو رشتهٔ Actor متفاوت، Maker-Checker را دور بزند.

۵. Audit باید Principal دیتابیس احرازشده و Actor انسانی مورداعتماد را به‌صورت دو فیلد مستقل و قابل‌راستی‌آزمایی نگه دارد.

۶. Proposer نتواند درخواست خودش را Reject کند؛ Admin فعال دیگری بتواند با Reason اجباری Reject کند.

۷. رقابت هم‌زمان برای لغو آخرین Admin و Interleavingهای Grant/Revoke با Barrier قطعی و دو Connection مستقل اجرا شوند؛ State نهایی حداقل یک Admin فعال داشته باشد.

۸. Cancel فقط برای Proposer اصلی و فقط در Proposed مجاز باشد؛ تمام Actorها، Stateها و Scopeهای دیگر fail-closed شوند.

۹. Replay با همان Idempotency Identity پاسخ پایدار برگرداند و State/Audit جدید نسازد؛ همان کلید با محتوای متفاوت باید Conflict ایجاد کند.

۱۰. Race میان Cancel/Approve/Apply با Barrier قطعی اجرا شود؛ دقیقاً یک Transition نهایی معتبر برنده شود و Audit سازگار بماند.

۱۱. Scopeهای متفاوت Tenant/Product بی‌دلیل یکدیگر را مسدود نکنند.

۱۲. تست Composition Root ثابت کند زنجیرهٔ واقعی HTTP Route، نشست تأییدشده، TenantPoolRegistry، Runner، DB Login، Role Membership و Function ACL چگونه به هم متصل‌اند.

۱۳. تست Worker/Scheduler پرداخت، هویت Tenant را در تمام مسیرهای Claim، Heartbeat، Takeover، Finish، Retry و Reconciliation اثبات کند؛ هویت قدیمی یا بین‌Tenantی fail-closed شود.

۱۴. Wrong Tenant/Product، Wrong Role، Approval منقضی، Replay، Rollback، شکست جزئی و تلاش ارتقای Privilege fail-closed شوند.

۱۵. تست Upgrade از Schemaهای قبلی پشتیبانی‌شده، ابطال Privilege، سازگاری و Rollback را بدون تضعیف مرز امنیتی اثبات کند.

## ۵. ترتیب Migration و وابستگی‌ها

- این طرح هنوز شماره Migration نهایی ندارد.
- V17، V18 و V19 باید بدون حذف یا بازنویسی تاریخچه حفظ شوند.
- PR #164 برای Payout Lane/Attempt از Base قدیمی آمده و V17 آن با V17 فعلی Main تعارض نسخه‌ای دارد.
- اگر Membership Hardening به Migration بعدی نیاز داشته باشد، Lane Integration باید بعد از بازبینی مجدد روی نسخهٔ بعدی قرار گیرد؛ تعیین V20/V21 تا زمان طرح ادغام کامل، قطعی نیست.
- هیچ Migration یا Runtime تا تصویب طرح و اجازهٔ صریح اجرا نمی‌شود.

## ۶. وضعیت و محدودیت

- semantics محصول برای Cancel تصویب شده است؛ پیاده‌سازی V24 وجود دارد، اما Idempotency/Replay و اثبات Race قطعی هنوز کامل نیست.
- V23 تغییرات Self-Reject و Serialization را در Source دارد، اما سوئیت P13 فعلی CI از Fixture قدیمی V18 استفاده می‌کند؛ نتیجهٔ ۱۴/۱۴ آن اثبات رفتار V23 در Main فعلی نیست.
- قابلیت عبور GUC/SECURITY DEFINER بین Tenantها در V30–V32 در PR تشخیصی #225 روی PostgreSQL 16.16 و 18.7 بازتولید شده است. PR هنوز Draft و فقط شامل تست است؛ هیچ اصلاحی پیاده‌سازی یا تصویب نشده است.
- Issueهای #144 و #170 باز می‌مانند. هویت Worker پرداخت Production و مرز اعتماد Executor مشترک حل نشده‌اند.
- Routeهای Membership در Composition Root فعلی Production Mount نشده‌اند.
- این سند ارزیابی امنیتی جاری و طرح پیشنهادی است، نه ADR تصویب‌شدهٔ اصلاح. هیچ تغییر Runtime/Migration، Merge، Deployment در Production یا فعال‌سازی Scheduler را مجاز نمی‌کند.

## ۷. منابع رسمی

- PostgreSQL 18 — Row-Level Locks / SELECT FOR UPDATE: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — SELECT locking clause: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18 — Advisory Locks (alternative): https://www.postgresql.org/docs/18/functions-admin.html
- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — session_user/current_user: https://www.postgresql.org/docs/18/functions-info.html
