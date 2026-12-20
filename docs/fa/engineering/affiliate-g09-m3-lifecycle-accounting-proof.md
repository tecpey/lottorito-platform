# اثبات حسابداری چرخه عمر G09 M3 — نامزد پژوهشی

**شناسه سند:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**نسخه:** 0.2.0  
**وضعیت:** نامزد پژوهشی. مونتاژ ناوردای استقرایی پیش از قضیه زمانی، در CI با Head دقیق TLAPS موفق شده است؛ قضیه زمانی نهایی که در Head فعلی اضافه شده، هنوز منتظر اعتبارسنجی CI با Head دقیق است. این نتیجه به‌معنای پذیرش M3 نیست.

## دامنه و مرز منبع

PR شماره [107](https://github.com/tecpey/lottorito-platform/pull/107) از نوع Draft است و روی PR شماره 106 و شاخه `research/g09-m3-heartbeat-guard-proof` قرار گرفته است. این مسیر اثبات به فایل Canonical زیر متصل است:

`formal/G09M3WorkerLeaseGeneration.tla`

Git Blob مبنا: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`

تمام ادعاهای چرخه عمر فقط برای `Mutation = "none"` و `LeaseDuration = 2` معتبر هستند. حالت‌های Mutation منفی کنترل‌های مستقل باقی می‌مانند. هیچ تغییری در مدل Canonical، پیکربندی Canonical TLC، نگاشت Refinement یا تنظیمات VIEW ایجاد نشده است.

## ناوردای نامزد

ناوردای چرخه عمر از `TypeOK`، `LifecycleAccounting`، `LifecycleEventSequenceBound`، `LifecycleEventSequenceTyped` و `LifecycleEventSetsFinite` تشکیل شده است.

```tla
LifecycleAccounting ==
  mutationCount =
    Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
  /\ \A e \in claimEvents : e[15] <= mutationCount
  /\ \A e \in acceptedHistory : e[20] <= mutationCount
```

فیلد توالی برای رکورد Claim Event در اندیس 15 و برای رکورد Protected Mutation در اندیس 20 است. تازگی از رابطه `NextEventSequence = mutationCount + 1` نتیجه می‌شود که از رابطه حسابداری به دست می‌آید. چهار Action تولیدکننده رویداد عبارت‌اند از `InitialClaim`، `Reclaim`، `CompetingReclaim` و `ApplyProtectedTransition`. ده خانواده دیگر از Actionهای Next، در حالت Mutation مبنا، مجموعه‌های چرخه عمر و شمارنده را حفظ می‌کنند.

## شواهد اثبات با Head دقیق

اجرای CI با Head دقیق، شماره **50591048861** و commit زیر، با موفقیت تکمیل شد:

`e8e3ca12cf66cd26cfa0e451b81d752c1bdb84e0`

Artifact نگهداری‌شده با نام `g09-m3-lifecycle-accounting-50591048861-1` و شناسه `17351543642` در دسترس است.

| واحد اثبات | نتیجه |
|---|---:|
| تازگی عمومی توالی | ۱ از ۱ |
| Cardinality برای Singleton تازه و مجموعه خالی | ۴ از ۴ |
| Initialization و تازگی رکوردهای چرخه عمر | ۳۰ از ۳۰ |
| لم‌های حسابی مستقل | ۳ از ۳ |
| استقرای Actionهای چرخه عمر | ۴۶۳ از ۴۶۳ |
| خوش‌نوعی Visible TypeOK و رکوردها | ۵۷۸ از ۵۷۸ |
| مونتاژ Initialization/Preservation ناوردای استقرایی | ۱۱۲ از ۱۱۲ |

نتیجه استقرای Actionها شامل ۱۵۸ تعهد اثبات‌شده با SMT و ۳۰۵ تعهد بدیهی است. نتیجه TypeOK شامل ۱۷۹ تعهد SMT و ۳۹۹ تعهد بدیهی است. مونتاژ ناوردا شامل ۲۷ تعهد SMT و ۸۵ تعهد بدیهی است. هویت Checkout دقیق و ثابت‌ماندن Git Blob منبع Canonical A0 نیز تأیید شده است.

کنترل منفی سخت‌گیرانه باید شکست بخورد: یک تعهد آن عمداً ناموفق است، فرایند با کد خروجی ۱۰ خاتمه می‌یابد و نشانگر نتیجه false ثبت می‌شود. این یک آزمون حساسیت اجباری است، نه شکست Workflow.

## اصلاحات مهم در اثبات

- دامنه Tuple مربوط به accepted-history در Protected Mutation اکنون دقیقاً با حاصل‌ضرب TypeOK در مدل Canonical همسان است. مؤلفه مالک فقط `{"worker-service"}` است و هر دو موقعیت مربوط به request-expected-state و work-state از دامنه Canonical یعنی `WorkStates` استفاده می‌کنند.
- لم `ProtectedMutationRecordWellTyped` پیش‌شرط واقعی Guard یعنی `claimOwner = PrincipalOf(w)` را حفظ می‌کند؛ خوش‌نوعی رکورد با گسترش مصنوعی دامنه Canonical اثبات نمی‌شود.
- به‌روزرسانی Mapهای تولیدکننده از لم عمومی حفظ بازه برای Function Override استفاده می‌کند. به‌روزرسانی worker-generation علاوه بر آن از لم کران Successor و Guard منبع `claimGeneration < MaxGeneration` استفاده می‌کند.
- هرجا اثبات TypeOK یا Init منبع به آن نیاز دارد، `LeaseDuration = 2` به‌عنوان پیش‌فرض صریح قضیه درج شده است.
- اجراهای ناموفق قبلی و Artifactهایشان حفظ شده‌اند. شاهد فعلی، اجرای اصلاح‌شده با Head دقیق در بالا است، نه تلاش‌های ناموفق قبلی.

## مرحله نهایی اعتبارسنجی

پس از اجرای 50591048861، ماژول Assembly با قضیه `LifecycleInvariantIsInvariant` توسعه یافت تا رابطه زیر را اثبات کند:

```tla
Spec => []LifecycleInvariant
```

این قضیه از قضیه Initialization، حفظ یک‌گامی همراه با Stuttering و Backend زمانی PTL در TLAPS استفاده می‌کند. این قضیه در Head فعلی شاخه با commit زیر قرار دارد:

`1b9835439a1020ef24856ed8946576342b316d5c`

این قضیه **جزو اجرای 50591048861 نبوده است** و تا زمان تکمیل Workflow جدید با Head دقیق، نباید آن را اثبات‌شده گزارش کرد.

## دروازه‌های باقی‌مانده

1. اعتبارسنجی `LifecycleInvariantIsInvariant` روی Head دقیق فعلی.
2. اجرای اعتبارسنجی مستقل TLC با یک پیکربندی نامزد دارای هویت جداگانه؛ پیکربندی Canonical نباید تغییر کند.
3. VIEW باید غیرفعال بماند تا معیار ذخیره‌شده Projection Congruence برای هر Action به‌صورت صریح احراز شود. کار Factorization در PR پایه برای هر ۱۴ خانواده Action از Next، فاکتورگیری‌های متصل به منبع و یک مشخصه‌سازی Projected-Step دارد؛ بااین‌حال این نامزد صرف وجود آن شواهد را مجوز فعال‌سازی VIEW تلقی نمی‌کند.
4. بازبینی مستقل اثبات کامل و Artifactهای آن.

## مواردی که این نامزد ادعا نمی‌کند

این نامزد صحت Production/Runtime، Refinement از A0 به A2، صحت تسویه مالی واقعی یا پذیرش M3 را اثبات نمی‌کند. همچنین مجوز Merge، Deploy، تغییر مدل Canonical یا فعال‌سازی VIEW نیست. PR شماره 107 همچنان Draft/Open باقی می‌ماند.
