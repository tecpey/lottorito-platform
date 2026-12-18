# کاهش Guard در Projection مربوط به G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-PROJECTION-GUARD-REDUCTION-001  
**نسخه:** ۰.۱.۰  
**وضعیت:** کنترل پژوهشی پیشنهادی؛ صرفاً لم محدود Guard

## ۱. تصمیم و مرز کار

این گام تنها وابستگی Conditional در Guard را که ممیزی متصل به Source پیدا کرده بود، جدا می‌کند: `HeartbeatGuard` در دو شاخه مخصوص Mutation به `requestPreLockValid` و `workerClock` ارجاع می‌دهد. هر سه Config ممیزی Source مقدار `Mutation = "none"` را Pin کرده‌اند.

کاهش مورد انتظار چنین است:

```tla
HeartbeatGuard(w) =
    CommonHeartbeatGuards(w)
    /\ LeaseGuard(persistenceTime)
```

که در آن `CommonHeartbeatGuards(w)` شامل کنترل‌های Owner، Expected State، Work State، Generation، Token، Lifecycle، Tenant و Installation است.

این PR یک بررسی محدود و مستقل TLC برای این کاهش Guard اضافه می‌کند. **هیچ Config مربوط به VIEW اضافه نمی‌کند، A0/A2 را تغییر نمی‌دهد، TypeOK را تضعیف نمی‌کند، Refinement را تغییر نمی‌دهد و Congruence کامل Projection را اثبات نمی‌کند.**

## ۲. Pinهای Source و Toolchain

- Blob مربوط به Source در A0: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLC: نسخه 2.19 از TLA+ Tools v1.7.4
- SHA-256 فایل JAR ابزار: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`
- تعداد Worker: یک؛ Seed: یک؛ Heap: یک GiB؛ Symmetry فعال نیست.

Workflow پیش از اجرا، Git Blob دقیق A0 و Digest فایل JAR را بررسی می‌کند.

## ۳. بررسی محدود و Exhaustive

ماژول `G09M3ProjectionGuardReduction.tla` از ماژول دقیق A0 استفاده می‌کند. تمام ورودی‌های غیرمرتبط با Guard در یک State نماینده معتبر ثابت می‌شوند، Conjunctهای مشترک Guard مربوط به Heartbeat برابر TRUE قرار می‌گیرند و مقادیر زیر پیمایش می‌شوند:

- `workerClock`: تمام Functionهای ممکن از دو Worker به مجموعه `{-1, 0, 1}`؛ در مجموع ۹ مقدار.
- `requestPreLockValid`: هر دو مقدار Boolean.
- `persistenceTime`: تمام مقادیر `0..MaxTime`؛ در مجموع ۳ مقدار.
- `leaseExpiry`: تمام مقادیر `0..(MaxTime + LeaseDuration)`؛ در مجموع ۵ مقدار.

حاصل‌ضرب دکارتی دقیقاً `9 × 2 × 3 × 5 = 270` State اولیه دارد. مدل در تمام Stateها هم `TypeOK` و هم `HeartbeatGuardNoneEquivalent` را بررسی می‌کند. Transition Relation فقط Stuttering است تا بعد دیگری به State Space اضافه نشود.

این یک بررسی Exhaustive روی دامنه متناهی شاخه Guard است، نه Proof روی تمام Stateهای ممکن TLA+. چون Conjunctهای مشترک در هر دو سمت یکسان‌اند، بررسی شاخه با قرار دادن آن Conjunctها روی TRUE، تنها منشأ احتمالی عدم‌هم‌ارزی را جدا می‌کند. Pin مربوط به Source نیز مانع Drift خاموش Guard مورد بررسی می‌شود.

## ۴. استدلال Projection به تفکیک Action

Projection قابل‌مشاهده پیشنهادی، Tuple مرتب تمام متغیرهای A0 به‌جز `workerClock` و `requestPreLockValid` است. ماژول Tuple دقیق ۲۹ متغیری را با نام `VisibleState` ثبت می‌کند؛ اما آن را به‌عنوان `VIEW` در TLC پیکربندی نمی‌کند.

| خانواده Action در A0 | تعامل State پنهان در Source پین‌شده | استدلال Projection قابل‌مشاهده |
|---|---|---|
| `StartRequest` | فقط برای محاسبه مقدار بعدی `requestPreLockValid`، متغیر `workerClock` را می‌خواند؛ `workerClock` را حفظ می‌کند. | Guard و تمام Assignmentهای بعدی قابل‌مشاهده از هر دو متغیر پنهان مستقل‌اند. |
| `AcquireSerializationPoint` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `ReleaseSerializationPoint` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `InitialClaim` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `Reclaim` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `RejectClaim` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `CompetingReclaim` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `ApplyProtectedTransition` | Closure مربوط به Helperها به `HeartbeatGuard` می‌رسد؛ ارجاع‌های پنهان در شاخه‌های Conditional هستند. | تحت مقدار پین‌شده `Mutation = "none"`، Guard به بررسی Lease بر اساس Persistence Time کاهش می‌یابد؛ تمام Updateهای قابل‌مشاهده فقط به State قابل‌مشاهده و پارامترهای Action وابسته‌اند. |
| `RejectProtectedTransition` | Closure مربوط به Helperها به `HeartbeatGuard` می‌رسد؛ ارجاع‌های پنهان در شاخه‌های Conditional هستند. | همان کاهش Guard برقرار است؛ Rejection و Updateهای قابل‌مشاهده از State پنهان مستقل‌اند. |
| `AcquireSerializationBlocker` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `ReleaseSerializationBlocker` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | برای Stateهای قابل‌مشاهده برابر، Guard و Updateهای قابل‌مشاهده یکسان‌اند. |
| `AdvancePersistenceTime` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | Update زمان Persistence قابل‌مشاهده و مستقل از State پنهان است. |
| `SetWorkerClockSkew` | فقط `workerClock'` را تغییر می‌دهد؛ تمام متغیرهای قابل‌مشاهده بدون تغییر می‌مانند. | Enabledness از State پنهان مستقل است؛ هر گام آن تحت Projection یک Self-step است. |
| `AdvanceLifecycleVersion` | به‌جز Framing صریح UNCHANGED، خواندن/نوشتن پنهان ندارد. | Update مربوط به Lifecycle قابل‌مشاهده و مستقل از State پنهان است. |

این استدلال مشروط به Blobهای دقیق Source و `Mutation = "none"` است. در Configهای Mutation که عمداً شاخه‌های `prelock_time` یا `worker_clock` را فعال می‌کنند معتبر نیست.

## ۵. تعهدهای Congruence و شواهد فعلی

برای Stateهای قابل‌دستیابی (s,t) که (V(s)=V(t)) دارند، Proof کامل همچنان به موارد زیر نیاز دارد:

۱. Projection یکسان برای State اولیه.  
۲. Enabledness یکسان برای هر یک از ۱۴ خانواده Action.  
۳. مجموعه یکسان Successorهای قابل‌مشاهده در هر دو جهت.  
۴. حفظ Stuttering.  
۵. تابعی از (V) بودن تمام Invariantهای Config مربوط به Projection.  
۶. باقی‌ماندن `TypeOK` در A0 و `A2TypeOK` نگاشت‌شده در اجرای Full-state TLC.  
۷. باقی‌ماندن Negative Controlهای مربوط به Clock در Full-state و بدون تغییر.

شواهد فعلی:

- ممیزی واژگانی متصل به Source، هر ۱۴ خانواده Action در A0 و Closure مربوط به Helperها را Inventory کرده است.
- بررسی محدود Guard، کاهش شاخه `HeartbeatGuard` را روی ۲۷۰ State به‌صورت Exhaustive بررسی می‌کند.
- جدول Actionها یک استدلال Proof است که از روی Source بازبینی می‌شود؛ هنوز هیچ TLAPS Theorem یا Theorem مربوط به Two-state Simulation بررسی نشده است.
- Temporal Refinement از A0 به A2 همچنان Full-state باقی می‌ماند، چون Mapping آن هر دو متغیر پنهان را به‌صورت Identity حفظ می‌کند.

## ۶. پذیرش و شرایط توقف

تا زمانی که تعهدهای Enabledness و Successor قابل‌مشاهده برای هر Action، Proof مستقل و بازبینی‌شده نداشته باشند، `VIEW VisibleState` به هیچ Config مربوط به G09 M3 اضافه نشود؛ گزارش واژگانی موفق یا بررسی محدود Guard به‌تنهایی کافی نیست.

این PR هیچ تغییر Canonical Model، استفاده از VIEW، کاهش TypeOK، تغییر Mutation Control، Merge، Runtime، مالی یا مجوز Production ایجاد نمی‌کند.
