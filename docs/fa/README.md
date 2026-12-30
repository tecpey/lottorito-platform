<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/logo/wordmark-dark.svg">
    <img src="../../assets/logo/wordmark.svg" alt="Lottorito" width="240">
  </picture>
</p>

# مستندات فارسی Lottorito

**شناسه سند:** LOT-DOC-INDEX-FA-001 | **نسخه:** ۱.۹.۰ | **وضعیت:** فهرست مرجع و در حال نگهداری
**شناسه سند:** LOT-DOC-INDEX-FA-001 | **نسخه:** ۳.۳.۰ | **وضعیت:** فهرست مرجع و در حال نگهداری

این پوشه مرجع رسمی مستندات فارسی Lottorito است. مستندات انگلیسی در docs/en/ نیز به همان اندازه معتبرند.

## جهت‌گیری محصول

تا زمان راه‌اندازی کنترل خودکار CI، همگامی دو نسخه باید در بازبینی هر تغییر به‌صورت دستی بررسی شود.

دارایی‌های رسمی برند و قواعد استفاده: [راهنمای لوگو](../../assets/logo/README.fa.md).

جهت‌گیری راهبردی Lottorito ساخت زیرساختی جهانی، ماژولار، API-first و چندمستاجری با دو خانواده محصول مستقل و قابل‌استفاده جداگانه است:

۱. **زیرساخت Affiliate و Agent** — برنامه‌های همکاری با شرکا، شبکه‌های افیلیت و ایجنت، رهگیری کمپین، انتساب، سیاست کمیسیون، سوابق مالی، تطبیق و گزارش عملیاتی.
۲. **زیرساخت Lottery** — اتصال مستقل از ارائه‌دهنده و قابلیت‌های چرخه عمر برای کاتالوگ، بلیت، نتیجه، اعتبارسنجی، مطالبه، جایزه و تسویه؛ مشروط به دروازه‌های جداگانه محصول، حقوقی، ارائه‌دهنده و پیاده‌سازی.

زیرساخت مشترک می‌تواند شامل هویت و دسترسی، مدیریت Tenant، قرارداد API، Adapter شریک، پردازش رویداد، دفترکل و کنترل مالی، اعلان، ممیزی، گزارش و عملیات باشد. این متن جهت‌گیری راهبردی است، نه اثبات پیاده‌سازی یا مجوز انتشار.

## پوشش و بلوغ مستندات

LOT-PROD-001 و LOT-ARCH-001 پیش‌نویس‌های اولیه و عمدتاً Affiliateمحورند؛ PRD کامل بین‌محصولی یا معماری مصوب نیستند. LOT-LOTTERY-001 و LOT-LOTINT-001 پیشنهادهای کشف‌اند، نه اثبات سازگاری Provider یا مجوز راه‌اندازی. LOT-DOM-001، LOT-TEN-001 و LOT-EVENT-001 قراردادهای معماری پیشنهادی‌اند، نه Schema فیزیکی یا سرویس پیاده‌سازی‌شده.

LOT-FIN-POST-001 کنترل‌های پیشنهادی ثبت مالی و تطبیق را تعریف می‌کند؛ سیاست حسابداری یا مجوز نگهداری/پرداخت وجه نیست. LOT-SEC-TM-001 مدل تهدید پیشنهادی است، نه تست نفوذ یا گواهی امنیت. LOT-API-001 خط مبنای پیشنهادی قرارداد API است، نه API پیاده‌سازی یا منتشرشده. LOT-QA-001 سناریوهای کیفی قابل‌اندازه‌گیری و دروازه‌های انتشار پیشنهادی را تعریف می‌کند؛ آستانه‌ها تا زمان تصویب تعیین‌نشده‌اند. LOT-TECH-ADR-001 چارچوب پیشنهادی تصمیم فناوری، استقرار، قابلیت اطمینان، Observability و چرخه داده است؛ هیچ Stack یا Vendor تصویب نشده است. LOT-PROVIDER-EVAL-001 فرایند پیشنهادی مشترک شواهد، RFI، Due Diligence و تأیید Provider را تعریف می‌کند؛ هیچ Providerی انتخاب نشده است.

## نقشه مستندات

| حوزه | سند | کاربرد |
|---|---|---|
| محصول | [چشم‌انداز و PRD](product/vision-and-prd.md) | پیش‌نویس اولیه نیازمندی‌های Affiliate |
| محصول | [PRD محصول Lottery](product/lottery-prd.md) | خط مبنای پیشنهادی کشف Lottery |
| محصول | [واژه‌نامه](product/glossary.md) | اصطلاحات مشترک دامنه |
| معماری | [معماری کلان](architecture/system-architecture.md) | پیشنهاد اولیه معماری |
| معماری | [مدل دامنه و ERD منطقی](architecture/domain-model-and-erd.md) | مالکیت و روابط منطقی پیشنهادی؛ نه Schema فیزیکی |
| معماری | [مدل جداسازی Tenant](architecture/tenant-isolation-model.md) | هویت، انتشار Context و کنترل جداسازی پیشنهادی |
| معماری | [ADR فناوری، استقرار و قابلیت اطمینان](architecture/technology-deployment-adrs.md) | LOT-TECH-ADR-001؛ چارچوب تصمیم پیشنهادی، بدون تصویب Stack یا Provider |
| معماری | [ویژگی‌های کیفی معماری](architecture/quality-attributes.md) | LOT-QA-001؛ سناریوهای کیفی و دروازه انتشار پیشنهادی، آستانه‌ها تعیین‌نشده |
| کمیسیون | [موتور کمیسیون](commission/commission-engine.md) | مفاهیم کمیسیون و سیاست‌های باز |
| مالی | [کیف پول و دفترکل](finance/wallet-and-ledger.md) | اصول اولیه دفترکل و نگاشت‌های باز |
| مالی | [مدل ثبت مالی و تطبیق](finance/financial-posting-and-reconciliation.md) | LOT-FIN-POST-001؛ کنترل ثبت، وضعیت‌ها و تطبیق پیشنهادی |
| مالی | [قرارداد دامنه Wallet و معنای موجودی](finance/wallet-domain-contract.md) | LOT-WALLET-001؛ مالکیت، کلاس‌های Wallet، واحدهای نوع‌دار، Projection موجودی، Hold، انتقال و مرز دفترکل؛ بدون تصویب Custody/پرداخت/برداشت |
| مالی | [قرارداد Payout، برداشت و پرداخت خروجی](finance/payout-withdrawal-contract.md) | LOT-PAYOUT-001؛ برداشت مشتری، پرداخت کمیسیون/جایزه، Verification ذی‌نفع، تأییدها، Hold، اجرای Provider و تطبیق پیشنهادی؛ بدون مجوز پرداخت |
| شرکا | [قرارداد یکپارچه‌سازی Affiliate](partners/integration-contract.md) | LOT-INT-001؛ مرز اولیه Event/Adapter شریک؛ API و Sandbox واقعی شریک راستی‌آزمایی نشده |
| شرکا | [قرارداد قابلیت API دامنه Affiliate و Agent](partners/affiliate-agent-api-contract.md) | LOT-AFFILIATE-API-001؛ فهرست پیشنهادی API برای Program، Membership، سلسله‌مراتب، Campaign، Referral، Attribution، Event شریک، کمیسیون و گزارش |
| شرکا | [برنامه پایلوت و تحویل مشتری اولیه](partners/initial-customer-pilot-and-delivery-plan.md) | LOT-CUSTOMER-PILOT-001؛ محدوده RaidenBet به دستور مالک، محدود به Advanced Affiliate & Agent و Live Chat Widget، همراه با بازبینی مشتری و دروازه اتصال کنترل‌شده API |
| شرکا | [قرارداد ارائه‌دهنده Lottery](partners/lottery-provider-contract.md) | چرخه عمر پیشنهادی مستقل از Provider |
| شرکا | [استاندارد ارزیابی Provider](partners/provider-evaluation-standard.md) | LOT-PROVIDER-EVAL-001؛ شواهد، RFI، دروازه‌های سخت و فرایند تصمیم بین‌محصولی پیشنهادی |
| امنیت | [خط مبنای امنیت](security/security-baseline.md) | نیازمندی‌های اولیه امنیت |
| امنیت | [مدل تهدید](security/threat-model.md) | LOT-SEC-TM-001؛ مرز اعتماد، سوءاستفاده و کنترل‌های پیشنهادی |
| مهندسی | [مشخصات منابع API](engineering/api-resource-specification.md) | LOT-API-001؛ قرارداد API، احراز هویت، خطا، صفحه‌بندی و Webhook |
| مهندسی | [پلتفرم API و تجربه توسعه‌دهندگان](engineering/api-platform-and-developer-experience.md) | LOT-API-PLATFORM-001؛ Control/Data Plane، ثبت App، کاتالوگ Entitlement، Credential، Webhook، SDK، Developer Portal، Sandbox، Metering و حاکمیت چرخه عمر پیشنهادی |
| مهندسی | [قرارداد رویداد canonical](engineering/canonical-event-contract.md) | پاکت و معنای تحویل رویداد پیشنهادی |
| معماری | [استاندارد بومی‌سازی جهانی](architecture/global-localization-standard.md) | LOT-I18N-001؛ ۱۲ زبان عرضه و دروازه کیفیت برابر |
| معماری | [Live Chat و ارتباط با مشتری](architecture/live-chat-and-communications.md) | LOT-COMMS-001؛ پشتیبانی چندزبانه و تحویل به انسان |
| معماری | [معماری یکپارچه پلتفرم B2B2C چندمستاجری](architecture/unified-b2b2c-platform-architecture.md) | LOT-PLATFORM-001؛ تجربه‌های B2B/B2C/White-Label، Tenant، هویت، داشبورد، Wallet، پرداخت، Chat، امنیت و نقشه راه پیشنهادی |
| معماری | [قرارداد ارکستراسیون پرداخت و Adapter Provider](architecture/payment-orchestration-contract.md) | LOT-PAYMENT-001؛ Intent/Attempt مستقل از Provider، Adapter، Callback، Routing، Refund، Settlement و Reconciliation پیشنهادی؛ بدون انتخاب Provider |
| محصول | [طرح داشبوردها و محیط‌های کاری مبتنی بر نقش](product/role-based-dashboards-blueprint.md) | LOT-DASH-001؛ جزئیات Workspaceهای Platform، Tenant، White-Label، Affiliate/Agent، پشتیبانی، مالی، انطباق و B2C همراه گردش‌ها، KPI و تست پذیرش |
| محصول | [PRD اپلیکیشن اختصاصی First-Party B2C](product/first-party-b2c-app-prd.md) | LOT-B2C-PRD-001؛ Tenant اختصاصی B2C، گردش مشتری، ترکیب ماژول‌های واجد شرایط، Wallet/Payment/Payout، Chat، پشتیبانی، بومی‌سازی و دروازه انتشار |
| معماری | [مدل Tenant، هویت، عضویت و مجوزدهی](architecture/tenant-identity-authorization-model.md) | LOT-IAM-TENANT-001؛ چرخه عمر Tenant، مدل Principal/Membership، RBAC/ABAC، ماتریس دسترسی داشبورد، جداسازی و تست‌های پذیرش امنیتی |
| معماری | [ماژول چت قابل‌تعبیه](architecture/embeddable-chat-module.md) | LOT-CHAT-WIDGET-001؛ Widget مشترک داخلی و بیرونی، صدور امن Session و قرارداد API |
| معماری | [افق دامنه‌های آینده بازی و راهبرد Provider](architecture/future-gaming-domains-and-provider-strategy.md) | LOT-GAMING-STRATEGY-001؛ طبقه‌بندی Sportsbook، Live Casino و E-Gaming، بررسی Provider و دروازه‌های قانونی |
| معماری | [ترجمه دوطرفه چت](architecture/chat-bidirectional-translation.md) | LOT-CHAT-TRANSLATION-001؛ زبان مستقل هر شرکت‌کننده و ترجمه پیام به زبان گیرنده |
| معماری | [رجیستری زبان و توسعه‌پذیری ترجمه چت](architecture/chat-translation-language-registry.md) | LOT-CHAT-LANG-001؛ ۱۲ Locale، ۱۳۲ جهت ترجمه و افزودن زبان آینده |
| معماری | [ارزیابی Provider ترجمه چت](architecture/chat-translation-provider-evaluation.md) | LOT-CHAT-TRANSLATION-EVAL-001؛ نامزدهای Provider، پروتکل Benchmark و دروازه‌های انتشار |
| معماری | [احراز کیفیت ترجمه چت در ۱۳۲ جهت](architecture/chat-translation-132-direction-qualification.md) | LOT-CHAT-QUAL-001؛ احراز هر جفت، بازبینی انسانی MQM، نمونه‌گیری و دروازه انتشار |
| معماری | [مشخصات Corpus مرجع ترجمه چت](architecture/chat-translation-reference-corpus.md) | LOT-CHAT-CORPUS-001؛ تألیف مبتنی بر قصد، مرجع طلایی و تفکیک مجموعه چالشی از نمونه نماینده |
| معماری/داده | [سناریوهای چالشی ترجمه چت](../en/architecture/chat-translation-challenge-cases.csv) | ۴۸ Seed مصنوعی در شش خانواده ریسک‌محور؛ هنوز Localeبومی‌سازی یا بازبینی طلایی نشده‌اند |
| معماری/داده | [ماتریس ۱۳۲ جفت جهت‌دار](../en/architecture/chat-translation-132-direction-matrix.csv) | موجودی ماشینی؛ هر ۱۳۲ جهت در ابتدا ارزیابی‌نشده و غیرفعال‌اند |
| معماری | [اتوماسیون رشد و محتوا](architecture/growth-content-automation.md) | LOT-GROWTH-001؛ SEO/GEO/AEO چندزبانه و گردش کانال |
| معماری | [اعلان هوشمند](architecture/smart-notifications.md) | LOT-NOTIF-001؛ Inbox و تحویل تحت Policy |
| مهندسی | [برنامه Prototype معماری و شواهد](engineering/architecture-prototype-plan.md) | LOT-PROT-001؛ هشت آزمایش الزامی و شواهد پذیرش |
| مهندسی | [آزمایش P-01 جداسازی Tenant](engineering/prototypes/p01-tenant-isolation.md) | LOT-PROT-P01-001؛ آزمایش محدود HTTP/PostgreSQL RLS و Jobهای Async؛ ۲۰ تست CI موفق شامل مقایسه هویت `session_user` مستقل برای هر Tenant؛ P-01 کامل همچنان نامعین است |
| مهندسی | [نمونه دسترسی پشتیبانی در P-01](engineering/prototypes/p01-support-breakglass.md) | LOT-PROT-P01-SUPPORT-001؛ دسترسی پشتیبانی محدود، زمان‌دار و فقط‌خواندنی با Audit فقط‌افزودنی؛ ۲۶ تست CI موفق در PR شماره ۳۹، فقط آزمایش ساختگی و غیرProduction |
| مهندسی | [جداسازی Data Planeهای ثانویه در P-01](engineering/prototypes/p01-data-plane-isolation.md) | LOT-PROT-P01-DATA-001؛ مرز Tenant در Cache/Object/Search/Reporting؛ ۳۰ تست CI موفق در PR شماره ۴۲؛ فقط Adapterهای ساختگی و رفتار Provider تأییدنشده |
| مهندسی | [کارگزار اعتبارنامه و Pool اختصاصی Tenant در P-01](engineering/prototypes/p01-tenant-pool-broker.md) | LOT-PROT-P01-POOL-001؛ Resolve امن اعتبارنامه، Pool محدود، بررسی هویت دیتابیس، Eviction و تخلیه ایمن Lease هنگام لغو/Shutdown؛ ۴۸ تست CI در PR شماره ۴۹ موفق، فقط ساختگی و P-01 همچنان Partial است |
| مهندسی | [ثبت سند دوطرفه محدود به Tenant در P-02](engineering/prototypes/p02-ledger-posting.md) | LOT-PROT-P02-001؛ مبلغ صحیح دقیق، توازن مستقل هر ارز، Journal تغییرناپذیر، Idempotency درخواست/اثر مالی، مرز امن SECURITY DEFINER و Transactional Outbox؛ ۲۵ تست CI موفق در PR شماره ۴۶، فقط آزمایش ساختگی |
| مهندسی | [تحویل Outbox محدود به Tenant در P-03](engineering/prototypes/p03-outbox-delivery.md) | LOT-PROT-P03-001؛ Relay مبتنی بر Lease، Retry محدود/Dead-letter، Fence کردن Worker قدیمی و Inbox تغییرناپذیر Consumer؛ ۱۰ تست CI موفق در PR شماره ۵۰، فقط آزمایش ساختگی |
| مهندسی | [تکامل Schema و سازگاری در P-04](engineering/prototypes/p04-schema-evolution.md) | LOT-PROT-P04-001؛ Expand افزایشی، سازگاری App/Worker قدیم و جدید، Backfill قابل ادامه و محدود به Tenant، Checksum Migration، Lock Timeout و بازیابی Index Concurrent؛ ۷ تست CI در PR شماره ۵۱ موفق، فقط آزمایش ساختگی |
| مهندسی | [یکپارچه‌سازی Outbox مالی در P-03C](engineering/prototypes/p03-ledger-outbox-integration.md) | LOT-PROT-P03C-001؛ اتصال ledger_outbox تغییرناپذیر P-02 به Delivery State محدود به Tenant در یک تراکنش PostgreSQL؛ ۱۵ تست CI در PR شماره ۶۰ موفق، فقط ساختگی |
| مهندسی | [اتصال Provider Inbox به Ledger در P-03D](engineering/prototypes/p03-provider-ledger-integration.md) | LOT-PROT-P03D-001؛ Inbox امضاشده Provider و Posting اتمیک محصول‌محور در P-02 همراه Outbox در P-03C؛ ۲۲ تست P-03D، ۱۵ تست P-03C و ۲۵ تست P-02 روی Head `b75a2e12` در PR شماره ۶۱ موفق؛ فقط آزمایش ساختگی |
| مهندسی | [تحویل رویداد Provider در P-03](https://github.com/tecpey/lottorito-platform/pull/41) | آزمایش موازی Provider Ingress/Delivery؛ ۲۲ تست ساختگی در PR شماره ۴۱ گزارش شده؛ هنوز از Posting در P-02 جداست |
| مهندسی | [Backup، Restore و PITR در P-05A](engineering/prototypes/p05-backup-restore-recovery.md) | LOT-PROT-P05A-001؛ Backup فیزیکی، آرشیو WAL، اعتبارسنجی Manifest و تمرین PITR؛ اثبات بازیابی ساختگی |
| مهندسی | [بازیابی Object، Key و Event در P-05B](engineering/prototypes/p05b-object-key-event-recovery.md) | LOT-PROT-P05B-001؛ Checksum شیء، شکست Wrapped Key، Replay مرتب، Idempotency و تطبیق Ledger؛ اثبات بازیابی ساختگی |
| مهندسی | [Failover، Fencing و Failback در P-05C](engineering/prototypes/p05c-failover-fencing-failback.md) | LOT-PROT-P05C-001؛ واگرایی Replication، Epochهای Fencing، Rewind و Failback؛ اثبات HA ساختگی بدون ادعای RPO/RTO Production |
| مهندسی | [Observability و حریم خصوصی در P-06](engineering/prototypes/p06-observability-privacy.md) | LOT-PROT-P06-001؛ هم‌بستگی Trace/Log، ارجاع HMAC، RLS Tenant، دسترسی Forensic ممیزی‌شده و کنترل Cardinality؛ فقط ساختگی |
| مهندسی | [مرزبندی محصولات در P-07A](engineering/prototypes/p07a-product-isolation.md) | LOT-PROT-P07A-001؛ Dependency Graph محصول و مالکیت Deny-by-default قابلیت مشترک؛ اثبات معماری ساختگی |
| مهندسی | [پلتفرم مشترک و مرزهای اعتماد در P-07B](engineering/prototypes/p07b-shared-trust-boundaries.md) | LOT-PROT-P07B-001؛ مالکیت قابلیت مشترک، مرز Contract و Authorization؛ اثبات امنیتی ساختگی |
| مهندسی | [چرخه عمر مستقل محصول در P-07C](engineering/prototypes/p07c-independent-lifecycle.md) | LOT-PROT-P07C-001؛ فعال‌سازی محصول، جداسازی Schema/Configuration، Promotion/Rollback و ردیابی White-label؛ ۴۱ تست CI موفق، فقط ساختگی |
| مهندسی | [استقرار، Health Gate و Rollback در P-08](engineering/prototypes/p08-deployment-health-rollback.md) | LOT-PROT-P08-001؛ Artifact قطعی، سازگاری Provenance، Secret فقط در Runtime، Health Gate و بازیابی آگاه از Schema؛ ۴۵ تست CI در PR شماره ۵۹ موفق، فقط ساختگی |
| مهندسی | [راهنمای عملیاتی ایجنت‌ها](engineering/agent-operating-manual.md) | مسیریابی کم‌هزینه و تحویل کار |
| مهندسی | [دفتر ثبت تصمیم‌ها](engineering/decision-register.md) | دستور مالک، پیشنهاد و تصمیم باز |
| مهندسی | [خط مبنای آمادگی Production در P-10A](engineering/prototypes/p10a-production-readiness-baseline.md) | LOT-PROT-P10A-001؛ Ancestry راستی‌آزمایی‌شده PR، CI روی Head دقیق، محدودیت شواهد ساختگی و Gateهای مهاجرت/عملیات P-10B تا P-10F |
| مهندسی | [پروتکل Inventory فقط‌خواندنی منابع در P-10B](engineering/prototypes/p10b-read-only-source-inventory.md) | LOT-PROT-P10B-001؛ مجوز Read-only محدود، قالب Query فقط Metadata در PostgreSQL، Lineage و Ambiguity Register؛ بدون اجرای دسترسی به منبع |
| مهندسی | [معماری مهاجرت مرحله‌ای در P-10C](engineering/prototypes/p10c-migration-architecture.md) | LOT-PROT-P10C-001؛ الگوهای مهاجرت مستقل از منبع، همزیستی با Writer یکتا، Backfill قابل‌ادامه و Idempotent، تطبیق مالی، Fencing در Cutover و بازیابی وابسته به وضعیت؛ بدون انتخاب مبدأ/مقصد یا مجوز Migration |
| مهندسی | [معماری امنیت و حاکمیت در P-10D](engineering/prototypes/p10d-security-governance-architecture.md) | LOT-PROT-P10D-001؛ Zero Trust، Authorization دارای Scope، جداسازی سرتاسری Tenant، کنترل RLS/Runtime Role، هویت Workload، چرخه عمر Secret/Key، Audit، Privacy و Verification امنیتی؛ صرفاً طراحی و بدون ارزیابی کنترل مستقر |
| مهندسی | [وضعیت پروژه](engineering/project-status.md) | وضعیت تأییدشده و نقطه ادامه |
| مهندسی | [نقشه راه](engineering/roadmap.md) | توالی پیشنهادی و دروازه‌های تحویل |

## کنترل خودکار مستندات

Validator ساختاری در [scripts/check_docs.py](../../scripts/check_docs.py) جفت‌بودن مسیرهای Markdown، شناسه‌های پایدار و یکتا، عنوان سطح اول، Metadata نسخه/وضعیت و لینک‌های محلی نسبی را بررسی می‌کند. GitHub Actions آن را از طریق [Workflow حاکمیت مستندات](../../.github/workflows/docs-governance.yml) اجرا می‌کند. این کنترل‌ها هم‌ارزی معنایی ترجمه را اثبات نمی‌کنند؛ بازبینی انسانی همچنان الزامی است. یک Revision قبلی مستندات PR شماره ۵۹ با پیشوند `1046b525...` در اجرای [45577321154](https://github.com/tecpey/lottorito-platform/actions/runs/45577321154) از Documentation Governance عبور کرد؛ برای نتیجه آخرین Head دقیق به PR شماره ۵۹ مراجعه شود. این فقط اعتبارسنجی ساختار و لینک است، نه گواهی هم‌ارزی معنایی ترجمه.

## انضباط شواهد و وضعیت

مخزن همچنان مستندات‌محور است. وجود سند یا طراحی، پیاده‌سازی را اثبات نمی‌کند. بدون شواهد مخزن و تست، کد برنامه، Schema دیتابیس، اتصال Provider، تأیید Sandbox، پردازش مالی، پرداخت، CI خودکار یا Deploy عملیاتی را تکمیل‌شده معرفی نکنید.

از وضعیت‌های صریح **Proposed / پیشنهادی**، **Implemented / پیاده‌سازی‌شده**، **Verified / راستی‌آزمایی‌شده** و **Blocked / مسدود** استفاده کنید. ادعای Verified باید رفتار، تست/شاهد، Commit و محیط را مشخص کند.

## همگام‌سازی دوزبانه

هر تغییر معنادار در docs/fa/ باید در همان شاخه و Pull Request همراه با نسخه انگلیسی هم‌معنا در docs/en/ انجام شود. هم‌ارزی فرمول، مبلغ، محدودیت، وضعیت، مثال، معیار پذیرش و الزام امنیتی را بررسی کنید؛ وجود هر دو فایل کافی نیست.

## حاکمیت مشارکت

پیش از مشارکت، [AGENTS.md](../../AGENTS.md) را بخوانید. از شاخه کاری و Pull Request استفاده کنید. بدون مجوز صریح مالک، Merge، Deploy، تغییر تنظیمات مخزن یا عملیات مخرب انجام ندهید.


## تضمین کیفیت ترجمه Live Chat
- [مشخصات Corpus مرجع و مجموعه چالشی](architecture/chat-translation-reference-corpus.md) و [کاتالوگ قراردادهای آزمون در سطح Case](architecture/chat-translation-test-contracts.md) مدل شواهد را تعریف می‌کنند. CSV چهل‌وهشت‌ردیفی [قراردادهای آزمون](../en/architecture/chat-translation-test-contracts.csv) مشخص شده اما اجرا نشده است؛ Fixtureهای بومی Locale، مراجع انسانی و Harness اجرایی همچنان باقی‌اند.

- [مشخصات اتم‌سازی معنایی و Fixtureهای Context](architecture/chat-translation-semantic-atoms.md)، [۸۴ اتم معنایی ساختاریافته](../en/architecture/chat-translation-semantic-atoms.json) و [چهار Fixture مرتب‌شده Context](../en/architecture/chat-translation-context-fixtures.json) Oracle معنایی آزمون را تعریف می‌کنند؛ این فایل‌ها داده طلایی بومی Locale یا شاهد اجرای آزمون نیستند.

- [راهنمای ارزیاب و پروتکل کالیبراسیون](architecture/chat-translation-annotator-handbook.md) و [۱۲ مشخصات Anchor](../en/architecture/chat-translation-annotation-anchors.csv) بازبینی انسانی و کالیبراسیون را تعریف می‌کنند؛ هیچ کالیبراسیون اختصاصی Locale اجرا نشده است.


## کیفیت بومی‌سازی Live Chat
- [LOT-CHAT-LOCALE-AUTHORING-001 — راهنمای تألیف مستقل متن مبدأ برای ۱۲ Locale](architecture/chat-translation-locale-authoring.md): تولید مستقل متن مبدأ بر اساس قصد معنایی؛ بدون ادعای وجود محتوای بومی یا تأیید Locale.

- [LOT-CHAT-AUTHOR-QUALIFICATION-001 — چارچوب احراز صلاحیت نویسندگان و بازبین‌ها](architecture/chat-translation-author-qualification.md): صلاحیت مبتنی بر شواهد و تفکیک نقش؛ هیچ نامزدی ارزیابی یا تأیید نشده است.


## ارزیابی احراز صلاحیت Live Chat
- [LOT-CHAT-QUALIFICATION-ASSESSMENT-001 — Blueprint ارزیابی احراز صلاحیت](architecture/chat-translation-qualification-assessment.md) و [Blueprint ماشین‌خوان نقش/تکلیف](../en/architecture/chat-translation-qualification-assessment.json): چهار ابزار مستقل، شواهد اعتبار/پایایی/انصاف، مرز بانک سؤال امن و تعیین آستانه پس از پایلوت؛ هیچ نامزد یا Locale تأیید نشده است.


### موتور هوشمند ترجمه Live Chat
- [LOT-CHAT-AI-ENGINE-001 — معماری موتور ترجمه هوشمند](architecture/chat-ai-translation-engine.md) — معماری مستقل از Provider، ارزیابی کاندید OpenAI Responses API، حاکمیت Benchmark مدل‌ها و کنترل‌های حریم خصوصی/هزینه/Fallback. هیچ مدل یا Runtime تصویب نشده است.


### Benchmark مدل‌های ترجمه Live Chat
- [LOT-CHAT-MODEL-BENCHMARK-001 — پروتکل کنترل‌شده Benchmark مدل‌ها](architecture/chat-model-benchmark.md) و [رجیستری ماشین‌خوان پروتکل](../en/architecture/chat-model-benchmark.json): مقایسه جفت‌شده و کور، ارزیابی انسانی MQM، ناورداهای بحرانی، عدم قطعیت و هزینه هر ترجمه پذیرفته‌شده؛ هنوز اجرا نشده و هیچ مدلی تأیید نشده است.


### Harness آفلاین Benchmark ترجمه Live Chat
- [LOT-CHAT-BENCHMARK-HARNESS-001 — مشخصات Harness آفلاین Mock](architecture/chat-translation-benchmark-harness.md)، [Schema ورودی](../en/architecture/chat-translation-benchmark-input.schema.json)، Fixture مصنوعی پنج‌موردی و Runner محلی. بدون Adapter شبکه/API و بدون شواهد کیفیت ترجمه.
## قابلیت اطمینان و بازیابی پس از بحران

- [P-10E — معماری قابلیت اطمینان، تاب‌آوری و بازیابی پس از بحران](engineering/prototypes/p10e-reliability-disaster-recovery-architecture.md): خط مبنای طراحی مستقل از منبع برای Backup، بازیابی، Failover، Tenant Restore، SLO و شواهد DR؛ فاقد مجوز عملیات.


## آمادگی عملیاتی و راستی‌آزمایی

- [P-10F — چارچوب آمادگی عملیاتی، راستی‌آزمایی و پذیرش انتشار](engineering/prototypes/p10f-operational-readiness-verification-framework.md): طبقه‌بندی Evidence، بلوغ کنترل، Gateهای انتشار، پذیرش دامنه‌های پرریسک و حاکمیت Exception؛ فاقد مجوز انتشار.


## معماری امنیت دیتابیس

- [LOT-SEC-TB-001 — معماری مرز اعتماد دیتابیس](security/database-trust-boundary-architecture.md): موجودی مبتنی بر شواهد از Principalهای دیتابیس، عضویت Roleها، قابلیت‌های SECURITY DEFINER، هویت Tenant/Product، اعتبارنامه مدیریت و مسیرهای Worker؛ گزینه‌های A/B/C همچنان پیشنهادی‌اند و هیچ اصلاح یا تغییر Production مجاز نشده است.
