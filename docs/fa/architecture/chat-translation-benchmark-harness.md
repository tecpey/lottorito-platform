# Harness آفلاین Benchmark ترجمه Live Chat

**شناسه سند:** LOT-CHAT-BENCHMARK-HARNESS-001 | **تصمیم:** LDR-046 | **نسخه:** 1.0.0  
**وضعیت:** فقط Harness با Mock آفلاین؛ بدون Adapter برای Provider خارجی؛ بدون فراخوانی API؛ هیچ مدل یا جفت‌زبانی احراز نشده است.

## ۱. هدف و مرز قطعی

این بسته قرارداد اجرای قابل‌بازتولید و مستقل از Provider و یک Harness مرجع محلی را برای آزمون هماهنگ‌سازی Benchmark ایجاد می‌کند. عمداً فقط یک Provider قطعی از نوع Mock پیاده‌سازی شده است. این بسته نه Runtime ترجمه Live Chat است و نه اتصال OpenAI.

Harness اعتبارسنجی ورودی و الزام داده مصنوعی، ترتیب قطعی سناریوها با Seed ثبت‌شده، استفاده مجدد از Idempotency Key ثابت هر سناریو در Retry، طبقه‌بندی صریح خطاهای Retryپذیر و محدودیت تلاش‌ها، بررسی شکل پاسخ و تعداد رخدادهای هم‌پوشان Protected Tokenها، اعتبارسنجی سخت‌گیرانه Response/Usage و Manifest/Artifactهای JSONL با Schema محدود و آزمون آفلاین برای مسیرهای موفق/خطای گذرا/غیرقابل Retry/تغییر Token را نشان می‌دهد.

این Harness کیفیت ترجمه، صحت معنایی، طبیعی‌بودن زبان بومی، دسترسی مدل/API، رفتار Provider، جداسازی Tenant در سرویس در حال اجرا، تأخیر، صورتحساب، انطباق حریم خصوصی یا آمادگی Production را اثبات نمی‌کند.

## ۲. جداسازی معماری

۱. **Dataset Loader:** فقط ورودی JSON نسخه‌دار با برچسب دقیق SYNTHETIC می‌پذیرد؛ طبقه‌بندی دیگر یا Case نامعتبر را رد می‌کند.  
۲. **Runner/Orchestrator:** ترتیب سناریوها را با Seed ثبت‌شده تعیین می‌کند، سقف تعداد Case و تلاش را اعمال می‌کند، Idempotency Key وابسته به Run می‌سازد و Adapter را هماهنگ می‌کند.  
۳. **قرارداد Provider Adapter:** رابط محدود translate(request) دارد. فقط MockProviderAdapter پیاده‌سازی شده است. هیچ HTTP Client، SDK، Credential، DNS، Socket یا کد شبکه‌ای وجود ندارد.  
۴. **بررسی مستقل و Artifact Writer:** شکل پاسخ و تعداد دقیق Protected Tokenها را بررسی می‌کند، وضعیت ارزیابی معنایی را NOT_EVALUATED ثبت می‌کند و Manifest و نتایج JSONL را به‌صورت اتمیک می‌نویسد.

هر OpenAI Adapter آینده نیازمند تغییر جداگانه و بازبینی مستقل است. تغییر نام Provider در Fixture یا Configuration نباید امکان اتصال واقعی ایجاد کند.

## ۳. قرارداد ورودی

سند ورودی شامل schema_version، data_classification=SYNTHETIC و Caseهایی با شناسه پایدار، رشته برچسب زبان مبدأ/مقصد، متن مبدأ، Protected Tokenهای صریح، توالی پاسخ/خطای Mock آفلاین و نتیجه مورد انتظار Harness است. Loader قالب نحوی شبیه BCP 47 را کنترل می‌کند، نه Canonicalization کامل در برابر Registry رسمی IANA. محدودیت‌های Runtime اکنون شامل اندازه Dataset تا ۱ MiB، حجم تجمیعی متن تا ۵۱۲ KiB، طول Description/Source/Response، طول Locale و شناسه‌ها، حداکثر ۱۰۰ Protected Token در هر Case، طول هر Token تا ۵۱۲ نویسه و حداکثر ۱۰ رخداد Mock در هر Case است. قرارداد کامل سطح بالای Dataset (فیلدهای الزامی/مجاز، نسخه Schema، طبقه‌بندی SYNTHETIC و طول Description)، Schema مربوط به Case، سقف متن/Token/Event، محدودیت `retry_after_ms` (از صفر تا ۲٬۱۴۷٬۴۸۳٬۶۴۷)، سقف هر شمارنده Usage (از صفر تا ۲٬۱۴۷٬۴۸۳٬۶۴۷) و بودجه تجمیعی متن در ورودی‌های In-memory تابع `execute_run()` دوباره اعمال می‌شود؛ بنابراین ساخت مستقیم Objectهای Python راهی برای دورزدن محدودیت‌های Loader فایل نیست. قرارداد سطح Case نیز مستقلاً توسط `MockProviderAdapter` کنترل می‌شود. JSON Schema نیز این حدود عددی را منعکس می‌کند. ورودی مستقیم Python علاوه بر این، فقط Containerها و Scalarهای Built-in سازگار با JSON را می‌پذیرد و Subclass سفارشی را قبول نمی‌کند. Mock Adapter از توالی رخدادهای ورودی Snapshot مستقل می‌سازد و با Fingerprint دقیق مجموعه Caseها مقید می‌شود؛ مجموعه تغییرکرده یا Adapter ساخته‌شده برای Caseهای دیگر رد می‌شود. طول و UTF-8 بودن متن پاسخ Mock و سقف Usage نیز پیش از Hash یا ساخت Artifact دوباره کنترل می‌شود. بایت‌های ورودی فقط با UTF-8 سخت‌گیرانه Decode می‌شوند (ورودی باینری UTF-16/UTF-32 و Surrogateهای نامعتبر رد می‌شوند)؛ پیش از Parse، یک Scanner آگاه از رشته‌ها عمق تو‌در‌تویی JSON را به ۶۴ سطح محدود می‌کند (براکت‌های داخل رشته‌های نقل‌قول‌شده یا Escapeشده شمرده نمی‌شوند) و خطای Recursion خود Parser نیز به خطای کنترل‌شده HarnessError تبدیل می‌شود. Parser همچنین کلید تکراری Object و ثابت عددی غیراستاندارد را رد می‌کند.

توالی Mock صرفاً ابزار آزمون است؛ خروجی مدل، ترجمه Gold یا Reference ارزیابی نیست. نباید به‌عنوان شواهد مدل وارد Corpus ارزیابی کیفیت شود.

Fixture عمومی فقط رشته‌های مصنوعی Smoke Test دارد. برچسب SYNTHETIC صرفاً اظهار فراخواننده است، نه تشخیص خودکار PII یا اثبات منشأ مصنوعی؛ Loader متن آزاد را برای کشف داده شخصی/مشتری واقعی بررسی نمی‌کند. این بسته مرز امن دریافت داده نیست. Fixture عمومی را به مثال‌های مصنوعی تأییدشده محدود نگه دارید. Transcript مشتری/بازیکن واقعی، داده شخصی، Credential، Answer Key امن، Mutantهای محرمانه ارزیابی انسانی یا یادداشت محرمانه Reviewer به آن اضافه نشود. شناسه Case فقط از الگوی `SMOKE-*` یا `CASE-*`، شناسه سناریو از خانواده‌های مصوب `GEN`/`FIN`/`SEC`/`CTX`/`FMT`/`OPS`، شناسه Run از UUID استاندارد و Seed از عدد صحیح بدون علامت ۶۴ بیتی پیروی می‌کند. این محدودیت نحوی احتمال نشت تصادفی شناسه را کم می‌کند، اما PII را تشخیص نمی‌دهد؛ نام، ایمیل، شماره تلفن، شناسه حساب یا Secret را در شناسه‌ها یا متن آزاد قرار ندهید.

## ۴. شناسه اجرا و بازتولیدپذیری

هر اجرا Run ID از نوع UUID استاندارد و زمان UTC، نسخه Harness/Protocol و شناسه سند، شناسه Schema ورودی، Revision اختیاری منبع (فقط در صورت وجود Git Commit SHA استاندارد ۴۰ یا ۶۴ نویسه‌ای با حروف کوچک هگزادسیمال؛ هر مقدار محیطی دیگر حذف می‌شود)، SHA-256 کانونیکال شیء Dataset پس از Parse (JSON با UTF-8، کلیدهای مرتب و جداکننده‌های فشرده؛ بنابراین تغییر Whitespace یا ترتیب کلیدها Digest را تغییر نمی‌دهد)، نسخه Python، Seed عددی بدون علامت ۶۴ بیتی و ترتیب نهایی Caseها، نام و نسخه Adapter، سقف تلاش و نسخه سیاست Retry، فهرست صریح دسته‌های Retryپذیر، وضعیت استفاده از شبکه خارجی و داده مشتری (هر دو False)، وضعیت ارزیابی معنایی (همیشه NOT_EVALUATED) و نسخه Schema خروجی را ثبت می‌کند. مقدار `customer_data_used=false` صرفاً اظهار فراخواننده تحت قرارداد داده مصنوعی است و واقعیت مستقلاً راستی‌آزمایی‌شده نیست؛ Harness متن آزاد را برای PII بررسی نمی‌کند.

ترتیب با مرتب‌سازی بر اساس SHA-256 مقدار Seed عددی به‌علاوه Case ID ساخته می‌شود؛ با ورودی و Seed یکسان، ترتیب یکسان خواهد بود. Seed عمداً عددی است تا متن دلخواه کاربر در Manifest ذخیره نشود. این Seed به معنی نمونه‌گیری آماری تصادفی نیست و Corpus نماینده ایجاد نمی‌کند.

Loader، Digest کانونیکال Dataset را برمی‌گرداند و `execute_run()` پیش از ساخت Manifest آن را با محتوای دقیق Dataset در حافظه دوباره محاسبه و تطبیق می‌دهد؛ Digest معتبر از نظر قالب اما نامرتبط رد می‌شود. Idempotency Key هر Case از Run ID و Case ID مشتق می‌شود و در تمام تلاش‌های همان Case ثابت می‌ماند. این فقط هویت Retry محلی را می‌آزماید و اجرای دقیقاً یک‌باره Provider خارجی را تضمین نمی‌کند.

## ۵. قرارداد Retry

قرارداد ورودی فقط یک Allow-list محدود از دسته خطاها را می‌پذیرد: rate_limit، server_overloaded، transient_timeout، authentication، authorization، quota، billing، invalid_request، unsupported_configuration، policy، refusal و unknown. فقط سه دسته نخست Retryپذیرند. رشته آزاد و ناشناخته خطای Provider رد می‌شود تا وارد Artifact نشود.

خطای احراز هویت/مجوز، درخواست نامعتبر یا پیکربندی پشتیبانی‌نشده، سقف سخت Billing/Quota، Policy/Refusal، خطای Schema پاسخ یا Protected Token و خطای ناشناخته Retryپذیر نیستند.

تعداد تلاش بین ۱ تا ۳ محدود است. Harness آفلاین Mock فقط زمان پیشنهادی Retry را ثبت می‌کند و منتظر نمی‌ماند. Adapter زنده آینده باید Retry-After معتبر را حداقل زمان انتظار بداند، Jitter اضافه کند، Deadline کلی و Retry Budget داشته باشد و Retryهای SDK را غیرفعال کند یا در همان سقف کل تلاش‌ها بشمارد. Retry Loopهای مستقل نباید روی هم انباشته شوند. Timeout اثبات نمی‌کند Provider درخواست را پردازش نکرده است.

خطای معنایی خروجی به‌صورت خودکار Retry نمی‌شود. Fan-out مدل یا Fallback خاموش در این بسته پیاده‌سازی نشده است.

## ۶. قرارداد اعتبارسنجی

Harness آفلاین فعلی فقط فیلدهای الزامی پاسخ، غیرخالی بودن متن UTF-8 با سقف ۲۰٬۰۰۰ نویسه، شکل Token Usage با سقف هر شمارنده عدد صحیح نامنفی برابر ۲٬۱۴۷٬۴۸۳٬۶۴۷ (در صورت ارائه)، و تطبیق دقیق Multiset توکن‌های محافظت‌شده با احتساب تعداد تکرار را بررسی می‌کند. متن پاسخ بزرگ‌تر از سقف، پیش از UTF-8 Encoding، نرمال‌سازی فاصله‌ها یا Hash رد می‌شود و Output Digest آن null می‌ماند؛ Artifact Verifier نیز همین ناوردا را اعمال می‌کند. اگر فیلد `usage` ارائه شود، باید یک Object شامل هر دو شمارنده عدد صحیح محدودشده باشد و اگر `retry_after_ms` ارائه شود، باید عدد صحیح محدودشده باشد؛ مقدار صریح JSON از نوع `null` برای هر دو فیلد رد می‌شود و حذف فیلد به معنی در دسترس نبودن مقدار است.

این Harness تشخیص زبان، هم‌ارزی Semantic Atom، قطبیت/شرط/اتصال Entity، MQM، ایمنی RTL/Bidi، ارزیابی Prompt Injection، کفایت متن مبدأ یا طبیعی‌بودن متن مقصد را پیاده‌سازی نمی‌کند. این موارد Validatorهای آینده و ارزیابی انسانی مستقل هستند. حفظ Token برای برخی سناریوها لازم است، اما صحت معنایی نیست.

عدم تطبیق Token یک رد سخت Harness است و Retry نمی‌شود. تعداد رخدادهای دقیق و هم‌پوشان رشته نیز شمرده می‌شود (جست‌وجو در هر مرحله یک نویسه جلو می‌رود)؛ اسکن هر Token به‌محض عبور تعداد رخداد مشاهده‌شده از تعداد مورد انتظار متوقف می‌شود تا در صورت وجود رخداد اضافی، متن بی‌دلیل تا انتها اسکن نشود. Normalization یونیکد، تغییر نشانه‌گذاری یا تطبیق تقریبی مجاز نیست تا تغییر Token پنهان نشود.

## ۷. Artifactها و حریم خصوصی

اجرای موفق آفلاین این فایل‌ها را می‌نویسد:
- manifest.json: Metadata ثبت‌شده اجرا و Digest مجموعه ورودی؛
- results.jsonl: یک رکورد برای هر Case، شامل نتیجه، تعداد تلاش، Request ID، Idempotency Key، Hash مبدأ، Hash خروجی در صورت UTF-8 معتبر بودن متن پاسخ، نتیجه Token و semantic_evaluation=NOT_EVALUATED. پاسخ دارای Unicode نامعتبر رد می‌شود و عمداً Hash خروجی دریافت نمی‌کند.

هر فایل ابتدا در فایل موقت نوشته و سپس به‌صورت اتمیک جایگزین می‌شود؛ results.jsonl پیش از manifest.json منتشر می‌شود و Manifest نشانگر نهایی Commit است که Digest نتایج را در خود دارد. Writer و Verifier اجرایی، شکل دقیق و Allow-list شده Manifest/Result/Attempt/Usage و ناورداهای بین رکوردها را اعمال می‌کنند: سازگاری Status و Expectation، Reason Code محدود و مقید به نتیجه Attempt نهایی و Error/Validation Enum، هویت ثابت Protocol، Timestamp استاندارد UTC و Grammar محدود نسخه انتشار Python، توالی Response/Error، طبقه‌بندی Retry، اتصال Idempotency Key و Request ID به Run/Case/Attempt، یکتایی ترتیب Caseها، بازمحاسبه مستقل ترتیب Caseها از Seed ثبت‌شده، سقف تلاش و مجموع Usage. در فیلدهای Metadata ذخیره‌شده، رشته آزاد پذیرفته نمی‌شود. Verifier همچنین الزام می‌کند پوشه Artifact دقیقاً فقط دو فایل عادی مورد انتظار (`manifest.json` و `results.jsonl`) را داشته باشد و هر ورودی ثبت‌نشده دیگری را رد می‌کند. Writer/Verifier کلیدهای تکراری JSON، ثابت‌های عددی غیراستاندارد، فایل Artifact دارای Symlink، Artifact حجیم، فیلد ناشناخته و کلید ممنوعه متن خام/Secret را به‌صورت بازگشتی رد می‌کنند. SHA-256 تغییر بایت‌ها نسبت به Manifest را آشکار می‌کند؛ اما چون Manifest امضا نشده و به ریشه اعتماد مستقلی متصل نیست، تضمین اصالت رمزنگاری‌شده Artifact محسوب نمی‌شود. مصرف‌کننده باید هر Run فاقد Manifest معتبر یا دارای Hash نامنطبق را رد کند. پوشه خروجی باید جدید یا خالی باشد؛ Artifact موجود بی‌صدا بازنویسی نمی‌شود. فایل‌های مرحله‌ای fsync می‌شوند و در سیستم‌عامل‌های پشتیبانی‌کننده، پس از انتشار Manifest، Directory نیز fsync می‌شود. این روش Primitive تراکنش چندفایلی نیست و رقابت خصمانه هم‌زمان روی مسیرها را به‌طور کامل حذف نمی‌کند. اپراتور CLI باید پوشه خروجی و مسیر والد آن را در محلی انتخاب کند که Processهای محلی غیرقابل‌اعتماد امکان نوشتن هم‌زمان در آن را نداشته باشند؛ Harness برای دفاع از پوشه مشترک و قابل‌نوشتن توسط مهاجم طراحی نشده است. اگر چنین تهدیدی وارد دامنه شود، پیش از Deployment باید از پوشه ایزوله مخصوص هر Run با مجوزهای اعمال‌شده توسط سیستم‌عامل، یا پیاده‌سازی فایل‌سیستم مبتنی بر Directory/File Descriptor و No-Follow همراه با آزمون‌های رقابت خصمانه استفاده شود. نه متن خام مبدأ و نه متن خروجی در رکورد نتایج کپی نمی‌شود. Runner آفلاین همچنین هر Adapterی جز کلاس دقیق MockProviderAdapter را رد می‌کند. Fixture Smoke Test مصنوعی و Version-controlled است.

Adapter زنده آینده باید جداگانه تزریق و چرخش Secret سمت سرور، عدم ثبت API Key یا Authorization Header، حداقل‌سازی Payload و Redaction، بازبینی Endpoint/Region/Retention/store/قرارداد و حریم خصوصی، Gate مجوز Tenant/Policy/Cache پیش از خروج داده، اتصال Request ID Provider به Trace ID داخلی، Telemetry مصرف/Rate Limit/Billing و رفتار Cancellation/Deadline/Retry/Circuit Breaker/Budget را مشخص کند.

مرجع API OpenAI نگهداری API Key خارج از کد سمت کلاینت را توصیه می‌کند و Request ID و Headerهای Rate Limit را مستند کرده است. راهنمای Rate Limit نیز Retry محدود، رعایت Retry-After، افزودن Jitter و جلوگیری از تکثیر Retry در لایه SDK و برنامه را لازم می‌داند. این‌ها الزامات Adapter زنده آینده‌اند، نه رفتاری که Mock فعلی اثبات کرده باشد. [مرجع API](https://developers.openai.com/api/reference/overview) · [Rate Limits](https://developers.openai.com/api/docs/guides/rate-limits)

## ۸. راهبرد آزمون و پذیرش

اجرای CLI آفلاین و مجموعه آزمون:

    python -m tools.chat_translation_benchmark.harness --input tests/fixtures/chat_translation_benchmark_smoke.json --output-dir /tmp/lottorito-chat-benchmark-smoke
    python -m unittest discover -s tests -p "test_chat_translation_benchmark_harness.py" -v
    python scripts/check_chat_translation_benchmark_harness.py

آزمون‌های الزامی شامل رخدادهای هم‌پوشان Protected Token، رد Artifact تو‌در‌تو و فیلد ناشناخته، Allow-list کردن Usage، الزام داده مصنوعی، ترتیب قطعی، پاسخ Mock موفق، Retry محدود خطای گذرا، عدم Retry خطای غیرقابل Retry، ثبات Idempotency Key، رد Token حذف‌شده/تغییرکرده/تکرارشده، وضعیت معنایی NOT_EVALUATED، Parse شدن Artifact و تطبیق Hash، جلوگیری از بازنویسی پوشه خروجی و نبود Adapter خارجی است.

Pass شدن تست محلی فقط رفتار هماهنگ‌سازی آفلاین آزموده‌شده را ثابت می‌کند؛ هیچ مدل ترجمه یا جهت زبانی را احراز نمی‌کند.

## ۹. دروازه‌های توسعه مرحله‌ای

۱. **Harness آفلاین Mock:** همین بسته؛ بدون شبکه.  
۲. **بازبینی قرارداد Provider:** Schema دقیق API، Snapshot مدل، Auth، Timeout، Cancellation، Retry، Usage و نگاشت Request ID؛ هنوز بدون Credential زنده.  
۳. **Smoke Test صلاحیت API:** مجوز جداگانه، Payload مصنوعی، سقف سخت درخواست/هزینه، Credential محدود و بازبینی صریح Region و Retention.  
۴. **Benchmark کنترل‌شده کاندیدها:** فقط پس از آمادگی LDR-045، متن مبدأ بومی Localeها، صلاحیت Reviewer و Freeze کردن Manifest اجرا.  
۵. **Production/Shadow/Canary:** بازبینی مستقل حریم خصوصی/امنیت/حقوقی و مجوز صریح مالک؛ در این مرحله مجاز نیست.

## ۱۰. خط مبنا و مواردی که ادعا نمی‌شوند

- کد Harness آفلاین Mock: در این PR موجود است.
- Adapter خارجی API: صفر؛ فراخوانی شبکه: صفر.
- داده مشتری واقعی: صفر و استفاده از آن مجاز نشده است.
- اجرای Benchmark مدل: صفر؛ ارزیابی معنایی ترجمه: توسط این Harness پیاده‌سازی نشده است.
- جهت‌های احراز‌شده: صفر از ۱۳۲.
- انتخاب Provider/مدل و مجوز Runtime: هیچ‌کدام.

کنترل AST فقط بررسی ایستای Source است؛ نه Sandbox اجرایی است و نه مرز امنیتی. Import مستقیم، Aliasهای رایج و برخی Lookupهای مبتنی بر getattr را تشخیص می‌دهد، اما تحلیل کامل جریان داده/taint انجام نمی‌دهد و نبود همه مسیرهای Reflection یا Import غیرمستقیم (برای نمونه زنجیره Aliasها، دسترسی Subscription به `builtins.__dict__` یا `__builtins__` و Lookup مبتنی بر `vars()`)، افزونه Native، رفتار واسطه‌شده با subprocess یا مسیر شبکه در Runtime را اثبات نمی‌کند. این Guard فقط یک Tripwire محدود برای جلوگیری از Regression است؛ اگر Threat Model آینده به Isolation نیاز داشته باشد، آن باید با کنترل‌های Process/Container/OS تأمین شود. بررسی ساختاری و تست Mock، کیفیت ترجمه، اعتبار آماری، پایایی Annotation انسانی، انطباق حریم خصوصی، گواهی امنیت یا آمادگی Production را اثبات نمی‌کند.

## ۱۱. منابع

- مرجع OpenAI API: https://developers.openai.com/api/reference/overview
- Rate Limits و Retry محدود OpenAI: https://developers.openai.com/api/docs/guides/rate-limits
- Deployment Checklist از OpenAI: https://developers.openai.com/api/docs/guides/deployment-checklist
- OWASP Input Validation Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html (محدودیت اندازه و عمق پیش از Parse، اعتبارسنجی Schemaهای تو‌در‌تو، Decode سخت‌گیرانه و رد Unicode نامعتبر)
- OWASP Secrets Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- Python Unicode HOWTO: https://docs.python.org/3/howto/unicode.html (Decode/Encode سخت‌گیرانه و پردازش رشته‌های Unicode)
- مستندات Python JSON Decoder: https://docs.python.org/3/library/json.html (رفتار object_pairs_hook و parse_constant)
- مستندات API فایل‌سیستم Python: https://docs.python.org/3/library/os.html (flush/fsync، عملیات مبتنی بر dir_fd، Hard Link و replace)
- MITRE CWE-367: https://cwe.mitre.org/data/definitions/367.html (رقابت Time-of-Check/Time-of-Use)
- OWASP Path Traversal Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Path_Traversal_Prevention_Cheat_Sheet.html (رقابت Symlink و بازکردن محدود به ریشه/Descriptor)
- Go Traversal-resistant file APIs: https://go.dev/blog/osroot (Handle ریشه پوشه مبتنی بر سیستم‌عامل و محدودیت‌های پلتفرمی)
- OWASP Logging Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- NIST AI RMF 1.0، بخش MEASURE: https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf
- اسناد مرتبط: LOT-CHAT-AI-ENGINE-001/LDR-044 و LOT-CHAT-MODEL-BENCHMARK-001/LDR-045.