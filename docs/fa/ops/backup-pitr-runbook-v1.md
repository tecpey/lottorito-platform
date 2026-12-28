# Runbook پشتیبان‌گیری / PITR و Drill بازیابی نسخهٔ ۱

**شناسه سند:** LOT-OPS-013 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۱ چک‌لیست استقرار Production Readiness Review (LOT-OPS-011): WAL archiving + base backup + یک restore drill آزموده‌شده با RTO اندازه‌گیری‌شده. پایهٔ پژوهش: مستندات PostgreSQL فصل ۲۵.۳ (Continuous Archiving و PITR)، playbook بازیابی فاجعهٔ pgdba.dev (RPO/RTO، چک‌لیست restore-drill، alert های سلامت archiver)، بهترین شیوه‌های HA/DR شرکت EDB.

## معماری (طبق مستندات PostgreSQL + playbook)

- `wal_level = replica`، `archive_mode = on`، `archive_command` با بررسی خطا (یک گام archive ناموفق باید «شکست بخورد» — WAL ردشده به‌صورت بی‌صدا، زنجیرهٔ بازیابی را می‌شکند)، `archive_timeout = 300s` → **RPO ≈ ۵ دقیقه** که به سلامت archiving وابسته است.
- Base backup: `pg_basebackup -X stream` (فیزیکی و PITR-capable — `pg_dump` نیست).
- بازیابی: `restore_command` + `recovery_target_time`/restore point نام‌دار + `recovery_target_action = pause` + `recovery.signal`.

## Drill (`ops/backup-drill.sh`)

چک‌لیست restore-drill مربوط به playbook را به‌صورت سرتاسری روی یک cluster موقتی THROWAWAY پیاده می‌کند (به داده‌های production هرگز دست نمی‌خورد):

۱. initdb روی cluster موقتی با WAL archiving فعال (archive_command دارای بررسی خطا)
۲. base backup با `pg_basebackup -Fp -X stream`
۳. ردیف‌های نشانگر قبل از هدف + restore point نام‌دار + ثبت زمان
۴. ردیف‌های بعد از هدف (نباید باقی بمانند) + `pg_switch_wal` (مستندات: آخرین segment را به archive وارد کن)
۵. بازیابی base backup به data dir تازه؛ پیکربندی `restore_command` + `recovery_target_time` + pause؛ `recovery.signal`؛ اجرا
۶. انتظار برای pause بازیابی؛ بررسی: ۲ ردیف قبل از هدف «موجود»، ردیف بعد از هدف «غایب»
۷. کرنومتر دور کل drill برابر RTO گزارش‌شده است؛ پاک‌سازی کامل

**شواهد تأییدشده (۲۰۲۶-۱۲-۲۸، باینری‌های واقعی PostgreSQL):**

```
DRILL PASSED: PITR restored to the named target —
2 pre-target rows present, post-target row absent. RTO=103s
```

## alert های سلامت archiver (طبق playbook، به ترتیب اولویت)

۱. افزایش `pg_stat_archiver.failed_count` در ۵ دقیقه → هشدار (archiving خطا می‌دهد)
۲. `now() - last_archived_time` بیش از ۲× `archive_timeout` → **page** (archiving بی‌صدا متوقف شده — وضعیت خطرناک)
۳. حجم `pg_wal` بیش از ۶۰٪ فایل‌سیستم یا ۴× حالت پایه → page
۴. قدیمی‌ترین full backup موفق قدیمی‌تر از ۱۰ روز → هشدار
۵. اینها روی metrics endpoint مربوط به LOT-OPS-012 و alert گذاری burn-rate نگاشت می‌شوند.

## قواعد عملیاتی

- Drill حداقل «ماهانه» اجرا می‌شود (طبق playbook: ماهانه وقتی RTO < ۱ ساعت است)؛ اسکریپت drill همان artifact شواهد هر اجراست.
- اهداف بازیابی به‌صورت «تصادفی» در window نگهداری انتخاب می‌شوند — نه «دیشب» (اهداف تصادفی شکاف‌ها را می‌گیرند).
- دو کپی مستقل از WAL archive برای افزونگی جغرافیایی (محلی + بیرون از سایت) قبل از اولین deploy تولیدی.
- backup ها حاوی داده‌های مالی حساس‌اند: رمزنگاری در حالت سکون (وظیفهٔ استقرار).

## باقی‌مانده (مالکیت استقرار، نه کد)

- مقصد archive تولیدی (object storage/بیرون از سایت) + رمزنگاری — در provisioning زیرساخت انتخاب می‌شود
- زمان‌بندی cron مربوط به base backup ها و drill (پیکربندی استقرار)
