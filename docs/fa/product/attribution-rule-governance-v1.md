# حاکمیت قواعد attribution + چهار-چشمی ی کامل روی earned — اسلایس ۳ (g10)

**شناسه سند:** LOT-ENG-COMM-004 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی و اعتبارسنجی‌شده (۵/۵ e2e ی حاکمیت + رگرسیون کامل ۸ سوئیت روی DB های تازه‌ی SCRAM ی واقعی)
**پیاده‌سازی:** LOT-ENG-COMM-001 نسخه ۱ (قواعد attribution ی نسخه‌دار + maker-checker ی کامل روی مسیر earned)

## ۱. طراحی (مبنای پژوهش)

منابع دیپ‌سرچ: رویه‌ی lifecycle ی rule-engine (Nected، ezrules، DecisionRules، RuleCraft، ruleengine.ai). اصول پذیرفته‌شده: **نسخه‌های قاعده رکوردهای immutable هستند**؛ فعال‌سازی یک **ترویج** است (draft → active) با گیت ی **چهار-چشمی** — نویسنده نمی‌تواند نسخه‌ی خودش را ترویج کند؛ در هر لحظه **دقیقاً یک نسخه‌ی فعال** به‌ازای هر (tenant, product)؛ هر تصمیم حاکمیتی actor ی ادعاشده و session_user ی واقعی را ثبت می‌کند.

## ۲. آنچه V35 اضافه می‌کند

| مؤلفه | رفتار |
|---|---|
| متادیتای قاعده | `created_by` / `promoted_by` / `promoted_at` روی `attribution_rules`؛ تریگر تغییرناپذیری invoker-rights (درس V33) — ردیف‌های قاعده هرگز درجا ویرایش/حذف نمی‌شوند؛ ترویج فقط از مسیر SECURITY DEFINER |
| `private_commission.create_rule` | هر فراخوانی یک نسخه‌ی جدید (MAX+1)، همیشه DRAFT (غیرفعال) |
| `private_commission.promote_rule` | چهار-چشمی در DB (promoter ≠ creator، P0004)؛ نسخه‌ی فعال قبلی را بازنشست می‌کند؛ دقیقاً یک نسخه‌ی فعال به‌ازای هر (tenant, product) |
| `commission_earned_proposals` | حداکثر یک پروپوزال باز به‌ازای هر رویداد (UNIQUE ی جزئی)؛ proposed/approved با هر دو actor + هر دو session_user |
| `private_commission.propose_earned` | مسیر maker: رویداد باید draft باشد، گارد fail-closed ی بین‌tenant |
| `private_commission.approve_earned` | مسیر checker: approver ≠ proposer (P0004)، رویداد باید همچنان draft باشد، چرخش اتمیک از طریق `set_status` |
| سرویس/routes | `markEarned(maker, checker, reason)` — self-approval هم در مرز و هم در DB رد می‌شود؛ `POST/GET /commission/rules`، `POST /commission/rules/:v/promote` |
| Provision/backfill | بدنه‌ی دقیق V34 + سطح حاکمیت برای نقش‌های آینده و موجود |

## ۳. تغییر شکننده (مستند و هماهنگ)

`POST /commission/events/:id/earned` اکنون `makerActor` + `checkerActor` می‌خواهد (قبلاً یک `actor` واحد). فراخوانی قدیمیِ تک-actor یک مسیر self-approval ی بدون گارد بود — دقیقاً همان نقصی که چهار-چشمی برای حذف آن وجود دارد. همه‌ی سوئیت‌های commission در همین PR هماهنگ به‌روزرسانی شدند.

## ۴. شواهد

G10C-01 lifecycle (draft ها، self-promote ی ۴۰۹، ترویج → دقیقاً یک فعال، ترویج دوباره نسخه‌ی جدیدتر، نسخه‌ی قبلی را بازنشست می‌کند، re-promote ی فعال ۴۰۹) · G10C-02 تغییرناپذیری قواعد (UPDATE ی مستقیم با تریگر رد می‌شود؛ DELETE با تریگر و مدل امتیاز fail-closed) · G10C-03 maker-checker ی earned (خودی ۴۰۹، actor های متفاوت چرخش می‌دهند، پروپوزال هر دو actor را ثبت می‌کند) · G10C-04 earned ی دوباره ۴۰۹ · G10C-05 ایزولاسیون بین‌tenant ی ۴۰۴. رگرسیون (DB های تازه): commission e2e ۵/۵، holds ۷/۷، حاکمیت ۵/۵، consumer ۴/۴، payout ۵/۵، membership ۵/۵، credential pool ۵/۵، ledger ۴/۴.
