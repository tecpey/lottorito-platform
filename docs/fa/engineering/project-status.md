# وضعیت واقعی پروژه و نقطه ادامه کار

**شناسه:** LOT-OPS-001 | **نسخه:** ۲.۰.۱۸ | **وضعیت:** خط مبنای تأییدشده و در حال نگهداری | **بازبینی:** ۲۰۲۶-۱۱-۲۸

- مخزن tecpey/lottorito-platform؛ شاخه پیش‌فرض main؛ سطح دسترسی Public طبق تصمیم مالک.
- در تاریخ ۲۰۲۶-۱۱-۲۴، PRهای ۱۹ تا ۲۵، ۲۷ تا ۳۶، ۳۹، ۴۲، ۴۵ و ۴۶ به‌صورت تغییرات Open/Draft هستند. PR شماره ۴۵ نسخه بازسازی‌شده آزمایش Credential/Pool هر Tenant بر مبنای آخرین Head مربوط به PR شماره ۴۲ است؛ PR شماره ۴۳ بدون Merge بسته شده است. PR شماره ۴۲ برای جداسازی Data Planeهای ثانویه روی PR شماره ۳۹ قرار دارد؛ PR شماره ۳۹ برای Support روی PR شماره ۳۶ قرار دارد. PR شماره ۳۷ پس از انشعاب تاریخچه شاخه Support به‌عنوان مورد جایگزین‌شده بسته شد؛ PR شماره ۳۹ از آخرین Head مربوط به PR شماره ۳۶ دوباره ساخته شده و آزمایش فعال Support است. زنجیره مستندات/محصول موردنظر چنین است: ۱۹ ← ۲۰ ← ۲۱ ← ۲۲ ← ۲۳ ← ۲۴ ← ۲۵ ← ۲۷ ← ۲۸ ← ۲۹ ← ۳۰ ← ۳۱ ← ۳۲ ← ۳۳ ← ۳۴ ← ۳۵ ← ۳۶ ← ۳۹ ← ۴۲ ← ۴۵ ← ۴۶. PR شماره ۲۶ یک شاخه مستقل Open/Draft بر مبنای main است و با فایل‌های حاکمیتی مشترک هم‌پوشانی دارد؛ پیش از ادغام باید با زنجیره اصلی تطبیق داده شود. هیچ‌یک از PRهای این زنجیره Merge نشده‌اند.
- PR شماره ۲۵ شش Commit از آخرین Head مربوط به PR شماره ۲۴ عقب است؛ PRهای ۲۷ تا ۳۵ این ancestry قدیمی را به ارث می‌برند. PR شماره ۲۸ پیشنهادهای B2B2C، IAM و داشبورد، PR شماره ۲۹ LOT-WALLET-001، PR شماره ۳۰ LOT-PAYMENT-001، PR شماره ۳۱ LOT-PAYOUT-001، PR شماره ۳۲ LOT-B2C-PRD-001 و PR شماره ۳۳ LOT-API-PLATFORM-001 را بر مبنای زنجیره قبلی اضافه می‌کنند؛ PR شماره ۳۴ LOT-AFFILIATE-API-001 را بر مبنای #۳۳ و PR شماره ۳۵ LOT-CUSTOMER-PILOT-001 را بر مبنای #۳۴ اضافه می‌کند؛ PR شماره ۳۵ محدوده مشتری RaidenBet را به دو ماژول Advanced Affiliate & Agent و Live Chat Widget محدود می‌کند. پیش از بررسی Merge، زنجیره بالادستی باید همگام و CI دوباره اجرا شود. این Snapshot تاریخ‌دار است؛ Metadata زنده PR مرجع نهایی است.
- هیچ برنامه Runtime عملیاتی، Schema/Migration فیزیکی Production، اتصال Provider، Certification سندباکس، محاسبه کمیسیون، ثبت مالی/پرداخت با پول واقعی، تست نفوذ یا Deploy Production تأیید نشده است. P-01/P-02/P-03 آزمایش‌های ساختگی‌اند و فقط شواهد CI مشخص‌شده در ادامه را دارند؛ این‌ها قابلیت Production نیستند. P-04 تا زمان CI تأییدنشده باقی می‌ماند.
- فایل scripts/check_docs.py و Workflow با مسیر .github/workflows/docs-governance.yml برای کنترل ساختاری جفت فایل‌های دوزبانه/شناسه‌ها، عنوان سطح اول، Metadata نسخه/وضعیت و لینک‌های محلی اضافه شده‌اند. اجرای اول تفاوت معتبر پسوند EN/FA در شناسه دو فهرست را آشکار کرد؛ نرمال‌سازی اضافه شد و Workflow حاکمیت مستندات روی Head شماره 78e47168e67b14ccc2be9df7ceae79fbf56eb59e با موفقیت گذشت (Run شماره 45345429559). این نتیجه فقط ساختار و لینک‌های محلی را اعتبارسنجی می‌کند، نه هم‌ارزی معنایی ترجمه.
- Workflow حاکمیت مستندات روی Head شماره 71b527be77f8df03cb179c378a020c58716c4e7c موفق شده است (Run شماره 45347911477): تعداد ۲۱ جفت Markdown و ۴۷ لینک محلی، همراه با کنترل عنوان و Metadata نسخه/وضعیت، بررسی شدند. این اعتبارسنجی ساختاری است؛ هم‌ارزی معنایی فارسی و انگلیسی همچنان به بازبینی انسانی نیاز دارد.

## خط مبنای مستندات
شاخه docs/agent-ready-foundation-v1 مراجع دوزبانه پیشنهادی زیر را دارد:
- LOT-AGENT-001: راهنمای عملیاتی کم‌Context برای ایجنت‌ها.
- LOT-ADR-REG-001: دفتر مرجع اختیار تصمیم و تصمیم‌های حل‌نشده.
- LOT-LOTTERY-001 و LOT-LOTINT-001: PRD کشف Lottery و قرارداد چرخه عمر مستقل از Provider.
- LOT-DOM-001، LOT-TEN-001 و LOT-EVENT-001: مدل دامنه، جداسازی Tenant و قرارداد رویداد canonical.
- LOT-FIN-POST-001: ثبت مالی، مالکیت حساب، معنای وضعیت‌های موجودی و تطبیق پیشنهادی.
- LOT-SEC-TM-001: مدل تهدید سامانه و ماتریس حداقل راستی‌آزمایی امنیت.
- LOT-API-001: قرارداد پیشنهادی Resource، مجوزدهی، خطا، Pagination، Idempotency و Webhook.
- LOT-TECH-ADR-001: چارچوب پیشنهادی تصمیم فناوری، استقرار، قابلیت اطمینان، Observability و چرخه داده؛ بدون تصویب Stack/Provider.
- LOT-QA-001: سناریوهای کیفی قابل‌اندازه‌گیری، ناورداهای سراسری، راهبرد شواهد و دروازه انتشار پیشنهادی؛ آستانه‌های عددی تعیین‌نشده‌اند.
- LOT-PROT-001: برنامه پیشنهادی هشت Prototype همراه معیار Pass/Fail و قالب شواهد؛ اجرای هیچ Prototype تأیید نشده است.
- LOT-I18N-001: هدف عرضه ۱۲زبانه به دستور مالک (فهرست ده‌زبانه پیشنهادی) با دروازه کیفیت برابر محصول/محتوا/پشتیبانی؛ پیاده‌سازی Locale تأیید نشده است.
- LOT-COMMS-001: معماری پیشنهادی Live Chat و ارتباط چندزبانه با مشتری؛ Provider/Runtime تأیید نشده است.
- LOT-GROWTH-001: گردش پیشنهادی محتوای چندزبانه، SEO/GEO/AEO و اتوماسیون کانال؛ اتصال انتشار تأیید نشده است.
- LOT-NOTIF-001: معماری پیشنهادی اعلان هوشمند تحت Policy؛ Runtime/Provider اعلان تأیید نشده است. Source اعلان TecPey به‌عنوان مرجع بررسی شد: ایجاد تحت Policy، Outbox تراکنشی، محافظت Replay و ایمنی متن Runtime الگوهای مفیدی‌اند؛ Pilot آن با محدودیت in-app، فقط fa/en، تک‌مستاجری و شمارش صرفاً تحویل‌شده برای Lottorito آماده نیست.
- LOT-PROVIDER-EVAL-001: استاندارد پیشنهادی بین‌محصولی برای ارزیابی Provider، شواهد، RFI، دروازه‌های سخت، تست کنترل‌شده و ثبت تأیید؛ هیچ Providerی با آن انتخاب یا تأیید نشده است.

اسناد مالی، امنیت، API و فناوری/استقرار پیشنهادند؛ سیاست مصوب یا کنترل پیاده‌سازی‌شده نیستند. LOT-TECH-ADR-001 معماری، دیتابیس، صف/Workflow، میزبانی، Observability، بازیابی، امنیت و معیارهای Residency را مقایسه می‌کند. این سند هیچ Stack یا Vendor را تصویب نمی‌کند.

- **LOT-PLATFORM-001:** معماری پیشنهادی یکپارچه B2B2C شامل Tenant اختصاصی B2C، Operator، White-Label، Affiliate/Agent، داشبوردهای نقش‌محور، Wallet/Ledger، واریز/برداشت، Adapter پرداخت، Chat/Widget، امنیت و بسته‌های کاری؛ هیچ‌کدام به‌عنوان Runtime پیاده‌سازی‌شده تأیید نشده‌اند.

- **LOT-IAM-TENANT-001:** قرارداد پیشنهادی Tenant/هویت/Membership/مجوزدهی با ۱۷ بخش، ماتریس دسترسی نقش/Workspace، چرخه عمر، اصول جداسازی و ۱۲ سناریوی تهدید/تست؛ نه سرویس IAM یا جداسازی Tenant پیاده‌سازی‌شده.

- **LOT-DASH-001:** طرح پیشنهادی Workspaceهای نقش‌محور با ۱۲ بخش، تجربه‌های تفصیلی Platform/Tenant/White-Label/Affiliate/پشتیبانی/مالی/انطباق/B2C، حاکمیت KPI و ۱۲ تست پذیرش؛ هیچ پیاده‌سازی داشبوردی ادعا نمی‌شود.
- **LOT-WALLET-001:** قرارداد پیشنهادی دامنه Wallet شامل مالکیت/کلاس‌ها، واحدهای نوع‌دار، Projection موجودی، Hold، انتقال، مرز دفترکل، مجوزدهی و ۱۵ سناریوی تست خصمانه؛ Custody، Stored Value، پرداخت، انتقال، برداشت یا Runtime کیف پول را تصویب نمی‌کند.
- **LOT-PAYMENT-001:** قرارداد پیشنهادی ارکستراسیون پرداخت مستقل از Provider شامل Intent/Attempt، جداسازی Merchant و Tenant، Adapter، اعتماد Webhook، Idempotency، Routing، Refund، Settlement و Reconciliation؛ هیچ Provider، حساب Merchant، مجوز، Runtime پرداخت یا جریان پول واقعی تصویب نشده است.
- **LOT-PAYOUT-001:** قرارداد پیشنهادی پرداخت خروجی که برداشت مشتری، پرداخت کمیسیون Affiliate/Agent، پرداخت جایزه Lottery و حرکت خزانه را جدا می‌کند؛ Verification ذی‌نفع، Reservation، Maker-checker، اجرای Provider، نتیجه مبهم، Return و Reconciliation را پوشش می‌دهد؛ Custody، بانکداری، Runtime پرداخت خروجی یا پرداخت پول واقعی تصویب نشده است.
- **LOT-B2C-PRD-001:** نیازمندی‌های محصول پیشنهادی برای Tenant اختصاصی First-Party B2C با مصرف ماژول‌های مشترک تأییدشده از طریق قراردادهای یکسان؛ شامل گردش مشتری، Gateهای Entitlement/حوزه قضایی، Wallet، Payment، Payout، Chat، پشتیبانی، اعلان، بومی‌سازی، حریم خصوصی، دسترس‌پذیری و ۲۰ سناریوی پذیرش. هیچ Launch یا Runtime اپ B2C ادعا نمی‌شود.
- **LOT-API-PLATFORM-001:** قرارداد پیشنهادی API Platform و تجربه توسعه‌دهنده که LOT-API-001/LOT-EVENT-001 را با Control/Data Plane، ثبت App/Client، کاتالوگ Entitlement، چرخه Credential، Webhook Subscription، تولید SDK، Developer Portal، Sandbox ایزوله، Metering/Quota و حاکمیت چرخه عمر گسترش می‌دهد. هیچ Gateway، Portal، SDK، Sandbox یا دسترسی API Production ادعا نمی‌شود.
- **LOT-CUSTOMER-PILOT-001:** محدوده مشتری اولیه RaidenBet به دستور مالک و برنامه پیشنهادی تحویل/پذیرش Advanced Affiliate & Agent به‌همراه Live Chat Widget؛ بازبینی مشتری پیش از اتصال کنترل‌شده API را تعریف می‌کند و قرارداد، API مشتری، Sandbox، پیاده‌سازی یا تأیید Production را اثبات نمی‌کند.
- **LOT-AFFILIATE-API-001:** فهرست قابلیت API پیشنهادی و مستقل از Provider برای Program، Membership، سلسله‌مراتب، Campaign، Referral Link، Attribution، دریافت Event شریک، Statement کمیسیون و گزارش Affiliate/Agent. تغییرات مالی در دامنه Wallet/Ledger/Payment/Payout باقی می‌مانند؛ هیچ شریک، فرمول تجاری، Endpoint یا اتصالی تصویب نشده است.

## محدوده مشتری اولیه به دستور مالک

- **RaidenBet مشتری اولیه** دقیقاً برای دو ماژول Advanced Affiliate & Agent و Live Chat Widget است. این توضیح مالک، عبارت تاریخی LDR-014 را که RaidenBet را صرفاً شریک احتمالی Affiliate می‌دانست، جایگزین می‌کند؛ مرجع فعلی LDR-045 است.
- مشتری فقط دو ماژول تأییدشده را دریافت می‌کند، نه کل پلتفرم Lottorito یا Lottery/Casino/Sportsbook/E-Gaming. اسکریپت موجود مشتری تحت کنترل خود او باقی می‌ماند و قرار است پس از بازبینی و تأیید صریح قرارداد تحویل توسط تیم فنی/پشتیبانی، از طریق API نسخه‌بندی‌شده و کنترل‌شده متصل شود.
- LOT-CUSTOMER-PILOT-001 محدوده مشتری و برنامه پیشنهادی بازبینی، بسته تحویل API/Widget، Sandbox، پذیرش و دروازه Production را ثبت می‌کند. API مشتری، شخصیت حقوقی، حوزه قضایی، Sandbox، Credential، قرارداد تجاری و سازگاری فنی هنوز راستی‌آزمایی نشده‌اند. دسترسی به دیتابیس/کد منبع فرض نشده است.
- این مورد دستور مالک و خط مبنای برنامه‌ریزی است؛ نه مدرک شرایط تجاری امضاشده، پیاده‌سازی، پذیرش مشتری یا مجوز Production.

## آزمایش اجرایی جاری
- PR شماره ۳۶، [آزمایش جداسازی Tenant در P-01](https://github.com/tecpey/lottorito-platform/pull/36)، یک Draft باز است که مستقیماً روی PR شماره ۳۵ قرار گرفته است. شاخه: spike/p01-tenant-isolation. برای SHA معتبر، Metadata زنده PR را دوباره بخوانید.
- یک برش آزمایشی و دورریختنی با HTTP در Node.js و PostgreSQL RLS وجود دارد که شامل Tenantهای ساختگی، Principal آزمایشی با Context سمت سرور، Context تراکنش‌محور، Role اجرایی با حداقل مجوز و تست‌های یکپارچه‌سازی برای جعل Tenant، دسترسی بین Tenantها و استفاده مجدد از Connection Pool است.
- نسخه‌های کاندید آزمایش Node.js 26.13.0، PostgreSQL 18.7 و node-postgres 8.23.1 هستند؛ این نسخه‌ها ورودی آزمایش‌اند و تصمیم فناوری پذیرفته‌شده نیستند.
- اجرای GitHub Actions با شناسه [45412556456](https://github.com/tecpey/lottorito-platform/actions/runs/45412556456) روی Node.js 26.13.0 و PostgreSQL 18.7، با Lockfile ثبت‌شده و Actionهای Pin‌شده با SHA، موفق شد: ۲۰ تست موفق، صفر شکست و صفر تست Skip‌شده روی Head کد `f53caa4e801c9eeed94dfe706e03c6dfcf02a660`. علاوه بر تست‌های HTTP/RLS و Async Outbox/Dispatcher/Envelope امضاشده Ed25519، این برش Roleهای LOGIN مستقل Tenant متصل به `session_user` دیتابیس را برای Records، Membership و Jobs مقایسه می‌کند؛ جعل GUC، SET ROLE/SET SESSION AUTHORIZATION بین Tenantها، خواندن Identity Map و Write بین Tenantها در این مدل رد می‌شود. مالک NOLOGIN/غیر BYPASSRLS تابع SECURITY DEFINER و search_path ثابت نیز با تلاش Shadow کردن Temporary Schema بررسی شده‌اند؛ یک تست دو اتصالی Deterministic نیز اثبات می‌کند لغو Membership پشت قفل `FOR SHARE` درخواست در حال اجرا منتظر می‌ماند. اجرای محلی در این محیط انجام نشده است. تست Red-Team محدودیت اعتماد GUC در Role مشترک را صریحاً تأیید می‌کند؛ Credential Broker و مقیاس‌پذیری Poolهای مستقل هنوز آزمایش نشده‌اند.
- وضعیت کلی P-01 همچنان جزئی/نامعین است: PR شماره ۳۹ یک برش ساختگی برای Grant پشتیبانی فقط‌خواندنی و Audit فقط‌افزودنی اضافه می‌کند. آخرین اجرای CI با شناسه [45418177150](https://github.com/tecpey/lottorito-platform/actions/runs/45418177150) روی Head با شناسه `d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb`، ۲۶ تست موفق داشته و Subject/Tenant/Scope/Expiry/Revocation، ثبت Audit رد، مجوزهای Role، منع دسترسی به Payload و Serialization قفل ردیف Grant را بررسی می‌کند. Credential Broker امن و مقیاس Poolهای مستقل، آزمون Race در سطح Endpoint و تزریق خطا، حداقل‌سازی Metadata پشتیبانی، رفتار Provider واقعی برای Cache/Object/Search/Warehouse، Cache Invalidation/TTL، CDN/Signed URL، تحویل Export، Credential Broker عملیاتی و مقیاس Pool در سطح Fleet، Race/Failure Injection در سطح Endpoint، حداقل‌سازی Metadata پشتیبانی، رفتار Provider واقعی Cache/Object/Search/Warehouse، Cache Invalidation/TTL، CDN/Signed URL، تحویل Export، Credential Rotation، PgBouncer، سیاست TLS، بار، Failover و Recovery هنوز آزمایش نشده‌اند.

## موارد تأییدنشده
هیچ برنامه Production، Schema/Migration فیزیکی Production، اتصال API Provider، Certification سندباکس، Ledger عملیاتی، محاسبه کمیسیون، پرداخت، تست نفوذ یا Deploy عملیاتی تأیید نشده است. برش اجرایی موقت P-01 در PR شماره ۳۶، ۲۰ تست CI موفق داشته است. PR تکمیلی Support شماره ۳۹ در اجرای [45418177150](https://github.com/tecpey/lottorito-platform/actions/runs/45418177150) روی Head کد `d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb` تعداد ۲۶ تست موفق داشته است. PR شماره ۴۲ برای Data Planeهای ثانویه در اجرای [45422429667](https://github.com/tecpey/lottorito-platform/actions/runs/45422429667) روی Head با شناسه `82fda92768e2f57b987e5005d63fd56b3de10c91`، ۳۰ تست موفق، صفر شکست و صفر تست Skip‌شده داشته و قرارداد Cache/Object/Search و RLS گزارش‌گیری را بررسی می‌کند. اجرای Documentation Governance با شناسه [45422429766](https://github.com/tecpey/lottorito-platform/actions/runs/45422429766) نیز روی همین Head موفق بوده است. آزمایش تکمیلی Credential/Pool در PR شماره ۴۵ پس از بستن PR قدیمی شماره ۴۳ بدون Merge، بر مبنای آخرین Head مربوط به PR شماره ۴۲ بازسازی شد. اجرای Integration با شناسه [45424792886](https://github.com/tecpey/lottorito-platform/actions/runs/45424792886) روی Head کد `153fc8974c9c620acd8d509afdea0341669e5c` با ۴۰ تست موفق، صفر شکست و صفر Skip همراه بود؛ اجرای Documentation Governance با شناسه [45424793114](https://github.com/tecpey/lottorito-platform/actions/runs/45424793114) نیز موفق شد. PR همچنان Draft و Mergeنشده است. این‌ها آزمایش‌های ساختگی‌اند، نه نرم‌افزار Production؛ محدوده کامل P-01 همچنان جزئی/نامعین است. آزمایش ثبت Ledger در P-02 و PR شماره ۴۶ در اجرای [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) روی Head کد `76d1f421ecdf8e921c7e8a116e2c23dcdaef4b7b` با ۲۵ تست موفق، صفر شکست و صفر Skip همراه بود؛ اجرای Documentation Governance با شناسه [45466918755](https://github.com/tecpey/lottorito-platform/actions/runs/45466918755) نیز موفق شد. Job مربوط به P-02 از PostgreSQL 18.7، Node.js 26.13.0 و `npm ci` با Lockfile ثبت‌شده استفاده کرد؛ Log اجرای CI موفقیت هر ۲۵ تست Integration نام‌گذاری‌شده را نشان می‌دهد. PR همچنان Draft، باز و Mergeنشده است. این برش ساختگی، Effect مالی تغییرناپذیر را از Aliasهای تغییرناپذیر Request Key جدا می‌کند، استفاده مجدد Alias پذیرفته‌شده برای Effect دیگر را رد می‌کند، effect_id را در Outbox منتشر می‌کند و همگرایی Duplicate هم‌زمان، Rollback محتوای ناسازگار، RLS و کنترل مالکیت/Search Path/مجوزهای SECURITY DEFINER را آزمایش می‌کند. P-02 همچنان فقط Invariantهای ثبت Journal ساختگی را آزمایش می‌کند و سیاست کمیسیون/NGR، Wallet، Reversal، پرداخت، تبدیل FX، تطبیق بیرونی یا صحت حسابداری Production را اثبات نمی‌کند. Documentation Governance CI وجود دارد و روی برخی Headهای PR کنترل ساختاری موفق داشته است؛ این کنترل هم‌ارزی معنایی فارسی/انگلیسی، رفتار Runtime، صلاحیت قانونی یا امنیت را اثبات نمی‌کند.

PR شماره ۵۰ مربوط به تحویل Outbox در P-03، به‌صورت Draft و روی PR شماره ۴۶ مربوط به P-02 قرار دارد. برش ساختگی فعلی، رویداد منبع تغییرناپذیر را از وضعیت تحویل تغییرپذیر جدا می‌کند؛ از توابع SECURITY DEFINER محدود به Tenant و FORCE RLS استفاده می‌کند؛ Claim را با SKIP LOCKED و Lease Token منقضی‌شونده انجام می‌دهد؛ تأیید Worker قدیمی را Fence می‌کند؛ Retry محدود و Dead-letter دارد؛ و Inbox تغییرناپذیر Consumer را با Deduplication اتمیک اثر ساختگی به‌کار می‌گیرد. معنای تحویل عمداً At-least-once و پنجره Crash بین Publish و Ack است؛ هیچ ادعای Exactly-once یا دوام Broker واقعی مطرح نیست. اجرای Integration در P-03 با شناسه [45468686909](https://github.com/tecpey/lottorito-platform/actions/runs/45468686909) روی Head کد `a52e8c248e4a2dbc7e9e88eeb6f71b96ec3f8b02`، ۱۰ تست موفق، صفر شکست و صفر Skip داشت؛ اجرای Documentation Governance با شناسه [45468686901](https://github.com/tecpey/lottorito-platform/actions/runs/45468686901) نیز روی همان Head موفق شد. Workflow از PostgreSQL 18.7، Node.js 26.13.0 و npm ci با Lockfile ثبت‌شده استفاده کرد. PR شماره ۵۰ همچنان Draft، باز و Mergeنشده است. Broker بیرونی، Provider، اختیار Relay سراسری بین Tenantها، Retention/Replay عملیاتی یا SLO Production تصویب نشده است.

## قواعد ادامه کار
۱. AGENTS.md و این سند را بخوان.
۲. نسخه فارسی و انگلیسی اسناد canonical مرتبط را بخوان.
۳. پیش از تغییر، Head جاری PR، فایل‌های تغییرکرده، ancestry شاخه، وضعیت‌ها و درخت مخزن را بررسی کن.
۴. پیش از ساخت فایل یا Issue، کار موجود را جست‌وجو کن.
۵. پیشنهاد، دستور مالک، تصمیم، پیاده‌سازی و شواهد را از هم جدا نگه دار.
۶. هر دو زبان را در یک تغییر به‌روزرسانی و لینک، شناسه، هم‌ارزی و محدوده را اعتبارسنجی کن.
۷. بدون مجوز صریح مالک Merge، Deploy، تغییر تنظیمات یا عملیات مخرب انجام نده.

## توالی تاریخی — جایگزین‌شده با P-10 در ۲۰۲۶-۱۱-۲۶
۱. آزمایش ساختگی P-03D برای اتصال Provider Inbox به Ledger را اجرا و سپس شکاف‌های باقی‌مانده P-01/P-02 را با شواهد پذیرش صریح ببند.
۲. ماتریس کامل شواهد P-01 تا P-08 را تطبیق بده؛ Ancestry شاخه‌های موازی (از جمله Export/Pool در P-01 و Provider/Outbox در P-03) را حل کن و LOT-QA-001 را با محصول، مهندسی/SRE، امنیت، مالی، حقوقی/حریم خصوصی و مالک بازبینی کن؛ پروفایل بار و آستانه‌ها فقط با مالک پاسخ‌گو تصویب شوند.
۳. خط مبنای مالی، مدل تهدید و API را با مالک و متخصصان دامنه بازبینی کن.
۴. LOT-TECH-ADR-001 و LOT-PROT-001 را بازبینی کن؛ تصمیم فناوری فقط پس از بسته‌شدن شکاف‌های P-01/P-02/P-03 و بازبینی ماتریس شواهد گرفته شود.
۵. کنترل مستندات را با اعتبارسنجی Metadata و بازبینی انسانی هم‌ارزی معنایی توسعه بده؛ CI فعلی فقط جفت مسیر، شناسه و لینک محلی را بررسی می‌کند.
۶. سبد ۱۲زبانه و گونه‌های Locale را بازبینی و تصویب کن؛ سپس پوشش بازبین بومی و دروازه‌های کیفیت را تعریف کن.
۷. Policyهای Live Chat، اتوماسیون محتوا/کانال و اعلان هوشمند را بازبینی کن؛ Provider و قراردادهای اتصال را بدون فعال‌سازی کمپین ارزیابی کن.
۸. LOT-PROVIDER-EVAL-001 را با مالک پاسخ‌گو و بازبینان حقوقی/انطباق، امنیت، مالی، محصول و مهندسی بازبینی و تصویب کن؛ وزن‌های پیشنهادی پیش از هر خرید الزام‌آور تأیید شوند.
۹. استاندارد را ابتدا برای یک واحد تصمیم مشخص پایلوت Affiliate و یک واحد تحقیق مستقل Lottery اعمال کن؛ پیش از RFI یا تست، حوزه قضایی و مدل عملیاتی روشن شود.
۱۰. LOT-GAMING-STRATEGY-001 را به‌عنوان افق آینده بازبینی کن؛ RFIهای Sportsbook، Live Casino و RNG/E-Gaming فقط پس از اولویت‌های Affiliate و Lottery و با دروازه‌های مستقل حوزه قضایی، Provider، مالی، امنیت و Certification اجرا شوند.
۱۱. معماری بین‌محصولی و دروازه‌های انتشار اختصاصی هر محصول را تکمیل کن.
۱۲. جهت Wallet را در LOT-WALLET-001 تفکیک کن؛ پیش از هر پیاده‌سازی، مالکیت، کلاس واحد، نگاشت حسابداری و رفتار حقوقی روشن شود.
۱۳. ارکستراسیون پرداخت (LOT-PAYMENT-001) و کنترل برداشت/پرداخت خروجی (LOT-PAYOUT-001) را به‌عنوان دامنه‌های مستقل و مستقل از Provider مشخص کن؛ Credit کیف پول، مجوز پرداخت، Settlement و Payout را در یک State Machine ادغام نکن.
۱۴. صلاحیت پرداخت هر محصول و کنترل خزانه/تأمین را از طریق LOT-PAYOUT-001 مشخص کن؛ برداشت یا پرداخت خروجی پیش از تأیید حوزه قضایی، بدهی، Provider، ذی‌نفع و منبع وجه فعال نشود.
۱۵. LOT-B2C-PRD-001 را با مالک/محصول/حقوقی/مالی/امنیت/حریم خصوصی/دسترس‌پذیری/عملیات بازبینی کن؛ Tenant اختصاصی، ماژول‌های واجد شرایط مرحله‌ای و گردش‌های مشتری پیش از پیاده‌سازی تصویب شوند.
۱۶. LOT-API-PLATFORM-001 را با معماری/امنیت/مالی/حقوقی/عملیات بازبینی کن؛ مخاطبان API، مدل App/Credential، Sandbox، Webhook و دروازه چرخه عمر پیش از ساخت Developer Portal یا انتشار API تصویب شوند.
۱۷. LOT-AFFILIATE-API-001 را با قرارداد و Sandbox واقعی شریک پایلوت تطبیق بده؛ Allowlist محدود Event/Resource و معنای Attribution/Commission پیش از پیاده‌سازی Adapter یا ارائه API Production تصویب شود.
۱۸. فقط پس از تصمیم‌ها، ایجاد اسکلت پلتفرم و پیاده‌سازی Vertical Sliceهای مستقل همراه تست.

## تصمیم‌های موردنیاز مالک
شخصیت حقوقی و مدل عملیاتی؛ حوزه قضایی اولیه؛ Provider و منبع حقیقت؛ اعتبار نمونه ۱۰۰ دلاری Agent؛ کمیسیون/NGR و پیشرفت شبکه؛ نگاشت حساب و تأمین/نگهداری وجه؛ مجوز پرداخت؛ انتخاب فناوری و استقرار؛ محل و مدت نگهداری داده؛ فایل رسمی لوگو.

## انضباط شواهد
این سند خلاصه بازبینی مخزن است، نه ممیزی بیرونی. پیش از اتکا به Head SHA یا وضعیت CI، Metadata و وضعیت Commit جاری را دوباره دریافت کن.


## Snapshot تاریخی نقطه ادامه — ۲۰۲۶-۱۱-۲۴ (با تطبیق ۲۰۲۶-۱۱-۲۵ جایگزین شده است)

زنجیره فنی تأییدشده فعلی P-01 PR شماره ۴۵ ← P-02 PR شماره ۴۶ ← P-03 PR شماره ۵۰ است. همه Draft، باز و Mergeنشده‌اند. اجرای P-01 با شناسه [45425284220](https://github.com/tecpey/lottorito-platform/actions/runs/45425284220) تعداد ۴۰ تست موفق؛ اجرای P-02 با شناسه [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) تعداد ۲۵ تست موفق؛ و اجرای P-03 با شناسه [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) تعداد ۱۰ تست موفق داشته است. Documentation Governance با شناسه [45469171778](https://github.com/tecpey/lottorito-platform/actions/runs/45469171778) روی Head مربوط به P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 موفق بوده است. P-04 به‌صورت PR شماره ۵۱ در وضعیت Draft روی شاخه spike/p04-schema-evolution و روی P-03 قرار دارد. اجرای Integration با شناسه [45471750215](https://github.com/tecpey/lottorito-platform/actions/runs/45471750215) روی Head کد 15c536e5be2f61b1805191f5977a46b17eaf1971، ۷ تست موفق، صفر شکست و صفر Skip داشته است؛ Documentation Governance با شناسه [45471750133](https://github.com/tecpey/lottorito-platform/actions/runs/45471750133) نیز روی همان Head موفق بوده است. PR همچنان باز، Mergeنشده و فقط آزمایش ساختگی است. بدون تأیید صریح مالک، Merge، Deploy، Migration مخرب Contract یا تغییر main انجام نشود. PRهای ۴۸ و ۴۹ همچنان کارهای جداگانه Export/Pool در P-01 هستند و پیش از ادغام به تطبیق Ancestry و CI نیاز دارند.

## نقطه ادامه و شواهد جاری — ۲۰۲۶-۱۱-۲۵

- PR شماره ۶۰ مربوط به P-03C همچنان Draft، باز و Mergeنشده و بر مبنای Head مربوط به PR شماره ۵۰ در P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 است؛ Head خود P-03C برابر 32b34f4c7c67b12874cdf6a14a2788d9a2f4c6dc است. Integration با شناسه [45576594884](https://github.com/tecpey/lottorito-platform/actions/runs/45576594884) تعداد ۱۵ تست موفق داشته و Documentation Governance با شناسه [45576594868](https://github.com/tecpey/lottorito-platform/actions/runs/45576594868) موفق شده است.
- PR شماره ۶۱ مربوط به P-03D روی PR شماره ۶۰ قرار دارد و همچنان Draft، باز و Mergeنشده است. Head دقیق فعلی: b75a2e128c4289f18366a52bbb50c07f6b62c136. اجرای P-02 با شناسه [45620428866](https://github.com/tecpey/lottorito-platform/actions/runs/45620428866) تعداد ۲۵ تست موفق؛ اجرای ترکیبی P-03C/P-03D با شناسه [45620428553](https://github.com/tecpey/lottorito-platform/actions/runs/45620428553) تعداد ۱۵ از ۱۵ تست P-03C و ۲۲ از ۲۲ تست P-03D را گذرانده است (۳۷ تست، صفر شکست و صفر Skip)؛ Documentation Governance با شناسه [45620428404](https://github.com/tecpey/lottorito-platform/actions/runs/45620428404) نیز روی همان Head دقیق موفق شده است.
- تست‌های Regression افزوده‌شده P-03D، Marker ناقص Processed، عبور Attempt Count از حد مجاز، Base64 غیر Canonical و پیکربندی نامعتبر Replay Window/Body Size را رد می‌کنند. Constraintهای دیتابیس اکنون الزام می‌کنند processed_at و journal_id فقط در وضعیت Processed هر دو مقدار داشته باشند و attempt_count از max_attempts بیشتر نشود.
- PR شماره ۵۱ مربوط به P-04 همچنان بر مبنای PR شماره ۵۰ در P-03 است، نه #۶۰/#۶۱. Head فعلی 016695c0b8b6f06fb91c563338f1e0fd6d928f72 است؛ Integration با شناسه [45620775017](https://github.com/tecpey/lottorito-platform/actions/runs/45620775017) هر ۸ تست را موفق گذرانده و Documentation Governance با شناسه [45620774995](https://github.com/tecpey/lottorito-platform/actions/runs/45620774995) موفق شده است.
- PRهای ۵۱ تا ۵۹ یک زنجیره مستقل P-04 تا P-08 تشکیل می‌دهند که از Head مشترک P-03 یعنی 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5 از خانواده P-03C/P-03D منشعب شده‌اند. P-04 دیتابیس و Schema موقت مستقل خود را دارد و Schemaهای P-02/P-03 را Import نمی‌کند، اما فایل‌های حاکمیتی و وضعیت مشترک هم‌پوشانی دارند. Ancestry شاخه‌ها و مستندات مشترک را آگاهانه تطبیق بده؛ Base را کورکورانه تغییر نده و Rebase نکن. دروازه بعدی، اجرای Regression یکپارچه P-02/P-03C/P-03D/P-04 تا P-08 روی یک Candidate واحد است.
- PR شماره ۴۱ یک Fixture قدیمی Provider Event با مدل متفاوت P-02 است؛ فقط ورودی تحقیق است و نباید مدل Tenant/Product مبتنی بر GUC مشترک آن وارد مدل هویت فعلی مشتق‌شده از session_user شود.
- هیچ Merge، تغییر main، Provider عملیاتی، KMS، انتقال شبکه، سیاست حسابداری، Migration مخرب یا Deploy مجاز نیست. تمام شواهد بالا فقط مربوط به آزمایش‌های ساختگی‌اند.


## ادامه جاری — راستی‌آزمایی Runtime مربوط به LOT-PAYOUT-001-BATCH-V11 (۲۰۲۶-۱۲-۲۳)

- سند دوزبانه LOT-AFFILIATE-G09-A3-001 در مسیرهای `docs/en/engineering/affiliate-g09-a3-decision-and-runtime-proof.md` و `docs/fa/engineering/affiliate-g09-a3-decision-and-runtime-proof.md` اضافه شد.
- این بسته ۱۵ مورد تصمیم صریح را در حوزه Principal/IAM، مجوزدهی، Credential، رجیستری Installation و Event/Schema، هویت رویداد، Fingerprinting، هم‌زمانی، سقف منابع، طبقه‌بندی/نگهداری/رمزنگاری داده، Audit و مرز عدم اثر مالی ثبت می‌کند. تمام موارد Proposed یا Open هستند و هیچ تأیید مالک مفروض نیست.
- مراحل اثبات ساختگی P0 تا P6 شامل ایزولاسیون Harness، مرز هویت/Tenant، Parse سخت‌گیرانه و Registry، Idempotency/Concurrency، Transaction/Crash Recovery، منابع/حریم خصوصی و اثبات صفر اثر مالی تعریف شدند.
- اثبات Runtime هنوز آغاز نشده است. شروع آن نیازمند تصویب صریح دامنه توسط مالک، تأیید ایزولاسیون توسط امنیت/عملیات و انتخاب کاندید Persistence دورریختنی با قیود تراکنشی واقعی است. ساخت Adapter شریک، Credential واقعی، فراخوانی Sandbox، ثبت مالی، Merge یا Deploy مجاز نیست.


## معماری اثبات Runtime و طراحی تست خصمانه G09-A4 — ۲۰۲۶-۱۱-۲۷

- سند دوزبانه LOT-AFFILIATE-G09-A4-001 در مسیرهای `docs/en/engineering/affiliate-g09-a4-runtime-proof-architecture.md` و `docs/fa/engineering/affiliate-g09-a4-runtime-proof-architecture.md` اضافه شد.
- طراحی شامل Harness دورریختنی صرفاً ساختگی، هفت مرز اعتماد، هشت ناوردای Persistence و ۴۷ شناسه پایدار سناریوی خصمانه در حوزه هویت، مجوز Object/Function/Property، Idempotency/Canonicalization، Parser/Schema/SSRF، حاکمیت منابع، بازیابی Transaction/Worker، حریم خصوصی/Audit و عدم اثر مالی است.
- شش Oracle مستقل تست، بسته شواهد، هشت Gate تصویب مالک/بازبین، ترتیب اجرا، شدت و شرایط توقف فوری تعریف شدند. OWASP API Security Top 10 (2023)، RFC 8785، CloudEvents و مرجع مشروط PostgreSQL صرفاً منابع طراحی‌اند و تصویب فناوری/Provider محسوب نمی‌شوند.
- هیچ Harness یا Runtime ساخته یا اجرا نشده است. اجرای A4 تا تصویب صریح دامنه/ایزولاسیون، انتخاب کاندید DB/Queue دورریختنی، پروفایل هویت تستی، Policy داده/شواهد، سقف بار و تأیید مالی/امنیت درباره عدم دسترسی مالی BLOCKED است.
- ساخت Adapter شریک، Credential واقعی، درخواست Sandbox خارجی، محاسبه کمیسیون، ثبت مالی، Merge یا Deploy مجاز نیست.

## نقطه ادامه G09-A5 (۲۰۲۶-۱۱-۲۷)
- سند دوزبانه LOT-AFFILIATE-G09-A5-001 اضافه شد. این سند ۴۷ سناریوی پایدار A4 را به مدل مستقل از فناوری برای Persistence/Atomicity، پروتکل Fencing مبتنی بر Generation، Fixture هویت ساختگی، نگاشت تزریق خطا، قرارداد تست اجرایی، Oracleهای مستقل و توالی اجرای Gateشده تبدیل می‌کند.
- هیچ DB، Queue، ارائه‌دهنده IAM، Runtime، Quota، دوره Retention یا Schema فیزیکی انتخاب نشده است. A5 صرفاً نقشه طراحی است؛ هشت Gate در A4 همچنان لازم‌اند. پیاده‌سازی و اجرای Runtime تا تصویب صریح مسدود است.
- نقشه، هویت Event منبع، کلید Idempotency درخواست و هویت اثر اقتصادی را جدا می‌کند؛ یکتایی پایدار و ایجاد اتمیک Receipt+Work را لازم می‌داند؛ پیام Queue را صرفاً اعلان بیدارباش می‌شمارد؛ و Fencing Worker قدیمی و عدم دسترسی مالی را الزام می‌کند.


## راستی‌آزمایی طراحی G09-A6 — ۲۰۲۶-۱۱-۲۷
- سند دوزبانه LOT-AFFILIATE-G09-A6-001 اضافه شد. بازبینی تأیید می‌کند هر ۴۷ شناسه پایدار A4 در نگاشت گروهی A5 حضور دارند؛ اما نگاشت گروهی معادل پوشش اجرایی در سطح تک‌تک Caseها نیست.
- نتیجه: **قبولی مشروط طراحی با یافته‌های باز**. ده یافته F01 تا F10 ثبت شد. یافته‌های F01 تا F07 مانع تصویب طراحی Runtime هستند؛ F08 تا F10 باید پیش از پذیرش گروه تست مربوطه بسته شوند.
- شفاف‌سازی‌های کلیدی: جفت اتمیک الزامی InboxReceipt + WorkItem است؛ DeliveryOutbox جدا و مشروط است و نباید آن الزام را تضعیف کند؛ برنامه Race تراکنش و Commit نامعلوم؛ اثبات صفر نوشتن Worker قدیمی؛ تصویب پروفایل هویت/Fingerprint؛ Policy بازاعتبارسنجی چرخه عمر؛ اثبات دفاع چندلایه عدم دسترسی مالی؛ پروفایل قابل‌اندازه‌گیری منابع؛ استقلال Oracle برای هر Case؛ و تصویب Policy چرخه داده.
- روی Head دقیق بررسی‌شده `e6808bda79a65c84d0dfab6e8b07094014184910`، اجرای Affiliate Contract Validation با شناسه `46060385984` (شماره ۷۳) و Documentation Governance با شناسه `46060385973` (شماره ۹۵۶) هر دو با موفقیت تکمیل شدند. این نتایج صرفاً مربوط به Workflowهای مستندات/قراردادند، نه شواهد Runtime.
- PR #76 همچنان Open/Draft است. هر هشت Gate در A4 لازم‌اند. هیچ پیاده‌سازی یا اجرای Runtime، انتخاب فروشنده، Integration شریک، عملیات مالی، Merge یا Deploy مجاز نیست.
- گام کنترل‌شده بعدی: بستن F01 تا F10 در اسناد دوزبانه، افزودن Manifest چهل‌وهفت‌ردیفی Case/Oracle و سپس اجرای مجدد CI روی Head دقیق. Runtime همچنان BLOCKED است.


## ادامه G09-A7 — ۲۰۲۶-۱۱-۲۷
- سند دوزبانه LOT-AFFILIATE-G09-A7-001 اضافه شد. Manifest در هر دو زبان شامل ۴۷ شناسه پایدار و یکتای A4 است (۶ IAM، ۷ AUTH، ۸ IDEM، ۶ PARSE، ۵ RES، ۸ DUR، ۴ DATA و ۳ FIN). خواندن خودکار مخزن، وجود ۴۷ ردیف و ۴۷ شناسه یکتا در هر فایل و ترتیب یکسان شناسه‌ها را تأیید کرد.
- هر ردیف Fixture، Stimulus قطعی، انتظار پروتکل/مجوزدهی، Assertionهای Persistence و عدم اثر مالی، Oracle/Evidence مستقل و وضعیت صریح NOT RUN یا BLOCKED مبتنی بر Policy/ADR دارد.
- پنج برنامه انتزاعی قطعی اضافه شد: Ingress تکراری هم‌زمان، نتیجه نامعلوم Commit، Fencing Worker قدیمی، ماتریس Crash جفت اتمیک و Race چرخه عمر Tenant. این‌ها قرارداد طراحی‌اند و تست اجراشده نیستند.
- جفت اتمیک پیشنهادی InboxReceipt + WorkItem است. DeliveryOutbox برای انتشار پایین‌دستی جدا و مشروط است و نمی‌تواند جای WorkItem را بگیرد. این شفاف‌سازی پیشنهادی است، نه Schema فیزیکی یا انتخاب فناوری مصوب.
- F01 آماده بازبینی مستقل است؛ F02 تا F10 تا زمان تصمیم مالک پاسخ‌گو، ADR و Evidence باز می‌مانند. هیچ Quota عددی، Retention، Vendor یا Runtime انتخاب نشده است.
- OWASP ASVS برای نگاشت آتی Requirementها روی نسخه پایدار 5.0.0 Pin شده است؛ محتوای Bleeding Edge بی‌صدا پذیرفته نمی‌شود. ادعای انطباق ASVS وجود ندارد.
- هیچ پیاده‌سازی/اجرای Runtime/Harness/DB/Queue، Integration شریک، عملیات مالی، Merge یا Deploy مجاز نیست. هر هشت Gate در A4 همچنان الزامی‌اند.


## ادامه G09-A8 — 2026-11-27
- سند دوزبانه LOT-AFFILIATE-G09-A8-001 افزوده شد. این سند **خودبازبینی خصمانه طراحی** است، نه تأیید مستقل؛ هیچ Runtime/زیرساختی اجرا یا بررسی عملیاتی نشده است.
- ۱۲ یافته جدید ثبت شد: اعتبار Lease در لحظه Mutation، Fence اثر جانبی بیرونی، منع کامل Capability مالی، Linearization چرخه عمر، استقلال Oracle، چرخه عمر Generation/Token، Reconciliation نتیجه نامعلوم Commit، منشأ/زمان/تمامیت Evidence، تعارض Retention و حذف، Interleavingهای مفقود، Amplification/Fairness منابع و هم‌ارزی معنایی دو زبان.
- هشت Subcase پیشنهادی زیر شناسه‌های اصلی A4 اضافه شد؛ ۴۷ شناسه اصلی تغییر نمی‌کنند و هیچ تستی اجرا نشده است.
- یافته‌های F01 تا F10 در A7 طبق وضعیت قبلی باز هستند. A7-F01 فقط آماده بازبینی واقعاً مستقل است و با A8 بسته نمی‌شود. A8-F01 تا A8-F12 باز هستند.
- A4-GATE-01 تا A4-GATE-08 تصویب نشده‌اند؛ اجرای Runtime/Harness/Database/Queue/IAM مسدود است. Integration شریک، عملیات مالی، Merge یا Deploy مجاز نیست.
- گام بعد: تعیین تکلیف توسط بازبین مستقل؛ حل پروتکل زمانی و اثبات منع Capability مالی؛ تکمیل ردیابی Subcaseها در A7 و ADRهای پاسخ‌گو؛ اعتبارسنجی Governance دوزبانه و CI روی Head دقیق.


## G09-A9 / ADR-001 — 2026-11-28
- سند دوزبانه LOT-AFFILIATE-G09-ADR-001 افزوده شد؛ پروتکل پیشنهادی Claim Generation پایدار برای هر WorkItem و انتقال Guardشده را تعریف می‌کند. رقابت Linearization هنگام انقضای Lease، کنترل Owner/Token احراز‌شده، ممنوعیت احیای Lease، محدودیت مرز Transaction، Reconciliation نتیجه نامعلوم Commit و Fencing در Restore/Recovery را پوشش می‌دهد.
- تمایز معنایی اصلی صریح شد: انقضای Lease فقط کار را واجد شرایط Reclaim می‌کند؛ نخستین انتقال پایدار Guardشده و سریال‌شده برنده است. انتقالی که در زمان اعتبار Lease Linearize شود، پیش از Reclaim بعدی مرتب می‌شود؛ پس از انقضا یا تغییر Generation، Worker قدیمی باید صفر Row محافظت‌شده را تغییر دهد. این قاعده به اثبات Semantics مربوط به Lock/Time/Failover در Persistence Engine آینده وابسته است و هنوز تصویب نشده.
- هشت Subcase مربوط به A8 به اسناد ردیابی A7 در هر دو زبان اضافه شد و به والدهای A4 متصل شد. تعداد Canonical در A4 همچنان ۴۷ است؛ نتایج والد و Subcase باید جداگانه گزارش شوند. همه Subcaseها NOT RUN/BLOCKED هستند.
- ADR-001 پیشنهادی است. تصمیم‌های مالک درباره زمان مرجع/Failover، Semantics Serialization در Persistence، اتمام ظرفیت Generation، مرجع Recovery Incarnation، Policy چرخه عمر و محدودیت Transaction/Worker باز هستند. هیچ DB/Queue/Vendor یا مقدار عددی انتخاب نشده.
- بازبینی مستقل همچنان لازم است. F01 تا F10 در A7 و F01 تا F12 در A8 باز هستند. هر هشت Gate در A4 تصویب نشده‌اند؛ پیاده‌سازی/اجرای Runtime/Harness/Database/Queue/IAM مسدود است. هیچ مجوز شریک، عملیات مالی، Merge یا Deploy صادر نشده است.


## G09-A10 / ADR-002 — پذیرش اتمیک و تطبیق نتیجه نامعلوم Commit (2026-11-28)
- سند دوزبانه LOT-AFFILIATE-G09-ADR-002 افزوده شد. این سند دقیقاً یک جفت پایدار InboxReceipt + WorkItem را در یک تراکنش اتمیک پیشنهاد می‌کند؛ پاسخ موفق فقط پس از Commit تأییدشده؛ UNKNOWN به‌عنوان وضعیت مستقل؛ تطبیق معتبر با هویت پایدار Event؛ Fail-closed هنگام عدم دسترسی به مرجع؛ قرنطینه Conflict و جفت ناقص؛ و مرز جداگانه و مشروط DeliveryOutbox.
- ماتریس ۱۷ موردی Crash/Concurrency/Failover (C01 تا C17)، الزامات Oracle/Evidence مستقل، گزینه‌های ردشده و تصمیم‌های باز مالک ثبت شد. همه موارد NOT RUN هستند. هیچ DB، Isolation Level، Queue، Vendor، Schema، Quota، مقدار Retention یا توپولوژی انتخاب نشده است.
- LDR-055 در هر دو دفتر تصمیم ثبت شد. ADR-002 پیشنهادی است؛ تصویب مالک و بازبینی واقعاً مستقل در انتظارند. A7-F01 تا F10 و A8-F01 تا F12 باز هستند؛ هر هشت Gate مربوط به A4 تصویب نشده‌اند. مجوز Runtime، شریک، مالی، Merge یا Deploy صادر نشده است.
- Head زنده PR #76 پیش از این Update برابر 3112f7e4db83c27c223a054db497665619df5164 بود. Workflowهای همان Head در صف بودند؛ CI باید روی Head نهایی دوباره بررسی شود. شکست قبلی Documentation Governance ناشی از نبود فیلد پایدار Document ID در دو نسخه ADR-001 بود؛ هر دو فایل اصلاح شده‌اند و این اصلاح باید در CI مربوط به Head نهایی تأیید شود.


## G09-A11 — بازبینی خصمانه طراحی ADR-002 (2026-11-28)
- سند دوزبانه LOT-AFFILIATE-G09-A11-001 برای ADR-002 نسخه ۰.۱.۰ / Head بازبینی‌شده 985cfee7ce233e6297b7de2d5d2339d8484b843e افزوده شد.
- هشت یافته ثبت شد: A11-F01 Durability Commit در Failover (بحرانی)؛ F02 Epoch مرجعیت و Fencing در برابر Split-brain (بحرانی)؛ F03 Race بین Read منفی و Commit درحال‌اجرا (بحرانی)؛ F04 Cardinality و Constraint رابطه جفت (زیاد)؛ F05 وابستگی به Fingerprint Profile/Version (زیاد)؛ F06 Idempotency محدود به Retention (بحرانی)؛ F07 دامنه Quarantine و DoS (زیاد)؛ F08 تفکیک معنای پذیرش از اجرای کار (زیاد).
- نه Subcase خصمانه پیشنهادی زیر Parentهای A4/A8 ثبت شد؛ ۴۷ شناسه Canonical در A4 تغییر نکردند. تمام Subcaseها NOT RUN هستند.
- این سند Self-review در همان جریان است و تأیید مستقل نیست. LDR-056 در هر دو Decision Register ثبت شد. ADR-002 پیشنهادی باقی می‌ماند؛ یافته‌های A7/A8 باز هستند؛ هر هشت Gate A4 تصویب‌نشده‌اند. هیچ مجوز Runtime، Database، Queue، Partner، عملیات مالی، Merge یا Deploy صادر نشده است.
- منابع تحقیق شامل راهنمای رسمی Google Spanner درباره Unknown Commit و مستندات PostgreSQL درباره HA، Replication و Durability در WAL است. هیچ Provider/فناوری انتخاب نشده است.


## G09-A12 — یکپارچه‌سازی ADR-002 نسخه ۰.۳.۰ (2026-11-28)
- موانع طراحی A11 در ADR-002 دوزبانه نسخه ۰.۳.۰ یکپارچه شدند: Authority Epoch تک‌نویسنده و Fencing Primary قدیمی؛ Durability/RPO مربوط به Commit تأییدشده؛ Dedup/Tombstone مربوط به Source Event محدود به Replay Horizon؛ Quarantine مرحله‌ای و منع Claim توسط Worker؛ و Semantics پاسخ صرفاً Acceptance.
- یافته‌های A11-F01 تا F08 در سند بازبینی دوزبانه تطبیق داده شدند. این Crosswalk همان تدوین‌گر است، نه بستن مستقل یافته‌ها. هر هشت یافته تا تصمیم مالک، بازبینی مستقل و شواهد Candidate باز هستند.
- A7 دوزبانه با ۹ Subcase مربوط به A11 و چهار Subcase تکمیلی A10 توسعه یافت؛ ۴۷ شناسه Canonical در A4 تغییر نکرده‌اند. تمام Subcaseهای افزوده NOT RUN/BLOCKED هستند.
- ADR-002 همچنان PROPOSED است. هیچ فناوری، Authority Service، Database، Queue، Runtime، شریک، عملیات مالی، Merge یا Deploy مجاز نشده است. هر هشت Gate مربوط به A4 تصویب‌نشده‌اند.
- پس از این Commitها CI دقیق Head باید دوباره بررسی شود؛ موفقیت Workflow قبلی به Head جدید منتقل نمی‌شود.

- همگام‌سازی تکمیلی: ADR-002 نسخه ۰.۳.۰ اکنون الزامات Authority Epoch، Durability/RPO، Retention Replay، Quarantine و Semantics پاسخ را در بر دارد؛ مراجع PostgreSQL درباره HA/Failover/WAL صرفاً شواهد مقایسه‌ای‌اند. هر دو نسخه A7 فارسی/انگلیسی دقیقاً ۴۷ شناسه Canonical A4 و ۲۱ Subcase توسعه‌ای یکتا دارند (۸ مورد قبلی + ۹ مورد A11 + ۴ مورد A10)؛ README هر دو زبان به سند A11 پیوند دارد. تمام موارد توسعه‌ای NOT RUN/BLOCKED باقی می‌مانند.

- اصلاح دقت ارجاع والد در A7: مورد A11-DUR-02b اکنون در هر دو زبان به‌طور صریح به A4-DUR-02 و A4-IDEM-02 متصل است؛ مجموعه Canonical چهل‌وهفت‌گانه و تعداد ۲۱ Subcase توسعه‌ای تغییری نکرده است.


## G09-A12 — بسته بازبینی مستقل ADR-002 (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A12-001 افزوده شد. بسته شامل معیار استقلال/صلاحیت، پروتکل تثبیت ورودی‌ها، Scheduleهای بازسازی خصمانه، ماتریس Evidence برای A11-F01 تا F08، موجودی Extensionهای A7 و الزامات Oracle مستقل است.
- این بسته خودِ بازبینی مستقل نیست. هنوز بازبینی‌کننده‌ای تعیین یا تأییدیه‌ای امضا نشده است؛ A11-F01 تا F08 باز، تمام Extensionهای A7 در وضعیت NOT RUN/BLOCKED، ADR-002 در وضعیت PROPOSED و هر هشت Gate مربوط به A4 تصویب‌نشده‌اند.
- شماره‌گذاری تکراری بخش ADR-002 و جمله تکراری فارسی در A7 اصلاح شد. این اصلاحات صرفاً ویرایشی‌اند و هیچ یافته طراحی را نمی‌بندند.
- CI باید پس از آخرین Commitهای متوالی روی Head دقیق دوباره بررسی شود. هیچ فناوری، Runtime، شریک، عملیات مالی، Merge یا Deploy مجاز نیست.


## G09-A13 — بازبینی اطمینان‌بخشی اعتبارسنجی قرارداد (۲۰۲۶-۱۱-۲۸)
- هر دو Workflow روی Head دقیق منبع `e88c6b6fac04b451926a8137ca68571f19e18fa8` با SUCCESS تکمیل شدند: Documentation Governance #1014 و Affiliate Contract Validation #151. مراحل Job اجرای OpenAPI lint، AsyncAPI CLI validation و Fixtureهای نماینده Ajv را تأیید می‌کنند.
- سند دوزبانه LOT-AFFILIATE-G09-A13-001 به‌عنوان بازبینی اطمینان‌بخشی همان نویسنده اضافه شد؛ این بازبینی مستقل نیست. یافته‌های A13-F01 تا F06 باز هستند: Assertion دقیق Scheme/Scope هر Operation، انطباق Extensionهای CloudEvents و مرز Allowlist نصب، توصیف Dialect در AsyncAPI، بازتولیدپذیری وابستگی‌های Transitive، هم‌ترازی پاسخ 202/503/UNKNOWN با ADR-002 و کامل‌بودن پوشش Fixtureها.
- اسناد فعلی قرارداد و امنیت از قبل بازبودن Allowlist و معنای Scope در Runtime را تصریح کرده‌اند؛ این بازبینی ادعای پیاده‌سازی آن‌ها را ندارد. ADR-002 همچنان PROPOSED، A11-F01 تا F08 باز، A7 صرفاً طراحی و هر هشت Gate مربوط به A4 تصویب‌نشده‌اند.
- بسته پیشنهادی بعدی G09-A14 سخت‌سازی Validator قرارداد و هم‌ترازی وضعیت پاسخ است. هیچ پیاده‌سازی Runtime، انتخاب فناوری، اتصال شریک، عملیات مالی، Merge یا Deploy مجاز نیست.


## G09-A14 — سخت‌سازی اعتبارسنجی قرارداد (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A14-001 و Manifest ماشینی `contracts/validation/affiliate-contract-validation-manifest.v1.json` اضافه شدند.
- نامزد Validator اکنون Scheme و `x-required-scopes` دقیق هر Operation را با Manifest تطبیق می‌دهد و هفت Mutation منفی دارد؛ نام/نوع عمومی Extensionهای CloudEvents و Semantics مربوط به Unicode در Stringها را کنترل می‌کند؛ توصیف پیش‌فرض AsyncAPI 3.0 Schema Object را اصلاح و Subset سازگار با Draft 07 در Ajv را Guard می‌کند؛ تمام ۱۱ Schema Root فعلی و ۵۳ Fixture مثبت/منفی را فهرست می‌کند.
- متن پاسخ‌های Wire مربوط به 202/503 به Persistence اتمیک و شرط Durability تصویب‌شده مالک مشروط شده است؛ UNKNOWN صریحاً نه پذیرش قطعی و نه رد قطعی است. نگاشت دقیق HTTP/Error برای UNKNOWN، Failure Model، RPO و تصمیم‌های Promotion/Recovery باز هستند.
- Manifestهای نسخه‌دقیق جداگانه برای `.github/contract-tools` و `.github/schema-tools` اضافه شدند؛ جداسازی Dependency Graph مانع Collision نسخه‌های Transitive مربوط به CLI/Ajv می‌شود. CI هر دو Lockfile را موقتاً تولید می‌کند و Job دارای مجوز محدود فقط همین فایل‌ها را Commit می‌کند؛ پس از آن باید مسیر موقت حذف شود. هر دو Lockfile مستقل (`.github/contract-tools/package-lock.json` و `.github/schema-tools/package-lock.json`) Commit شده‌اند؛ Bootstrap/Artifact/Job نوشتن موقت حذف شده و اکنون `npm ci` سخت‌گیرانه اجباری است. A13-F04 فقط تا موفقیت `npm ci` روی Head نهایی دقیق باز می‌ماند.
- A14 در وضعیت IN PROGRESS است. تطبیق ایستای منبع، ۵۳ شناسه یکتای Fixture در اسکریپت را با ۵۳ شناسه Manifest برابر یافت؛ این نتیجه اجرای Node/Ajv نیست. CI روی Head دقیق فعلی A14 باید پس از آخرین Commitهای متوالی بررسی شود.
- A13-F02 برای Allowlistهای Runtime مختص Installation جزئاً باز است؛ A13-F05 برای تصمیم مالک و Proof اختصاصی Candidate باز است. ADR-002 همچنان PROPOSED؛ A11-F01 تا F08 باز؛ A7/A8 صرفاً طراحی و NOT RUN؛ هر هشت Gate مربوط به A4 تصویب‌نشده‌اند. بدون مجوز Runtime، انتخاب Persistence، اتصال شریک، عملیات مالی، Merge یا Deploy.

### نقطه کنترل Lockfile در G09-A14
- هر دو Lockfile مجزا در نوک Branch ثبت شده‌اند: contract-tools شامل ۱٬۴۰۹ رکورد Package و schema-tools شامل ۷ رکورد Package، هر دو با lockfileVersion 3. سازوکار موقت Bootstrap/Artifact/Write-back حذف شده و Workflow اکنون برای هر دو Prefix از `npm ci` سخت‌گیرانه استفاده می‌کند. اعتبارسنجی نهایی روی Head دقیق در انتظار است.

### تأیید نهایی G09-A14 روی Head دقیق — ۲۰۲۶-۱۱-۲۸
- Head دقیق `3a008718ab9cf40a551441e3a195f73874788f26` تأیید شد: Documentation Governance #1057 با SUCCESS (`46070895494`) و Affiliate Contract Validation #227 با SUCCESS (`46070891292`).
- هر دو نصب سخت‌گیرانه `npm ci` از Lockfileهای مجزای ثبت‌شده با Node 24.11.1/npm 11.6.2 موفق شدند. Redocly OpenAPI، AsyncAPI CLI 6.2.2 و اعتبارسنجی Payload با Node/Ajv موفق شدند: ۶۶ Assertion، ۱۱ Schema Root و ۵۳ Fixture مثبت/منفی.
- A13-F01/F03/F04/F06 در محدوده قرارداد/CI تأیید شدند. A13-F02 برای Proof مربوط به Allowlist نصب در Runtime جزئاً باز است؛ A13-F05 تا تصمیم مالک و Proof اختصاصی Durability/UNKNOWN باز می‌ماند. هشدارهای غیرمسدودکننده: نبود Metadata مربوط به `info.license` و پیشنهاد AsyncAPI CLI برای بررسی نسخه 3.1.0؛ هیچ License یا Migration مربوط به Dialect استنباط نمی‌شود.
- ADR-002 همچنان PROPOSED؛ A11-F01 تا F08 باز؛ A7/A8 صرفاً طراحی و NOT RUN؛ تمام Gateهای A4 تصویب‌نشده؛ بازبینی مستقل باقی است. بدون مجوز Runtime، انتخاب Persistence/Queue، اتصال شریک، عملیات مالی، Merge یا Deploy.


## G09-A15 — آمادگی اثبات Persistence برای ADR-002 (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A15-001 با هفت تعهد اثبات مستقل از Candidate، ۱۲ تصمیم مالک، ۱۲ Schedule ساختگی، الزامات Manifest شواهد مستقل، Gateهای مرحله‌ای آمادگی و شرایط توقف اضافه شد.
- خط مبنای بررسی: Head مربوط به PR شماره ۷۶ برابر با `736390f86ab425a8c273dcf254cc5974e9eb55ae`؛ Affiliate Contract Validation شماره ۲۳۵ و Documentation Governance شماره ۱۰۶۲ هر دو روی همان Head دقیق SUCCESS شدند. این نتایج به Commitهای مستنداتی بعدی A15 منتقل نمی‌شوند و رفتار Persistence/Runtime را اثبات نمی‌کنند.
- بسته A12 همچنان روش بازبینی مستقل است؛ در رکورد PR بررسی‌شده، Review مستقل ثبت‌شده‌ای در GitHub وجود نداشت. A15 بازبینی مستقل نیست. A11-F01 تا F08 باز؛ ADR-002 در وضعیت PROPOSED؛ تمام Gateهای A4 تصویب‌نشده؛ S01 تا S12 در وضعیت NOT RUN هستند.
- Allowlist مختص Installation در Runtime مربوط به A13-F02 و تصمیم/Proof مالک و Candidate مربوط به A13-F05 باز هستند. هیچ Persistence/Queue/Vendor انتخاب نشده؛ هیچ Runtime/Harness اجرا، شریک متصل، عملیات مالی، Merge یا Deploy مجاز نیست. CI روی Head نهایی پس از Commitهای مستنداتی A15 باید بررسی شود.


### تأیید CI روی Head دقیق G09-A15 — ۲۰۲۶-۱۱-۲۸
- روی Head دقیق `5543d7ab24ec263fd0d71c40c157309a72d925c2`، هر دو Workflow موفق شدند: Documentation Governance شماره ۱۰۶۷ (Run: `46104632406`) و Affiliate Contract Validation شماره ۲۴۲ (Run: `46104632398`).
- Documentation Governance ساختار دوزبانه و Linkهای محلی را اعتبارسنجی کرد. Affiliate Contract Validation نصب Toolchain قفل‌شده، اعتبارسنجی OpenAPI، اعتبارسنجی AsyncAPI و Fixtureهای Payload را کامل کرد.
- مقایسه دستی مجموعه شناسه‌ها، تطابق موجودی نسخه‌های فارسی/انگلیسی را برای PO-01 تا PO-07، OD-01 تا OD-12، S01 تا S12 و A11-F01 تا F08 تأیید کرد. این فقط تطابق ساختاری شناسه‌هاست و جای ممیزی معنایی ترجمه را نمی‌گیرد.
- این نتایج فقط به Head دقیق بالا مربوط‌اند. هر Commit بعدی نیازمند بررسی مجدد CI روی Head دقیق خودش است. هیچ Proof مربوط به Runtime/Persistence اجرا نشده؛ A11-F01 تا F08 باز، ADR-002 در وضعیت PROPOSED، S01 تا S12 در وضعیت NOT RUN و تمام Gateهای A4 تصویب‌نشده‌اند.


## G09-A16 — پرونده بازبینی خصمانه معماری (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A16-001 بر مبنای Head ثابت‌شده PR شماره ۷۶ برابر با `8e9a880c14000bd158f66ae2001c02669ed4cc6b` اضافه شد.
- A16 شامل ده چالش میان‌برشی تدوین‌کننده، دوازده خانواده Schedule قطعی، الزامات Freeze Source/کنترل تغییر، اظهارنامه استقلال و صلاحیت بازبین، الزامات Oracle/Evidence مستقل و قالب Disposition امضاشده است.
- منابع تحقیق شامل راهنماهای AWS Builders' Library/Well-Architected درباره Retry و Idempotency، مستندات PostgreSQL درباره WAL/Synchronous Replication/Failover، تحلیل Fencing Token، روش History Checking در Jepsen، RFC 8785 و RFC 7493 هستند. این منابع برای بازبینی‌اند و فناوری انتخاب نمی‌کنند.
- A16 تأیید مستقل نیست. A11-F01 تا F08 باز؛ ADR-002 در وضعیت PROPOSED؛ Extensionهای A7/A8 در وضعیت NOT RUN/BLOCKED؛ تمام Gateهای A4 تصویب‌نشده‌اند. هیچ Proof مربوط به Candidate/Runtime/Harness، اتصال شریک، عملیات مالی، Merge یا Deploy مجاز نیست. CI باید روی Head دقیق پس از A16 بررسی شود.


## G09-A20 — اخذ شواهد و احراز صلاحیت خصمانه (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A20-001 در PR شماره ۷۶ اضافه شد. این سند اخذ Evidence برای C-01 تا C-16، Inventory سراسری Data-flow/Location، ناورداها و Oracleهای مستقل، ۲۸ طراحی آزمون خصمانه، Gateهای ایمنی اجرا و Manifest بازتولیدپذیری را تعریف می‌کند.
- تمام Caseهای A20 در وضعیت DESIGNED / NOT RUN هستند. هیچ Evidence مالک اخذ یا پذیرفته نشده؛ هیچ Candidate انتخاب/Qualify نشده؛ G1 تا G9 همچنان NOT TESTED؛ ADR-002 همچنان PROPOSED؛ OD-01 تا OD-12 و یافته‌های A11 باز؛ بازبینی مستقل A12 انجام‌نشده/غیرقابل ارزیابی است.
- R0 مسدود؛ R1 صرفاً تحقیق؛ R2 شروع‌نشده؛ R3 غیرمجاز؛ تمام Gateهای A4 تصویب‌نشده‌اند. هیچ Runtime/Harness، اتصال Partner، عملیات مالی، Merge یا Deploy مجاز نیست. CI روی Head دقیق پس از تمام Commitهای متوالی مستندات باید بررسی شود.


## G09-A21 — بازبینی خصمانه تضمین کیفیت A20 (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A21-001 به PR شماره ۷۶ اضافه شد؛ LDR-066 در هر دو Decision Register ثبت و هر دو README به‌روزرسانی شدند.
- A21 خودبازبینی خصمانه داخلی در همان بستر همکاری تدوین‌کننده A20 است؛ صریحاً Assurance مستقل نیست. A12 همچنان NOT PERFORMED / NOT ASSESSABLE است.
- ۱۳ یافته باز ثبت شد: P0=1 (استقلال Assurance)؛ P1=9 (Identity/Deduplication، پروتکل UNKNOWN Commit، Idempotency/Fencing اثر خارجی، کران Retention/Replay/Restore، Trust Boundary اوراکل، Traceability، قرارداد اجرایی نتیجه، مرز مالی و کنترل‌های Recovery)؛ P2=3 (Liveness/Fairness، تولید سیستماتیک آزمون مبتنی بر Model/Property، هم‌ارزی معنایی دوزبانه).
- A20 هنوز مشخصات اجرایی Qualification نیست. A20-01 تا A20-28 همچنان DESIGNED / NOT RUN هستند. هیچ یافته‌ای بسته و هیچ اصلاحی در A20 پنهانی اعمال نشده است.
- توالی پیشنهادی کنترل‌شده: A22 اصلاح مشخصات؛ A23 مدل رسمی و راهبرد آزمون؛ A24 بسته Evidence و Assurance دوزبانه. تصمیم‌های مالک همچنان متعلق به مالک‌اند.
- C-01 تا C-16 باز؛ G1 تا G9 تست‌نشده؛ ADR-002 PROPOSED؛ OD-01 تا OD-12 باز؛ A11-F01 تا F08 باز؛ A12 انجام‌نشده؛ R0 مسدود؛ R1 صرفاً تحقیق؛ R2 شروع‌نشده؛ R3 غیرمجاز؛ A4 تصویب‌نشده. هیچ Runtime/Harness، انتخاب Provider، اتصال Partner، عملیات مالی، Merge یا Deploy مجاز نیست. CI روی Head دقیق پس از Commitهای متوالی بررسی شود.


## G09-A22 — اصلاح مشخصات A20 (۲۰۲۶-۱۱-۲۸)
- سند دوزبانه LOT-AFFILIATE-G09-A22-001 به PR شماره ۷۶ اضافه شد؛ LDR-067 در هر دو Decision Register ثبت و هر دو README به‌روزرسانی شدند.
- A22 در سطح ساختار Specification به A21-F02 تا F10 پاسخ می‌دهد: Source Identity/Canonicalization و Deduplication وابسته به تصمیم؛ Atomic Acceptance و UNKNOWN Commit/Reconciliation؛ قرارداد Receiver خارجی به‌ازای هر مقصد و تضمین Delivery واقع‌بینانه؛ چرخه عمر Retention/Tombstone/Replay/Restore؛ Traceability دوطرفه Requirement-to-Proof؛ معنای PASS/FAIL/INCONCLUSIVE/NOT_RUN/BLOCKED؛ ایزولاسیون مالی صرفاً ساختگی؛ و حداقل قرارداد ماشین‌خوان Test Record.
- هیچ تصمیم مالک یا مقدار Candidate اختراع نشده است. OD-01 تا OD-12 و C-01 تا C-16 باز؛ G1 تا G9 تست‌نشده/قبول‌نشده. تمام یافته‌های A21 تا ارائه Evidence واقعی و بازبینی مجاز باز می‌مانند؛ متن A22 آن‌ها را نمی‌بندد.
- A20-01 تا A20-28 همچنان DESIGNED / NOT RUN؛ ADR-002 پیشنهادی؛ A11-F01 تا F08 باز؛ A12 انجام‌نشده/غیرقابل ارزیابی؛ R0 مسدود؛ R1 صرفاً تحقیق؛ R2 شروع‌نشده؛ R3 غیرمجاز؛ A4 تصویب‌نشده.
- هیچ Runtime/Harness، انتخاب Candidate، اتصال Partner، عملیات مالی، دسترسی Production، Merge یا Deploy مجاز نیست. A23 مدل رسمی/راهبرد آزمون و A24 بسته Evidence/Assurance دوزبانه مراحل بعدی هستند.


### G09-A23 — مدل رسمی و راهبرد آزمون خصمانه (۲۰۲۶-۱۱-۲۸)

- LOT-AFFILIATE-G09-A23-001 در هر دو زبان اضافه شد؛ دامنه آن مدل انتزاعی State Machine، ۱۵ خاصیت Safety، خواص Liveness مشروط، خانواده مدل‌های M0–M7، Bounds اولیه، روش Model Checking، History Checker، Fault Injection، Schedule Generation و Mutation Testing است.
- این سند طراحی/تحقیق است؛ ماژول TLA+ برای M0 و یک Config مبنا به‌همراه سه Negative Control تألیف و با TLC v1.7.4 بررسی شده است. Baseline با ۵۲ State متمایز و سه Mutation با Counterexampleهای مورد انتظار خاتمه یافته‌اند؛ بازبینی مستقل و Refinement به Candidate انجام نشده است. M1–M7، Jepsen/History Checker/Simulation اجرا نشده‌اند و A20-01..A20-28 همچنان NOT RUN هستند.
- A21-F03/F04/F05/F11/F12 فقط پاسخ طراحی/روش‌شناختی دریافت کرده‌اند و تا مدل و شواهد معتبر باز می‌مانند. A21-F01/F06/F08/F13 برای A24 باز هستند.
- بازبینی تطبیقی A23 v0.1.1 با ADR-001 دو اصلاح مهم اعمال کرد: انقضای Lease در Guard پس از Serialization، حتی پیش از Reclaim، Mutation را رد می‌کند؛ و Fencing محلی درخواست خارجی in-flight را لغو نمی‌کند. M3/M4، S-07/S-10/S-14/S-15 و Transitionها اصلاح شدند.
- A23 v0.1.2 با تطبیق A22، Restore Quarantine، Gate بازگشایی، High-water Mark هویت، Replay و انقضای مشروط Tombstone را صریح مدل کرد؛ Transitionهای Restore/Reopen/Replay/ExpireTombstone، متغیرهای Lifecycle، S-08 و M5 اصلاح شدند.
- A23 v0.1.3 با تطبیق مجدد ADR-001، Claim/Reclaim اتمیک، Generation، Owner/Token، LeaseExpiry، LifecycleVersion، RenewLease و Guard کامل انتقال‌های Heartbeat/Completion/Retry/Park را صریح کرد؛ RenewLease Generation را افزایش نمی‌دهد و Lease منقضی را احیا نمی‌کند. A21-F04/F05/F10/F11 همچنان OPEN هستند؛ هیچ اثبات صوری/اجرایی یا Assurance مستقل ادعا نمی‌شود.
- OD-01..OD-12، C-01..C-16 و G1..G9 همچنان OPEN/NOT APPROVED؛ ADR-002 همچنان PROPOSED؛ R0 BLOCKED، R1 تحقیق، R2 شروع‌نشده و R3 غیرمجاز است.
- هیچ Candidate، Runtime/Harness اجرایی، اتصال Partner، عملیات مالی، Production، Merge یا Deploy مجاز نشده است.

- G09-A23-M0 با TLC v1.7.4 در Run #11 (`46170075939`) روی Head `2ec0350e476e6ec3b90ce241bfedbe53a50799af` بررسی شد: Baseline برابر ۵۲ State متمایز و بدون نقض؛ Mutantها نقض‌های PairAtomicity، AtMostOneReceipt و AcceptedAckSoundness را کشف کردند. لاگ، Artifact و SHA-256 مدل/Configها در مستند همراه ثبت شده‌اند. این نتیجه محدود به مدل/Bounds است؛ بازبینی مستقل و Candidate/Runtime انجام نشده است.

- اجرای تأییدی M0 روی PR head جاری `c9d2e2b7e3d80bf53a64e928df647bcd1cb20ebc` در Run `46170218651` موفق شد؛ Runner رویداد PR روی merge commit مصنوعی `9a9aa076de9700717e4d41d14766d8414fdd2b5b` اجرا کرد. Baseline: ۵۲ State متمایز، بدون نقض؛ سه Negative Control Counterexampleهای مورد انتظار را تولید کردند. Artifact ID `15273631651` با SHA-256 `0ae142aac63ca8bc9e9cdd1e802b98bdd8abf8e829045e3d99879ba92bd60d4d`. این شواهد فقط M0 محدود است؛ بازبینی مستقل/Refinement و M1–M7 هنوز انجام نشده‌اند.

- M0 و M1 در PR head `b9fd70090a158b09131aa4f848e194fe7cefe273` روی synthetic merge commit `0ceabe3` مجدداً در CI بررسی شدند. M0 Run `46171267528`: Baseline با ۵۲ State متمایز و سه Mutant با نقض‌های مورد انتظار؛ Artifact `15273950539` / SHA-256 `d2f1eb916a2c6f2316acf6932aa03ab5caab5a846eac53091cbb452a3a5315b5`. M1 Run `46171267569`: دو Baseline هرکدام ۱۹ State متمایز و ۲۵ تولیدشده، عمق ۸؛ سه Mutant نقض‌های `NoRetryCommitWhileOriginalInflight`، `ReceiptCardinality` و `ConflictSoundness` را کشف کردند؛ Artifact `15273009002` / SHA-256 `b48aa95a3b6145082eb7f637dac3950d8e9656270a7ecea0c166f9c806dd2737`. این شواهد محدود به مدل‌های صوری هستند؛ Candidate/Runtime، بازبینی مستقل، Jepsen/History Checker و Simulation انجام نشده‌اند. M2–M7 هنوز تألیف نشده‌اند.

- آخرین اجرای یکپارچه M0/M1 روی PR head `10d143bfb8eaff1892a74e3277f4dcac1f024337` و synthetic merge commit `a7a670bd6453a2c86fd7733c4aeae3f8aa7b4777`: M0 Run `46171482274` موفق؛ M1 Run `46171482180` موفق؛ Documentation Governance Run `46171482201` موفق. M0: ۵۲ State متمایز در Baseline و سه Mutant مورد انتظار؛ Artifact `15273523034` / `5cd254c2bd9b7121af93c0b7384d9927f054031d2acbd7c6eef1e41670eb72d9`. M1: دو Baseline هرکدام ۱۹ State متمایز، ۲۵ تولیدشده، عمق ۸؛ سه Mutant مورد انتظار؛ Artifact `15273920318` / `eb38518421706ed88d03c8bf77339d1747036c5aff6811e6d666ef62b7b78ea9`. Affiliate Contract Validation برای همین Head در زمان ثبت هنوز در حال اجرا بود؛ تا PASS نهایی ادعا نمی‌شود. تمام نتایج فقط مدل‌های محدودند؛ بدون Candidate/Runtime/Production/Merge/Deploy.




- Snapshot ثبت‌شده PR #76 که چهار Workflow روی آن PASS شدند: Head `f88769965b5a259444e84a99373e7bd80b95f1ea`؛ synthetic merge `a86a80bf03a8bd309fa6927343d7b1a42a53da71`؛ Base `f032065f47fe85de2aabf8d47565a57af6af3ae9`. M0 Run `46173159826` PASS: ۸۷ تولیدشده/۵۲ متمایز، عمق ۷؛ Artifact `15273919206` / `4c69f418349f57a866ca1f89ed34a7cb88c4d27fde4831a0d4c91884ec0497fc`. M1 Run `46173159827` PASS: دو Baseline هرکدام ۲۵ تولیدشده/۱۹ متمایز، عمق ۸؛ Oracle State-based و سه Mutant مورد انتظار کشف شدند؛ Artifact `15274292069` / `db8c119daa1ce3998e3314f701955c4f2311046437589070360d8f52119483b8`. Documentation Governance `46173159838` و Affiliate Contract Validation `46173159862` هر دو PASS. TLC روی synthetic merge اجرا شد؛ شواهد محدود به مدل‌هاست. Candidate/Runtime/DB integration/Jepsen/Simulation/A20 اجرا نشده‌اند؛ M2–M7 تألیف نشده‌اند. PR باز و Unmerged؛ بدون Merge/Deploy.

## آخرین وضعیت مدل‌های رسمی G09-A23 — ۲۰۲۶-۱۱-۲۸
- نسخه A23 اکنون در هر دو زبان ۰.۱.۱۹ است. برای M0، M1 و M2 شواهد TLC محدود وجود دارد؛ این فقط راستی‌آزمایی مدل رسمی است، نه اثبات Runtime یا Candidate.
- پس از بازبینی خصمانه، M2 گسترش یافت تا High-water Mark مربوط به Authority Root و High-water Mark مربوط به Fence در Mutation Sink مستقل باشند. Negative Control ششم، Rollback شدن Metadata خود Fence در Sink هنگام Restore را کشف می‌کند.
- Head دقیق اعتبارسنجی مدل‌ها: 96fc7a4830af452f214921ac9af68d7ae4265f33؛ Base: f032065f47fe85de2aabf8d47565a57af6af3ae9؛ Synthetic merge اجراشده در Actions: 547cd6f.
- M2 Run [46175422477](https://github.com/tecpey/lottorito-platform/actions/runs/46175422477): SUCCESS. Baseline تعداد ۱۳۶ State متمایز (۵۱۵ تولیدشده)، عمق ۱۲ را کامل کرد. شش Negative Control، Counterexampleهای مورد انتظار را تولید کردند: Early promotion؛ Partition-only promotion؛ Write از Writer قدیمی؛ Rollback Authority Root؛ Rollback Fence در Sink؛ Forged current-epoch token. Artifact ID برابر 15275536520؛ SHA-256 برابر f289ee443e87d314d2df7d97f4908361b8aba4a9d99a9b0c1cc9d50fc133c410.
- M0 Run [46175422429](https://github.com/tecpey/lottorito-platform/actions/runs/46175422429)، M1 Run [46175422489](https://github.com/tecpey/lottorito-platform/actions/runs/46175422489) و Documentation Governance Run [46175422442](https://github.com/tecpey/lottorito-platform/actions/runs/46175422442) نیز روی همان Head دقیق موفق شدند. این Runها فقط مدل‌های محدود مربوط و کنترل ساختاری مستندات را اعتبارسنجی می‌کنند.
- نخستین تلاش اجرای M2 با خطای Parse مربوط به Function Constructor در TLA+ متوقف شد؛ خطا اصلاح و سپس Baseline و Negative Controlها دوباره اجرا شدند. اجرای موفق پنج‌کنترلی اولیه با Run شش‌کنترلی بالا جایگزین شده است. خطای Parse اولیه را نباید به‌عنوان نقض مدل تعبیر کرد.
- برای M3 اکنون یک مدل TLA+ مستقل از Candidate، یک Config برای Baseline، یازده Config برای Negative Control، Runner ثابت‌شده و Workflow اختصاصی Actions تألیف شده است. Abstraction متناهی آن هویت Process را از Principal احراز‌شده مشترک، زمان Persistence را از Clock Skew محدود Worker، مشاهده پیش از Lock را از Guard پس از Lock و Claim Generation/Token را از هویت Owner جدا می‌کند. اعتبارسنجی TLC روی Head دقیق در انتظار است؛ هیچ PASS برای M3 ادعا نمی‌شود.
- M3 عمداً PROCESSING منقضی را قابل Reclaim می‌داند. ADR-001 فعلاً فقط READY و CLAIMED منقضی را نام می‌برد؛ این اختلاف پیش از تصویب ADR-001 صریحاً برای تطبیق مالک/بازبین مستقل باز است. M3 همچنین یک درخواست Pending و ده Mutation انتزاعی موفق را Bound می‌کند؛ این‌ها Bound مدل متناهی‌اند، نه Policy Runtime. Scheduleهای صریح Restart Process و Lock/Concurrency واقعی همچنان باید در سطح Candidate و A7/A8 آزمایش شوند.
- تلاش‌های اولیه TLC برای M3، اشکال‌های مدل/Config را آشکار کردند (دامنه نامعتبر Symmetry، Import مربوط به Clock منفی و Transition رقیبِ مفقود). آن Runها تلاش ناموفق/غیرقطعی‌اند، نه Counterexample مدل. پیش از هر ادعای Verification برای M3، اجرای فعلی باید روی آخرین Head دقیق کامل شود.
- M4 تا M7 تألیف نشده‌اند. بازبینی مستقل، Candidate refinement، Jepsen/History Checker، Simulation قطعی، اثبات DB/Runtime، اجرای A20 و تصمیم‌های مالک همچنان باز هستند. یافته‌های A21 و تمام Gateهای A4 باز/تصویب‌نشده‌اند. ADR-002 همچنان PROPOSED است. هیچ Runtime، انتخاب Candidate، اتصال Partner، عملیات مالی، Production، Merge یا Deploy مجاز نیست.
- PR شماره ۷۶ همچنان Open/Unmerged است؛ Commitهای مستنداتی پس از Head اعتبارسنجی، اسناد M2/A23/فهرست‌ها و Project Status دوزبانه را همگام می‌کنند. پیش از هر ادعای بعدی، Head زنده PR و CI روی Head دقیق بررسی شود.


### بازاعتبارسنجی روی Head دقیق پس از همگام‌سازی شواهد دوزبانه
- PR شماره ۷۶ روی Head دقیق 66fa19c72418dd5376c179514d57970f5d29fe5f مجدداً بررسی شد: Documentation Governance Run 46175559048، M0 Run 46175558972، M1 Run 46175558925، M2 Run 46175559007 و Affiliate Contract Validation Run 46175554261 همگی SUCCESS شدند.
- اجرای M2 روی Synthetic merge برابر با 1c9678f (Base: f032065f47fe85de2aabf8d47565a57af6af3ae9) انجام شد؛ Baseline برابر ۵۱۵ State تولیدشده/۱۳۶ متمایز، عمق ۱۲؛ شش Negative Control نقض‌های مورد انتظار را کشف کردند. Artifact ID برابر 15275815204؛ SHA-256 برابر 5c58aa70dce2bdcf93568ef9644f0cc1478da10f9b02f706d89f7a18ff85cbc3. SHA-256 ماژول برابر ad773d328db633da4789ad064633f933e5ba5870655045a033c1ac82587b4e78 است.
- M0/M1 و Affiliate Contract Validation روی همان Head دقیق موفق شدند. Documentation Governance صرفاً ساختار دوزبانه و لینک‌های محلی را بررسی کرده و هم‌ارزی معنایی را تأیید نمی‌کند.
- Commitهای بعدی این شاخه فقط اسناد دوزبانه Evidence/Status/Index را به‌روزرسانی می‌کنند؛ ماژول M2، Configها، Runner و Workflow تغییری نکرده‌اند. با این حال پیش از تحویل گام بعد، Head زنده PR و CI روی Head دقیق باید دوباره بررسی شوند.
- تمام شواهد محدود به مدل متناهی/مستندات/قرارداد هستند. بازبینی مستقل، Candidate refinement، اثبات Runtime/Database، Jepsen/History Checker، Simulation قطعی، اجرای A20 و تصویب Gateهای A4 همچنان انجام نشده‌اند. PR شماره ۷۶ باز و Unmerged است؛ Merge/Deploy مجاز نیست.


## G09-A23 M3 — کار در حال انجام
- قرارداد مدل دوزبانه M3: [EN](../../en/engineering/affiliate-g09-a23-m3-worker-lease-model.md) / [FA](affiliate-g09-a23-m3-worker-lease-model.md). سورس مدل: formal/G09M3WorkerLeaseGeneration.tla؛ Runner: scripts/formal/run_g09_m3.sh؛ Workflow: .github/workflows/formal-g09-m3.yml.
- یازده Oracle مربوط به Mutantها، Pre-lock time، Clock Skew Worker، Generation/Token قدیمی، Token اشتباه، Binding Tenant/Installation، Lifecycle/State قدیمی، Heartbeat پس از انقضا، تغییر Generation هنگام Heartbeat و Mutation پس از شکست Guard را هدف می‌گیرند.
- اعتبارسنجی در انتظار است؛ هنوز هیچ State count، موفقیت Negative Control، Candidate refinement یا اثبات Runtime ادعا نمی‌شود. فرض‌ها و اختلاف حل‌نشده Reclaim در PROCESSING در سند M3 ثبت شده‌اند.


### Refinement مربوط به State-space در M3
- ماژول M3 اکنون یک Context اسکالر برای درخواست Pending به‌همراه Invariant صریح RequestLockCoherence دارد. دو Process مربوط به Worker در State محلی Claim Generation/Token/Clock همچنان متمایز هستند؛ CompetingReclaim برنده‌شدن Generation جدید هنگام انتظار درخواست قدیمی را مدل می‌کند.
- Baseline و یازده Negative Control همچنان در انتظار اجرای موفق TLC روی Head دقیق هستند. Parse/Config Failureهای قبلی و تلاش‌های طولانی‌مدت، شواهد Verification محسوب نمی‌شوند.


### بازبینی خصمانه مدل M3 — اعتبارسنجی در انتظار
- در بازبینی مشخص شد Action قبلی `AuthorizedStartProcessing` وضعیت WorkItem را خارج از History مربوط به Mutationهای پذیرفته‌شده تغییر می‌داد. این Action با Transition رقیب CLAIMED→PROCESSING جایگزین شد که به Claimant جاری و مجاز نیاز دارد و در همان Oracle تجمعی ثبت می‌شود.
- Mutationهای محافظت‌شده اکنون در History تجمعی نگهداری می‌شوند و رویداد قبلی را جایگزین نمی‌کنند. Completion، Owner/Token/Lease فعال را پاک می‌کند و Generation را حفظ می‌کند؛ Invariant مربوط به SingleClaimOwner نیز نبود Lease فعال در Stateهای READY و Terminal را بررسی می‌کند.
- این تغییر اصلاح صحت مدل است، نه تصویب Policy در Runtime. Baseline و Counterexample هر یازده Mutant روی Head دقیق همچنان در انتظار TLC هستند. M3 در وضعیت Draft باقی می‌ماند.


- Recordهای History مربوط به Mutationهای پذیرفته‌شده در M3 اکنون Sequence متناهی و یکنواخت افزایشی دارند تا رویدادهای هم‌مقدار نیز متمایز بمانند. این هویت صرفاً متعلق به مدل انتزاعی است و شناسه Production نیست. اجرای TLC روی Head دقیق همچنان در انتظار است.


- Action مدیریتی OperatorQuarantine که خارج از History ثبت می‌شد دیگر در M3 وجود ندارد. Park آغازشده توسط Worker همچنان Guard و ثبت می‌شود؛ Quarantine مدیریتی به مدل مرتبط با Operator/Recovery موکول شده است. TLC باید روی Head حاصل دوباره اجرا شود.

## ادامه بررسی Projection Congruence در G09 M3 — ۲۰۲۶-۱۲-۱۸
- پیشنهاد پژوهشی دوزبانه جدید با شناسه LOT-AFFILIATE-G09-M3-TRANSITION-FACTORIZATION-001 نسخه ۰.۱.۰، معماری اثبات فاکتوری‌بندی رابطه انتقال را برای Blob دقیق A0 با SHA برابر `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a` تعریف می‌کند. این روش Guard قابل‌مشاهده، دامنه پارامتر، Update قابل‌مشاهده و امتداد State پنهان را برای هر ۱۴ خانواده Action جدا می‌کند.
- این پیشنهاد ادعای قضیه مکانیکی‌شده ندارد. TLAPS فقط برای لم‌های محلی State/Action پشتیبانی‌شده به‌کار می‌رود؛ بررسی زوج-State صرفاً شاهد مکمل/جست‌وجوی Counterexample است؛ Apalache نیز فقط آزمایش اختیاری، مجزا و Pinشده است و حالت Bounded و Inductive باید جداگانه گزارش شوند.
- TypeOK کامل، A2TypeOK، Refinement از A0 به A2 و Negative Controlهای `worker_clock` و `prelock_time` بدون تغییر باقی می‌مانند. هیچ Config واقعی VIEW یا تغییر مدل Canonical مجاز نشده است.
- Documentation Governance روی Head دقیق شاخه/PR جدید و بازبینی معنایی دوزبانه در انتظار است. Run قبلی TLC Baseline/Negative Control به شماره `50353493330` در آخرین بررسی زنده Job همچنان در حال اجرا بود؛ هیچ نتیجه تکمیل‌شده‌ای ادعا نمی‌شود.
