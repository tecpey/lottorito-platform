# Relay ی inbox ی rail (lease + fencing) و سلامت ی inbox — g13

**شناسه سند:** LOT-ENG-PAYOUT-022 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۵/۵ e2e ی relay + رگرسیون ی ۱۱-سوئیتی، DB های تازه ی SCRAM ی واقعی)

## ۱. چرا relay وجود دارد

g12 ی inbox ی ماندگار ی ارائه‌دهنده (`payout_rail_events`) و intake ی HTTP را تحویل داد، اما ردیف ی pending ی که تحویل ی HTTP ی آن پس از persist مرده بود پردازشگر ی خودکاری نداشت. relay آن حلقه را می‌بندد: ردیف‌های pending را با lease ی ماندگار claim می‌کند، هر یک را از طریق همان ماشین ی گذار ی محافظت‌شده ی رو به جلو اعمال می‌کند و finalize را زیر توکن ی fencing علامت می‌زند.

## ۲. طراحی (مبنای دیپ‌سرچ، دسامبر ۲۰۲۶)

- **tomodahinata:** SKIP LOCKED به‌تنهایی مالکیت نیست — مالکیت ی بقایافته از COMMIT باید persist شود (`lease_owner`، `lease_until`، `lease_version`)؛ finalize فقط وقتی که `lease_version` هنوز منطبق است؛ batch × زمان ی per-item باید در lease بگنجد؛ خطاها با مسیر ی مرئی ی dead-letter طبقه‌بندی می‌شوند.
- **babushkai:** fencing ی claim — تکمیل مشروط به نسل ی فعلی ی claim؛ lease های در-حال-انقضا یعنی relay کار را گم می‌کند → پایش ی عمق ی صف و سن ی قدیمی‌ترین pending.
- **azad / darshanakhichi:** claim قبل از کار COMMIT می‌شود؛ تراکنش ی claim کوتاه می‌ماند؛ batch ی محدود.

**V38 اضافه می‌کند:** `lease_owner`، `lease_until`، `lease_version` (توکن ی fencing ی یکنوا)، `attempts`، ایندکس ی partial ی scan ی claim، و trigger ی تغییرناپذیری — هویت ی intake (provider, provider_event_id, payout_id, event_kind, payload) پس از insert هرگز بازنویسی نمی‌شود و `lease_version` هرگز کاهش نمی‌یابد.

**تغایر ما نسبت به relay ی outbox ی عمومی:** «API ی خارجی» همان دیتابیس است. relay ردیف‌های persist‌شده را مستقیماً از طریق `processPendingRailEvent` اعمال می‌کند (pre-SELECT ی dedupe ی intake در غیر این صورت ردیف ی persist‌شده را می‌دید و برای همیشه «duplicate» می‌گفت). دقیقاً-یک‌بار ی پایین‌دستی توسط داور ی UNIQUE ی (provider, provider_event_id) تضمین شده، پس انقضای lease + re-claim + re-apply یک no-op یا یک نتیجه ی گذار ی محافظت‌شده است — هرگز ژورنال ی دوتایی.

## ۳. معناشناسی

- `POST /payout/rail-relay {workerId, batchSize≤50, leaseSeconds 30..600}` — ردیف‌های pending ی مرتب ی received_at را claim می‌کند، lease را مهر می‌زند، هر یک را اعمال می‌کند (applied/stale/contradictory معناشناسی ی عادی ی intake اند)، فقط اگر lease_version هنوز منطبق است finalize می‌کند؛ پس از ۳ تلاش ی ناموفق، ردیف با `deadLetter: true` به‌عنوان contradictory پارک می‌شود.
- `GET /commission/ops-summary` اکنون `inboxHealth` دارد: backlog ی pending، سن ی قدیمی‌ترین pending به دقیقه، شمارش‌های applied/stale/contradictory، تعداد dead-letter، ردیف‌های در-حال-lease.

## ۴. شواهد

G13-01 relay دو submit ی pending را با مهر ی lease اعمال می‌کند (lease_version = ۱، payout → submitted، inbox ی applied). G13-02 داور ی provider-event ردیف ی pending ی دوم را سد می‌کند؛ ژورنال ی hold دقیقاً یک‌بار. G13-03 جداسازی ی tenant: worker ی A هرگز ردیف‌های pending ی B را claim نمی‌کند (RLS + claim ی tenant-scoped). G13-04 dead-letter: settle بدون trace_ref از in_transit (pre-check ی رو به جلو ی قانونی، DB می‌raiseد) پس از ۳ تلاش با deadLetter=true به‌عنوان contradictory پارک می‌شود. G13-05 ops-summary ی inboxHealth ی زنده را نشان می‌دهد. رگرسیون: ۱۱ سوئیت سبز (شامل سوئیت ی ۶/۶ ی intake و سوئیت ی ۵/۵ ی bridge/recon) روی DB های تازه ی SCRAM ی واقعی با V1–V38. پاریتی ی مستندات PASSED.
