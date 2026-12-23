# Fence کردن Lane پرداخت — مدل رسمی محدودشده

**شناسه سند:** LOT-PAYOUT-001-FORMAL-001 | **نسخه:** ۰.۴.۰ | **وضعیت:** مدل محدودشده آزمایشی؛ نه اثبات Production

## هدف و مرز

این مدل TLA+/TLC یک Execution Lane پرداخت، دو Worker، دو تاریخ مرتب‌شده کسب‌وکار و سه شناسه محدود Attempt را انتزاع می‌کند. سیاست‌های بررسی‌شده عبارت‌اند از: Batch روز جدید تا تعیین‌تکلیف Batch قبلی آغاز نشود؛ Lease منقضی‌شده برای همان تاریخ منطقی و با Fencing Token بزرگ‌تر بازیابی شود؛ و Attempt قدیمی پس از بازیابی نتواند اثر جانبی Commit کند.

این مدل، اثبات Refinement برای PostgreSQL، Schema نسخه V10، Migration آینده V11، Workerهای TypeScript، APIهای Provider یا دفترکل مالی نیست. همچنین Liveness، ایمنی Production، سیاست مجوزدهی، معنای تقویم یا Idempotency اثرات خارجی را اثبات نمی‌کند.

## حالت و گذارها

هر Attempt یک Capability تغییرناپذیر دریافت می‌کند: هویت Worker، شناسه Attempt و Fencing Token. مدل عمداً اجازه می‌دهد همان هویت Worker، Lane منقضی‌شده را بازیابی کند. این نکته ضروری است؛ هویت مالک به‌تنهایی نباید اجرای قدیمی را پس از Recovery معتبر نگه دارد.

گذارهای مدل‌شده:
- شروع تاریخ جدید فقط پس از موفقیت یا Waiver صریح تاریخ قبلی؛
- Heartbeat فقط برای Attempt و Token جاری و پیش از انقضای Lease؛
- جلو بردن زمان انتزاعی؛
- بازیابی Lease منقضی برای همان تاریخ منطقی، Expired کردن Attempt قبلی و افزایش Fence؛ یک Guard پارامتری به کنترل منفی اجازه می‌دهد تلاش کند تاریخ منطقی را جایگزین کند؛
- پذیرش یک اثر جانبی نماینده فقط در صورت ثبت Capability مربوط به Worker/Attempt، معتبر بودن Lease و برابر بودن Token ارائه‌شده با Fence جاری Lane؛
- موفق یا ناموفق کردن Attempt جاری؛
- مدل‌سازی Retry و Waiver اپراتور به‌عنوان گذارهای کنترلی انتزاعی.

`EffectKinds` عمداً یک عضو (`write`) دارد. این عضو مرز مشترک مجوزدهی را که تمام اثرات جانبی دیتابیس باید از آن عبور کنند انتزاع می‌کند؛ اما اثبات نمی‌کند که همه مسیرهای payout، journal، outbox، reconciliation، escalation و finalization واقعاً این مرز را فراخوانی می‌کنند. هر مسیر به آزمون مستقل Runtime/SQL نیاز دارد.

## Invariantها

- `TypeOK`: حالت مدل در دامنه‌های متناهی تعریف‌شده باقی می‌ماند.
- `LeaseOwnerConsistency`: Lane در وضعیت Running یک Attempt جاری و Running دارد که Owner و Token آن با Owner و Fence مربوط به Lane برابر است؛ Lane غیر Running مالک ندارد.
- `NoUnresolvedBatchOverlap`: حداکثر یک تاریخ کسب‌وکار حل‌نشده وجود دارد و آن تاریخ، تاریخ جاری Lane است.
- `NoStaleEffectAccepted`: Token ثبت‌شده برای هر اثر پذیرفته‌شده، در لحظه Commit با Fence جاری Lane برابر است.

## Projection و انضباط فضای حالت

از TLC `VIEW` یا Projection حالت استفاده نشده است و هیچ ادعایی درباره Projection Congruence مطرح نمی‌شود. کاهش فضای حالت از طریق انتزاع معنایی انجام شده است (یک نوع اثر جانبی نماینده و مدل محدود دو تاریخ/سه Attempt)، نه با پنهان‌سازی State. هر استفاده آتی از `VIEW` مستلزم تجزیه هر Action Family به Guard، دامنه پارامتر و تابع به‌روزرسانی متغیرهای قابل‌مشاهده و سپس اثبات Projection Congruence است.

## کنترل منفی

Workflow در CI ابتدا مدل صحیح را با `FenceGuardEnabled = TRUE`، `PriorBatchGuardEnabled = TRUE` و `SameBatchRecoveryGuardEnabled = TRUE` اجرا می‌کند. سپس سه Mutant را می‌آزماید: ۱) غیرفعال‌کردن برابری Token که باید Invariant `NoStaleEffectAccepted` را نقض کند؛ ۲) غیرفعال‌کردن سریال‌سازی Batch قبلی که باید Invariant `NoUnresolvedBatchOverlap` را نقض کند؛ ۳) غیرفعال‌کردن حفظ همان Batch منطقی هنگام Recovery که باید همین Invariant را نقض کند. اگر مدل پایه Timeout شود، هر Mutant Timeout شود یا هر Mutant نقض دقیق Invariant مورد انتظار خود را تولید نکند، Workflow ناموفق خواهد بود.

PASS مدل پایه فقط نتیجه‌ای محدود به همین مدل، پیکربندی، Toolchain و Commit است. Timeout نتیجه INCONCLUSIVE است، نه PASS. این کنترل‌های منفی حساسیت مدل به حذف Guard مربوط به Token، Guard سریال‌سازی Batch قبلی و Guard حفظ همان Batch منطقی در Recovery را می‌سنجند؛ کامل بودن انتزاع را اثبات نمی‌کنند.

## بازتولیدپذیری

Workflow، Commit دقیق مورد آزمون را Checkout می‌کند، SHA-256 فایل JAR مربوط به TLA+ Tools 1.7.4 را بررسی می‌کند، Hash مدل/پیکربندی و نسخه Java را ثبت و Log مدل پایه، هر سه Mutant و Manifest نتیجه را نگهداری می‌کند.

## تعهدات باقی‌مانده اثبات و پیاده‌سازی

پیش از اتصال و Cutover نسخه V11 در Production:
۱. پوشش گذارها مستقلاً بازبینی و هر Action با مرز دقیق تراکنش SQL تطبیق داده شود؛
۲. Actionهای انتزاعی با توابع SQL نسخه V11 تطبیق داده شوند و قفل واقعی Lane، ایجاد Attempt، کنترل Fence و اثرات جانبی در PostgreSQL با دو Session هم‌زمان آزموده شود؛
۳. اثبات شود هر مسیر اثرگذار، Fence را در همان تراکنش Mutation اعتبارسنجی می‌کند؛
۴. برای رد Token قدیمی در مسیرهای payout state، journal، outbox، reconciliation، escalation و finalization آزمون مستقل اضافه شود؛
۵. مجوز اپراتور، شواهد Audit برای Retry/Waiver، Cutover همراه Drain کردن Workerهای قدیمی و زمان‌بندی Lease بر اساس داده اندازه‌گیری‌شده تعریف و آزموده شود.

این مدل به‌تنهایی مجوز Migration، تغییر Runtime، Merge یا Deploy نیست.
