# Runbook On-Call و پروتکل Incident نسخهٔ ۱

**شناسه سند:** LOT-OPS-014 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۵ چک‌لیست استقرار Production Readiness Review (LOT-OPS-011). پایهٔ پژوهش: کتاب Google SRE فصل ۱۴ (مدیریت Incident) و فصل ۱۵ (فرهنگ Postmortem)، Workbook فصل ۹-۱۰، راهنمای قالب incident-runbook سال ۲۰۲۶ (اصول actionable/accessible/authoritative: هر گام یک دستور یا تصمیم است؛ alert «مستقیماً» به runbook لینک می‌شود؛ یک نسخهٔ canonical نسخه‌پشتیبان‌شده با owner و تاریخ آخرین بازبینی).

## اتصال alert → runbook (ی metrics مربوط به LOT-OPS-012 + alert های LDR-103)

هر page به این سند لینک می‌شود. شدت‌ها پیش‌فرض‌اند؛ on-call می‌تواند ارتقا دهد اما هرگز بی‌صدا کاهش نمی‌دهد.

| سیگنال alert (ی metric / evaluator) | معنا | شدت پیش‌فرض | بخش runbook |
|---|---|---|---|
| سن `lottorito_outbox_oldest_pending_seconds` بالای آستانهٔ page | relay گیر کرده؛ تحویل‌ها خارج نمی‌شوند | SEV-1 (ی تأخیر حرکت پول) | RB-1 |
| رشد تعداد dead-letter مربوط به outbox | تحویل‌ها window تلاش را تمام کرده‌اند | SEV-2 | RB-1 |
| رشد `failed_count` مربوط به `pg_stat_archiver` (۵ دقیقه) | archiving خطا می‌دهد | SEV-2 | RB-2 |
| `now() - last_archived_time` بیش از ۲× archive_timeout | archiving بی‌صدا متوقف شده — زنجیرهٔ بازیابی در خطر | SEV-1 | RB-2 |
| دایرکتوری `pg_wal` بیش از ۶۰٪ فایل‌سیستم | انباشت WAL | SEV-1 | RB-2 |
| fast burn مربوط به SLO (ی page) | بودجهٔ خطا/تأخیر سریع می‌سوزد | SEV-2 | RB-3 |
| slow burn مربوط به SLO (ی ticket) | نشت بودجه، بدون page | SEV-3 | RB-3 |
| تعداد breaker باز تحویل > ۰ پایدار بیش از ۱۵ دقیقه | endpoint یک tenant بیش از ۱۵ دقیقه مرده است | SEV-3 (ی تأثیر بر tenant) | RB-4 |
| شمارنده‌های stale مربوط به `lottorito_rail_*` | state machine ی rail گیر کرده | SEV-1 (ی پول در مسیر) | RB-5 |
| stale شدن gauge زنده‌بودن scheduler | حلقهٔ پس‌زمینه مرده | SEV-2 | RB-5 |

## RB-1: relay ی outbox ی گیرکرده / رشد dead letter

۱. محدوده را تأیید کن: `SELECT status, count(*), min(created_at) FROM platform.outbox GROUP BY status;` — ی `oldest pending` ی چقدر قدیمی است؟
۲. آیا فرآیند relay زنده است؟ gauge زنده‌بودن scheduler؛ اخیراً deploy شده؟ (اگر تغییر اخیر است اول «rollback»)
۳. یک endpoint خراب است یا همه چیز؟ snapshot ی breaker تحویل + نتایج per-endpoint را ببین. یک endpoint → ی RB-4.
۴. DB ی در دسترس نیست یا migration drift ی دارد → ی `pg_stat_activity` و اشباع connection pool ی را بررسی کن.
۵. کاهش اثر: restart ی relay؛ اگر backlog ی عظیم است، batch size را محتاطانه بالا ببر (هرگز از ظرفیت pool ی فراتر نرو).
۶. هرگز رویدادها را دستی «تحویل‌شده» علامت نزن — فقط replay/reconciliation ی، وگرنه دروغ مالی ثبت می‌شود.

## RB-2: زنجیرهٔ WAL archiving / backup

۱. `SELECT failed_count, last_failed_wal, last_archived_time FROM pg_stat_archiver;`
۲. مقصد archive در دسترس است؟ دیسک پر است؟ اول «مقصد» را درست کن — هرگز برای ساکت‌کردن alert ی archiving را غیرفعال نکن.
۳. فشار WAL: هرگز segment ها را دستی پاک نکن. اگر مقصد بیش از ۱ ساعت خراب است، SEV-1 ی اعلام کن (زنجیرهٔ PITR در خطر است).
۴. بعد از بازیابی، `ops/backup-drill.sh` را به‌عنوان اثبات صحت زنجیره اجرا کن.

## RB-3: سوختن SLO

۱. کدام SLO (ی در دسترس‌بودن / تأخیر p95/p99) و کدام route-pattern ی از `/metrics` ی را شناسایی کن.
۲. با deploy های اخیر همبسته کن؛ اول تغییر مشکوک را rollback ی کن، بعد بررسی کن.
۳. slow burn: تیکت ثبت کن، دوباره page نزن — در همان روز کاری بررسی کن.

## RB-4: breaker تحویل باز (endpoint tenant مرده)

۱. snapshot نشان می‌دهد کدام (tenant, product, endpoint). ی receiver مرده است یا پیکربندی خراب دارد؟
۲. برنامهٔ retry ی relay مالک backlog است — برای صحت، کاری لازم نیست.
۳. با tenant تماس بگیر؛ بعد از اصلاح آن‌ها، breaker با اولین probe موفق می‌بندد (redrive کنترل‌شده). reset مدیریتی فقط برای اصلاحات پیکربندی، هرگز برای فشار دادن ترافیک به receiver ی مرده نه.

## RB-5: حلقه‌های پس‌زمینه / rail گیرکرده

۱. stale شدن زنده‌بودن scheduler → ی فرآیند یا thread ی مرده؛ unhandled rejection ی را در لاگ‌ها ببین.
۲. شمارنده‌های stale ی rail (ی پول در مسیر): transition ی گیرکرده را شناسایی کن (ی مستندات state machine ی rail)؛ هرگز بدون نتیجهٔ provider ی state را جلو نبر — نتیجهٔ نامشخص «موفقیت» نیست.

## سند وضعیت incident (در SEV-1/2 ی باز کن، بالای سند نگه دار)

```
Incident: INC-YYYYMMDD-NN | Severity: SEV-1/2/3
Incident commander: [name] | Ops lead: [name] | Comms: [name] | Scribe: [name]
Status page updated: [Y/N + time]
[HH:MM] alert fired / detected → [HH:MM] ack → [HH:MM] severity declared
[HH:MM] mitigation attempted/applied ... [HH:MM] restored → [HH:MM] closed
Current hypothesis / next action: [one line, always kept current]
```

نقش‌ها: SEV-1 ی به commander + ops + comms + scribe ی نیاز دارد؛ SEV-2 ی به commander + ops؛ SEV-3 ی on-call ی تنها همهٔ نقش‌ها را بر عهده می‌گیرد. ارتقا: on-call → مهندس ارشد → مالک (ی TecPey). ی اول خون‌ریزی را بند، دوم شواهد را حفظ کن، سوم ریشه‌یابی کن.

## Postmortem (ی blameless، ی Google SRE ی فصل ۱۵)

محرک‌ها: هر SEV-1، هر ریسک از دست رفتن داده، هر مداخلهٔ on-call، خرابی مانیتورینگ. postmortem ی مربوط به SEV-1 ی در ۴۸ ساعت؛ SEV-2 ی در ۵ روز کاری. بخش‌های قالب: خلاصه (آخر از همه نوشته می‌شود)، timeline (از سند وضعیت کپی می‌شود، هرگز از حافظه بازسازی نمی‌شود)، علت ریشه‌ای (یک علت فنی مشخص — هرگز «خطای انسانی» نه)، عوامل کمک‌کننده، چه چیز خوب پیش رفت / بد پیش رفت، action item ها (ی مشخص + owner + مهلت؛ «بهبود مانیتورینگ» action item ی نیست)، بیانیهٔ blameless. هر postmortem ی تکمیل‌شده قبل از بایگانی review ی می‌شود؛ action item ها تا بسته‌شدن پیگیری می‌شوند.

## قواعد نگهداشت

- alert ی مستقیماً به این runbook ی لینک می‌شود (هرگز صفحهٔ اصلی wiki ی نه). یک نسخهٔ canonical ی نسخه‌پشتیبان‌شده. تاریخ «آخرین بازبینی» پایین پس از هر incident و هر drill ی به‌روز می‌شود.
- بعد از هر page ی، on-call ی پاسخ‌دهنده بخش RB ی مربوطه را با اطلاعات تازه به‌روز می‌کند (ی قاعدهٔ Workbook).

**آخرین بازبینی:** ۲۰۲۶-۱۲-۲۸ | **Owner:** ی مهندسی پلتفرم (ی TecPey)
