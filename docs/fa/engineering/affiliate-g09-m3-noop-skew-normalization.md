# G09 M3 — نرمال‌سازی Transitionهای بدون تغییر در Clock Skew

**وضعیت:** آزمایش مستقل کارایی؛ هنوز وارد PR #94 نشده است.  
**محدوده:** بررسی متناهی TLC برای Refinement از A0 به A2، تحت ثابت‌های فعلی و `Mutation = "none"`.  
**فایل‌های مدل:** `formal/G09M3WorkerLeaseGeneration.tla` و `formal/A2WorkerLeaseGeneration.tla`.

## ۱. شواهدی که این آزمایش را توجیه می‌کنند

اجرای TLX v0.2.1 با شناسه [48778470478](https://github.com/tecpey/lottorito-platform/actions/runs/48778470478) پس از پایان بودجه ۱۸۰۰ ثانیه با وضعیت `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` تمام شد. این اجرا از حالت `-tlc`، چهار Worker برای Checker، Seed برابر ۱ و همان مدل/پیکربندی متناهی استفاده کرد؛ اما آزمایش تطبیق با TLC 2.19 یا Oracle دقیق TLX محسوب نمی‌شود و فقط یک تشخیص مستقل است.

Artifact حفظ‌شده [16521438463](https://github.com/tecpey/lottorito-platform/actions/runs/48778470478/artifacts/16521438463)، با SHA-256 برابر `03824a1e321a00e2610d5ac2b07779c161cb7b0658b5723c08d21da3669d3c34` است. آخرین Progress ثبت‌شده:
- 2,240,953,204 حالت تولیدشده؛
- 294,851,190 حالت متمایز؛
- 10,804,645 حالت در صف در عمق ۲۶.

فایل ساختاریافته `tlx-stats.json` شش Action Region مجزای `SetWorkerClockSkew` را نشان می‌دهد (دو Worker مدل‌شده × سه مقدار Skew) که هرکدام 215,651,185 بار ارزیابی شده‌اند. در هر State، برای هر Worker یکی از سه مقدار با Clock فعلی او برابر است؛ بنابراین دو مورد از شش ارزیابی پارامتری Action، قطعاً State جدیدی ایجاد نمی‌کنند. این مقدار تقریباً یک‌سوم Successorهای ارزیابی‌شده در همین خانواده Action است، نه یک‌سوم کل زمان اجرای مدل.

کنترل منفی همین اجرا با وضعیت **EXPECTED_MAPPING_VIOLATION** (کد خروجی TLX برابر ۱۲) موفق بود؛ Invariant مربوط به `A0ToA2MappingWellDefined` از مسیر `ApplyProtectedTransition` نقض شد. SHA-256 لاگ: `cd407936a830143ab3e41bf4cb06dac59467ee97c653beccd1c0539e4625ab51`.

## ۲. استدلال دقیق حفظ معنا

تعریف اولیه Action چنین است:

```tla
SetWorkerClockSkew(w, skew) ==
    /\ w \in Workers
    /\ skew \in (-1)..1
    /\ workerClock' = [workerClock EXCEPT ![w] = skew]
    /\ UNCHANGED otherVariables
```

اگر `skew = workerClock[w]` باشد، تمام متغیرها بدون تغییر می‌مانند؛ پس حالت Same-value در Action قبلی دقیقاً یک Stuttering Step است.

این آزمایش شرط زیر را به هر دو مدل A0 و A2 اضافه می‌کند:

```tla
/\ skew # workerClock[w]
```

در نتیجه:

```tla
SetWorkerClockSkew_old
  = SetWorkerClockSkew_new \/ UNCHANGED vars
```

بنابراین:

```tla
[Next_old]_vars = [Next_new]_vars
```

زیرا عملگر Bracket در TLA+ از قبل `UNCHANGED vars` را دربر می‌گیرد. در نتیجه Specification رفتاری `Init /\ [][Next]_vars` با این نرمال‌سازی تغییر نمی‌کند. این استدلال برای مدل فعلی دقیق است و به نمونه‌گیری متناهی Stateها وابسته نیست. در مدل فعلی هیچ Clause از نوع `WF` یا `SF` وجود ندارد که حذف یک Transition برچسب‌دارِ Stuttering را قابل مشاهده کند.

Guard در A0 و A2 به‌صورت یکسان اضافه شده است. Refinement Mapping و سایر شاخه‌های Transition بدون تغییر می‌مانند. کنترل منفی heartbeat-generation نیز باید همچنان از مسیر `ApplyProtectedTransition` شکست مورد انتظار را نشان دهد.

## ۳. پروتکل اندازه‌گیری

Workflow مستقل از همان Checker و تنظیمات کارایی Run 22 استفاده می‌کند:

- TLC 2.19، Revision برابر `5a47802` و SHA-256 فایل JAR برابر `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`؛
- Java 17.0.21.1، چهار Worker برای Checker، Heap یک GiB، Seed برابر ۱ و Fingerprint Seed صفر؛
- بودجه Baseline برابر ۱۸۰۰ ثانیه، Coverage پنج‌دقیقه‌ای و `-XX:+UseParallelGC`؛
- همان Wrapper مربوط به Refinement A0/A2 و همان Configهای Baseline و کنترل منفی.

نقطه مقایسه بدون نرمال‌سازی، Run 22 با شناسه [48775287436](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436) است: پس از ۱۸۰۰ ثانیه، 77,672,403 حالت تولیدشده، 12,163,032 حالت متمایز و 4,929,852 حالت در صف در عمق ۱۹. کنترل منفی آن موفق بود. این دو اجرا نمونه‌های اندازه‌گیری کارایی‌اند، نه اثبات؛ شمارنده‌های اجرای چند‌Worker در زمان توقف زودهنگام ممکن است به‌دلیل زمان‌بندی تفاوت داشته باشند.

شرایط پذیرش این آزمایش:

۱. Hash مربوط به Sourceهای A0 و A2 با مقادیر دقیق مورد انتظار در Manifest برابر باشد.  
۲. کنترل منفی همچنان نقض Mapping را نشان دهد و Trace واقعی آن شامل `ApplyProtectedTransition` باشد.  
۳. Baseline نرمال‌شده با Marker صریح تکمیل TLC یا به‌عنوان Timeout/Counterexample/Invalid طبقه‌بندی شود؛ Timeout هرگز PASS نیست.  
۴. Generated/Distinct، Queue، Depth و Action Coverage با Run 22 مقایسه شوند و State یا نقض Invariant جدیدی ظاهر نشود.  
۵. این تغییر تا زمان بازبینی مستقل استدلال معنایی و نتیجه اندازه‌گیری، آزمایشی باقی بماند.

## ۴. محدودیت‌ها و مواردی که ادعا نمی‌شوند

این بهینه‌سازی فقط Assignmentهایی را حذف می‌کند که مقدار Clock را تغییر نمی‌دهند و در `Spec` از قبل به‌صورت Stuttering مجازند. مجموعه Stateهای قابل‌دسترسی را کاهش نمی‌دهد و اثبات Refinement از A0 به A2، قضیه نامحدود، بسته‌شدن M3، مجوز A3، Merge یا Deployment نیست. هیچ State Constraint، حذف Action فراتر از Self-loopهای تکراری یا فرض Symmetry جدیدی اضافه نمی‌شود.
