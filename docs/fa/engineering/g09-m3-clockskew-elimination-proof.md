# اثبات حذف آزمایشی SetWorkerClockSkew از Projection در G09 M3

## وضعیت

- نوع: تحقیق و اثبات رسمی، بدون تغییر مدل Canonical
- دامنه: فقط پیکربندی \`Mutation = "none"\`
- مدل مرجع: \`G09M3WorkerLeaseGeneration.tla\`
- SHA منبع Canonical مورد انتظار: \`6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a\`
- وضعیت پذیرش: در انتظار نتیجهٔ TLAPS، کنترل منفی و Benchmark جفت‌شده

## پرسش

آیا می‌توان Action مربوط به تغییر \`workerClock\` را از یک مدل آزمایشی VIEW حذف کرد، بدون آنکه مجموعهٔ رفتارهای قابل‌مشاهده تغییر کند؟

این تصمیم فقط برای \`Mutation = "none"\` بررسی می‌شود. در حالت‌های \`prelock_time\` و \`worker_clock\`، متغیرهای پنهان ممکن است بر Guardهای انتقال‌های بعدی اثر بگذارند؛ بنابراین تعمیم حذف به آن حالت‌ها مجاز نیست.

## شواهد منبع

- \`VisibleVars\` شامل \`workerClock\` و \`requestPreLockValid\` نیست.
- \`SetWorkerClockSkew\` فقط \`workerClock\` را تغییر می‌دهد.
- \`SetWorkerClockSkewProjected\` دقیقاً \`UNCHANGED VisibleVars\` را تعریف می‌کند.
- در \`Mutation = "none"\`، شاخه‌های Guard وابسته به \`workerClock\` و \`requestPreLockValid\` فعال نیستند.
- \`StartRequest\` مقدار \`requestPreLockValid\` را از \`workerClock\` محاسبه می‌کند، اما در این Mutation مقدار مذکور در Guard قابل‌مشاهدهٔ انتقال‌های بعدی استفاده نمی‌شود.

## صورت‌بندی

رابطهٔ کاهش‌یافته فقط Actionهای زیر را نگه می‌دارد:

\`ReducedNext = StartRequest \/ OtherProjectedActionFamilies\`

و \`SetWorkerClockSkew\` را از رابطهٔ Full-State آزمایشی حذف می‌کند.

در سطح Projection:

\`ProjectedClockSkewNext = UNCHANGED VisibleVars\`

در نتیجه باید ثابت شود:

\`[ProjectedNext]_VisibleVars = [ProjectedNextWithoutClockSkew]_VisibleVars\`

همچنین باید اثبات شود که \`ReducedNext\` از Actionهای منبع دقیقاً به گروه‌های Factorized موجود تجزیه می‌شود و برای انتقال‌های مجاز، hidden extension معتبر وجود دارد.

## الزامات اثبات

1. Factorization تمام ۱۳ Action باقی‌مانده.
2. شمول \`ReducedNext => Next\` نسبت به مدل Canonical.
3. حفظ \`HiddenTypeOK\` در پیکربندی محدودشده.
4. برابری Projection رابطهٔ کاهش‌یافته با \`ProjectedNextWithoutClockSkew\`.
5. برابری stuttering closure رابطهٔ قابل‌مشاهدهٔ کامل و کاهش‌یافته.
6. اجرای کنترل منفی برای Mutationهای وابسته به ساعت و pre-lock؛ این کنترل باید نشان دهد نتیجه به Mutationهای دیگر قابل‌تعمیم نیست.

## معیارهای پذیرش

این تحقیق فقط پس از تحقق تمام موارد زیر می‌تواند به بهینه‌سازی معتبر تبدیل شود:

- TLAPS تمام تعهدهای جدید را با نسخه و کتابخانهٔ pin‌شده اثبات کند.
- کنترل منفی، حساسیت روش را نشان دهد.
- TLC مدل آزمایشی کاهش‌یافته را با همان invariantها بررسی کند.
- Benchmark جفت‌شده با منبع، نسخهٔ ابزار، منابع، seed، تنظیمات و runner کنترل‌شده تکرار شود.
- بهبود در throughput و زمان واقعی دیده شود؛ کاهش شمار حالت به‌تنهایی کافی نیست.

## محدودیت‌های غیرقابل‌مذاکره

- فایل Canonical، ثابت‌ها، Actionهای اصلی و invariantها در این مرحله تغییر نمی‌کنند.
- \`Mutation = "worker_clock"\` و \`Mutation = "prelock_time"\` از دامنهٔ حذف خارج‌اند.
- نتیجهٔ TLAPS به‌تنهایی معادل PASS در TLC نیست.
- timeout در TLC نتیجهٔ INCONCLUSIVE است.
- هیچ ادعای Production Readiness از این تحقیق به‌دست نمی‌آید.

## خروجی‌های مورد انتظار

- ماژول مستقل \`G09M3ClockSkewEliminationProof.tla\`
- اجرای مستقل و قابل‌ردیابی TLAPS
- اسناد فارسی و انگلیسی هم‌محتوا
- پس از اثبات: مدل و پیکربندی TLC آزمایشی و Benchmark A/B

## اجرای تشخیصی بعدی

Workflow جفت‌شده، مدل Canonical VIEW و مدل Reduced VIEW را به‌صورت ترتیبی روی یک runner، با TLA+ Tools یکسان، دو worker، Heap برابر 4 GiB، seed ثابت و بودجهٔ ۱۰ دقیقه برای هر اجرا بررسی می‌کند. timeout با برچسب INCONCLUSIVE ثبت می‌شود؛ این آزمایش اولیه معیار پذیرش نهایی Performance نیست.

## کنترل‌های منفی دامنه

دو پیکربندی جداگانه برای `Mutation = "worker_clock"` و `Mutation = "prelock_time"` ساخته شده‌اند. برای هر حالت، اجرای Canonical باید نقض invariant مورد انتظار را بازتولید کند؛ سپس اجرای Reduced ثبت می‌کند که آیا همان نقض را می‌بیند یا خیر. اگر مدل Reduced نقض را نبیند، این شاهدی است که حذف Action به آن Mutation قابل‌تعمیم نیست. اگر نتیجه timeout شود، کنترل INCONCLUSIVE است و هیچ نتیجهٔ ایمنی از آن استنباط نمی‌شود.
