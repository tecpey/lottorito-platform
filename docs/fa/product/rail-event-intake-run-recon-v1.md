# ورودی رویدادهای rail ی ارائه‌دهنده + control totals ی reconciliation ی run — اسلایس ۶ (g12)

**شناسه سند:** LOT-ENG-PAYOUT-020/021 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۶/۶ e2e ی rail intake + ۵/۵ e2e ی bridge/recon + رگرسیون کامل، DB های تازه‌ی SCRAM ی واقعی)

## ۱. ورودی رویدادهای rail — inbox ی ماندگار ی ارائه‌دهنده (LOT-ENG-PAYOUT-020)

مبنای دیپ‌سرچ: seeitflow («احراز؛ ذخیره ی ماندگار رویداد و شناسه ی تحویل ی آن؛ ACK ی سریع؛ پردازش ی idempotent»)؛ کتاب ی پرداخت ی CockroachDB (inbox با کلید (provider, provider_event_id)؛ «همیشه replay را با موفقیت ACK کن»؛ compare-and-set تا رویداد دیرهنگام فقط رو به جلو حرکت کند)؛ unpay (dedupe روی شناسه ی رویداد، هرگز شناسه ی تراکنش؛ constraint ی دیتابیس نه cache؛ شواهد ی متناقض برای بازبینی پارک می‌شوند — هرگز حدس زده نمی‌شوند)؛ rzifi (sweep ی زمان‌بندی‌شده برای سکوت ی in-transit)؛ SIBS C.7 (پیشروی ی یکنوای وضعیت؛ هرگز به عقب برنگرد).

**V37 جدول `payout_rail_events` را اضافه می‌کند:** UNIQUE ی provider + provider_event_id (داور ی dedupe)، payload ی خام به‌عنوان شواهد ی audit، `process_state` = pending/applied/stale/contradictory.

**معناشناسی ی intake (یک تراکنش به‌ازای هر تحویل):**
| تحویل | نتیجه |
|---|---|
| گذار ی معتبر ی رو به جلو | اعمال از طریق `private.apply_payout_transition` (همان ماشین ی محافظت‌شده ی مسیر ی دستی — ژورنال‌ها، تأییدها و قواعد trace_ref دست‌نخورده)؛ settle ی trace_ref ی rail را از payload می‌گذراند |
| تکراری (همان provider+event id) | ACK ی ۲۰۰، `duplicate=true`، صفر اثر — تحویل ی اول مالک ی پردازش است |
| کهنه/پس‌رونده (مثلاً submit ی دوم ی دیرهنگام) | به‌عنوان `stale` ذخیره می‌شود، payout دست‌نخورده — audit شواهد را نگه می‌دارد |
| متناقض (مثلاً settle از approved) | به‌عنوان `contradictory` پارک می‌شود (۴۰۹ برای مسیریابی ی ops)، payout دست‌نخورده |
| مرجع ی payout ی ناشناخته | ۴۰۴ ی تمیز (پیش‌بررسی قبل از insert، نه خطای FK) |

**Route:** `POST /payout/rail-events`. **Sweep:** `GET /payout/sweep/stale-in-transit?windowMinutes=N` — گزارش ی فقط-خواندنی ی ops از دستورالعمل‌های submitted/in_transit ی گذشته از پنجره (سکوت یک حالت عادی است، نه استثنا).

## ۲. Control totals ی reconciliation ی run (LOT-ENG-PAYOUT-021)

مبنای دیپ‌سرچ: گذرنامه ی فایل ی elikalinn (control totals ی محاسبه‌شده ی مستقل توسط فرستنده، بررسی ی گیرنده قبل از match)؛ syntaqx («کامل بودن ورودی را قبل از match راستی‌آزمایی کن»)؛ dkharlanau («membership را قبل از totals مقایسه کن — مجموع ی منطبق می‌تواند تراکنش ی گم‌شده را پنهان کند»)؛ allanninal (اثبات ی ذخیره‌شده ی per-payout که همان روز متوازن بوده).

**Route:** `GET /commission/payout-runs/:runId/recon` — فقط-خواندنی، دو سمت ی مستقل ی یک run را مقایسه می‌کند:
- **سمت ی فرستنده** = commission_payout_links (payee ها، شمارش ی رویداد، مجموع به‌ازای هر ارز)
- **سمت ی گیرنده** = دستورالعمل‌های payout ی تولیدشده ی run (شمارش، مجموع، توزیع ی وضعیت)
- **اول بررسی ی membership:** دستورالعمل ی هر لینک موجود است و مبلغ ی دستورالعمل == مجموع لینک‌هایش (مبلغ ی دست‌کاری‌شده حتی وقتی totals منطبق‌اند گرفته می‌شود)
- **breaks:** missing_instruction / amount_mismatch / total_mismatch / mixed_currency
- معادله ی خود-بررسی ثبت می‌شود (`equationOk`)

**شواهد (G12-01 تا 06، G10D-07):** اعمال ی رو به جلو با ژورنال ی hold ی دقیقاً-یک‌بار؛ duplicate = no-op ی موفق (یک ردیف ی inbox)؛ stale ذخیره-شده-بدون-اعمال با payout ی دست‌نخورده؛ متناقض پارک‌شده (۴۰۹)؛ مسیر کامل ی settle (submit→ack→settle با ژورنال ی تسویه)؛ sweep ی فقط-خواندنی؛ recon ی run ی تمیز راستی‌آزمایی می‌شود + دستورالعمل ی دست‌کاری‌شده به‌عنوان amount_mismatch گرفته می‌شود. رگرسیون: ۹ سوئیت همه سبز روی DB های تازه ی SCRAM ی واقعی (V1–V37).
