# ورودی ی inbox ی rail — مدل ی حدسی ی TLA+ (گام ۲ ی g13)

**شناسه سند:** LOT-ENG-PAYOUT-020-MODEL | **نسخه:** ۰.۱.۰ (حدسی) | **وضعیت:** مدل ی حدسی ی تأییدشده با TLC — canonical نیست (§9)

## ۱. هدف

intake ی g12 و relay ی g13 اکنون کد ی زنده‌اند. این اسلایس معناشناسی ی هم‌زمانی ی آن‌ها را به‌صورت یک ماشین ی حالت ی کوچک ثبت و سه خاصیت ی ایمنی ی مورد وابستگی ی پیاده‌سازی را به‌صورت ماشینی راستی‌آزمایی می‌کند. این یک **مدل ی حدسی** است: معناشناسی ی مقصود را ثابت می‌کند، نشان می‌دهد runtime به چه وابسته است، و یک مصنوع ی رسمی برای بازبینی ی مالک پیش از هر ترفیع ی canonical به دست می‌دهد (§9 ی پروتکل — مدل‌های canonical فقط با تأیید ی مالک تغییر می‌کنند).

## ۲. آنچه مدل ثبت می‌کند

اکشن‌ها: `IntakePersist` (یک ردیف به‌ازای هر رویداد ی ارائه‌دهنده — داور ی UNIQUE)، `Claim` (lease ی ماندگار + افزایش ی نسخه = توکن ی fencing)، `Apply` (نتیجه یک **تابع ی خالص ی وضعیت ی payout + kind** است: قانونی → applied، گذشته از رتبه → stale، در غیر این صورت contradictory)، `Crash` (انقضای lease؛ ردیف pending و قابل ی re-claim می‌ماند)، `DeadLetter` (پارک در بودجه ی تلاش). متغیر ی ghost ی `persistCount` شاهد ی داور است.

## ۳. Invariant ها (TLC، ۳۱,۵۹۶ حالت ی متمایز؛ EventIds={e1,e2}، LeaseTicks=1، MaxAttempts=2، MaxTime=3)

| Invariant | معنا |
|---|---|
| TypeOK | وضعیت‌های خوش‌ساخت |
| MonotonicPayout | رتبه ی وضعیت ی payout هرگز کاهش نمی‌یابد (SIBS C.7) |
| AtMostOneSubmitJournal | ژورنال ی hold حداکثر یک‌بار ثبت می‌شود — دقیقاً-یک‌بار در برابر crash، re-claim و مسابقه ی fencing می‌ماند |
| PersistAtMostOnce | یک رویداد ی ارائه‌دهنده حداکثر یک‌بار persist می‌شود (داور) |

## ۴. کنترل‌های منفی — مدل نقص ی واقعی را می‌گیرد، نه بدیهیات

| Mutant | نقص ی شبیه‌سازی‌شده | کشنده |
|---|---|---|
| `RailInboxNoForwardGuardMutant` | حذف ی گارد ی رو به جلو | AtMostOneSubmitJournal |
| `RailInboxNoArbiterMutant` | حذف ی داور ی UNIQUE (re-persist ی ردیف ی تحویل‌شده) | PersistAtMostOnce |

## ۵. مدل‌های canonical دست‌نخورده

`PayoutLaneFencing` به‌عنوان گیت ی رگرسیون بدون تغییر دوباره تأیید شد (۱۰۳,۴۵۵ حالت، بدون خطا). هیچ مدل ی canonical ی TLA+ تغییر نکرده است — §9 رعایت شد.

## ۶. شواهد ی ابزار

TLC 2026.12.27 (tla2tools.jar v1.8.0) روی Temurin JRE 17.0.21.1؛ دستور: `java -cp tla2tools.jar tlc2.TLC -config RailInboxMonotonicIntake.cfg RailInboxMonotonicIntake.tla`؛ نتایج PASS/PASS/FAIL-در-انتظار برای پایه/mutant-2/mutant-1 (برای liveness: NOT RUN — fairness هنوز مدل‌سازی نشده؛ طبق استاندارد ی شواهد صادقانه ثبت شد).
