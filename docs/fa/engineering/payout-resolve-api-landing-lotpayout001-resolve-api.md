# LOT-PAYOUT-001-RESOLVE-API — Break Resolution HTTP Surface

**شناسه سند:** LOT-PAYOUT-001-RESOLVE-API | **نسخه:** 1.0.0 | **وضعیت:** مسیرهای HTTP resolution فرود آمد (مجموعه ۱۰تستی، ۱۱۹/۱۱۹ کل) | **تاریخ:** 2026-12-23

## فارسی

### دامنه
این سجل اسلایس LOT-PAYOUT-001-RESOLVE-API را پوشش می‌دهد: مسیرهای HTTP برای propose/approve/apply/get/list روی breakهای آشتی‌دهی — ادامه‌ی مستقیم RESOLVE و پاس به «باقی‌مانده»ی ثبت‌شده در آن اسلایس.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- **Endpointها باید به تصمیم‌های واقعی نگاشت شوند** (letmepost 2026-06): هر endpoint یک فرمان دامنه است با پیش‌شرط‌ها، گذار وضعیت و پیامد حسابرسی — نه یک field update؛ read model باید وضعیت جاری را برگرداند تا کلاینت بدون مهندسی معکوس قواعد، اقدام امن بعدی را بداند.
- **Maker-checker به‌عنوان قرارداد API** (ericgitangu 2026-11-16): گذار وضعیتِ نامعتبر یک 409 است که نوشتن هم‌گام را به workflow تبدیل می‌کند؛ مصرف تک‌بار؛ یک پاسخ رد برای همه‌ی حالت‌های نامعتبر — هیچ چیزی نشت نمی‌کند.
- **قواعد در قیود DB** (encore 2026-11): یکتایی جزئی «یک resolution باز per break» کلیک تکراری را جذب می‌کند — به‌عنوان 409 ظاهر می‌شود.
- **خطای دقیق نه 500** (kanggle platform registry 2026-12): نقض گذار وضعیت → 409؛ قواعد معنایی کسب‌وکار → 422؛ شکست schema → 400 توسط فریم‌ورک.
- **هویت actor فقط از session** (قرارداد پلتفرم): maker/checker/operator فقط از session تأییدشده بسته می‌شوند — فیلدهای کلاینت نادیده گرفته می‌شوند.

### آنچه فرود آمد
- **مسیرهای HTTP** (`platform/src/payout/resolution-routes.ts`): `POST /payout/breaks/:id/resolutions` (propose با schema کامل — decision enum، evidence شیء الزامی، traceRef اختیاری، intentVersion)، `POST /payout/resolutions/:id/approve` (ttlMinutes اختیاری، حداکثر ۱۴۴۰)، `POST /payout/resolutions/:id/apply`، `GET /payout/resolutions/:id`، `GET /payout/breaks/:id/resolutions`؛ header `location` روی propose؛ handler خطای اختصاصی: نقض گذار وضعیت/maker-checker/یکتایی → 409، قواعد معنایی (trace_ref/evidence/expired) → 422، scope → 403، schema → 400 فریم‌ورک.
- **هویت session-bound**: maker از `request.tenant.subject` بسته می‌شود — کلاینت هیچ فیلد هویتی نمی‌فرستد؛ گارد DB (V9) همان پشتیبان است.
- **هم‌قراردادی**: همان الگوی `routes.ts` (خطای دامنه به 4xx دقیق، هرگز 500 خام)، همان runner تراکنشی، همان الزامات scope.

### یافته‌های طراحی ثبت‌شده (صادقانه)
۱) Fastify error handlerها به‌صورت encapsulated هستند — plugin دوم handler خودش را لازم داشت؛ خطای scope از resolver.ts یک Error ساده است و در handler اختصاصی به 403 نگاشت شد (تست ۲)؛ ۲) نشت `sessionCtx` بین تست‌ها: توکن ناشناخته null برمی‌گرداند و context platform scope را می‌ماند — توکن‌های معتبر به ctxهای ثابت بسته شدند و makeBreak صراحتاً `sessionCtx = CTX` می‌گذارد؛ ۳) ستون وضعیت در `payout_instructions` با نام `state` است نه `status`؛ ۴) پیام V9 «resolution is not approved: consumed» ابتدا به 500 می‌رفت — به الگوی 409 اضافه شد.

### شواهد
۱۰/۱۰ تست HTTP روی PGlite با اپ واقعی Fastify: auth fail-closed (401)، scope fail-closed (403)، قواعد شواهد → 422، propose → 201 + location، duplicate open intent → 409 (یکتایی DB)، maker-checker روی HTTP → 409، تأیید + apply → گذار governed + ژورنال اتمیک (payout به settled می‌رسد)، مصرف تک‌بار → 409، انقضای تأیید → 422، readها (200/404/list)، schema → 400. مجموعه‌ی کامل: **۱۱۹/۱۱۹ سبز** — بدون رگرسیون.

### باقی‌مانده (اسلایس بعدی)
- ادغام زمان‌بند daily-batch + `oldestStuck()` به‌عنوان متریک alert؛
- مجوزدهی checker در سطح scope؛ relay رویدادها به broker طبق قرارداد V3.

## English

### Scope (English)
HTTP routes for propose/approve/apply/get/list over recon breaks — direct continuation of LOT-PAYOUT-001-RESOLVE and its recorded follow-up.

### What landed (English summary)
- **`resolution-routes.ts`**: `POST /payout/breaks/:id/resolutions` (propose, full schema), `POST /payout/resolutions/:id/approve` (ttlMinutes ≤ 1440), `POST /payout/resolutions/:id/apply`, `GET /payout/resolutions/:id`, `GET /payout/breaks/:id/resolutions`; `location` header on propose; dedicated error handler (state conflicts/maker-checker/uniqueness → 409; semantic rules → 422; scope → 403; schema → 400 by the framework).
- **Session-bound identity**: maker/checker/operator come ONLY from the verified session; client fields ignored; the V9 DB guard remains the backstop.
- Contract-identical with `routes.ts`: same transactional runner, same scope requirements.

### Research basis (English)
Endpoints map to real decisions (letmepost 2026-06); maker-checker as an API contract — a 409 turns a sync write into a workflow (ericgitangu 2026-11); rules in DB constraints absorb duplicate clicks (encore 2026-11); precise 4xx mapping, never a bare 500 (kanggle 2026-12).

### Evidence (English)
10/10 HTTP tests on PGlite with the real Fastify app; full suite **119/119 green** — no regression.

### Remaining (English)
Daily-batch scheduler + oldestStuck alert metric; scope-level checker authorization; broker relay (V3 contract).
