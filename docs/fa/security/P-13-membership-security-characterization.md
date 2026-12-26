# P-13 — مشخصه‌یابی امنیت Membership در PostgreSQL واقعی

**شناسه سند:** LOT-SEC-P13-001 | **نسخه:** ۰.۱.۵ | **وضعیت:** سه رفتار روی PostgreSQL واقعی بازتولید شد؛ اصلاح امنیتی هنوز انجام نشده


**وضعیت:** Candidate تشخیصی؛ بدون اصلاح Runtime یا Migration  
**Baseline:** Main در زمان ایجاد Branch، `96e62dc7cab08725eb49808cff8737fce0a4bb60`  
**Branch:** `research/p13-membership-security-characterization`  
**دامنه:** V1–V19 موجود در Main، با حذف V11 که در زنجیرهٔ Main وجود ندارد.

## هدف و مرز ادعا

P-13 سه رفتار حساس در چرخهٔ Membership را روی PostgreSQL واقعی بازتولید می‌کند:

1. آیا پیشنهاددهنده می‌تواند درخواست عضویت خودش را Reject کند؟
2. آیا یک Executor Login می‌تواند Actor دیگری را در پارامتر تابع جعل کند؟
3. آیا دو لغو هم‌زمان Admin می‌توانند هر دو از Lockout Guard عبور کنند و آخرین Adminها را حذف کنند؟

این تست‌ها **Characterization** هستند، نه Security Acceptance. PASS شدن آنها به معنی امن بودن سیستم نیست؛ یعنی رفتار فعلی به شکل قابل تکرار مشاهده شده است. پس از اصلاح مستقل، Assertionها باید به انتظار امن معکوس شوند.

## یافته‌های مبنا از کد Main

### P13-01 — رد درخواست توسط پیشنهاددهنده

V18 در توضیح قرارداد `reject_member_change` می‌گوید هر Admin به‌جز پیشنهاددهنده می‌تواند درخواست را رد کند. تابع وضعیت و `proposed_by` را می‌خواند، اما مقایسهٔ `p_actor` با `proposed_by` انجام نمی‌دهد. در نتیجه عضویت فعال Admin برای پارامتر Actor کافی است.

### P13-02 — Actor قابل‌ارسال و نبود اتصال DB به هویت Actor

توابع Membership از پارامترهای متنی مانند `p_actor` و `p_proposer` استفاده می‌کنند و با `member_has_role` عضویت Subject ارسالی را بررسی می‌کنند. این کنترل، به‌تنهایی اثبات نمی‌کند که Subject ارسالی همان Principal احراز‌شدهٔ دیتابیس است.

تست از یک Login مصنوعی غیرسوپریوزر استفاده می‌کند که در محیط تست عضو `ledger_executor` شده است. سپس نشان می‌دهد تابع می‌تواند نام Admin دیگری را به‌عنوان Actor ثبت کند. این تست **وجود چنین عضویت یا Credential در Production را اثبات نمی‌کند**؛ مسیر واقعی Worker و عضویت‌های خارج از Migration همچنان موضوع Issue #144 است.

### P13-03 — Race در Lockout Guard

V18 در `apply_member_change` تعداد Adminهای فعال به‌جز هدف را می‌شمارد، اما در این بخش Lock مشترکی بر محدودهٔ Tenant/Product مشاهده نمی‌شود. تست با دو Connection واقعی و یک Trigger موقت مخصوص تست، هر دو تراکنش را پس از عبور از شمارش و پیش از Update متوقف می‌کند. سپس هر دو را آزاد می‌کند تا پنجرهٔ رقابت به‌صورت قطعی و قابل مشاهده ایجاد شود.

Trigger و Advisory Lock این تست فقط در دیتابیس مصنوعی ساخته می‌شوند؛ هیچ Trigger یا Lockی به Migrationهای محصول اضافه نمی‌شود.

## روش اجرا

- یک دیتابیس مجزا برای هر سناریو ساخته می‌شود.
- Migrationهای موجود Main از V1 تا V10 و V12 تا V19 به ترتیب اجرا می‌شوند.
- دو Admin مصنوعی برای همان Tenant/Product ایجاد می‌شوند.
- فراخوانی‌ها از نقش `ledger_executor` و با GUCهای تراکنشی Tenant/Product اجرا می‌شوند.
- تست Race از دو Connection مستقل، Application Name مجزا، Barrier مبتنی بر Advisory Lock و مشاهدهٔ `pg_stat_activity` استفاده می‌کند.
- CI روی PostgreSQL 16 و 18.7 اجرا می‌شود.
- تست‌ها فقط دادهٔ مصنوعی دارند و به Production Credential یا سرویس پرداخت متصل نیستند.

## شواهد اجرای واقعی و منشأ Artifact

**PR Head آزموده‌شده:** `bef8dd7b95a8967f9e168d9079b80031ac2d51ae`  
**Merge Commit اجراشده در CI:** `c5b976c894865a0ecb9e7376a6fe946532a4d7a0`  
**Workflow Run:** [51790019453](https://github.com/tecpey/lottorito-platform/actions/runs/51790019453) — موفق  
**Documentation Governance:** [51790019661](https://github.com/tecpey/lottorito-platform/actions/runs/51790019661) — موفق

| مؤلفه | PostgreSQL 16.16 | PostgreSQL 18.7 |
|---|---:|---:|
| PB + P-13 tests | ۱۴/۱۴ موفق | ۱۴/۱۴ موفق |
| ناموفق | ۰ | ۰ |
| Node.js | v22.24.0 | v22.24.0 |
| npm | 10.9.9 | 10.9.9 |
| node-postgres | 8.23.1 | 8.23.1 |

Log هر دو Job نشان می‌دهد Build و `npm ci` موفق بوده و هر سه Characterization یعنی P13-01، P13-02 و P13-03 در هر دو نسخه اجرا شده‌اند.

**Artifactهای TAP مربوط به همین PR Head و همین Workflow Run:**

- PostgreSQL 16.16 — شناسه `17850086933` — SHA-256: `8a92da3e578dac5fafacc896edadd65a12772052a8fa2435481a8fe545844bdc`
- PostgreSQL 18.7 — شناسه `17850492308` — SHA-256: `f5a4f656979a8e58ca46983b348041099863eb1aa17a38f6d72d2c617cca8a7f`

Artifactها TAP خروجی تست‌ها هستند و تا انقضای GitHub در دسترس می‌مانند. این شواهد به SHA دقیق بالا و Merge Commit ثبت‌شده محدود است؛ هر تغییر بعدی در شاخه به اجرای CI جدید نیاز دارد.

**جزئیات P13-02:** در CI، تست از TCP به PostgreSQL متصل می‌شود و یک Login مصنوعی غیرسوپریوزر را در همان دیتابیس آزمایشی به `ledger_executor` Grant می‌کند. سپس `session_user` و `current_user` را Assert کرده و Actor متفاوتی را به تابع می‌فرستد. سرویس تست از Trust Authentication استفاده می‌کند. این سناریو نبود Binding در تابع DB را تحت این Capability آزمایشی نشان می‌دهد؛ وجود چنین Credential یا Membership در Production را اثبات نمی‌کند.

## سناریوها و تفسیر نتیجه

| شناسه | رفتار مشاهده‌شده در Candidate | معنای PASS |
|---|---|---|
| P13-01 | پیشنهاددهنده می‌تواند درخواست خودش را Reject کند | بازتولید نقص قرارداد |
| P13-02 | Executor Login مصنوعی می‌تواند Actor دیگری را ارائه کند | اثبات نبود Binding در تابع DB؛ نه اثبات دسترسی Production |
| P13-03 | دو تراکنش می‌توانند هر دو Admin را لغو کنند | بازتولید Race در Lockout Guard |

اگر هر تست به دلیل اختلاف نسخهٔ PostgreSQL یا ترتیب قفل‌ها به نتیجهٔ مورد انتظار نرسد، نباید Assertion را ضعیف کرد. باید Log، Wait Event، SQLSTATE و زمان‌بندی واقعی بررسی شود.

## معیار خروج P-13

- هر سه سناریو روی PostgreSQL واقعی اجرا و با Log قابل بازبینی شوند.
- نسخهٔ PostgreSQL، Node، node-postgres، SHA دقیق Candidate و نتایج هر Job ثبت شوند.
- هر رفتار با برچسب «تأییدشده»، «ردشده» یا «نامشخص» گزارش شود.
- تست‌های تشخیصی از تست‌های پذیرش امنیتی جدا بمانند.
- هیچ Migration یا Runtime اصلاحی در همین Candidate تشخیصی انجام نشود.

## مسیر اصلاح پس از P-13

1. Four-Eyes واقعی برای Reject؛ پیشنهاددهنده نتواند درخواست خودش را رد کند.
2. Serialization اتمیک برای تغییرات Admin در هر Tenant/Product؛ طراحی Lock باید با ترتیب قفل‌های موجود سازگار و با دو Session واقعی آزمایش شود.
3. اتصال هویت Actor به Principal احراز‌شده در مرز مورد اعتماد؛ صرف عضویت Subject ارسالی کافی نیست.
4. تست منفی برای Tenant اشتباه، Role اشتباه، Actor جعلی، Replay، Rollback و Race.
5. سپس بازنگری ادغام Payout Lane/Attempt در Migration بعدی، با حفظ V17–V19.

## منابع مرجع

- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Explicit Locking / Advisory Locks: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — pg_locks: https://www.postgresql.org/docs/18/view-pg-locks.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- OWASP — Multi-Tenant Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html

**محدودیت:** این سند و تست‌ها تأییدیهٔ امنیت Production، تأیید Credential Worker، مجوز Merge یا مجوز پرداخت واقعی نیستند.
