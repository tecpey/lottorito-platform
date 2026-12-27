# پل کمیسیون → پرداخت + hold ی خودکار velocity — اسلایس ۴ (g10)

**شناسه سند:** LOT-ENG-COMM-005/006 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۴/۴ e2e ی پل+velocity + رگرسیون کامل ۹ سوئیت روی DB های تازه‌ی SCRAM ی واقعی)
**پیاده‌سازی:** LOT-ENG-COMM-001 نسخه ۱ (آمادگی پرداخت → دستورالعمل‌های پرداخت؛ مسیر خودکار D8)

## ۱. پل — رویدادهای کمیسیون به دستورالعمل پرداخت تبدیل می‌شوند (LOT-ENG-COMM-005)

مبنای دیپ‌سرچ: Track360 («هر خط پرداخت باید قابل trace تا رویداد کمیسیون، قاعده‌ی قیمت‌گذار، تأیید رهاساز و rail ی تسویه‌کننده باشد»)؛ تسویه‌ی batch ی Slemtech («insert ی payout و mark-settled در یک تراکنش رخ می‌دهند»؛ unique ی DB داور است)؛ Vobero («replay ی خروجی حسابداری نباید پرداخت دوباره بفرستد»)؛ Introw (payee های بدون راه‌اندازی پرداخت در batch می‌مانند).

**V36 جدول `commission_payout_links` را اضافه می‌کند:** FK ی رویداد، payout_id، run_id، payee_key، کپی ی audit ی مبلغ، actor ی ادعاشده + session_user ی واقعی. Invariant ها:

| Invariant | تضمین |
|---|---|
| یک رویداد حداکثر یک بار پرداخت می‌شود | PRIMARY KEY (tenant, product, event_id) + گارد ی INSERT ی لینک |
| همان run+payee = همان دستورالعمل | کلید قطعی sha256("cp"\|tenant\|product\|payee\|currency\|run) + UNIQUE ی payout_instructions |
| لینک‌ها + دستورالعمل اتمیک | یک تراکنش به‌ازای هر payee (شعاع انفجار = یک payee) |
| رویدادهای linked هرگز دوباره پرداخت نمی‌شوند | payout-ready رویدادهای linked را کنار می‌گذارد (JOIN ی NOT EXISTS) |
| اصلاحات هرگز history را بازنویسی نمی‌کنند | clawback ی رویداد linked یعنی ۴۰۹ — lifecycle ی پرداخت (cancel/return) مالک اصلاحات است |
| rerun ی یک run، read-and-keep است | rerun لینک‌های موجود را با duplicate=true گزارش می‌کند، بدون دستورالعمل دوم |
| payee ی بدون destination | برای run ی بعدی skip می‌شود (نه fail)، رویدادها payout-ready می‌مانند |

**Routes:** `POST /commission/payout-runs` (runId + actor). تجمیع per-payee با (payee, currency)؛ destination با holderRef حل می‌شود (تطبیق دقیق، وضعیت approved).

### اصلاحات پروب-محور در این اسلایس
۱. پیش‌نویس اول یک UNIQUE ی (run, payee) روی لینک‌ها داشت — که تجمیع چند-رویدادی را **غلط ممنوع** می‌کرد (لینک دوم همان payee نقضش می‌کرد). حذف شد: invariant ی «یک payout به‌ازای payee در هر run» با کلید قطعی ی payout تضمین می‌شود، نه با ایندکس اضافه.
۲. INSERT ی لینک، `created_sess` را نمی‌نوشت (قرارداد NOT NULL ی audit) — اکنون با session_user ی واقعی پر می‌شود.
۳. `payoutReady` رویدادهای linked را کنار نمی‌گذاشت — با NOT EXISTS اصلاح شد.
۴. clawback ی رویداد linked به‌جای ۴۰۹، ۵۰۰ برمی‌گرداند — نگاشت خطا اضافه شد.

## ۲. hold ی خودکار velocity — مسیر خودکار D8 (LOT-ENG-COMM-006)

مبنای دیپ‌سرچ: AffiliateTracking («کمیسیون و hold با هم commit می‌شوند» — قواعد در همان تراکنش اعتبار اجرا می‌شوند)؛ iRev (auto-hold قبل از تأیید، روی همان جریان رویداد)؛ راهنمای velocity ی Track360 (معناشناسی پنجره ی لغزان، identifier+رویداد+پنجره+آستانه، dedupe ی تحویل تکراری)؛ Vobero («review خودش پرداخت را متوقف نمی‌کند» — hold همان گیت ی پول است).

**طراحی:** قواعد در آرایه‌ی `definition.fraud_velocity` از قاعده‌ی attribution ی ACTIVE زندگی می‌کنند (تحت lifecycle ی چهار-چشمی ی V35 — هیچ پیکربندی خارج از حاکمیت نیست). به‌ازای هر ingest ی NEW، داخل همان تراکنش:

- شمارش رویدادهای غیر-clawed ی payee در پنجره‌ی trailing (رویداد جاری شامل است؛ تحویل‌های تکراری idempotent هرگز نمی‌شمارند — read-and-keep پیش از اجرای قواعد برمی‌گردد)؛
- وقتی count > threshold: `place_hold` فقط روی رویداد NEW (هرگز کل موجودی ی payee)، دلیل ی مدرک-محور `velocity:<rule-id>:<window>h:<count>><threshold>`، actor ی `velocity-engine`؛
- یک hold به‌ازای هر رویداد در هر ingest؛ بدون قاعده ی پیکربندی‌شده = read-only (صفر تغییر رفتار).

**شواهد (G10D-01 تا 04):** تجمیع + لینک‌های قابل trace + no-op ی rerun + حذف linked؛ skip ی بدون-destination؛ clawback ی ۴۰۹؛ ترویج ی چهار-چشمی ی قاعده‌ی velocity، ingest ی سوم بالای آستانه → دقیقاً یک hold فقط روی رویداد NEW با دلیل ی مدرک-محور، تحویل دوباره hold ی دوباره نمی‌سازد، payee ی held ی payout-gated است، release مسیر را بازمی‌گرداند. رگرسیون (DB های تازه): commission ۵/۵، holds ۷/۷، حاکمیت ۵/۵، consumer ۴/۴، پل ۴/۴، payout ۵/۵، membership ۵/۵، credential pool ۵/۵، ledger ۴/۴.
