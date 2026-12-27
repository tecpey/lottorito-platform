# ماتریس هویت دیتابیس و قابلیت‌های Runtime

**شناسه سند:** LOT-SEC-RUNTIME-DB-MATRIX-001  
**نسخه:** ۰.۲.۶  
**وضعیت:** پیش‌نویس بازبینی معماری — دورزدن Outbox توسط Backend مشترک بازتولید شده؛ هیچ تصمیم معماری تصویب نشده است  
**تاریخ:** ۲۰۲۶-۱۲-۲۴  
**مبنای بررسی:** security/pg18-v2-v4-tenant-ledger-proof در Commit برابر با 95a532ef45bb22aa80c7e20dac1a9b8d81fff3a2  
**اسناد مرتبط:** LOT-SEC-RUNTIME-DB-001؛ LOT-OPS-006؛ LDR-101

## ۱. هدف و مرز تصمیم

این سند یافته‌های ممیزی ایستای Runtime را به یک مدل صریح قابلیت‌ها و گزینه‌های معماری قابل‌آزمون تبدیل می‌کند. این سند تحلیل است، نه ADR و نه مجوز پیاده‌سازی، Merge، Migration یا Deploy.

مسئله فقط انتخاب میان یک LOGIN مشترک یا یک LOGIN برای هر Tenant نیست. طراحی باید پنج مفهوم را از هم جدا کند:

۱. **هویت احرازشده:** مقدار session_user در PostgreSQL که از احراز هویت دیتابیس به دست می‌آید.  
۲. **Role مؤثر در اجرا:** مقدار current_user که با SET ROLE یا SECURITY DEFINER می‌تواند تغییر کند.  
۳. **مجموعه قابلیت‌ها:** مجوزهای Table، Schema، Sequence و Function که Role مؤثر در اختیار دارد.  
۴. **Context مربوط به Tenant/Product:** زمینهٔ تراکنشی که برنامه و RLS از آن استفاده می‌کنند.  
۵. **مدرک Authorization:** نگاشت یا کنترل مورد اعتمادی که مشخص می‌کند Session دیتابیس مجاز به دسترسی به کدام Tenant/Product است.

ادغام این ابعاد در یک Role یا یک GUC، ریسک اصلی معماری است.

## ۲. مبنای منبع تأییدشده

فایل‌های زیر در Commit مبنا دریافت و بررسی شدند. SHA هر Blob برای بازتولید مستقل بررسی ثبت شده است.

| منبع | واقعیت تأییدشده | SHA فایل |
|---|---|---|
| platform/src/tenants/pool.ts | یک connectionString؛ آغاز تراکنش؛ تنظیم فقط app.tenant_id؛ بدون انتخاب Role یا GUC محصول | b5c28cc0d843f0c819cebe7701b1421adca6fbeb |
| platform/src/tenants/credential-broker.ts | Helperهای Provision/Resolve نقش؛ بدون دریافت Secret یا اتصال به Pool در این ماژول | 1805c38076eeb53daea266a4b2d503007f5798da |
| platform/src/tenants/context.ts | هویت Tenant از Session تأییدشده می‌آید؛ productScope یکی از affiliate_agent، lottery یا lottorito است | cc0f55eb6fd10d28ff49c8d18bc2314d6d8cfb18 |
| platform/src/server.ts | Factory با نام buildServer؛ probePool اختیاری؛ بدون Listener یا Composition Root؛ در نبود probePool مسیر readyz مقدار ready برمی‌گرداند | 262a5ff5f30406d787afd773dd6b8859dbbddc5a |
| platform/src/payout/service.ts | استفاده از PayoutTxRunner تزریق‌شده؛ اجرای SELECT مستقیم روی ledger_accounts؛ تنظیم GUC محصول در خود Service | fbbfac299cefce3f67d431fb3db50bfc34b20ea9 |
| platform/src/outbox/relay.ts | Callbackهای connect/release تزریق‌شده؛ فراخوانی claim/ack/nack بدون BEGIN، تنظیم Context با SET LOCAL یا Wrapper تراکنش در همین Class | e7be898ef90b1465d186cabd9002e0a938fbc8b0 |
| platform/db/migrations/V1__tenant_rls_baseline.sql | نقش lottorito_app دارای NOLOGIN، NOINHERIT، NOSUPERUSER و NOBYPASSRLS است | c55feb378973f04dcccb5af01887e560202c1102 |
| platform/db/migrations/V2__ledger_baseline.sql | مالک post_journal نقش ledger_executor است؛ مجوز EXECUTE به app داده شده؛ SELECT روی ledger_accounts به ledger_executor داده شده، نه lottorito_app | a842f3d9b91aff3c0207d94cf0852a9ce6eec6d3 |
| platform/db/migrations/V3__outbox_delivery_baseline.sql | توابع Outbox از نوع SECURITY DEFINER و متعلق به outbox_executor هستند؛ EXECUTE به lottorito_app و outbox_executor داده شده؛ RLS وضعیت تحویل بر GUC متکی است | 8757270846526c46ecfc16bfd1fddd3159cff92b |
| platform/db/migrations/V4__tenant_credential_broker.sql | creds_owner با LOGIN و CREATEROLE ساخته می‌شود؛ نقش Tenant با NOLOGIN ساخته می‌شود؛ توابع Broker برای lottorito_app قابل اجرا هستند | b32b138687ff904cd547f09576c6d855a87cdc22 |
| platform/db/migrations/V19__ledger_tenant_identity_ceiling.sql | سقف هویتی Restrictive روی شش Relation مربوط به Ledger اعمال می‌شود؛ مسیر مورد اعتماد با عضویت session_user در lottorito_app انتخاب می‌شود | d85c2e93c7c157ec01f93a3f0832dd5b4978055d |
| platform/test/pg18-v2-v4.security.test.mjs | تست LOGIN واقعی از طریق TCP؛ Harness نقش Tenant را از NOLOGIN به LOGIN تغییر می‌دهد؛ تست Backend مورد اعتماد هر دو GUC مربوط به Tenant و Product را صریحاً تنظیم می‌کند | 12849973261b714cb7d228b8ca7a4dccc2e86c69 |

## ۳. یافته‌های مهم

### F-01 — نشانگر هویت مورد اعتماد با قابلیت‌های برنامه ادغام شده است

در V19 هر session_user که عضو lottorito_app باشد، Session دارای Context مورد اعتماد مبتنی بر GUC تلقی می‌شود. اما lottorito_app فقط یک نشانگر نیست: از طریق V2، V3 و V4 مجوز EXECUTE برای post_journal، توابع Outbox و توابع Provision/Binding مربوط به Credential Broker را دریافت کرده است.

پیامدها:
- عضویت LOGIN مربوط به API در lottorito_app، در صورت فعال بودن Inherit، یک بستهٔ گسترده از قابلیت‌ها را نیز به آن می‌دهد.
- عضویت Worker مربوط به Outbox در همان Role ممکن است قابلیت Posting و Broker را نیز در اختیارش بگذارد.
- بررسی MEMBER در V19 صرفاً طبقه‌بندی هویت است؛ اثبات نمی‌کند فراخواننده قابلیت اختصاصی همان سرویس را دارد.
- Backend مشترک مورد اعتماد می‌تواند مقادیر GUC مربوط به Tenant/Product را انتخاب کند. این مدل در صورت تنظیم صحیح Context توسط برنامه، در برابر فراموش‌شدن Predicateها دفاع ایجاد می‌کند؛ اما در برابر SQL مخرب یا Compromise شدن همان LOGIN مشترک، مرز Tenant را در خود دیتابیس حفظ نمی‌کند.

**اصلاح معماری لازم:** نشانگر صفر-مجوز برای Context مورد اعتماد باید از Roleهای Capability جدا شود. نشانگر نباید هیچ مجوز Object یا Function داشته باشد. عضویت آن می‌تواند با INHERIT FALSE و SET FALSE تنظیم شود، در حالی که همچنان از طریق MEMBER قابل تشخیص است. هر سرویس فقط Capability Roleهای صریح خود را دریافت کند. پیش از اتکا به این رفتار، معنای این عضویت‌ها باید روی PostgreSQL 18.7 اثبات شود.

### F-02 — V19 سقف هویتی را به جدول‌های وضعیت تحویل Outbox گسترش نداده است

V19 روی ledger_accounts، financial_effects، posting_requests، ledger_journals، ledger_lines و ledger_outbox، Policy محدودکنندهٔ هویت اضافه می‌کند. این Policy روی outbox_delivery_state، consumer_inbox و consumer_effects اضافه نشده است. جدول‌های V3 همچنان Policyهای RLS مبتنی بر GUC دارند.

توابع فعلی Outbox در V3 از نوع SECURITY DEFINER و متعلق به outbox_executor هستند و Tenant/Product را از GUC می‌خوانند. در حال حاضر LOGINهای Tenant مستقیماً مجوز اجرای این توابع را ندارند؛ اما در طراحی آینده نباید این توابع را به LOGINهای Tenant اعطا کنیم، مگر آنکه جدول‌های وضعیت تحویل و قرارداد Context توابع نیز به هویت احرازشده متصل شده باشند.

**اصلاح معماری لازم:** یا Outbox را به‌عنوان یک سرویس صریحاً مورد اعتماد و مجزا نگه داریم که با Context مورد اعتماد و قابل ممیزی چند Tenant را پردازش می‌کند؛ یا پیش از اعطای توابع به LOGINهای Tenant، RLS هویت‌محور و قرارداد توابع را برای تمام جدول‌های Outbox توسعه دهیم. این دو مدل اعتماد نباید به‌صورت ضمنی با هم مخلوط شوند.

### F-03 — Context تراکنش در Adapterهای بررسی‌شده ناقص است

TenantPool تراکنش را آغاز و app.tenant_id را تنظیم می‌کند، اما app.product_id را تنظیم نمی‌کند. PayoutService مقدار product_id را در Runner تزریق‌شده تنظیم می‌کند؛ این رفتار محلی Service است و تضمین عمومی TenantPool نیست.

OutboxRelay توابع claim_outbox_events، ack_outbox_event و nack_outbox_event را از طریق یک PoolClient تزریق‌شده و خام فراخوانی می‌کند. این Class تراکنش آغاز نمی‌کند و هیچ‌یک از دو GUC را تنظیم نمی‌کند. توابع SQL به Context مربوط به Tenant/Product نیاز دارند. requireTenant() در AsyncLocalStorage به‌صورت خودکار State مربوط به Session دیتابیس را تنظیم نمی‌کند.

**اصلاح معماری لازم:** هر عملیات دیتابیسی که به Context تراکنشی وابسته است باید از یک Adapter تراکنشی واحد عبور کند که:
- تراکنش را آغاز کند؛
- Tenant و Product را فقط از Context سمت سرورِ تأییدشده یا Job مورد اعتماد Worker استخراج کند؛
- هر دو GUC لازم را با معنای Local و محدود به تراکنش تنظیم کند؛
- در صورت نیاز فقط Role مؤثرِ تأییدشده را برقرار کند؛
- عملیات را اجرا کند؛
- Commit یا Rollback کند؛
- پس از پایان تراکنش Client را آزاد کند.

Adapter نباید Tenant/Product را از Header یا Body تحت کنترل Client بپذیرد. اگر سرویس عمداً چند Tenant را پردازش می‌کند، مجوز Job برای Tenant و ردپای Audit باید صریح باشند.

### F-04 — دسترسی مستقیم PayoutService به Ledger با قابلیت مشترک اثبات نشده است

تابع accountId در PayoutService مستقیماً از ledger_accounts خواندن انجام می‌دهد. در V2 مجوز SELECT این جدول به ledger_executor داده شده است؛ Grantهای بررسی‌شدهٔ V2/V4 آن را برای lottorito_app برقرار نمی‌کنند. تست مثبت Backend در CI مربوط به V19 مسیر post_journal و توابع Outbox را اثبات می‌کند، نه SELECT مستقیم accountId را.

دادن امکان SET به ledger_executor برای LOGIN عمومی API راه‌حل قابل قبول نیست: ledger_executor مالک تابع Posting است و مجوز INSERT مستقیم روی جدول‌های مالی دارد که برای اجرای همان تابع لازم است. فراخواننده‌ای که بتواند به این Role تغییر کند، می‌تواند تابع اعتبارسنجی‌شدهٔ Posting را دور بزند و مستقیماً در Ledger بنویسد.

**اصلاح معماری لازم:** اگر سرویس مشترک باید این خواندن را انجام دهد، از Capability مجزای Read-only استفاده شود؛ برای مثال Role با SELECT فقط و Policy صریح RLS. DML مستقیم برای LOGINهای برنامه ممنوع بماند. گزینهٔ دیگر، اجرای خواندن از طریق تابع SECURITY DEFINER محدود و اختصاصی است.

### F-05 — مالکیت و مجوزهای Credential Broker باید از هم جدا شوند

V4 نقش creds_owner را با LOGIN و CREATEROLE ایجاد می‌کند. این Role مالک کد Provisioning از نوع SECURITY DEFINER است و می‌تواند Roleهایی را که ایجاد کرده مدیریت کند. برای مالک یک تابع SECURITY DEFINER نیازی به LOGIN نیست. توابع Provisioning و Binding نیز برای lottorito_app قابل اجرا هستند؛ در نتیجه مدیریت Broker با گروه قابلیت عمومی برنامه ادغام شده است.

V4 نقش‌های Tenant را با NOLOGIN ایجاد می‌کند. تست PostgreSQL در CI صریحاً نقش‌های آزمایشی Tenant را برای بررسی هویت واقعی session_user به LOGIN تبدیل می‌کند. این رفتار فقط مخصوص تست است؛ صدور Secret در Production، چرخش Password و فعال‌سازی LOGINهای Tenant در ماژول Broker بررسی‌شده پیاده‌سازی نشده‌اند.

**اصلاح معماری لازم:** مالک SECURITY DEFINER باید NOLOGIN باشد؛ یک سرویس Broker جداگانه و محدود فقط EXECUTE توابع تأییدشدهٔ Broker را دریافت کند؛ CREATEROLE از LOGINهای Runtime حذف شود؛ صدور، چرخش، ابطال و Invalidate کردن Pool به‌صورت Out-of-band تعریف شوند. Password مربوط به Tenant نباید در رکوردهای برنامه یا Chat ذخیره یا Log شود.

### F-06 — موجودی Search Path توابع SECURITY DEFINER به ممیزی کامل نیاز دارد

V19 توابع resolve_tenant_id، resolve_product_id و provision_tenant_role را به Search Pathهایی منتقل می‌کند که pg_temp صریحاً در انتهای آن‌ها قرار دارد. اما تابع tenant_role_binding در V4 همچنان SECURITY DEFINER است و Search Path آن به‌جای درج صریح pg_temp، برابر pg_catalog, private_creds است. بدنهٔ تابع، private_creds.tenant_role_map را با نام کامل Schema ارجاع می‌دهد؛ بنابراین Exploit مشخص سایه‌اندازی Temporary Table از منبع بررسی‌شده اثبات نمی‌شود.

موجودی گسترده‌تر، توابع SECURITY DEFINER مربوط به Payout در V6 تا V15 را با Search Path برابر public, private نشان داد. ارجاعات جدول بررسی‌شده ظاهراً Schema-qualified هستند؛ صرف این Search Path به‌تنهایی Exploit را اثبات نمی‌کند. این یک شکاف در یکنواختی Hardening است که به ممیزی تابع‌به‌تابع Resolution نام نیاز دارد، نه یک آسیب‌پذیری بازتولیدشده.

**اصلاح معماری لازم:** Resolution نام Relation، Function، Operator، Type و SQL پویا برای تمام توابع SECURITY DEFINER ممیزی شود؛ Search Pathها در صورت تناسب به Schemaهای مورد اعتماد و pg_temp در انتها استاندارد شوند؛ برای هر ارجاع بدون Schema، Negative Control با Object موقت مخرب افزوده شود. تا وقتی تست PostgreSQL 18.7 آن را نشان نداده، نباید این مورد Exploit بازتولیدشده نامیده شود.

### F-07 — Readiness می‌تواند بدون بررسی هویت دیتابیس ready اعلام شود

server.ts در صورت نبود probePool مقدار ready برمی‌گرداند. در استقرار آینده، Readiness نباید موفق تلقی شود مگر آنکه اتصال دیتابیس، ویژگی‌های LOGIN احرازشده، عضویت نشانگر مورد انتظار، Grantهای Capability و وضعیت Migrationهای لازم بررسی شده باشند.

## ۴. ماتریس Capability — هدف پیشنهادی، نه پیاده‌سازی فعلی

| مؤلفه | LOGIN دیتابیس | نشانگر Context مورد اعتماد | Capability مجاز | موارد صریحاً ممنوع |
|---|---|---|---|---|
| API مربوط به Tenant | LOGIN اختصاصی api_runtime | فقط در مسیر GUC مشترک؛ در مسیر LOGIN مستقل Tenant بدون نشانگر | عملیات برنامه با Scope Tenant؛ توابع محدود خواندن/Posting | Provisioning Broker، مدیریت Outbox، DML مستقیم Ledger، SET به Executor |
| اجرای Payout | LOGIN اختصاصی payout_runtime یا LOGIN مستقل Tenant/Product | وابسته به مدل اعتماد Ledger | توابع چرخهٔ Payout؛ تابع Posting متوازن؛ خواندن فقط حساب | INSERT/UPDATE/DELETE مستقیم Ledger؛ مدیریت Broker |
| Worker مربوط به Outbox | LOGIN اختصاصی outbox_worker | فقط در مدل Worker مورد اعتمادِ چند-Tenant | فقط توابع Claim/Ack/Nack/Requeue | post_journal، Provisioning اعتبارنامه، DML مستقیم جدول |
| Credential Broker | LOGIN اختصاصی broker_runtime در مسیر Management | خیر | Provision/Resolve/Rotate/Revoke اعتبارنامه‌های تأییدشدهٔ Tenant | Queryهای تجاری Tenant، Ledger Posting، Outbox Delivery |
| هویت DB مربوط به Tenant/Product | در صورت انتخاب این مدل، یک LOGIN برای هر Tenant/Product | خیر | SELECT محدود به Tenant و تابع Posting اعتبارسنجی‌شده | عضویت در هر Role مورد اعتماد، Executor، Broker، Owner یا Tenant دیگر |
| Migration/Deployment | هویت موقت Migration | بدون نشانگر Runtime | فقط Migration تأییدشدهٔ Schema/Role | استفادهٔ مجدد توسط API، Payout، Outbox یا Broker در Runtime |

تمام LOGINهای Runtime باید NOSUPERUSER، NOBYPASSRLS، NOCREATEDB، NOCREATEROLE و NOREPLICATION باشند، مگر آنکه استثنایی محدود و مستند با بررسی مستقل توجیه شود. Roleهای مالک Object و SECURITY DEFINER باید NOLOGIN باشند. عضویت Roleها باید صریح باشد و معنای MEMBER، USAGE و SET جداگانه آزموده شود؛ از ویژگی INHERIT یک Role به‌تنهایی نباید نتیجه‌گیری کرد.

## ۵. گزینه‌های معماری

### گزینه A — یک LOGIN مشترک Backend مورد اعتماد با Context مبتنی بر GUC

از نظر عملیاتی ساده‌ترین گزینه و نزدیک‌ترین مدل به TenantPool فعلی است. اگر تمام عملیات در Adapter تراکنشی صحیح اجرا شوند، در برابر فراموش‌شدن Predicateهای Tenant دفاع ایجاد می‌کند. اما در برابر SQL مخرب یا Compromise شدن هویت مشترک سرویس، ایزولاسیون Tenant در سطح دیتابیس ایجاد نمی‌کند؛ زیرا همان سرویس می‌تواند GUC مربوط به Tenant دیگر را تنظیم کند. این مدل همچنین به تفکیک Capabilityها و LOGIN مستقل برای API، Payout، Outbox و Broker نیاز دارد.

فقط در جایی استفاده شود که خود سرویس صریحاً به‌عنوان مرز اعتماد چند-Tenant پذیرفته شده باشد.

### گزینه B — LOGIN احرازشدهٔ مستقل برای هر Tenant/Product

دیتابیس session_user را به Tenant/Product نگاشت می‌کند و RLS هویت ردیف را از همان Mapping احرازشده می‌گیرد. این مدل برای دسترسی مالی Tenant-facing مرز قوی‌تری است و SQL Injection در Session مربوط به Tenant A را از تغییر session_user به Tenant B بازمی‌دارد.

هزینه‌های آن شامل صدور/چرخش/ابطال اعتبارنامه، مدیریت Pool محدود، چرخهٔ عمر Pool برای هر Tenant/Product، ظرفیت Connection و مدیریت Secretهای غیرفعال یا چرخش‌یافته است. ماژول فعلی Broker هنوز این کنترل‌ها را پیاده‌سازی نکرده است. همچنین جدول‌های وضعیت تحویل Outbox باید پیش از فراخوانی توابع Outbox توسط LOGINهای Tenant، محافظت هویت‌محور دریافت کنند.

### گزینه C — مدل ترکیبی اعتماد (توصیهٔ موقت)

برای Ledger مالی و دسترسی Payout مربوط به Tenant، جایی که جداسازی Tenant در سطح دیتابیس لازم است، از LOGIN مستقل Tenant/Product استفاده شود. عملیات پس‌زمینهٔ چند-Tenant مانند Outbox Dispatch پشت یک LOGIN اختصاصی و مستقل Worker با Capability محدود به Function و Dispatch صریح و قابل ممیزی Tenant قرار گیرد. Provisioning اعتبارنامه نیز پشت هویت Broker جداگانه باشد. داده‌های عمومی و غیرمالی برنامه می‌توانند فقط در صورت پذیرش صریح محدودیت‌های Threat Model از LOGIN مشترک سرویس استفاده کنند.

این یک هدف پیشنهادی است، نه تصمیم تصویب‌شده. اجرای آن به طراحی Credential Broker/Secret Manager و قرارداد امنیتی Outbox وابسته است. نباید با عضو کردن سادهٔ تمام سرویس‌ها در lottorito_app پیاده‌سازی شود.

## ۶. برنامهٔ اثبات لازم

پیش از تأیید پیاده‌سازی، یک Harness یکپارچه‌سازی PostgreSQL 18.7 موقت ساخته شود که Adapter واقعی و LOGINهای واقعی را اجرا کند، نه فقط Helperهای مستقیم را.

۱. ویژگی‌های LOGIN برای Roleهای API، Payout، Outbox، Broker، Tenant و Owner بررسی شود.  
۲. برای عضویت نشانگر، MEMBER=true و در صورت نیاز USAGE=false و SET=false اثبات شود.  
۳. اثبات شود هر Capability Group فقط Grantهای مستندشدهٔ خود را دارد.  
۴. اثبات شود LOGIN مربوط به API نمی‌تواند توابع Broker یا Outbox Administration را اجرا کند.  
۵. اثبات شود LOGIN مربوط به Outbox نمی‌تواند Journal ثبت کند یا Role مربوط به Tenant را Provision کند.  
۶. اثبات شود LOGIN مربوط به Broker نمی‌تواند جدول‌های تجاری Tenant را Query کند یا Journal ثبت کند.  
۷. اثبات شود SELECT مستقیم Tenant A، Tenant B یا Product دیگر را نمی‌بیند.  
۸. اثبات شود post_journal برای Tenant A با GUC جعلی قادر به ثبت برای Tenant B یا Product دیگر نیست.  
۹. اثبات شود LOGIN برنامه نمی‌تواند روی هیچ‌یک از شش جدول Ledger، INSERT/UPDATE/DELETE مستقیم انجام دهد.  
۱۰. اثبات شود Lookup حساب Payout از طریق Capability فقط‌خواندنی تأییدشده موفق و بدون آن ناموفق است.  
۱۱. اثبات شود claim/ack/nack/requeue هرکدام در تراکنش کامل با Context مربوط به Tenant/Product اجرا می‌شوند.  
۱۲. اثبات شود LOGIN مستقل Tenant نمی‌تواند outbox_delivery_state، consumer_inbox یا consumer_effects مربوط به Tenant دیگر را تغییر دهد.  
۱۳. استفادهٔ مجدد از Pool و تراکنش‌های هم‌زمان A/B بدون نشت Tenant، Product یا Role مؤثر اثبات شود.  
۱۴. Rollback، خطای Connection، Cancellation و Timeout باید Client پاک تحویل دهند یا آن را نابود کنند.  
۱۵. Startup/Readiness در صورت LOGIN اشتباه، عضویت غیرمنتظره، SUPERUSER/BYPASSRLS، Migration مفقود، DB Probe مفقود یا Capability لازمِ مفقود Fail-Closed شود.  
۱۶. چرخش اعتبارنامهٔ Tenant باید Credential قبلی و Poolهای قدیمی را باطل کند، بدون آنکه Tenantهای نامرتبط مختل شوند.  
۱۷. Negative Control مربوط به Temporary Table مخرب برای tenant_role_binding اجرا شود.  
۱۸. زنجیرهٔ کامل Migrationهای پشتیبانی‌شده، در صورت کاربرد همراه V17/V18، اجرا شود و فهرست دقیق Migrationها، نسخه PostgreSQL، Commit تست، SHA Artifact و نتیجهٔ تمام تست‌ها ثبت شود.

هیچ تستی نباید برای مسیری که واقعاً اجرا نکرده PASS گزارش کند. Timeout، تست Skipشده، نبود Adapter یا هویت Mockشده اثبات امنیتی موفق محسوب نمی‌شود.

## ۷. گیت‌های تصمیم

هیچ معماری‌ای با این سند تصویب نمی‌شود. موارد زیر به بازبینی صریح نیاز دارند:
- آیا انتظار داریم ایزولاسیون دیتابیس در برابر اجرای SQL مخرب تحت هویت سرویس برنامه نیز مقاومت کند، یا فقط خطاهای Context و Predicate ناخواسته را پوشش دهد؟
- کدام مؤلفه‌ها عمداً چند-Tenant هستند و کدام باید در سطح PostgreSQL هویت Tenant داشته باشند؟
- آیا پلتفرم می‌تواند Credential مستقل Tenant/Product فراهم کند، بدون آنکه Process مربوط به API دسترسی نامحدود به Secret تمام Tenantها داشته باشد؟
- حالت Pooler مصوب چیست و هویت احرازشدهٔ کاربر دیتابیس چگونه حفظ می‌شود؟
- مالک صدور، چرخش، ابطال و غیرفعال‌سازی اضطراری Credentialهای Broker کیست؟
- کدام سرویس مجاز به خواندن تنظیمات حساب و کدام سرویس مجاز به Posting Journal است؟

## ۸. مراجع پژوهشی

- PostgreSQL 18 — Row Security Policies: https://www.postgresql.org/docs/18/ddl-rowsecurity.html
- PostgreSQL 18 — Role Membership: https://www.postgresql.org/docs/18/role-membership.html
- PostgreSQL 18 — GRANT و گزینه‌های Membership: https://www.postgresql.org/docs/18/sql-grant.html
- PostgreSQL 18 — هویت Session و pg_has_role: https://www.postgresql.org/docs/18/functions-info.html
- PostgreSQL 18 — CREATE FUNCTION و Search Path امن برای SECURITY DEFINER: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — ویژگی‌های Role و CREATEROLE: https://www.postgresql.org/docs/18/role-attributes.html
- PgBouncer — حالت‌های Pooling و محدودیت‌های Session State: https://www.pgbouncer.org/features.html و https://www.pgbouncer.org/config.html

## ۹. طبقه‌بندی شواهد

- **واقعیت‌های تأییدشدهٔ منبع:** محتوای فایل‌ها و SHAهای بخش ۲.
- **شواهد CI قبلاً تأییدشده:** نتیجهٔ ۱۳/۱۳ تست PostgreSQL 18.7 مربوط به V19 روی Commit برابر با 5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f. این اثبات فقط تست‌های فهرست‌شدهٔ خودش را پوشش می‌دهد.
- **نتیجه‌گیری منطقی:** هویت GUC مشترک نمی‌تواند Tenantها را درون یک LOGIN مورد اعتماد از هم متمایز کند؛ سقف Restrictive مربوط به V19 جدول‌های وضعیت تحویل V3 را پوشش نمی‌دهد؛ Class فعلی OutboxRelay Context تراکنشی لازم را برقرار نمی‌کند.
- **فرضیه‌های اثبات‌نشده و نیازمند Negative Test:** سایه‌اندازی Temporary Table مخرب روی tenant_role_binding؛ رفتار دقیق Pooler/Authentication در استقرار نهایی.
- **موارد اثبات‌نشده:** هویت LOGIN در Production، چرخهٔ عمر Secret در Production، Composition Root کامل برنامه، کنترل Readiness در Runtime، اثبات Migration همراه V17/V18 و تأیید انتشار.


 
## F-08 — بازتولید Claim/Ack بین Tenantها در Outbox با Backend مشترک

آزمون خصمانه PostgreSQL 18.7 روی Commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 اثبات کرد یک LOGIN احرازشده با رمز که عضو lottorito_app است می‌تواند GUCهای Tenant B را تنظیم کند، تابع SECURITY DEFINER به نام claim_outbox_events در V3 را فراخوانی کند، رویداد واقعی Tenant B را Claim کند و آن را Acknowledge نماید. اجرای CI [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541) با ۱۷/۱۷ موفق شد، زیرا آزمون Characterization عمداً انتظار این دورزدن را دارد و آن را ثبت می‌کند؛ این نتیجه PASS امنیتی نیست. آرتیفکت [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477) با SHA-256 برابر 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517 است.

این نتیجه شکاف منبعی F-02 را تأیید می‌کند: جدول‌های Delivery در Outbox نسخهٔ V3 و جدول Audit مربوط به Requeue در V16، سقف هویتی Restrictive نسخهٔ V19 را دریافت نکرده‌اند. توابع Outbox متعلق به outbox_executor هستند، GUCهای قابل‌نوشتن توسط فراخواننده را مصرف می‌کنند و مجوز EXECUTE به lottorito_app نیز دارند. بنابراین LOGIN مشترک Backend در این مسیر اختیار چند-Tenant دارد، حتی اگر V19 از شش Relation مربوط به Ledger محافظت کند.

**اثر بر تصمیم معماری:** اگر الزام این است که حتی هنگام SQL Injection یا تسلط مهاجم بر LOGIN مشترک API نیز جداسازی Tenant در سطح دیتابیس برقرار بماند، مدل GUC مشترک مورد اعتماد برای عملیات Tenant-facing و Outbox قابل قبول نیست. برای عملیات Tenant-facing، هویت احرازشدهٔ مستقل Tenant/Product ترجیح دارد؛ برای Outbox باید مرز Worker مستقل و محدودی طراحی شود که GUC دلخواه فراخواننده را مدرک هویت Tenant تلقی نکند. اختیار Dispatch چند-Tenant Worker باید صریح، قابل Audit و فاقد Capabilityهای Broker یا Posting Ledger باشد. هنوز هیچ تصمیم معماری تصویب نشده است.

**تست‌های الزامی:** این مورد تا زمان اصلاح به‌عنوان Characterization خصمانه حفظ شود و سپس Assertion آن به رد دسترسی معکوس گردد. Negative Control برای claim، ack، nack، consume، metrics و requeue افزوده شود؛ جعل Tenant و Product جداگانه آزموده شود؛ عدم دسترسی API LOGIN به توابع Worker اثبات شود؛ عدم توانایی Outbox LOGIN برای Posting یا Provisioning Credential ثابت شود؛ Claim هم‌زمان Tenant A/B و Pool Reuse با Sessionهای احرازشده آزموده شوند.


## F-09 — مسیر Backend مورد اعتماد در V19، Posting بین Tenantها در Ledger را نیز مجاز می‌کند

آزمون خصمانهٔ سوم روی PostgreSQL 18.7 اثبات کرد LOGIN مشترک Backend، وقتی تابع ledger_context_ceiling آن را عضو lottorito_app طبقه‌بندی می‌کند، می‌تواند GUCهای Tenant B را تنظیم کند و از مسیر post_journal یک Journal متوازن برای Tenant B ثبت نماید. سقف Restrictive در V19 از LOGINهای مستقل Tenant که session_user آن‌ها به Mapping خودشان Resolve می‌شود محافظت می‌کند؛ اما در برابر LOGIN مشترکی که صراحتاً برای ارائهٔ Context مبتنی بر GUC مورد اعتماد قرار گرفته، حفاظت ایجاد نمی‌کند. همان اجرای Characterization با ۱۷/۱۷، مسیر Ledger به‌علاوه Claim/Ack در Outbox، Metrics مربوط به Dead-letter و Requeue ممیزی‌شده را شامل می‌شود. اجرا: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)؛ آرتیفکت [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)؛ SHA-256 فایل ZIP برابر 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. این مورد محدودیت بازتولیدشدهٔ مدل اعتماد Backend مشترک است، نه نقص شاخهٔ LOGIN مستقل Tenant در تست شش جدول.

**پیامد معماری:** اگر الزام امنیتی شامل محصورماندن Tenant در برابر SQL Injection یا تسلط مهاجم بر LOGIN دیتابیس API است، دسترسی مالی Tenant-facing باید از هویت‌های دیتابیسی احرازشده و مستقل Tenant/Product استفاده کند؛ LOGIN مشترک API نباید عضو Role نشانگر GUC مورد اعتماد باشد. عملیات پس‌زمینهٔ چند-Tenant باید جداگانه احراز هویت و محدود شود. Worker مشترک Outbox تا وقتی Dispatch هر Tenant مستقلاً به هویت متصل نشده باشد، همچنان اختیار چند-Tenant دارد؛ این اختیار نباید Posting یا Provisioning Credential را نیز شامل شود. هنوز هیچ ADR تصویب نشده است.


## F-10 — LOGIN مشترک API اختیار Provisioning برورکر اعتبارنامه را دارد

چهارمین Characterization واقعی PostgreSQL 18.7 نشان داد LOGIN مشترک Backend که عضو lottorito_app است می‌تواند تابع private_creds.provision_tenant_role را برای UUID دلخواه Tenant D اجرا کند. تابع SECURITY DEFINER متعلق به creds_owner یک Role قطعی با ویژگی‌های NOLOGIN/NOSUPERUSER/NOBYPASSRLS و یک Binding در tenant_role_map ایجاد کرد. چون Role جدید NOLOGIN است، این نتیجه تصاحب Credential یا دسترسی احرازشده به Tenant D را اثبات نمی‌کند؛ اما قابلیت Provisioning غیرمجاز Broker از هویت مشترک API، از جمله آلودگی Namespace مربوط به Role/Map و امکان مصرف منابع را اثبات می‌کند. اعتبارسنجی ورودی تابع، مجوز فراخواننده نیست. مجوزهای EXECUTE مربوط به Provisioning/Binding باید از lottorito_app حذف شوند؛ از LOGIN مستقل Broker با مجوزسنجی Tenant مقصد، Audit و کنترل نرخ/سوءاستفاده استفاده شود.

سوئیت ۱۷/۱۷ روی Commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 این یافته را به‌علاوه Posting بین‌Tenant در Ledger، Claim/Ack در Outbox، Metrics مربوط به Dead-letter و Requeue ممیزی‌شده شامل می‌شود. اجرا: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)؛ آرتیفکت [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)؛ SHA-256 فایل ZIP برابر 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. این اجرا Characterization موفق است، نه پذیرش امنیتی.


## F-11 — Membership نشانگر اعتماد خالص اعتبارسنجی شد، اما به‌تنهایی جداسازی Tenant ایجاد نمی‌کند

Characterization با LOGIN واقعی روی PostgreSQL 18.7 تأیید کرد دستور GRANT marker TO login WITH INHERIT FALSE, SET FALSE مقدار pg_has_role(login, marker, 'MEMBER')=true را ایجاد می‌کند، در حالی که USAGE و SET برابر false هستند؛ مجوزهای Schema که فقط به نشانگر داده شده‌اند به LOGIN ارث نمی‌رسند و SET ROLE با خطای 42501 رد می‌شود. این نتیجه استفاده از نشانگر فاقد Capability را برای طبقه‌بندی Worker مورد اعتماد مستقل، بدون تجمیع مجوزهای سرویس در آن Role، پشتیبانی می‌کند. محدودیت حیاتی: اگر LOGIN مشترک API مربوط به Tenantها عضو نشانگر Ledger شود، شاخهٔ GUC در V19 همچنان Context بین‌Tenant Ledger را مجاز می‌کند. بنابراین API نباید عضو این نشانگر باشد. برای Ledger، Outbox و Broker نشانگرهای مستقل لازم است که فقط به هویت سرویس جداگانه و احرازشده اختصاص یابند. نشانگر نباید مالک هیچ Objectی باشد و نباید مجوز Object داشته باشد. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


## F-12 — PgBouncer فقط در صورتی گزینهٔ معتبر است که هویت Backend برای هر Tenant حفظ شود

مستندات رسمی PgBouncer میان Pool مستقل برای هر User و اجبار یک User دیتابیسی تفاوت می‌گذارند: اگر در پیکربندی Database گزینهٔ `user=` تنظیم نشود، PgBouncer با نام کاربر Client به PostgreSQL متصل می‌شود و برای هر زوج (Database, User) یک Pool دارد؛ اگر `user=` تنظیم شود، تمام Clientها با همان هویت Server اجباری متصل می‌شوند و جداسازی `session_user` برای Tenantها از بین می‌رود. بنابراین Poolهای per-user به کنترل ظرفیت صریح (`pool_size`، `max_user_connections`، `max_db_connections`) و اندازه‌گیری عملیاتی نیاز دارند. در Transaction Pooling، اتصال Server فقط به مدت یک Transaction به Client اختصاص می‌یابد و `SET/RESET` سطح Session پشتیبانی نمی‌شود؛ TenantPool فعلی از `set_config(..., true)` تراکنش‌محور استفاده می‌کند، اما سازگاری دقیق این مسیر با نسخهٔ منتخب PgBouncer باید پیش از پذیرش، در Integration Test واقعی اثبات شود. این مورد را آزموده‌شده تلقی نکنید. منابع: [پیکربندی PgBouncer — User دیتابیس و Poolهای per-user](https://www.pgbouncer.org/config)؛ [ویژگی‌های PgBouncer — سازگاری Transaction Pooling](https://www.pgbouncer.org/features.html). در این شاخه هیچ نسخه، پیکربندی یا Integration مربوط به PgBouncer انتخاب یا آزموده نشده است.


## F-13 — PUBLIC EXECUTE پیش‌فرض در SECURITY DEFINER مربوط به Batch پرداخت V14 و عدم تطابق Capabilityهای Runtime

Overload تابع `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)` در V14 از نوع SECURITY DEFINER، با مالکیت `ledger_owner` و دارای PUBLIC EXECUTE پیش‌فرض است. بدنهٔ آن Batch را فقط بر اساس `batch_id` انتخاب/به‌روزرسانی می‌کند؛ Policy مالک در FORCE RLS جدول از GUCهای Tenant/Product قابل‌کنترل توسط Caller استفاده می‌کند. Characterization واقعی PostgreSQL 18.7: LOGIN مشترک API در وضعیت فعلی روی Schema به نام `private` مجوز USAGE ندارد و بنابراین نمی‌تواند تابع را فراخوانی کند؛ اما پس از اعطای موقت USAGE در CI ایزوله، همان LOGIN توانست GUCهای Tenant B را جعل و Batch متعلق به Tenant B را خاتمه دهد. مجوز موقت پس گرفته شد. این را Exposure مشروط تلقی کنید؛ PUBLIC EXECUTE باید در هر صورت حذف و مسیر تابع ممتاز به Tenant/Product احرازشده مقید شود.

همین LOGIN نه SELECT روی `ledger_accounts` دارد و نه USAGE روی `private`؛ در حالی که PayoutService مستقیماً از اولی می‌خواند و توابع Transition را از دومی فراخوانی می‌کند. TenantPool فقط GUC مربوط به Tenant را برقرار می‌کند و PayoutService مقدار Product را اضافه می‌کند. Runner/Composition مشخصی که تأمین Capabilityهای لازم را اثبات کند پیدا نشد. این یک مانع اتصال Runtime است، نه دلیلی برای اعطای مجوز گسترده به API. سوئیت اصلاح‌شده با LOGIN واقعی ۱۹/۱۹ و صفر Skip موفق شد: Run [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549); tested commit cce7f2d8924b32546c13eff4ad7e87c79e6c6d18; artifact [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991); independently downloaded ZIP SHA-256 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419; test-file SHA-256 dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. Exact available migration inventory: V1–V10, V12–V16, V19 (V11, V17 and V18 absent). 19/19 tests passed, 0 skipped. The red-team tests intentionally prove expected-positive capability paths; this is characterization evidence, NOT a security acceptance PASS.
