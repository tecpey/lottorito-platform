# Hold ی تقلب کمیسیون — اسلایس ۲ (g10، D8)

**شناسه سند:** LOT-ENG-COMM-003 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۷/۷ e2e روی DB ی تازه‌ی SCRAM ی واقعی + رگرسیون کامل)
**پیاده‌سازی:** LOT-ENG-COMM-001 نسخه ۱ §D8 + گیت ی آمادگی پرداخت

## ۱. طراحی (مبنای پژوهش)

منابع دیپ‌سرچ: World Bank FASTT («اجازه ی hold برای تحلیل بیشتر… بدون از دست رفتن مدرک پرداخت»)، FCA FG24/6 (مبنای عینی و مدرک‌محور برای توقف)، رویه‌ی عملیات پرداخت (maker-checker برای تصمیم رفع، audit trail، صف بررسی SLA-دار). اصل کلیدی: **پرچم تقلب یک ردیف control-plane است — هرگز رویداد تغییرناپذیر کمیسیون را تغییر نمی‌دهد.**

## ۲. آنچه V34 اضافه می‌کند

| مؤلفه | رفتار |
|---|---|
| جدول `commission_holds` | Control plane: FK ی رویداد، `payee_scope` (role:ref)، دلیلِ مدرک‌محور، وضعیت open/released، actor ی ادعاشده + session_user ی واقعی در هر دو سمت (ایجاد و تصمیم) |
| `private_commission.place_hold` | SECURITY DEFINER با گارد صریح هویت بین‌tenant (درس V33)؛ idempotent به‌ازای (event, reason)؛ دلیل الزامی (مدرک‌محور) |
| `private_commission.release_hold` | **maker-checker (الگوی V23):** actor ی رفع‌کننده باید با actor ی ایجادکننده متفاوت باشد؛ payee ثبت می‌شود؛ تصمیم append-only |
| کوئری payout-ready | `status='applied'` و بدون open hold روی رویداد و بدون open hold روی payee (کنترل payee-محور) |
| view ی variance | backlog ی draft + مواجهه ی held به تفکیک ارز (پول unmatched/پرچم‌خورده visible می‌ماند) |
| Routes | `POST /commission/events/:id/hold`، `POST /commission/holds/:id/release`، `GET /commission/holds`، `GET /commission/payout-ready`، `GET /commission/variance` |
| Provision/backfill | بدنه ی دقیق V33 + سطح hold برای نقش‌های آینده و موجود |

## ۳. اصلاحات طراحی در طول اسلایس (اثبات با پروب)

۱. **رفع بن‌بست:** در پیش‌نویس اول، release ی هر hold تا وقتی hold ی دیگری روی همان payee باز بود مسدود می‌شد — بن‌بست (هیچ چیز هرگز رفع نمی‌شد). معناشناسی اصلاح‌شده: hold ها مستقل رفع می‌شوند؛ **گیت ی پرداخت** تا پاک شدن همه ی hold های payee بسته می‌ماند (بررسی هیچ‌گاه نمی‌تواند نیمه‌بسته به جابه‌جایی پول برسد). G10B-04 هر دو ویژگی را اثبات می‌کند.
۲. **دامنه ی maker-checker:** روی actor ی server-bound اعمال می‌شود (الگوی V23)؛ session_user های واقعی هر دو سمت برای audit ثبت می‌شوند — اتصال هویت per-user، کار اسلایس ۳ است.
۳. دو نقص کامپایل PL/pgSQL (دامنه ی متغیر DECLARE ی تو در تو) هنگام migration یافت و پیش از وجود هر داده‌ای اصلاح شد.

## ۴. شواهد (DB ی تازه‌ی SCRAM ی واقعی، کل مجموعه V1–V34)

G10B-01 hold از payout-ready خارج می‌کند ولی رویداد visible/clawable می‌ماند · G10B-02 maker-checker (self-release ی ۴۰۹، actor ی متفاوت رفع می‌کند، release ی دوباره ۴۰۹، payout بازگردد) · G10B-03 دامنه ی payee همه ی رویدادهای آن payee را مسدود می‌کند · G10B-04 release ی مستقل + گیت ی payout تا تعیین تکلیف کامل · G10B-05 جمع های variance · G10B-06 ایزولاسیون بین‌tenant ی ۴۰۴ · G10B-07 منفی (دلیل خالی ۴۲۲؛ پرچم دوباره با همان دلیل idempotent). رگرسیون: payout ۵/۵، membership ۵/۵، credential pool ۵/۵، ledger ۴/۴، commission e2e ۵/۵، consumer ۴/۴.
