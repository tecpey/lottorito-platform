# ممیزی هویت دیتابیسی Runtime — PostgreSQL 18.7 / LOT-OPS-006

**شناسه سند:** LOT-SEC-RUNTIME-DB-001 | **نسخه:** ۱.۲.۵ | **وضعیت:** ممیزی ایستا و یافته‌های PostgreSQL 18.7 در Ledger/Outbox/Broker مشترک به‌همراه مسیر مشروط Batch پرداخت بررسی شد؛ گیت‌های اتصال Runtime باز هستند | **تاریخ:** ۲۰۲۶-۱۲-۲۴

## ۱. دامنه و مرز شواهد

این ممیزی فقط‌خواندنی روی شاخهٔ `security/pg18-v2-v4-tenant-ledger-proof` و خط مبنای منبع `7d99b3fef64b484f598c4fcbae055097533f8376` انجام شد. کد TypeScript پلتفرم، اسکریپت‌های package، Migrationهای V1 تا V4 و V19، تست امنیتی PostgreSQL 18.7 مربوط به V19 و بیان دامنهٔ P-08 بررسی شدند.

در این ممیزی هیچ کد اجرایی، Migration، Workflow، Secret مربوط به Runtime، دیتابیس Production یا استقراری تغییر نکرد یا مورد دسترسی قرار نگرفت. یافته‌های زیر، مگر جایی که صریحاً «استنباط» نامیده شده‌اند، واقعیت ایستای مخزن هستند و پیکربندی یک استقرار بیرونی را اثبات نمی‌کنند.

## ۲. یافته‌های تأییدشده

### RTA-01 — Runtime ترکیب‌شده و قابل استقرار در اسکلت فعلی پلتفرم وجود ندارد

- درخت ثبت‌شدهٔ `platform/src/` شامل ۲۰ فایل TypeScript است. `server.ts` و ماژول‌های Bounded Context وجود دارند، اما نقطهٔ ورود Composition/Bootstrap مشخصی که Poolهای دیتابیس و سرویس‌ها و Workerها را بسازد، Pluginهای واقعی را متصل کند و سرور را اجرا کند، وجود ندارد.
- تابع `buildServer()` یک نمونهٔ Fastify برمی‌گرداند؛ در `server.ts` بررسی‌شده فراخوانی `listen()` یا Bootstrap اجرایی وجود ندارد.
- در `platform/package.json` فرمان `start: node dist/server.js` تعریف شده است؛ ماژول کامپایل‌شده در وضعیت فعلی Factory را Export می‌کند و Listener را راه‌اندازی نمی‌کند. بنابراین این فرمان به‌تنهایی اثبات اجرای سرور نیست.
- مسیر `/readyz` فقط وقتی دیتابیس را بررسی می‌کند که `probePool` اختیاری ارسال شده باشد؛ در صورت عدم ارسال، پاسخ `ready` برمی‌گرداند. این مسیر هویت دیتابیس، ویژگی‌های Role، عضویت Role، وضعیت RLS یا Worker را بررسی نمی‌کند.
- سند دامنهٔ P-08 صریحاً می‌گوید مخزن فاقد Production Application یا Product Runtime قابل استقرار است و P-08 یک Fixture مستقل از Vendor است.

**نتیجه:** نباید Snapshot بررسی‌شدهٔ مخزن را Runtime مستقر توصیف کرد. سؤال هویت Runtime در حال حاضر یک گیت پیاده‌سازی و Composition است، نه واقعیتی اثبات‌شده دربارهٔ سرویس Production در حال اجرا.

### RTA-02 — TenantPool یک Pool با اعتبارنامهٔ مشترک و GUC است، نه Pool با LOGIN مستقل هر Tenant

- `TenantPoolOptions` یک `connectionString` می‌گیرد و Constructor یک `pg.Pool` با همان مقدار می‌سازد.
- تابع `withTenantTransaction()` تراکنش را آغاز و فقط `app.tenant_id` را با `set_config` تراکنشی تنظیم می‌کند. این تابع `resolveTenantRole()` را فراخوانی نمی‌کند، Secret مربوط به Tenant نمی‌گیرد، connection string مستقل انتخاب نمی‌کند، `session_user` را بررسی نمی‌کند و `SET LOCAL ROLE` اجرا نمی‌کند.
- Product Scope به‌صورت جداگانه توسط بعضی متدهای Service، مانند `PayoutService.setProduct()`، تنظیم می‌شود؛ خود Pool آن را برقرار نمی‌کند.
- در درخت بررسی‌شدهٔ `platform/src/` هیچ Call Site برای `resolveTenantRole()` یا `new TenantPool()` پیدا نشد. Helper برورکر نام Role را Resolve و نگاشت/وجود Role را بررسی می‌کند؛ اما Password دریافت نمی‌کند و Pool دیتابیس نمی‌سازد.

**نتیجه:** مسیر هویت مستقل هر Tenant در کد پلتفرم بررسی‌شده به Broker متصل نشده است. شکل Pool با مدل اعتبارنامهٔ مشترک Backend سازگار است، اما LOGIN احرازشدهٔ واقعی و عضویت‌های Role آن در لایهٔ Composition تعریف یا تأیید نشده‌اند.

### RTA-03 — قرارداد لازم برای تغییر Role هنوز End-to-End پیاده‌سازی یا اثبات نشده است

- در V1، نقش `lottorito_app` با ویژگی‌های `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS` تعریف شده است.
- در V2، نقش `ledger_executor` با ویژگی‌های `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS` تعریف شده؛ مالک تابع `post_journal` است و مجوزهای جداول Ledger را برای Queryهای مستقیم دارد.
- در V3، نقش `outbox_executor` با ویژگی‌های `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS` تعریف شده؛ مجوزهای جداول Delivery مربوط به Outbox را برای عملیات مستقیم Worker دارد.
- در V19، مسیر Backend مورد اعتماد وقتی شناسایی می‌شود که `session_user` احرازشده عضو `lottorito_app` باشد. خود V19 یک LOGIN ایجاد نمی‌کند و عضویت دارای مجوز `SET` برای آن LOGIN در `ledger_executor` یا `outbox_executor` اعطا نمی‌کند.
- تست CI مربوط به V19 یک LOGIN موقت به نام `lottorito_backend_ci` ایجاد و عضویت آن در `lottorito_app` را اعطا می‌کند. سپس `session_user` و Predicate عضویت مورد اعتماد را اثبات کرده و کنترل‌های مثبت ثبت از مسیر SECURITY DEFINER و Claim/Acknowledge در Outbox را اجرا می‌کند. این تست Adapter واقعی `TenantPool`، اجرای `SET LOCAL ROLE ledger_executor` برای خواندن مستقیم Ledger یا `SET LOCAL ROLE outbox_executor` برای عملیات مستقیم جدول‌های Worker را اجرا نمی‌کند.
- مستندات خود `PayoutService` تصریح می‌کند Runner تزریق‌شده مسئول تنظیم GUC مربوط به Tenant و نقش App است؛ اما در کد پلتفرم بررسی‌شده Runner واقعی وجود ندارد.
- `OutboxRelay` Callbackهای `connect/release` تزریق‌شده دریافت می‌کند. متدهای آن خودشان Context تراکنشی Tenant/Product یا Role را برقرار نمی‌کنند؛ صحت آن‌ها به Adapterای وابسته است که در منبع بررسی‌شده وجود ندارد.

**نتیجه:** V19 مسیرهای مجوزدهی SQL آزموده‌شده را اثبات می‌کند، نه قرارداد کامل Session دیتابیس برنامه را. گراف عضویت Roleها و رفتار تغییر Role کنترل‌شده برای یک LOGIN واقعی برنامه هنوز اثبات نشده است.

### RTA-04 — معناشناسی عضویت Role برای Predicate اعتماد در V19 مهم است

PostgreSQL میان «عضویت»، «به‌ارث‌رسیدن فوری مجوزها» و «اجازهٔ اجرای `SET ROLE`» تفاوت می‌گذارد. عبارت `pg_has_role(..., 'MEMBER')` عضویت را بررسی می‌کند؛ اما `SET ROLE` به گزینهٔ `SET` در زنجیرهٔ عضویت نیاز دارد. `session_user` هویت احرازشدهٔ اتصال را حفظ می‌کند، درحالی‌که `current_user` پس از `SET ROLE` و هنگام اجرای SECURITY DEFINER تغییر می‌کند. بنابراین گیت Runtime آینده باید هر دو مورد زیر را بررسی کند:
۱. `session_user` احرازشده، عضوی صریحاً تأییدشده از `lottorito_app` باشد؛
۲. نشست فقط مسیرهای `SET` موردنیاز به Roleهای Executor را داشته باشد و هیچ قابلیت Superuser یا `BYPASSRLS` نداشته باشد.

هیچ‌یک از این ویژگی‌ها را نباید از روی `current_user`، موفقیت `SET ROLE` در اتصال آزمایشی Superuser یا صرف وجود نگاشت Broker استنباط کرد.

## ۳. تصمیم معماری لازم پیش از پیاده‌سازی

V19 عمداً از دو مدل اعتماد پشتیبانی می‌کند؛ اما مخزن هنوز مالکیت اجرایی آن‌ها را به‌طور صریح مشخص نکرده است.

### مدل A — LOGIN مشترک Backend مورد اعتماد (سازگار با شکل فعلی TenantPool)

یک LOGIN اختصاصی و غیر-Superuser برای برنامه Backend احراز هویت می‌شود. `session_user` احرازشدهٔ آن عضو تأییدشدهٔ `lottorito_app` است؛ Context تراکنشی Tenant/Product از Session تأییدشدهٔ برنامه می‌آید؛ و تغییرهای محدود `SET LOCAL ROLE` فقط مجوزهای لازم برای عملیات مشخص را فعال می‌کنند. در این مدل، برنامه نقطهٔ اعتماد برای اعمال Context Tenant است. این مدل با Pool مشترک و محدود سازگار است، اما به مرز اعتماد Backend، مدیریت اعتبارنامه، گراف Role و Adapter تراکنشی آزموده‌شده نیاز دارد.

### مدل B — LOGIN مستقل دیتابیس به‌ازای Tenant/Product

هر Pool مربوط به Tenant/Product با Role همان Tenant که در Map ثبت شده احراز هویت می‌شود. دیتابیس هویت Tenant/Product را از `session_user` استخراج می‌کند؛ Roleهای Tenant هرگز عضو Roleهای مورد اعتماد App/Executor نمی‌شوند. این مدل اتکا به GUC مربوط به Tenant را در آن اتصال کاهش می‌دهد، اما صدور و چرخش Secret، چرخهٔ عمر Pool و کنترل ظرفیت اتصال را لازم دارد. `TenantPool` بررسی‌شده این مدل را پیاده‌سازی نمی‌کند.

این دو مدل نباید به‌صورت ضمنی با هم مخلوط شوند. یک Decision Record باید مشخص کند کدام مؤلفه از کدام مدل استفاده می‌کند (API، Worker پرداخت، Worker Outbox، Management/Broker)، یال‌های دقیق عضویت Role و انتقال‌های مجاز `SET` چیست، مالک اعتبارنامه/چرخش/ابطال چه کسی است، Pool چگونه ایزوله می‌شود و رفتار Fail-Closed در Startup چیست. گزینهٔ هویت مستقل Worker در Issue #144 تصمیمی جداگانه و هنوز تصویب‌نشده است و این گزارش آن را تعیین تکلیف نمی‌کند.

## ۴. اثبات بعدی لازم — بدون فرض مجوز پیاده‌سازی

۱. مدل اعتماد Runtime و ماتریس هویت به‌ازای هر مؤلفه تصویب شود.
۲. ویژگی‌های LOGIN اختصاصی و یال‌های دقیق عضویت Role، از جمله گزینه‌های `INHERIT` و `SET`، مشخص شوند؛ نبود Superuser، `BYPASSRLS`، CREATEROLE و عضویت ناخواسته بررسی شود.
۳. یک تست Integration روی PostgreSQL واقعی 18.7 با همان Adapter مشخص‌شده برای Runtime ساخته شود:
   - اتصال TCP با LOGIN اختصاصی (نه Superuser و نه `SET SESSION AUTHORIZATION`)؛
   - بررسی `session_user`، `current_user`، ویژگی‌های Role و عضویت‌های `pg_has_role`؛
   - اثبات انتقال‌های دقیق مجاز `SET LOCAL ROLE` و رد انتقال‌های غیرمجاز؛
   - اثبات ایزولاسیون Tenant A/B در برابر جعل GUC مربوط به Tenant و Product؛
   - اثبات مسیرهای SELECT مستقیم، ثبت مالی، Claim/Acknowledge در Outbox و عملیات ضروری Payout؛
   - اثبات Rollback، استفادهٔ مجدد از Connection در Pool، Checkout هم‌زمان A/B و عدم نشت Context/Role؛
   - اثبات اینکه Startup/Readiness در صورت LOGIN اشتباه، Superuser، `BYPASSRLS`، عضویت مفقود یا قابلیت تغییر Role مفقود، Fail-Closed می‌شود.
۴. فقط پس از اثبات Adapter، زنجیرهٔ کامل Migrationهای پشتیبانی‌شده (از جمله V17/V18 در صورت کاربرد) یکپارچه و سوئیت امنیتی مجدداً اجرا شود.
۵. اعتبارنامه‌های Deployment و پیکربندی Production همچنان تحت کنترل مالک باقی بمانند؛ Passwordهای CI نباید به‌عنوان اعتبارنامهٔ Production استفاده شوند.

## ۴الف. تفکیک Capability و یافته‌های تکمیلی منبع

تحلیل تکمیلی در [LOT-SEC-RUNTIME-DB-MATRIX-001](runtime-db-identity-capability-matrix-2026-12-24.md) ثبت شده است. این تحلیل گیت‌های دیگری را شناسایی می‌کند که پیش از انتخاب یا پیاده‌سازی مدل هویت Runtime باید حل شوند:

- Predicate مربوط به Session مورد اعتماد در V19 عضویت در lottorito_app را بررسی می‌کند؛ اما همین Role مجوزهای EXECUTE برای Posting، Outbox و Broker را نیز دارد. نشانگر هویت و قابلیت‌های اختصاصی سرویس باید جدا شوند.
- سقف Restrictive در V19 شش Relation مربوط به Ledger را پوشش می‌دهد، نه outbox_delivery_state، consumer_inbox یا consumer_effects را. تا زمان هویت‌محور شدن این جدول‌ها و توابع، نباید توابع Outbox به LOGINهای Tenant اعطا شوند.
- TenantPool مقدار app.tenant_id را تنظیم می‌کند، نه app.product_id را. Class بررسی‌شدهٔ OutboxRelay نیز پیش از فراخوانی توابعی که به Context نیاز دارند، تراکنش یا هیچ‌یک از دو GUC را برقرار نمی‌کند.
- PayoutService یک SELECT مستقیم روی ledger_accounts انجام می‌دهد؛ اما Capability خواندن فقط‌خواندنی برای App مشترک یا Runner واقعی اثبات نشده است. دادن SET به ledger_executor راه‌حل قابل قبول نیست، زیرا آن Role مجوز INSERT مستقیم روی Ledger دارد.
- V4 نقش creds_owner را با LOGIN و CREATEROLE می‌سازد و توابع Broker را برای lottorito_app قابل اجرا می‌کند. LOGIN مربوط به Owner و Capability مربوط به Broker در Runtime باید جدا شوند.
- تابع tenant_role_binding در V4 همچنان SECURITY DEFINER است و pg_temp را صریحاً در انتهای Search Path قرار نمی‌دهد؛ اما ارجاع آن به tenant_role_map دارای نام کامل Schema است و بدنهٔ بررسی‌شده Exploit سایه‌اندازی Temporary Table را اثبات نمی‌کند. چند تابع SECURITY DEFINER مربوط به Payout در V6 تا V15 نیز Search Path برابر public, private دارند، در حالی که ارجاعات جدول بررسی‌شده ظاهراً Schema-qualified هستند. ممیزی کامل Resolution نام و استانداردسازی Search Path لازم است؛ نباید ادعای Exploit بازتولیدشده مطرح شود.
- مسیر /readyz بدون DB Probe می‌تواند ready گزارش کند؛ Startup/Readiness باید در نبود بررسی هویت و Capability به‌صورت Fail-Closed عمل کند.

این موارد یافته‌های سطح منبع و گیت‌های طراحی‌اند. سایه‌اندازی tenant_role_binding هنوز به‌عنوان Exploit بازتولید نشده است. گزینهٔ Hybrid در ماتریس، موقت است و به‌عنوان ADR تصویب نشده است.

## ۵. فهرست منابع بررسی‌شده

| منبع | شواهد بررسی‌شده | SHA فایل |
|---|---|---|
| `platform/src/tenants/pool.ts` | یک connectionString؛ تراکنش و GUC مربوط به Tenant؛ بدون Broker یا انتخاب Role | `b5c28cc0d843f0c819cebe7701b1421adca6fbeb` |
| `platform/src/tenants/credential-broker.ts` | Helperهای Provisioning/نگاشت Role؛ بدون دریافت Secret یا اتصال Pool | `1805c38076eeb53daea266a4b2d503007f5798da` |
| `platform/src/server.ts` | Factory برنامه؛ Probe اختیاری؛ بدون Listener یا گیت هویت DB | `262a5ff5f30406d787afd773dd6b8859dbbddc5a` |
| `platform/src/payout/service.ts` | Runner تزریق‌شده؛ انتظار می‌رود Runner نقش را تنظیم کند | `fbbfac299cefce3f67d431fb3db50bfc34b20ea9` |
| `platform/src/outbox/relay.ts` | Callbackهای اتصال تزریق‌شده؛ Adapter مربوط به Context/Role بیرونی است | `e7be898ef90b1465d186cabd9002e0a938fbc8b0` |
| `platform/package.json` | فرمان Start به ماژول Factory اشاره می‌کند | `455ca632f23265adc3f0d4c9eb58b12aab25adef` |
| Migrationهای `platform/db/migrations/V1` تا `V4` و `V19` | ویژگی Role، مجوزها، Policyها و سقف هویتی | V1 `c55feb378973f04dcccb5af01887e560202c1102`؛ V2 `a842f3d9b91aff3c0207d94cf0852a9ce6eec6d3`؛ V3 `8757270846526c46ecfc16bfd1fddd3159cff92b`؛ V4 `b32b138687ff904cd547f09576c6d855a87cdc22`؛ V19 `d85c2e93c7c157ec01f93a3f0832dd5b4978055d` |
| `platform/test/pg18-v2-v4.security.test.mjs` | کنترل‌های امنیتی با LOGIN واقعی؛ نه Adapter کامل Runtime | `12849973261b714cb7d228b8ca7a4dccc2e86c69` |
| `docs/en/engineering/prototypes/p08-deployment-health-rollback.md` | تصریح نبود Production Application/Runtime قابل استقرار | `6cafdfa355f4113974462a621cf83c02c9a9533c` |

## ۶. مراجع پژوهشی

- PostgreSQL 18، [Role Membership](https://www.postgresql.org/docs/18/role-membership.html): عضویت، `INHERIT` و `SET` مفاهیم جداگانه‌اند.
- PostgreSQL 18، [SET ROLE](https://www.postgresql.org/docs/18/sql-set-role.html): `SET ROLE`، `current_user` را تغییر می‌دهد نه `session_user` احرازشده را؛ گزینهٔ عضویت `SET` لازم است.
- PostgreSQL 18، [System Information Functions](https://www.postgresql.org/docs/18/functions-info.html): معناشناسی `session_user` و `current_user`.

**مرز انتشار:** این ممیزی هیچ کد اجرایی را تغییر نمی‌دهد و مجوزی برای Migration، Merge، صدور اعتبارنامهٔ Production یا Deployment صادر نمی‌کند.

 
## RTA-06 — بازتولید دسترسی Outbox بین Tenantها در PostgreSQL واقعی

**طبقه‌بندی:** شکست بازتولیدشدهٔ مرز مجوزدهی در دیتابیس ایزولهٔ CI؛ نه رخداد Production.

یک آزمون خصمانه به سوئیت PostgreSQL 18.7 افزوده و روی موجودی دقیق Migrationهای موجود تا V19 اجرا شد. Tenant B با LOGIN واقعی TCP و احراز هویت رمزدار، یک Journal و رویداد Outbox ایجاد کرد. سپس LOGIN مستقل lottorito_backend_ci که عضو lottorito_app است، GUCهای تراکنشی app.tenant_id و app.product_id را روی مقادیر Tenant B تنظیم کرد و با موفقیت تابع claim_outbox_events را فراخواند؛ پس از آن همان رویداد Tenant B را با Lease Token برگشتی Acknowledge کرد. این نتیجه مستقیماً نشان می‌دهد هویت مشترک Backend مورد اعتماد می‌تواند با جعل GUC از مرز Tenant در Outbox عبور کند.

- اجرای CI: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)
- آرتیفکت: [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)
- Commit آزموده‌شده: 7115f608241ddcaa3bfb6955ad8a04116ecf5072
- SHA-256 فایل ZIP آرتیفکت: 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517
- PostgreSQL Server: 18.7؛ Node: v26.13.0؛ npm: 11.20.0
- نتیجه: ۱۷/۱۷ تست موفق، شامل یک آزمون خصمانهٔ Characterization که عمداً بازتولید آسیب‌پذیری را تأیید می‌کند. سبز بودن Job به معنی بازتولید موفق دورزدن است، نه پذیرش امنیتی.
- موجودی Migration: V1 تا V10، V12 تا V16 و V19. فایل V11 موجود نیست و V17/V18 در این شاخه/اجرا حضور ندارند.

**توضیح منبع:** جدول‌های وضعیت تحویل Outbox در V3 از RLS مبتنی بر GUC برای outbox_executor استفاده می‌کنند؛ توابع SECURITY DEFINER مربوط به Claim/Ack با هویت همین Role اجرا شده و Tenant/Product را از current_setting می‌خوانند. V3 مجوز EXECUTE این توابع را به lottorito_app نیز اعطا می‌کند. سقف هویتی Restrictive در V19 فقط روی شش Relation مربوط به Ledger اعمال شده، نه روی outbox_delivery_state، consumer_inbox، consumer_effects یا Relation مربوط به Audit در V16. بنابراین آزمون، تغییر واقعی وضعیت Outbox بین Tenantها را بازتولید کرد، در حالی که Negative Controlهای Ledger در V19 همچنان موفق‌اند.

**مهار لازم:** عضویت در lottorito_app را در برابر SQL Injection یا تسلط مهاجم بر LOGIN مشترک API، مرز ایزولاسیون Tenant تلقی نکنید. قابلیت Worker مربوط به Outbox را به LOGIN مشترک API یا LOGINهای Tenant به‌صورت ضمنی اعطا نکنید. Role نشانگر سرویس را از مجوزهای EXECUTE جدا کنید؛ قرارداد هویت Outbox را طوری طراحی کنید که Context بین‌Tenant با GUC قابل جعل پذیرفته نشود؛ Policyهای هویتی Restrictive و/یا هویت مستقل Worker برای هر Tenant را طبق Threat Model مصوب اضافه کنید؛ سپس آزمون Characterization را به Assertion رد دسترسی تبدیل و کل سوئیت LOGIN واقعی را دوباره اجرا کنید. هیچ سیستم Production بررسی یا اصلاح نشده است.


### RTA-07 — بازتولید Posting بین Tenantها در Ledger توسط Backend مشترک

آزمون خصمانهٔ سوم روی PostgreSQL 18.7 از همان LOGIN احرازشدهٔ Backend مشترک (عضو lottorito_app) استفاده کرد؛ GUCهای Tenant/Product مربوط به Tenant B را تنظیم کرد و با موفقیت تابع post_journal را برای ثبت Journal متوازن تحت Tenant B فراخواند. این نتیجه نشان می‌دهد شاخهٔ Backend مورد اعتماد V19 برای نشست‌هایی که عضو lottorito_app طبقه‌بندی می‌شوند، به GUC اعتماد می‌کند؛ بنابراین اگر همان LOGIN مشترک compromise شود یا تحت SQL Injection قرار گیرد، جداسازی Tenant برقرار نمی‌ماند. سوئیت ۱۷/۱۷ روی Commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 این Characterization و دو Characterization مربوط به Outbox را شامل می‌شود. اجرا: https://github.com/tecpey/lottorito-platform/actions/runs/51653458541؛ آرتیفکت 17796200477؛ SHA-256 فایل ZIP برابر 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. اجرای سبز سه مسیر مجوزدهی بین Tenantها را بازتولید کرده است؛ این نتیجه پذیرش امنیتی نیست.


### RTA-08 — LOGIN مشترک API می‌تواند Provisioning برورکر را اجرا کند

چهارمین Characterization واقعی PostgreSQL 18.7 نشان داد LOGIN مشترک Backend از طریق عضویت در lottorito_app می‌تواند تابع private_creds.provision_tenant_role را برای UUID دلخواه Tenant D اجرا کند. تابع SECURITY DEFINER متعلق به creds_owner یک Role قطعی با ویژگی‌های NOLOGIN، NOSUPERUSER و NOBYPASSRLS ساخت و ردیف tenant_role_map را درج کرد. Role ساخته‌شده به‌دلیل NOLOGIN قادر به احراز هویت نیست؛ بنابراین این مورد تصاحب Credential Tenant نیست. بااین‌حال، اختیار Provisioning غیرمجاز Broker در اختیار LOGIN API قرار گرفته و امکان آلودگی Namespace مربوط به Role/Map و مصرف منابع را ایجاد می‌کند. تابع شکل پارامترها را اعتبارسنجی می‌کند، اما مجوز فراخواننده برای Tenant مقصد را مستقلاً بررسی نمی‌کند. مجوز EXECUTE مربوط به Broker باید از lottorito_app حذف و Provisioning پشت مرز LOGIN/Function مستقل Broker همراه با مجوزسنجی و Audit قرار گیرد.

سوئیت ۱۷/۱۷ روی Commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 چهار Characterization خصمانه را شامل می‌شود: Posting بین Tenantها در Ledger، Claim/Ack در Outbox، Metrics/Requeue در Outbox و Provisioning نقش برای Tenant دلخواه. اجرا: https://github.com/tecpey/lottorito-platform/actions/runs/51653458541؛ آرتیفکت 17796200477؛ SHA-256 فایل ZIP برابر 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. نتیجهٔ سبز به معنی بازتولید مسیرهای اختیار مورد انتظار است، نه امن‌بودن آن‌ها.


### RTA-09 — تأیید معنای نشانگر اعتماد بدون INHERIT و SET در PostgreSQL 18.7

یک آزمون واقعی Membership، یک Role نشانگر مستقل را با گزینه‌های INHERIT FALSE و SET FALSE به LOGIN متصل کرد. PostgreSQL 18.7 مقادیر MEMBER=true، USAGE=false و SET=false را برگرداند؛ مجوز Schema که فقط به Role نشانگر داده شده بود در اختیار LOGIN قرار نگرفت و SET ROLE با خطای 42501 رد شد. این نتیجه از طراحی نشانگر فاقد Capability پشتیبانی می‌کند، مشروط بر اینکه نشانگر مالک هیچ Objectی نباشد و هیچ Capability سرویس به آن داده نشود. این روش دورزدن GUC مشترک را در صورتی که خود LOGIN مربوط به API Tenant-facing عضو نشانگر اعتماد Ledger شود، رفع نمی‌کند. برای مرزهای اعتماد Ledger، Outbox و Broker نشانگرهای جداگانه حفظ شوند. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


### RTA-10 — Overload مربوط به SECURITY DEFINER در V14 و عدم تطابق ACL با PayoutService

Characterization با LOGIN واقعی روی PostgreSQL 18.7 تأیید می‌کند تابع `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)` در V14 از نوع SECURITY DEFINER، با مالکیت `ledger_owner` و دارای PUBLIC EXECUTE پیش‌فرض است. بدنهٔ آن `payout_batch_runs` را فقط بر اساس `batch_id` می‌خواند و به‌روزرسانی می‌کند. LOGIN مشترک API در ACL فعلی روی Schema به نام `private` مجوز USAGE ندارد؛ پس اکنون نمی‌تواند تابع را فراخوانی کند. در دیتابیس ایزولهٔ تست، اعطای موقت USAGE روی Schema به LOGIN مشترک اجازه داد GUCهای Tenant B را جعل و Batch در حال اجرای Tenant B را خاتمه دهد. این مجوز در `finally` پس گرفته شد. این یک مسیر مشروطِ تأییدشده است، نه ادعای امکان فراخوانی در وضعیت فعلی بدون USAGE. Policy مربوط به FORCE RLS مالک جدول همچنان به GUC اعتماد می‌کند و آن را به هویت Session مقید نمی‌سازد.

همان بررسی با LOGIN واقعی تأیید کرد LOGIN مشترک API نه SELECT روی `public.ledger_accounts` دارد و نه USAGE روی `private`؛ بااین‌حال `PayoutService.accountId` مستقیماً از جدول اول می‌خواند و متدهای Transition آن توابع Schema دوم را فراخوانی می‌کنند. `TenantPool.withTenantTransaction` فقط `app.tenant_id` را تنظیم می‌کند و PayoutService مقدار `app.product_id` را تنظیم می‌کند. هیچ Composition Runtime مشخصی پیدا نشد که اثبات کند Runner جداگانه هویت/Role و Capability خواندن لازم را برقرار می‌کند. بنابراین مسیر دیتابیسی PayoutService هنوز اثبات نشده و با LOGIN مشترک آزموده‌شده رد خواهد شد. برای کارکردن آن، `lottorito_app` را به‌صورت گسترده ارتقا ندهید.

اجرای اصلاح‌شدهٔ CI با شناسه [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549) روی Commit cce7f2d8924b32546c13eff4ad7e87c79e6c6d18 با ۱۹/۱۹ و صفر Skip موفق شد؛ آرتیفکت [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991)؛ SHA-256 فایل ZIP برابر 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419؛ SHA-256 فایل تست dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL 18.7 / Node 26.13.0 / npm 11.20.0. اجرای اولیه فقط به‌دلیل تلاش برای Schema Resolution در Session محدود هنگام Introspection مجوزها شکست خورد؛ تست اصلاح‌شده Metadata مجوز را از اتصال Admin می‌خواند و LOGIN واقعی را جداگانه می‌آزماید.
