# معماری مرز اعتماد دیتابیس — شواهد و طرح تصمیم

**شناسه سند:** LOT-SEC-TB-001 | **نسخه:** ۰.۱.۰ | **وضعیت:** طراحی پیشنهادی؛ فاقد مجوز پیاده‌سازی
**خط مبنا:** شاخه `main` در SHA برابر `daf0e5f91fd691ef55c0c3a740a708a815c65244` | **بازبینی:** ۲۰۲۶-۱۲-۳۰
**مرتبط:** PR شماره ۲۲۵؛ Issueهای ۱۴۴، ۱۵۴، ۱۷۰، ۱۷۱، ۲۲۶؛ PR شماره ۱۷۲ (طرح تاریخی Membership)

## ۱. هدف و مرز تصمیم

این سند شواهد هویت دیتابیس، جداسازی Tenant/Product، توابع SECURITY DEFINER، اعتبارنامه مدیریت و اجرای Worker را در یک بازبینی معماری جاری تجمیع می‌کند. این سند فقط ثبت شواهد و طراحی است.

این سند هیچ تغییر Role، Migration، Runtime، چرخش Secret، دسترسی Production، Merge یا Deployment را تصویب نمی‌کند. هیچ‌یک از گزینه‌های زیر معماری مصوب نیستند. هدف فوری، انتخاب یک مدل اعتماد منسجم پیش از پیاده‌سازی اصلاحات است.

## ۲. واژگان شواهد و خط مبنا

- **واقعیت تأییدشده در Source:** مستقیماً در Migration یا Source Runtime مشخص در SHA خط مبنا قابل مشاهده است.
- **رفتار بازتولیدشده:** با تست تشخیصی PostgreSQL واقعی روی Head دقیق مشاهده شده است.
- **واقعیت استقرار اثبات‌نشده:** به شواهد دیتابیس مستقر، Secret Manager، شبکه و تنظیمات Process نیاز دارد؛ Source مخزن کافی نیست.
- **پیشنهاد طراحی:** گزینه‌ای برای بازبینی است، نه تصمیم پذیرفته‌شده.

خط مبنای مخزن، SHA دقیق Main در بالاست. PR شماره ۲۲۵ شاخه تشخیصی مبتنی بر همان خط مبناست. Head دقیق آن یعنی `7c51ea304ef3266e2f414812c03c00dc8b7e67a1` دارای اجرای موفق Documentation Governance به شماره `52768134080` و Real-PostgreSQL Security Audit به شماره `52768134202` است. سبز بودن این اجراها یعنی تست تشخیصی و کنترل مستندات موفق شده‌اند؛ تست امنیتی عمداً رفتار ناامن را بازتولید می‌کند و نتیجه اصلاح امنیتی نیست.

## ۳. موجودی Principalها و Roleها

| Principal / Role | ویژگی یا قابلیت تعریف‌شده در Source | تفسیر مرز اعتماد |
|---|---|---|
| `creds_owner` | V4 آن را با ویژگی‌های `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS` می‌سازد؛ مالک `private_creds.tenant_role_map` و توابع SECURITY DEFINER مربوط به Broker است؛ روی اشیای پلتفرم GRANT OPTION دارد | Principal با اثرگذاری بالا در مدیریت Roleها. شواهد تشخیصی PostgreSQL 16/18 نشان می‌دهد روی Roleهای ساخته‌شده ADMIN OPTION می‌گیرد و می‌تواند SET را به خود Grant کند و سپس SET ROLE انجام دهد. دسترسی Login در محیط بیرونی نامعلوم است. |
| `lottorito_app` | در خط مبنای Roleها NOLOGIN است؛ روی توابع Provisioning و صدور/لغو V25 مجوز EXECUTE دارد | Role گروهی/قابلیتی است، نه یک Principal مدیریت احراز‌شده و اثبات‌شده. عضویت و مسیر SET از یک Login واقعی نامعلوم است. |
| `ledger_owner` | مالک توابع SECURITY DEFINER دفترکل، Payout و Membership و جداول مرتبط در Migrationهای دامنه | اختیار Definer از Role عادی Tenant بیشتر است. بدنه تابع و رفتار RLS باید با همین مالک اجرایی تحلیل شود. |
| `ledger_executor` | NOLOGIN؛ دارای قابلیت‌های تابع/جدول Payout و Membership و Policyهای Executor مبتنی بر GUC | قابلیت Executor مشترک موردنظر. مسیر LOGIN/عضویت Production از Migrationها یا Composition فعلی اثبات نشده است. |
| `outbox_executor` | قابلیت Executor با NOLOGIN در خط مبنای Outbox | از وجود آن نمی‌توان LOGIN یا هویت Scheduler تولیدی را نتیجه گرفت. |
| `lot_<tenant>_<product>` | در V4 با NOLOGIN ساخته می‌شود و در V25 قابلیت LOGIN می‌گیرد؛ Binding هر Role در `private_creds.tenant_role_map` ثبت می‌شود | وقتی Session واقعاً با همان Role وارد شود، هویت دیتابیسی Tenant/Product است. نباید عضویت بین Tenantها داشته باشد. |
| Migration/bootstrap administrator | مجری Migration و DDL مربوط به Roleها | Principal عملیاتی پرقدرت؛ هویت واقعی و کنترل‌های استقرار آن خارج از شواهد مخزن بررسی‌شده است. |

### ۳.۱ تمایز حیاتی در گراف Role

پرچم‌های اولیه `SET FALSE` و `INHERIT FALSE` در عضویت Role معادل حذف ADMIN OPTION نیستند. تست تشخیصی در PostgreSQL 16.16 و 18.7 مشاهده کرد که `creds_owner` روی Roleهای ساخته‌شده ADMIN OPTION دریافت می‌کند و می‌تواند SET را به خود Grant کند و سپس آن Role را Assume کند. خالی‌کردن `createrole_self_grant` این قابلیت ADMIN OPTION را حذف نمی‌کند.

گراف کامل Roleها در محیط مستقر هنوز نامعلوم است. این گراف باید تمام LOGINها، عضویت مستقیم و انتقالی، گزینه‌های ADMIN/SET/INHERIT، ویژگی Roleها، مالکیت اشیا، Default Privilegeها و Grantهای خارج از Migration را دربرگیرد.

## ۴. نقشه قابلیت Migrationها

| خانواده Migration | قابلیت در سطح Source | پیامد امنیتی / بازبینی لازم |
|---|---|---|
| V4 | ایجاد `creds_owner`؛ Provisioning نقش به‌ازای هر (Tenant, Product)؛ نگاشت `session_user` به Tenant و Product؛ اعطای EXECUTE تابع Provisioning به `lottorito_app` | Primitive مناسب برای هویت Tenant در Policyهای Login، اما Broker مدیریتی یک Role پرقدرت LOGIN + CREATEROLE است. Provisioning پارامتر Tenant/Product می‌پذیرد و به معتبر بودن Principal مدیریت وابسته است. |
| V6–V11 | Policyهای Owner دامنه Payout و عملیات SECURITY DEFINER از GUCهای محلی تراکنش برای Tenant/Product استفاده می‌کنند؛ توابع Executor در V11 نیز Context مبتنی بر GUC دارند | فراخواننده‌ای که هم به این قابلیت‌های Definer دسترسی داشته باشد و هم GUC را انتخاب کند، ممکن است Scope دیگری را انتخاب کند. دسترسی واقعی LOGIN به Executor اثبات نشده است. |
| V17–V19 / V23–V24 | توابع چرخه Membership، پارامترهای Actor، Transitionهای State و semantics لغو | توابع DB متن Actor می‌پذیرند؛ هویت Principal دیتابیس خودبه‌خود هویت انسانی Actor را ثابت نمی‌کند. پیاده‌سازی V24 وجود دارد، اما Issue شماره ۱۷۱ هنوز شکاف Idempotency/Replay و رقابت/تست PostgreSQL واقعی را پیگیری می‌کند؛ ادعای قدیمی PR شماره ۱۷۲ مبنی بر نبود پیاده‌سازی Cancel منسوخ است. |
| V25 | توابع SECURITY DEFINER صدور/لغو، قابلیت LOGIN و Password نقش Tenant را تغییر می‌دهند؛ EXECUTE به `lottorito_app` داده شده است | در صورت تسلط بر قابلیت مدیریت، بدون محدودسازی مجوز در داخل و بیرون تابع می‌توان Credential هر Tenant/Product را صادر یا لغو کرد. |
| V30–V31 | نقش‌های Tenant مجوز EXECUTE توابع Payout و Membership می‌گیرند؛ Policyهای اولیه مبتنی بر GUC قابل‌تغییر هستند | EXECUTE مستقیم تابع یک قابلیت مهم است، حتی اگر SELECT مستقیم جدول با RLS مخفی شده باشد. |
| V32 | Policyهای Tenant در V30/V31 را با شرط‌های `resolve_tenant_id()` و `resolve_product_id()` جایگزین می‌کند | Policyهای permissive قدیمی و قابل‌اعمال Owner از V6/V17/V18 را حذف نمی‌کند. Policyهای permissive در PostgreSQL با OR ترکیب می‌شوند؛ Policy هویتی جدید، Policy قدیمی GUC را خنثی نمی‌کند. |
| V33–V36 | سطوح Commission/Hold/Rule/Payout Bridge؛ برخی Policyها از هویت Session و توابع دامنه از بررسی صریح Resolver استفاده می‌کنند | هر تابع باید جداگانه بررسی شود؛ نباید فرض کرد همه توابع بعدی Root اعتماد یکسانی دارند. |
| V40 | Provisioning نقش Tenant را با Grantهای گسترده Commission، Payout Rail و Outbox توسعه می‌دهد؛ توابع Outbox ابتدا هویت Session را ترجیح می‌دهند، اما برای Session مدیریتی بدون Mapping مسیر جایگزین GUC حفظ شده است | Grantهای Tenant Role و Fallback مدیریتی دو حالت اجرای جدا هستند. ACL مؤثر و شاخه هویت برای هر فراخواننده باید اعتبارسنجی شود. |
| V42 | منطق Transition مقصد را با تابع SECURITY DEFINER جایگزین می‌کند که `app.tenant_id` و `app.product_id` را می‌خواند؛ جداسازی Actor در Maker-Checker را اضافه می‌کند | صحت Maker-Checker هویت Tenant را اثبات نمی‌کند. بدنه تابع V42 همچنان GUC-scoped است؛ فراخوانندگان قابل‌دسترسی و Grantهای مؤثر آن به تست منفی اختصاصی نیاز دارند. |

این جدول نقشه قابلیت‌هاست، نه ادعای بهره‌برداری قطعی Production از همه موارد. قوی‌ترین شواهد مستقیم همچنان بازتولید PostgreSQL واقعی در PR شماره ۲۲۵ برای Membership بین Tenantها، Transitionهای Payout بین Tenantها، Membership بین Productها و Self-assumption در `creds_owner` است.

## ۵. اتصال Runtime و Worker

### ۵.۱ اتصال مدیریت

فایل `platform/src/production.ts`، Clientهای مدیریت را مستقیماً از `databaseUrl` می‌سازد. در Source بررسی‌شده، هنگام ایجاد اتصال، `session_user` و `current_user` Assert نمی‌شوند و Transition صریح و تأییدشده `SET ROLE lottorito_app` وجود ندارد. Commentها از اتصال مدیریتی با Scope نقش `lottorito_app` صحبت می‌کنند، اما Comment مدرک LOGIN واقعی دیتابیس، عضویت Role، روش احراز هویت، مسیر شبکه یا مالکیت Secret نیست.

شواهد لازم از محیط استقرار: هویت Role به‌صورت پاک‌سازی‌شده و بدون Credential، مقادیر `session_user` و `current_user`، گراف Role، تنظیمات TLS/Auth، pg_hba/دسترسی شبکه، مالک Secret Manager و کنترل چرخش/لغو.

### ۵.۲ Pool و Binding محصول

`TenantPoolRegistry` Poolها را با کلید `(tenantId, productScope)` نگه می‌دارد، Role متناظر را Resolve و Issue می‌کند و Pool را با همان جفت Tenant/Product می‌سازد. متد `TenantCredentialPool.withTenantTransaction`، Tenant موجود در Context را با Tenant Pool مقایسه می‌کند و Role اتصال و `resolve_tenant_id()` را اعتبارسنجی می‌کند؛ اما `ctx.productScope` را صریحاً با `productId` تغییرناپذیر Pool مقایسه نمی‌کند و در همان مرز `resolve_product_id()` را هم بررسی نمی‌کند. کلیدگذاری Registry از مسیر عادی تا حدی ریسک را کاهش می‌دهد، ولی invariant در سطح خود Pool کامل نیست و به تست منفی مستقیم و کنترل fail-closed صریح نیاز دارد.

این یک شکاف دفاع در عمق و صحت است؛ به‌تنهایی اثبات بهره‌برداری بین Product از مسیر عمومی Registry نیست.

### ۵.۳ Schedulerهای Production

در `buildProductionServer` بررسی‌شده، Rail Relay و Outbox Relay از طریق Factoryهای متصل به Tenant Pool سیم‌کشی شده‌اند. Scheduler/Service مربوط به Payout Batch نسخه V11 در این Composition Root سیم‌کشی نشده است. ممکن است Process بیرونی در Deployment وجود داشته باشد، اما هویت Worker، LOGIN، Secret یا مسیر Assume کردن Role آن در شواهد فعلی وجود ندارد. تا وقتی تمام مسیرهای معتبر Worker شناسایی و تست نشده‌اند، Policyها یا Grantهای Executor را حذف نکنید.

## ۶. منشأ هویت Actor انسانی

`session_user`، Role ورود به دیتابیس را اثبات می‌کند، نه انسان آغازکننده درخواست را. Role دیتابیس Tenant یک Principal سرویس/Tenant است، نه هویت جداگانه هر کاربر. ارسال `p_actor` به تابع SECURITY DEFINER، به‌خودی‌خود مدرک رمزنگاری‌شده یا دیتابیسی آن Actor نیست.

طراحی باید سه هویت مجزا را حفظ کند:
۱. **Principal دیتابیس:** LOGIN احراز‌شده PostgreSQL و `session_user`.
۲. **Scope Tenant/Product:** نگاشت تغییرناپذیر آن Principal یا Capability امضاشده‌ای که جداگانه بازبینی شده باشد.
۳. **Actor انسانی/سرویسی:** Subject احراز‌شده برنامه با مجوز مختص همان عملیات و منشأ قابل‌اعتماد و مقاوم در برابر دستکاری.

پل اعتماد میان (۱) و (۳) باید صریح، محدود، قابل‌ممیزی و غیرقابل جعل توسط Tenant غیرقابل‌اعتماد باشد. هویت انسانی را از GUC تحت کنترل فراخواننده یا آرگومان متنی آزاد استنتاج نکنید.

## ۷. گزینه‌های معماری برای بازبینی مالک/امنیت

### گزینه A — Session دیتابیس احراز‌شده به‌ازای Tenant برای Data Plane

- Roleهای LOGIN مستقل برای هر (Tenant, Product) به‌عنوان هویت دیتابیس Data Plane حفظ شوند.
- تمام Policyهای Tenant-facing و قابلیت‌های SECURITY DEFINER به نگاشت Tenant/Product مشتق از دیتابیس متصل شوند، نه GUC قابل‌تغییر.
- مسیر Executor مشترک از دسترسی Tenant-facing خارج شود؛ هویت Worker جداگانه فقط در صورت نیاز حفظ و ایزوله‌بودن آن اثبات شود.
- منشأ Actor انسانی از طریق Capability برنامه‌ای احراز‌شده و جداگانه به مرز DB یا سرویس مورداعتماد محدود متصل شود.

**مزایا:** هویت Tenant/Product قابل‌اثبات در دیتابیس؛ شعاع اثر کوچک‌تر برای Credential یک Tenant؛ سازگار با جهت فعلی TenantPoolRegistry.

**هزینه/ریسک:** تعداد Role و Pool، چرخه عمر و چرخش Credential، محدودیت Connection، پیچیدگی عملیاتی و نیاز به بازطراحی Workerهای مشترک بدون تضعیف جداسازی.

### گزینه B — Executorهای اختصاصی و مورداعتماد برای Workload

- برای هر نوع Workload (Management، Payout Worker، Outbox Worker) LOGIN جدا تعریف شود؛ Credentialهای Executor هرگز در مسیر درخواست Tenant قرار نگیرند.
- Roleهای Executor از نوع NOLOGIN بمانند و عضویت SET فقط به LOGIN دقیق Workload موردنیاز داده شود.
- اعتماد خام به GUC با Capability غیرقابل‌جعل Tenant/Product جایگزین شود که به Session احراز‌شده Workload متصل باشد؛ هر تابع پرقدرت، Tenant/Product و منشأ Job را اعتبارسنجی کند.
- مجوزهای عملیات انسانی/Operator از مجوز تحویل ماشینی جدا شوند.

**مزایا:** Poolهای دیتابیس Tenant کمتر و احتمالاً مقیاس‌پذیری ساده‌تر Worker.

**هزینه/ریسک:** Executor مشترک به مرز Confused Deputy با ارزش بالا تبدیل می‌شود؛ صدور، انقضا، Replay، لغو و منشأ Actor در Capability حیاتی خواهند بود. GUC به‌تنهایی Capability قابل‌قبول نیست.

### گزینه C — معماری ترکیبی

معماری ترکیبی فقط زمانی قابل‌قبول است که هر Workload، Principal و سازوکار اعتماد مستند داشته باشد. CRUD سمت Tenant می‌تواند از Roleهای LOGIN مستقل استفاده کند؛ Batch Worker می‌تواند Credential اختصاصی Workload به‌همراه Capability امضاشده، کوتاه‌عمر و مقید به Tenant/Product داشته باشد. صدور Credential مدیریت از هر دو مسیر جدا می‌ماند. برای توابع Tenant-facing، Fallback ضمنی از نبود Session Mapping به GUC دلخواه مجاز نیست.

**هیچ گزینه‌ای با این سند انتخاب نمی‌شود.** گزینه C فقط نامزد ارزیابی تفصیلی است، نه Target مصوب.

## ۸. الگوی هدف Credential Broker (صرفاً پیشنهاد)

الگوی پیشنهادی برای ارزیابی:
- `creds_owner`: نقش مالک NOLOGIN با اختیار مدیریت Role فقط به‌اندازه نیاز توابع SECURITY DEFINER مربوط به Broker.
- `lottorito_app`: نقش قابلیت/گروه NOLOGIN با Grantهای EXECUTE محدود؛ نه Role یک Tenant و نه Super-capability عمومی برنامه.
- LOGIN مدیریت اختصاصی: فقط توسط Backend مورداعتماد احراز هویت شود؛ CREATEROLE و عضویت مستقیم در Roleهای Tenant نداشته باشد؛ در صورت نیاز، عضویت SET صریح و تست‌شده در Role قابلیت محدود داشته باشد.
- توابع Provision/Issue/Revoke: مجوز صریح فراخواننده، ورودی محدود Tenant/Product، ثبت Audit فراخوانی، مدیریت امن Password و عدم اتکا به Actor ادعایی فراخواننده.
- Assert در Startup: `session_user`، `current_user`، دیتابیس، وضعیت TLS و Capability مؤثر؛ در صورت عدم تطابق fail-closed.

این الگو صرفاً با NOLOGIN کردن `creds_owner` خودکار امن نمی‌شود. مالکیت توابع، search_path در SECURITY DEFINER، EXECUTE پیش‌فرض، عضویت Role و Capability دقیق مدیریت همچنان باید اثبات شوند.

## ۹. قواعد طراحی RLS و SECURITY DEFINER

۱. تمام Policyهای هر جدول، از جمله Policyهای Owner و تاریخی، فهرست شوند. Command، Role، حالت permissive/restrictive، USING و WITH CHECK ثبت شود.
۲. عبارت مؤثر Policy مدل شود. چند Policy permissive با OR ترکیب می‌شوند؛ Policyهای restrictive با نتیجه permissive به‌صورت AND ترکیب می‌شوند. تا پیش از مدل‌کردن مسیرهای معتبر Executor/Owner، Restrictive Gate اضافه نشود.
۳. برای هر تابع SECURITY DEFINER، مالک، Granteeهای EXECUTE، USAGE روی Schema، search_path، جداول مرجع، دورزدن/رفتار RLS، منبع Tenant/Product، منبع Actor و خروجی Audit ثبت شود.
۴. GUC هرگز هویت احراز‌شده تلقی نشود. GUC فقط پس از Binding مستقل و معتبر می‌تواند Hint انتقالی باشد.
۵. بررسی Tenant و Product از هم جدا نشوند. حالت Cross-Product در یک Tenant و Cross-Tenant با Product یکسان تست شود.
۶. EXECUTE عمومی/پیش‌فرض تابع صریح و قابل‌ممیزی باشد؛ search_path حداقلی و قابل‌اعتماد و ارجاع به اشیا Schema-qualified باشد.
۷. Audit تغییرناپذیر و اتمیک‌بودن تراکنش حفظ شود. شکست مجوزدهی نباید State جزئی یا Audit گمراه‌کننده باقی بگذارد.

## ۱۰. ماتریس شواهد و پذیرش لازم

| Gate | شاهد لازم | تست منفی | حفظ مسیر مثبت |
|---|---|---|---|
| گراف Role | خروجی Catalog در PG16/18 برای همه Roleها، ویژگی‌ها، عضویت‌ها و ACLها | Self-grant/SET ROLE در creds_owner؛ عضویت انتقالی؛ Assume کردن Executor توسط Tenant | Provision/ Revoke فقط از Capability موردنظر ممکن باشد |
| هویت مدیریت | هویت دقیق Process تا DB و کنترل Secret/شبکه | LOGIN/current_user غلط، Role گمشده، Secret لغوشده | Startup و Health Check در عدم تطابق fail-closed؛ Broker مجاز موفق |
| جداسازی Tenant | تمام Policyهای جدول و نقشه توابع Definer | جعل GUC Tenant؛ Read/Write/Transition بین Tenantها | CRUD معتبر Tenant و Transitionهای مجاز |
| جداسازی Product | Mapping دیتابیس و Binding Pool | Tenant یکسان/Product متفاوت؛ Tenant متفاوت/Product یکسان | دسترسی مستقل و معتبر Product |
| منشأ Actor | پل Actor احراز‌شده/امضاشده و قرارداد Audit | جعل Actor، Replay، Subject منقضی/لغوشده | Proposer/Approver/Rejector و Actor سرویسی مجاز |
| هویت Worker | فهرست Process/Scheduler، LOGIN و گراف Role | Assume کردن Worker Role توسط Tenant LOGIN؛ جعل Scope در Job | مسیر Rail/Outbox و هر مسیر Payout Batch/Reconciliation مصوب |
| صحت مالی | تست ناورداهای Journal/Outbox/Payout | Duplicate، Replay، Rollback، Transition هم‌زمان | ثبت متوازن، اثر اقتصادی یکتا و تحویل قابل‌بازیابی |
| ترکیب Policyهای RLS | ارزیابی کامل Policy مؤثر | دورزدن OR در permissive و مسیرهای Owner/Definer | عملکرد معتبر توابع Owner/Worker حفظ شود |

این ماتریس باید روی PostgreSQL 16 و 18 با LOGINهای واقعی و غیر-Superuser اجرا شود. تست PGlite فقط مکمل است. هر نتیجه باید مجموعه Migration دقیق، SHA، Role Catalog، فرمان‌ها، گزارش تست و Digest Artifact را ثبت کند.

## ۱۱. شرایط توقف و واقعیت‌های نامعلوم محیط استقرار

موارد زیر نامعلوم‌اند و نباید حدس زده شوند:
- آیا `creds_owner` از راه دور قابل‌دسترسی است یا Password معتبر Production دارد؛
- در هر Process مستقر، چه LOGINای پشت `databaseUrl` قرار دارد؛
- تنظیمات واقعی pg_hba، TLS، Firewall، Secret Manager و چرخش/لغو؛
- هر GRANT یا عضویت Role خارج از Migration؛
- آیا Worker جداگانه V11 در محیط واقعی وجود دارد؛
- آیا دیتابیس Production دقیقاً مجموعه Migrationهای Main را دارد؛
- آیا اکنون Credential مربوط به Tenant/Product در محیط زنده صادر شده است.

تا زمان بررسی این واقعیت‌ها و تصمیم معماری، صدور Credential Tenant، قابلیت‌های Payout/Membership بین Tenantها و فعال‌سازی Worker تولیدی دروازه انتشار باقی می‌مانند. در این تمرین طراحی، هیچ تغییر Role یا چرخش Secret در Production انجام نشود.

## ۱۲. توالی تصمیم بعدی

۱. بسته Query فقط‌خواندنی برای Inventory نقش‌ها/ACL/Policy در PostgreSQL 16/18 تهیه و روی مجموعه کامل Migrationها اعتبارسنجی شود.
۲. شواهد پاک‌سازی‌شده هویت استقرار برای Management، Tenant Poolها، Rail Relay، Outbox Relay و هر Payout Worker دریافت شود.
۳. گزینه‌های A/B/C با توجه به شواهد و محدودیت Workload ارزیابی و یک مدل اعتماد صریح انتخاب شود.
۴. توالی Migration/Runtime همراه با Rollback و تحلیل سازگاری استخراج شود.
۵. پیش از اصلاح، تست‌های خصمانه و رگرسیون مسیرهای مثبت اضافه شوند.
۶. پس از تصمیم صریح مالک/امنیت، Threat Model، Runbook نقش‌ها و Decision Register دوزبانه به‌روزرسانی شوند.

## ۱۳. مراجع

- PR شماره ۲۲۵ — تست تشخیصی PostgreSQL واقعی: https://github.com/tecpey/lottorito-platform/pull/225
- Issue شماره ۱۴۴ — مرز اعتماد Tenant/Executor در Payout: https://github.com/tecpey/lottorito-platform/issues/144
- Issue شماره ۱۵۴ — هویت Operator در Outbox/Requeue: https://github.com/tecpey/lottorito-platform/issues/154
- Issue شماره ۱۷۰ — سخت‌سازی Actor و چرخه Membership: https://github.com/tecpey/lottorito-platform/issues/170
- Issue شماره ۱۷۱ — شکاف‌های پیاده‌سازی Cancel در Membership: https://github.com/tecpey/lottorito-platform/issues/171
- Issue شماره ۲۲۶ — Principal ریشه Credential Broker: https://github.com/tecpey/lottorito-platform/issues/226
- مستند PostgreSQL درباره ویژگی Roleها: https://www.postgresql.org/docs/16/role-attributes.html
- مستند PostgreSQL درباره گزینه‌های عضویت Role: https://www.postgresql.org/docs/18/sql-createrole.html
