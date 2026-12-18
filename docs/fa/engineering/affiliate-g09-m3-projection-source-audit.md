# ممیزی Source برای Projection در G09 M3

**شناسه سند:** LOT-AFFILIATE-G09-M3-PROJECTION-SOURCE-AUDIT-001  
**نسخه:** ۰.۱.۲  
**وضعیت:** کنترل پژوهشی پیشنهادی؛ صرفاً Inventory ایستا

## ۱. هدف

این کار یک Inventory قابل‌بازبینی و متصل به Source دقیق ایجاد می‌کند تا پیش از هر تلاش برای استفاده از TLC `VIEW` روی مدل Worker Lease در G09 M3، وابستگی‌ها بررسی شوند. در این مرحله VIEW روی A0 یا A2 فعال نمی‌شود و Transition System مرجع تغییر نمی‌کند.

دو متغیر کاندید برای پنهان‌سازی عبارت‌اند از:

- `workerClock`
- `requestPreLockValid`

تنها آزمایش مجاز در این مرحله، Inventory واژگانی محافظه‌کارانه روی Blobهای دقیق Source و Config است.

## ۲. ورودی‌های Pinشده

| ورودی | Git Blob SHA |
|---|---|
| A0: `formal/G09M3WorkerLeaseGeneration.tla` | `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a` |
| A2: `formal/A2WorkerLeaseGeneration.tla` | `20144f914f725c4e40bd40d7e353604f9fa5a38d` |
| نگاشت A0-to-A2 | `ea14db8316a07203a81059d927f971c939fd4c22` |
| Config تشخیصی Invariantهای A0 | `b50881e4e4b86dd0854a9c2f6c75d11bd6555570` |
| Config تشخیصی Invariantهای A2 | `320e3cbd55ed71a15a5f529bc2028f77515dcead` |
| Config تشخیصی Refinement | `7fdd38823f08f34b8ad461e6403c77a08f77cba3` |

هر سه Config تشخیصی مقدار `Mutation = "none"` را Pin می‌کنند. هرگونه تغییر Blob در Source یا Config باید Audit را متوقف کند تا تغییر بازبینی و هویت مورد انتظار به‌صورت آگاهانه به‌روزرسانی شود.

## ۳. Inventory انتقال‌های Canonical

عملگر `Next` در A0 دقیقاً شامل ۱۴ خانواده Action زیر است:

۱. `StartRequest`  
۲. `AcquireSerializationPoint`  
۳. `ReleaseSerializationPoint`  
۴. `InitialClaim`  
۵. `Reclaim`  
۶. `RejectClaim`  
۷. `CompetingReclaim`  
۸. `ApplyProtectedTransition`  
۹. `RejectProtectedTransition`  
۱۰. `AcquireSerializationBlocker`  
۱۱. `ReleaseSerializationBlocker`  
۱۲. `AdvancePersistenceTime`  
۱۳. `SetWorkerClockSkew`  
۱۴. `AdvanceLifecycleVersion`

اسکریپت ممیزی بررسی می‌کند Inventory واقعی `Next` با این فهرست برابر باشد. سپس Closure محافظه‌کارانه ارجاع به Helperها در همان Module را برای هر Action محاسبه و موارد استفاده از دو متغیر پنهان را ثبت می‌کند؛ مواردی که صرفاً در Tupleهای `UNCHANGED <<...>>` آمده‌اند از این گزارش حذف می‌شوند.

## ۴. مشاهدات Source-level که نیازمند Proof هستند

| خانواده Action | مشاهده واژگانی | تعهد معنایی |
|---|---|---|
| `StartRequest` | برای محاسبه `requestPreLockValid'`، متغیر `workerClock` را می‌خواند؛ هر دو در Projection پیشنهادی پنهان‌اند. | نشان دهیم این محاسبه هیچ Successor قابل‌مشاهده‌ای را تغییر نمی‌دهد و در `Mutation = "none"` بر Enabledness قابل‌مشاهده آینده اثر نمی‌گذارد. |
| `ApplyProtectedTransition` | Closure مربوط به Helperها به `HeartbeatGuard` می‌رسد که در شاخه‌های Conditional مربوط به Mutation از هر دو متغیر پنهان نام می‌برد. | از روی Constant پین‌شده اثبات کنیم شاخه‌های `prelock_time` و `worker_clock` غیرفعال‌اند و Guard عادی Lease بر اساس Persistence Time انتخاب می‌شود. |
| `RejectProtectedTransition` | از همان Closure مربوط به Guard انتقال محافظت‌شده استفاده می‌کند. | همان ساده‌سازی شاخه‌ها و تطابق Successor قابل‌مشاهده را اثبات کنیم. |
| `SetWorkerClockSkew` | `workerClock'` را تغییر می‌دهد و سایر متغیرهای State را بدون تغییر نگه می‌دارد. | اثبات کنیم تحت Projection قابل‌مشاهده، یک Stuttering Step است. |
| ده Action دیگر | پس از حذف Tupleهای `UNCHANGED`، انتظار می‌رود در Closure مربوط به Action/Helper هیچ ارجاعی به متغیر پنهان وجود نداشته باشد. | برای هر Action استقلال Enabledness و رفتار Successor قابل‌مشاهده از State پنهان را اثبات کنیم. |

ممیزی عمداً محافظه‌کارانه است: حتی اگر یک شاخه با Constant ثابت غیرفعال باشد، ارجاع نحوی را گزارش می‌کند. این ابزار ساده‌سازی نمادین انجام نمی‌دهد و نباید Proof معنایی معرفی شود.

## ۵. Invariantها و Refinement Mapping

- هر دو TypeOK در A0 و A2 (که از Wrapper با نام `A2TypeOK` ارائه می‌شود) متغیرهای `workerClock` و `requestPreLockValid` را محدود می‌کنند.
- این Type Invariantها باید در اجرای Full-state TLC بررسی شوند و نباید به‌صورت پنهانی از راهبرد Verification حذف شوند.
- انتظار می‌رود Invariantهای تشخیصی منتخب A0/A2 به‌جز TypeOK به هیچ‌یک از دو متغیر پنهان ارجاع ندهند. Audit Closure محلی Operator/Helper را بررسی و هر ارجاع واژگانی را ثبت می‌کند.
- در `A0ToA2Refinement` فعلی هر دو متغیر به‌صورت Identity نگاشت شده‌اند. بنابراین بررسی Temporal Refinement موجود از A0 به A2 فعلاً باید Full-state باقی بماند؛ این Source Audit مجوز تغییر Refinement Mapping نیست.

## ۶. Proof ریاضی لازم پیش از اجرای VIEW روی پروتکل

فرض کنیم (V(s)) Tuple تمام متغیرهای State در A0 به‌جز `workerClock` و `requestPreLockValid` باشد. تعهد موردنظر صرفاً نبود این متغیرها در Invariantهای منتخب نیست.

برای تمام Stateهای قابل‌دستیابی (s,t) که (V(s)=V(t)) دارند، باید موارد زیر اثبات شوند:

۱. **سازگاری View اولیه:** تمام Stateهای اولیه روی Projection یکسان توافق داشته باشند.  
۲. **Congruence در Enabledness:** هر خانواده Action در (s) و (t)، Enabledness قابل‌مشاهده یکسان داشته باشد.  
۳. **Congruence در Successor قابل‌مشاهده:** هر Successor قابل‌مشاهده از (s)، Successor متناظر از (t) داشته باشد و برعکس.  
۴. **Stuttering:** هر Transition که فقط متغیرهای پنهان را تغییر می‌دهد، تحت (V) به Self-step تبدیل شود.  
۵. **قابل‌مشاهده‌بودن Invariant:** تمام Invariantهای بررسی‌شده در اجرای VIEW فقط تابعی از (V) باشند.  
۶. **ایمنی Type در Full-state:** TypeOK در A0 و A2TypeOK نگاشت‌شده، جداگانه و بدون VIEW بررسی شوند.  
۷. **حساسیت Negative Control:** کنترل‌های Mutation مربوط به `worker_clock` و `prelock_time` بدون Projection باقی بمانند و Counterexampleهای مورد انتظار را همچنان تولید کنند.

هدف این تعهدها اثبات آن است که Quotient بر اساس (V)، رفتار قابل‌مشاهده و قابل‌دستیابی مرتبط با Safety Propertyهای منتخب را حذف نمی‌کند. آزمایش ساختگی VIEW نشان داد چرا این Gate ضروری است؛ اما هیچ‌یک از تعهدهای اختصاصی G09 M3 را اثبات نکرد.

## ۷. پیاده‌سازی ممیزی و محدودیت‌ها

- `scripts/formal/audit_g09_m3_projection_source.py` یک Inventory واژگانی با Python Standard Library است، نه Parser کامل TLA+.
- Unit Testها پوشش Comment تو‌در‌تو و String، مدیریت `UNCHANGED`، ارجاع Transitive به Helper و Prime Write را بررسی می‌کنند.
- Workflow هویت دقیق Git Blobها، Inventory Actionها، Constantهای Config، پوشش متغیرهای پنهان در TypeOK، وابستگی Invariantهای منتخب و Identity Mapping متغیرهای پنهان را بررسی می‌کند.
- طبقه‌بندی گزارش برابر `STATIC_INVENTORY_ONLY_NOT_CONGRUENCE_PROOF` است.
- Audit موفق، Enabledness Equivalence، Successor-set Congruence، Bisimulation، Refinement یا Soundness مربوط به TLC VIEW را اثبات نمی‌کند.

## ۸. Gateهای پذیرش

تا زمانی که تمام موارد زیر تکمیل نشده‌اند، Config واقعی VIEW برای G09 M3 اضافه نشود:

- Proof موردبه‌مورد و بازبینی‌شده برای هر Action و تمام Helperها، شامل ساده‌سازی Guardهای وابسته به Constant.
- Proof مکانیکی Safety برای Invariantهای State مناسب، با استفاده از TLAPS در محدوده پشتیبانی‌شده؛ TLC همچنان مسئول State Exploration مدل محدود است.
- بررسی Full-state مربوط به TypeOK در A0/A2 و Negative Controlهای بدون تغییر.
- Config مستقل Invariantهای Projected که تمام Propertyهای آن صرفاً تابع (V) باشند.
- شواهد CI روی Head دقیق و آزمایش Performance کنترل‌شده، فقط پس از پذیرش معنایی.

PRهای #94، #96، #97 و #100 همچنان Draft پژوهشی هستند. این سند هیچ اختیار Merge، Runtime، مالی یا Production ایجاد نمی‌کند.


## ۹. نتیجه CI روی Head دقیق

- اجرای Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/50355081142
- PR head: `ba891efada3196b3711d5d1b1cf15d8b3e4a6c80`
- Checkout merge SHA: `f8d6a940ef4e50763b7d13b471242938065344bb`
- شناسه Artifact: `17253365379`؛ SHA-256 فایل ZIP: `7aa92d8d3ffe0423f56057ae362b1382bb6d68ec094ba34da2b347894b87363e`
- Python: نسخه 3.12.3؛ Unit Testهای Parser: پنج مورد موفق؛ Job ممیزی Source: موفق؛ Documentation Governance: موفق.
- Blobهای پیاده‌سازی: اسکریپت ممیزی `a37e475d2d31175c6bd681844f66d2f70283567c`؛ تست‌ها `fc33833c6c1caac09fa7364cde7d3563594bfe92`؛ Workflow `137f97f4db76c51eb6cc4f52d6b1ce562a59ec66`.
- وضعیت Report: `STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF`؛ بدون Failure.

### ۹.۱. Inventory وابستگی‌های مشاهده‌شده

گزارش دقیق موارد زیر را شناسایی کرد:
- `StartRequest`: متغیر `workerClock` را می‌خواند و `requestPreLockValid'` را می‌نویسد.
- `ApplyProtectedTransition` و `RejectProtectedTransition`: هر دو از طریق Helperها به `HeartbeatGuard` می‌رسند؛ هر دو متغیر پنهان به‌صورت نحوی در شاخه‌های Conditional مربوط به Mutation حضور دارند.
- `SetWorkerClockSkew`: متغیر `workerClock'` را می‌نویسد.
- Closure مربوط به Action/Helper ده Action دیگر، پس از حذف Tupleهای `UNCHANGED`، هیچ ارجاع واژگانی به دو متغیر پنهان ندارد.
- از میان Invariantهای منتخب A0/A2، فقط `TypeOK` و `A2TypeOK` وابستگی واژگانی به متغیرهای پنهان دارند.
- نگاشت A0-to-A2 هر دو متغیر پنهان را به‌صورت Identity حفظ می‌کند و هر سه Config تشخیصی مقدار `Mutation = "none"` را Pin کرده‌اند.

این نتیجه Inventory Source را تأیید و محدوده Proof دستی را کوچک‌تر می‌کند. اما **غیرفعال‌بودن معنایی دو شاخه Conditional در Guard را اثبات نمی‌کند** و Proof مربوط به Enabledness یا Congruence در Successorهای قابل‌مشاهده نیست. این تعهدها همچنان باز هستند.

## ۱۰. بازاجرای دقیق پس از به‌روزرسانی مستندات شواهد

- اجرای Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/50355261167
- PR head: `e245a10995a2070d85d402f681d2f62ed2fd5355`
- Checkout merge SHA: `d7578591d8dd9c0eb80018a0d102e9a4d44bf013`
- شناسه Artifact: `17251708537`؛ SHA-256 فایل ZIP: `b76e8a304da6bda1c1b8d5a1e166f44c266b9308aac6b829b4e48a252bc5ec15`
- بازاجرا همان Inventory چهارده‌گانه Action، طبقه‌بندی ارجاعات State پنهان، طبقه‌بندی Invariantهای منتخب، Blobهای دقیق Pinشده و صفر Audit Failure را دوباره ثبت کرد. Blob اسکریپت، تست‌ها و Workflow نیز با هویت‌های ثبت‌شده در بالا تطبیق داشتند.
- Documentation Governance نیز روی همین PR head موفق شد (Run شماره `50355261211`).

این بازاجرا تکرارپذیری پس از به‌روزرسانی اسناد دو‌زبانه شواهد را تأیید می‌کند؛ اما سطح نتیجه را از Inventory واژگانی ایستا بالاتر نمی‌برد.