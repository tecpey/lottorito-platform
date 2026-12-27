# اجرای run (سیاست ی خودکار) + خلاصه ی ops — اسلایس ۵ (g10/g11)

**شناسه سند:** LOT-ENG-COMM-007/008 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۳/۳ e2e ی runexec + رگرسیون کامل ۱۰ سوئیت روی DB های تازه‌ی SCRAM ی واقعی)
**پیاده‌سازی:** LOT-ENG-COMM-001 نسخه ۱ (بستن حلقه تا rail تحت سیاست صریح)

## ۱. اجرای run — تأیید و submit ی خودکار در مرزهای سیاست صریح (LOT-ENG-COMM-007)

مبنای دیپ‌سرچ: کنترل‌های خزانه‌داری gizmolab («اجازه ی تأیید خودکار فقط در مرزهای سیاست صریح»)؛ مدل hybrid ی volanea («اعتبارسنجی و چک ی ریسک ی خودکار + صفحه ی بازبینی و تأیید ی خوانا برای انسان»؛ submit ی مرحله‌ای)؛ وضعیت‌های payout ی gruv.ai («پذیرفته‌شدن درخواست اثبات اعتبار ی ذی‌نفع نیست» — submitted ≠ settled)؛ Proper («تشخیص دستورالعمل پذیرفته‌شده برای پردازش از انتقال کامل»).

**طراحی:**
- **منبع سیاست** = آرایه ی `definition.payout_auto_policy` قاعده ی attribution ی ACTIVE (`maxAutoApproveMinor`، `currencyCodes`) — تحت lifecycle ی چهار-چشمی ی V35 مثل بقیه ی پیکربندی ی قواعد. هیچ پیکربندی خارج از حاکمیت نیست.
- **قاعده ی مرز:** یک payout فقط وقتی خودکار تأیید و submit می‌شود که مبلغ دستورالعمل ≤ سقف باشد و ارز در لیست سیاست باشد. بالای سقف یا بدون سیاست → `policyDecision: "human-approval-required"`، payout در `requested` می‌ماند و موتور هرگز آن را submit نمی‌کند (مرز ی خودکار بعد از تأیید ی انسانی و execute ی مجدد هم پابرجا ماند — G11-01).
- **Submit ≠ settle:** submit ژورنال ی hold (Dr payable / Cr clearing) را از گیت ی کفایت ی V5 می‌گذراند و دستورالعمل را به `submitted` می‌برد — مسیر settle با lifecycle ی موجود ی rail می‌ماند.
- re-execution ی idempotent: payout ی already-approved/بالای سقف گزارش می‌شود، هرگز transition ی دوباره نمی‌گیرد.

**Route:** `POST /commission/payout-runs/:runId/execute`.

## ۲. خلاصه ی ops — یک ضربان ی قابل نگاه (LOT-ENG-COMM-008)

مبنای دیپ‌سرچ: command center ی DAR OrbitPayout (سنجه‌های تیتر ی قابل نگاه؛ صف ی استثناها؛ «reconciliation روی مسیر است یا آرام عقب افتاده»)؛ سطح کنترل ی horizon-labs (مقادیر جدا برای eligible، submitted، in-transit، paid، returned؛ صف ی استثنا با owner و age)؛ Settle ی 21st.dev («بنر ی variance ی زنده»، واحد integer minor در همه‌جا).

**Route:** `GET /commission/ops-summary` (فقط-خواندنی، RLS-scoped):
- سطل‌های `variance` (draft_unapproved / held_open با شمارش و مجموع به‌ازای هر ارز)
- `openHolds` (صف ی triage ی hold ی تقلب با دلایل ی مدرک-محور)
- `payoutReadyCount` + `payoutReadyTotalByCurrency` (backlog ی واجد-شرایط)
- `runs`: run های اخیر با شمارش ی payee، مجموع و توزیع ی وضعیت ی payout های هر run (submitted/requested/...) — tenant-isolated (G11-03 نشت ی بین-tenant را اثباتاً رد می‌کند)

**نکات مهندسی (پروب-محور):** خواندن ها ترتیبی روی tenant runner هستند — خواندن ی هم‌زمان هنگام عملیات ی وابسته به کاتالوگ به «tuple concurrently updated» ی PostgreSQL می‌خورد؛ ضربان ی ops توزیع ی وضعیت را با دو خواندن ی ترتیبی ی اثباتاً درست جمع می‌کند، نه یک join ی شکننده.

**شواهد:** G11-01 (مرز ی سقف + human-approval-required + پابرجایی ی مرز بعد از تأیید ی انسانی)، G11-02 (auto ی approve+submit ی در-سقف با ژورنال ی hold ی دقیقاً-یک‌بار از طریق posting_requests)، G11-03 (ساختار ی ضربان + ایزوله ی tenant). رگرسیون (DB های تازه): commission ۵/۵، holds ۷/۷، حاکمیت ۵/۵، پل ۴/۴، consumer ۴/۴، runexec ۳/۳، payout ۵/۵، membership ۵/۵، credential pool ۵/۵، ledger ۴/۴.
