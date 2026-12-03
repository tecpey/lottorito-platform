# آزمایش حذف تاریخچه Claim Event در M3: مقایسه A0/A2

**شناسه سند:** LOT-AFFILIATE-G09-M3-CLAIM-EVENT-ABLATION-001  
**نسخه:** 0.1.0  
**وضعیت:** صرفاً تحقیق تشخیصی؛ بدون تغییر در معیار پذیرش M3.

## هدف

اندازه‌گیری مستقل اثر جایگزینی مجموعه رکوردهای کامل claimEvents بر فضای حالت و نرخ پیشرفت TLC، درحالی‌که رابطه انتقال مدل PR #81، تاریخچه کامل acceptedHistory، ثابت‌ها، Interleavingهای Worker/Request/Lock، Guardها، حالت‌های Mutation و Toolchain بدون تغییر باقی می‌مانند.

مدل A2 مستقیماً از SHA تغییرناپذیر Baseline در PR #81 یعنی a0e89d11012aeef6bd25959bdf38dc92eae29654 مشتق می‌شود، نه از A1. بنابراین مقایسه A0 و A2 فقط نمایش تاریخچه Claim Event را تغییر می‌دهد.

## نمایش فشرده

A2 مجموعه رکوردهای کامل Claim Event را با چهار مؤلفه فشرده جایگزین می‌کند:

- claimEventCount: شمارنده یکنواخت تعداد رویدادهای پذیرفته‌شده Claim/Reclaim؛
- consumedClaimTokens: مجموعه تمام Tokenهای Commit‌شده برای حفظ Fencing در برابر استفاده مجدد؛
- claimEventSequences: مجموعه شماره‌های Sequence برای حفظ کنترل یکتایی و کامل‌بودن ترتیب؛
- lastClaimEvent: رکورد کامل آخرین Claim Event برای بررسی Predicateهای محلی هر رویداد در هر State قابل‌دستیابی TLC.

فرمول Sequence رویداد به شکل زیر تغییر می‌کند:

Cardinality(acceptedHistory) + claimEventCount + 1

سه Action تولیدکننده رویداد (InitialClaim، Reclaim و CompetingReclaim) هر چهار مؤلفه را به‌صورت اتمیک به‌روزرسانی می‌کنند. سایر Actionها این مؤلفه‌ها را بدون تغییر نگه می‌دارند.

## تعهدات حفظ‌شده

مدل A2 موارد زیر را حفظ می‌کند:
- افزایش دقیقاً یک‌باره Claim Generation؛
- Well-formed بودن Claim/Reclaim و الزام Source State؛
- عدم استفاده مجدد از Token؛
- برابری تعداد Claim Eventها با Generation؛
- یکتایی و کامل‌بودن Lifecycle Sequence در مقایسه با تاریخچه کامل و بدون تغییر Accepted؛
- سازگاری آخرین Claim Token با وضعیت جاری.

Predicateهای محلی رویداد روی lastClaimEvent بررسی می‌شوند. چون TLC ناورداها را در هر State قابل‌دستیابی بررسی می‌کند، هر رویداد جدید پیش از بازنویسی Snapshot توسط رویداد بعدی بررسی خواهد شد. ناوردای سازگاری خلاصه همچنین الزام می‌کند Token و Sequence آخرین رکورد در مجموعه‌های فشرده مربوطه وجود داشته باشند. این روش بازسازی Payload کامل تاریخچه را فراهم نمی‌کند؛ Projectionهای Token و Sequence فقط حقایق تاریخی موردنیاز ناورداهای Core را حفظ می‌کنند.

## پروتکل آزمایش

- Baseline: شاخه PR #81 با SHA برابر a0e89d11012aeef6bd25959bdf38dc92eae29654.
- مقایسه تک‌عاملی: A0 در برابر A2؛ فایل‌های مدل و Config مربوط به A0 عیناً از Baseline گرفته می‌شوند.
- TLA+ Tools v1.7.4 / TLC 2.19 با SHA-256 ثابت JAR برابر 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- Java 17، Heap یک گیگابایت، یک Worker برای TLC، Seed برابر 1 و Fingerprint Seed برابر 0.
- اجرای ترتیبی روی یک GitHub-hosted Runner؛ بودجه تشخیصی ۶۰۰ ثانیه برای هر Variant.
- ثبت Hash دقیق مدل/Config/Runner، آخرین خط Progress در TLC، Depth در صورت تکمیل، Exit Status و Log/Artifact خام.

نمونه ۱۰ دقیقه‌ای صرفاً ابزار تشخیص عملکرد است. Timeout یا Cancel به معنی اجرای ناقص است، نه PASS. یک جفت اجرا برای غربالگری است، نه ادعای آماری عملکرد. اگر تفاوت معناداری دیده شود، پیش از تصمیم عملکردی باید اجراهای جفت‌شده تکرار شوند.

## موارد خارج از هدف

A2 جایگزین A0 نیست، Refinement را اثبات نمی‌کند، بازسازی کامل Audit را اثبات نمی‌کند، مجوز A3 یا Merge/Deployment صادر نمی‌کند و باعث بسته‌شدن M3 نمی‌شود. هیچ کران معنایی کاهش نمی‌یابد و هیچ Payload تاریخی از مدل پذیرش بی‌صدا حذف نمی‌شود.

## نکته ابزارگذاری Runner

Runner قبلی A0/A1 سعی می‌کرد خط Progress مربوط به TLC را طوری تطبیق دهد که شمارنده Generated و Distinct پشت‌سرهم باشند. خروجی واقعی TLC بین این دو مقدار، نرخ Throughput را نیز درج می‌کند؛ در نتیجه ستون TSV خالی می‌ماند، با وجود اینکه Log خام آمار را دارد. Runner مربوط به A0/A2 کل آخرین خط Progress را بدون Parse شکننده ذخیره می‌کند.

## رابطه Refinement الزامی از A0 به A2 (هنوز اثبات نشده)

برای هر State در A0، نگاشت پیشنهادی چنین است:

- claimEventCount برابر Cardinality(claimEvents) باشد؛
- consumedClaimTokens برابر مجموعه Token فیلد ششم تمام رکوردهای claimEvents باشد؛
- claimEventSequences برابر مجموعه Sequence فیلد پانزدهم تمام رکوردهای claimEvents باشد؛
- اگر claimEvents خالی است، lastClaimEvent برابر NoClaimEvent باشد؛ در غیر این صورت برابر یکتاترین رویداد با بیشترین Sequence باشد؛
- تمام متغیرهای غیرمرتبط با Claim Event، از جمله acceptedHistory، بدون تغییر نگاشت شوند.

این تعهد باید به‌صورت استقرایی اثبات شود: رابطه در Init برقرار باشد و سپس برای هر Action در A0، Action متناظر در A2 آن را حفظ کند. InitialClaim، Reclaim، CompetingReclaim، تمام Protected Mutationها و تمام عملیات ردشده باید صریحاً بررسی شوند. عملیات ردشده باید هر چهار خلاصه فشرده را بدون تغییر نگه دارند.

اجرای جفت‌شده TLC برای A0/A2 فقط عملکرد را اندازه‌گیری می‌کند و این رابطه را اثبات نمی‌کند. پیش از اینکه A2 به‌عنوان Candidate مدل Core در نظر گرفته شود، بررسی مستقل Refinement/Step Simulation و کنترل‌های منفی بین‌مدلی همچنان الزامی است.
