# طرح سخت‌سازی چرخهٔ Membership در V18

**شناسه سند:** LOT-SEC-V18-HARDENING-001 | **نسخه:** ۰.۱.۶ | **وضعیت:** طرح پیشنهادی؛ قابلیت عبور بین Tenantها در Main فعلی بازتولید شده؛ اصلاح تصویب نشده است  
**Baseline:** `main` در SHA `daf0e5f91fd691ef55c0c3a740a708a815c65244`  
**مرتبط:** PR #225، PR #169، Issue #170، Issue #171، Issue #144، Issue #226، Issue #154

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

تست زنجیرهٔ کامل Migration در PR #225 این مسیرها را روی PostgreSQL 16.16 و 18.7 بازتولید کرد:
- خواندن مستقیم مقصد پرداخت Tenant B از Tenant A همچنان پنهان ماند.
- همان Login متعلق به Tenant A با GUC جعلی Tenant B، تابع SECURITY DEFINER را فراخواند و مقصد Tenant B را Verify، Approve و Revoke کرد؛ سه رشتهٔ Actor متفاوت از همان Session دیتابیس ارائه شد.
- مسیر Propose/Approve/Apply مربوط به Membership یک Admin فعال در Tenant B ساخت، درحالی‌که Audit، session_user متعلق به Tenant A را نشان می‌داد.
- Login مربوط به محصول affiliate_agent در Tenant A، هویت Product حل‌شده در دیتابیس را affiliate_agent نگه داشت، اما app.product_id را به lottery جعل کرد و یک Admin فعال در محصول Lottery همان Tenant ساخت. بنابراین علاوه بر عبور بین Tenantها، عبور بین Productها نیز تأیید شد.
- بررسی Catalog PostgreSQL نشان داد creds_owner به‌صورت خودکار در هر Role ساخته‌شده توسط خودش عضویت ADMIN-only دارد: admin_option=true، set_option=false و inherit_option=false؛ درحالی‌که createrole_self_grant خالی است. Login واقعی و غیر Superuser مربوط به creds_owner توانست برای خودش SET TRUE اعطا کند و سپس SET ROLE به Role یک Tenant انجام دهد. بنابراین توضیح V4 مبنی بر عدم عضویت creds_owner در Roleهای Tenant دقیق نیست. NOINHERIT مانع Inheritance خودکار می‌شود، اما ADMIN OPTION امکان اعطای SET به خود را فراهم می‌کند.

این موارد شکست تأییدشدهٔ مرز اعتماد Tenant/Product دیتابیس و یک Capability پرقدرت و تأییدشده برای Principal مدیریتی هستند. سوءاستفاده از Loginهای Tenant مستلزم Compromise/در اختیار داشتن Credential Tenant یا اجرای SQL دلخواه از طریق آن Connection است؛ مسیر creds_owner مستلزم Compromise شدن Credential مدیریتی است. این‌ها Gateهای امنیتی انتشارند. PR #225 در وضعیت Draft است و فقط تست تشخیصی، CI wiring و مستندات دوزبانه دارد؛ هیچ اصلاح Runtime یا Migration در آن پیاده‌سازی نشده است.

### ۲.۵ Composition Production، هویت Management و مرز Worker

Composition Root فعلی Production:
- TenantPoolRegistry را می‌سازد؛
- Routeهای Payout را روی Connectionهای اختصاصی Tenant Mount می‌کند؛
- Scheduler مربوط به Rail Relay و Outbox Relay را از طریق همان Registry اتصال Tenant راه‌اندازی می‌کند؛
- Routeهای Membership را Mount نمی‌کند و MembershipAdminService را نیز نمی‌سازد.

هماهنگ‌کنندهٔ روزانهٔ Batch در V11 مؤلفه‌ای جداگانه است. خود PayoutBatchV11Service صریحاً می‌گوید که در این Slice به Scheduler یا Routeهای Server متصل نشده است. توابع SECURITY DEFINER مربوط به Batch نسخه V11 به ledger_executor اعطا شده‌اند؛ درحالی‌که ledger_executor در V2 از نوع NOLOGIN است. Production Root فعلی این V11 batch service را سیم‌کشی نمی‌کند و مسیر واقعی LOGIN/Assume کردن Role برای Worker هنوز اثبات نشده است. Rail/Outbox Relay متصل‌شده را با Worker روزانهٔ Batch نسخه V11 یکی نگیرید.

هویت اتصال Management نیز حل‌نشده است:
- V1/V2 نقش lottorito_app را NOLOGIN تعریف می‌کنند؛ V2 نقش ledger_executor را NOLOGIN تعریف می‌کند؛ V3 نقش outbox_executor را NOLOGIN تعریف می‌کند.
- V4 نقش creds_owner را با LOGIN، NOINHERIT و CREATEROLE می‌سازد. این نقش مالک Map/Functionهای Credential است و برای Provision کردن Roleهای Tenant، Privilegeهای دارای GRANT OPTION دارد.
- Catalog در PostgreSQL 16.16 و 18.7 نشان داد CREATEROLE به‌صورت خودکار عضویت ADMIN-only از creds_owner در هر Role ساخته‌شده ایجاد می‌کند: ADMIN OPTION فعال، SET غیرفعال و INHERIT غیرفعال؛ حتی زمانی که createrole_self_grant خالی است. Login واقعی creds_owner می‌تواند از ADMIN OPTION برای اعطای SET TRUE به خودش و سپس SET ROLE به Role یک Tenant استفاده کند. بنابراین Comment نسخه V4 که می‌گوید creds_owner عضو Roleهای Tenant نمی‌شود دقیق نیست. تا زمان NOLOGIN کردن این Principal و اصلاح طراحی Provisioning، آن را Credential ریشهٔ پلتفرم تلقی کنید.
- Roleهای Tenant ابتدا با NOLOGIN ساخته می‌شوند و فقط از طریق صدور Credential در V25 به LOGIN تبدیل می‌شوند.
- در بررسی تمام ۳۷ Migration فعلی، هیچ GRANT صریح عضویت Role پیدا نشد که به یک LOGIN واقعی اجازهٔ Assume کردن lottorito_app یا ledger_executor را بدهد.
- production.ts یک Client مدیریتی را مستقیماً از databaseUrl می‌سازد و session_user/current_user را کنترل نمی‌کند و SET ROLE نیز انجام نمی‌دهد. Commentها اتصال Management با Scope مربوط به lottorito_app را انتظار دارند، اما این Role در Migrationها NOLOGIN است. مشخص نیست Login خارجی با عضویت Role مناسب Provision شده یا creds_owner استفاده می‌شود.

این موضوع اثبات نبودن Grant اختصاصی در Deployment خارجی نیست؛ یک شکاف شواهدی مهم در مخزن است. پیش از انتشار باید LOGIN مدیریتی دقیق، مسیر Membership/SET، مالک Secret، Effective Privileges و چرخهٔ Rotation/Revocation مستند شوند. برای کار عادی درخواست‌ها، بدون تصمیم صریح از Superuser یا creds_owner پرقدرت استفاده نشود.

Pool اختصاصی Tenant یک Gate هویت قوی دارد: session_user/current_user و resolve_tenant_id را کنترل می‌کند. بااین‌حال Gate تراکنش، تطبیق context.productScope و resolve_product_id با productId پیکربندی‌شدهٔ Pool را نیز بررسی نمی‌کند. Registry بر اساس Tenant/Product کلید می‌سازد، اما کنترل دفاع در عمق خود Pool باید هر دو بُعد را پوشش دهد و acquire() نیز با همین قرارداد بازبینی شود.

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

Main فعلی در V23 برای مسیرهای Mutation مربوط به Membership از Transaction-level Advisory Lock با کلید Tenant/Product استفاده می‌کند. این مکانیزم، خط مبنای پیاده‌سازی فعلی است؛ نه اثبات ایمنی تمام Interleavingها. تست رقابت P23 از Promise.all و بدون Barrier قطعی دو Session استفاده می‌کند؛ بنابراین اثبات هم‌زمانی همچنان باز است.

مکانیزم فعلی تا زمانی بدون تغییر بماند که تست قطعی روی PostgreSQL 16 و 18 ثابت کند:
- تمام مسیرهای Mutation دقیقاً همان Lock Namespaced مربوط به Tenant/Product را می‌گیرند؛
- Lock پیش از قفل Change Row و پیش از بررسی Invariantها گرفته می‌شود؛
- عملیات هم‌Scope سریال می‌شوند و پس از انتظار، State جدید را دوباره می‌خوانند؛
- Scopeهای مستقل یکدیگر را مسدود نمی‌کنند؛
- Rollback قفل را آزاد می‌کند و هیچ State یا Audit ناقصی باقی نمی‌گذارد.

Guard Row پایدار یک گزینهٔ جایگزین طراحی است؛ نه پیاده‌سازی فعلی و نه گزینهٔ تصویب‌شده. این گزینه ممکن است Collision کلید Hash را حذف کند، اما State پایدار و قواعد چرخهٔ عمر/حذف اضافه می‌کند. مقایسه با Advisory Lock فقط از طریق ADR بازبینی‌شده و تست دو Session واقعی انجام شود. صرفاً برای سبز کردن تست Race، Guard Row اضافه نکنید و راهبرد قفل را تغییر ندهید.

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

۶. تمام LOGINها، NOLOGINها، عضویت مستقیم/انتقالی Roleها، ADMIN OPTION، SET Optionها، ACL توابع، مجوز Schema و مسیر صدور/ابطال Credential از Catalog واقعی PostgreSQL استخراج و با گراف Roleهای تعریف‌شده در Migrationها مقایسه شوند.

۷. هویت واقعی اتصال Management در Production، session_user/current_user، Roleهای قابل Assume و Effective Grantهای حداقلی اثبات شوند. Role گروهی NOLOGIN بدون مسیر صریح و مورداعتماد LOGIN/SET، هویت اتصال قابل‌استفاده نیست.

۸. TenantCredentialPool هم اختلاف Tenant و هم اختلاف Product را رد کند؛ با Tenant درست/Product اشتباه و Tenant اشتباه/Product درست، هم در فراخوانی مستقیم Pool و هم Registry تست شود.

۹. Proposer نتواند درخواست خودش را Reject کند؛ Admin فعال دیگری بتواند با Reason اجباری Reject کند.

۱۰. رقابت هم‌زمان برای لغو آخرین Admin و Interleavingهای Grant/Revoke با Barrier قطعی و دو Connection مستقل اجرا شوند؛ State نهایی حداقل یک Admin فعال داشته باشد.

۱۱. Cancel فقط برای Proposer اصلی و فقط در Proposed مجاز باشد؛ تمام Actorها، Stateها و Scopeهای دیگر fail-closed شوند.

۱۲. Replay با همان Idempotency Identity پاسخ پایدار برگرداند و State/Audit جدید نسازد؛ همان کلید با محتوای متفاوت باید Conflict ایجاد کند.

۱۳. Race میان Cancel/Approve/Apply با Barrier قطعی اجرا شود؛ دقیقاً یک Transition نهایی معتبر برنده شود و Audit سازگار بماند.

۱۴. Scopeهای متفاوت Tenant/Product بی‌دلیل یکدیگر را مسدود نکنند.

۱۵. تست Composition Root ثابت کند زنجیرهٔ واقعی HTTP Route، نشست تأییدشده، Login مدیریتی، TenantPoolRegistry، Runner، DB Login اختصاصی Tenant، Role Membership و Function ACL چگونه به هم متصل‌اند.

۱۶. تست Worker/Scheduler پرداخت، هویت Tenant را در تمام مسیرهای Claim، Heartbeat، Takeover، Finish، Retry و Reconciliation اثبات کند؛ Worker روزانهٔ Batch در V11 باید جداگانه سیم‌کشی شود یا صریحاً غیرفعال اعلام شود.

۱۷. Wrong Tenant/Product، Wrong Role، Approval منقضی، Replay، Rollback، شکست جزئی و تلاش ارتقای Privilege fail-closed شوند.

۱۸. تست Upgrade از Schemaهای قبلی پشتیبانی‌شده، ابطال Privilege، سازگاری و Rollback را بدون تضعیف مرز امنیتی اثبات کند.

## ۵. ترتیب Migration و وابستگی‌ها

- خط مبنای Main فعلی برابر daf0e5f91fd691ef55c0c3a740a708a815c65244 است و Migrationهای V20/V21، V30 تا V32 و V39 تا V42 را در خود دارد. یادداشت قبلی دربارهٔ باز بودن شماره‌گذاری V20/V21 تاریخی است و دیگر معتبر نیست.
- تمام تاریخچهٔ Migrationها حفظ شود؛ Migration اعمال‌شده برای پنهان‌کردن یا اصلاح نقص امنیتی بازنویسی نشود.
- برای اصلاح GUC/SECURITY DEFINER هنوز شماره Migration تعیین نمی‌شود. ابتدا تمام Migrationهای موجود، رفتار Migration Runner، Roleهای دیتابیس، مالکان توابع، ACLها و تمام Call Siteهای فعال در Branch هدف فهرست شوند.
- Migration اصلاحی باید هم ترکیب Policyهای permissive و هم اتصال Tenant/Actor در سطح تابع را حل کند. لغو Grantهای V30/V31، جایگزینی Policyهای Owner یا افزودن Policyهای restrictive باید در برابر تمام LOGINهای واقعی و مسیرهای Worker زمان‌بندی‌شده توجیه شود.
- تغییرات افزایشی و forward-only با تحلیل صریح Rollback/Recovery، سازگاری Poolها و Workerهای موجود و تست Upgrade از Schemaهای قبلی پشتیبانی‌شده اضافه شوند.
- هیچ Migration یا Runtime پیش از تصویب طراحی و اجازهٔ صریح اعمال نشود.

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
