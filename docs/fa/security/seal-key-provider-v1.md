# Provider کلید Seal ی (ی KMS ی Envelope / ی Env / ی File) نسخهٔ ۱

**شناسه سند:** LOT-SEC-004 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده | **Migration:** ندارد

## هدف

بند ۶ چک‌لیست استقرار Production Readiness Review (LOT-OPS-011). پایهٔ پژوهش: راهنمای envelope-encryption ی ی AWS KMS ی (ی encore.dev، ی ۲۰۲۶-۱۱: ی master key ی هرگز ی KMS ی را ی ترک ی نمی‌کند؛ ی data key ی دوبار ی برمی‌گردد ی — ی plaintext ی + ی wrapped — ی با ی AES-256-GCM ی محلی ی استفاده ی و ی پس ی از ی مصرف ی zeroize ی می‌شود)، ی doctrine ی ی AWS y Secrets y Manager ی (ی data key ی با ی TTL ی کش ی می‌شود؛ ی refetch ی در ی خطا ی تا ی rotation ی هرگز ی outage ی نسازد؛ ی fetch ی ناموفق ی هرگز ی کلید ی کاری ی را ی خالی ی نمی‌کند)، ی بهترین شیوه‌های ی AWS y Encryption y SDK ی (ی محافظت ی از ی wrapping keys ی در ی زیرساخت ی کلید؛ ی EncryptionContext ی bind ی و ی در ی decrypt ی verify ی می‌شود).

## Abstraction ی (`src/outbox/key-provider.ts`)

`SealKeyProvider` ی قرارداد ی sync ی «موجود» ی store ی را ی حفظ ی می‌کند ی (ی `sealKey(): y Buffer`، ی ۳۲ ی بایت) — ی پذیرش ی یعنی ی تغییر ی constructor ی، ی نه ی migration:

| Provider | مادهٔ کلید | رفتار fail-closed |
|---|---|---|
| `StaticKeyProvider` | ی in-memory ی ۳۲ بایت | construction ی در ی اندازه/شکل ی غلط ی throw ی می‌کند |
| `EnvKeyProvider` | ی env y var ی (ی hex/base64/raw) | متغیر ی گمشده/کوتاه ی در ی construction ی throw ی می‌کند |
| `FileKeyProvider` | ی فایل ی (ی volume ی K8s y Secret/agent) | فایل ی گمشده ی «یا» ی دسترسی ی شل‌تر ی از 0600 ی throw ی می‌کند |
| `KmsEnvelopeKeyProvider` | ی data key ی wrap‌شده ی با ی KMS | `sealKey()` ی تا ی موفقیت ی `provision()` ی throw ی می‌کند؛ ی unwrap ی ناموفق ی هرگز ی کلید ی کاری ی کش‌شده ی را ی خالی ی نمی‌کند |

## مسیر KMS ی envelope

- master key ی هرگز ی به ی این ی فرآیند ی نمی‌رسد: ی ما ی فقط ی data key ی ۳۲ بایتی ی wrap‌شده ی با ی KMS ی را ی نگه ی می‌داریم؛ ی `provision()` ی آن ی را ی از ی طریق ی پورت ی تزریق‌پذیر ی `KmsUnwrap` ی باز ی می‌کند ی (ی deployment ی `@aws-sdk/client-kms` ی Decrypt ی واقعی ی را ی bind ی می‌کند؛ ی CI/تست‌ها ی fake ی وفادار ی bind ی می‌کنند — ی sandbox ی هرگز ی به ی اعتبارنامه ی AWS ی نیاز ی ندارد).
- **EncryptionContext** ی (ی key/values ی غیرمحرمانه) ی bind ی و ی در ی هر ی unwrap ی verify ی می‌شود — ی «data key ی دزدیده‌شده ی از ی یک ی context ی نمی‌تواند ی برای ی context ی دیگری ی استفاده ی شود» ی (ی تست‌شده: ی provision ی با ی context ی غلط ی reject ی می‌شود).
- data key ی plaintext ی فقط ی در ی window ی TTL ی (ی پیش‌فرض ی ۵ ی دقیقه) ی در ی حافظه ی است؛ ی `zeroize()` ی آن ی را ی scrub ی می‌کند؛ ی fetch ی ناموفق ی هرگز ی کلید ی کاری ی را ی خالی ی نمی‌کند (ی rotation-safe).
- انقضای TTL ی fail-closed ی است: ی پس ی از ی انقضا y `sealKey()` ی throw ی می‌کند ی نه ی اینکه ی بی‌صدا ی مادهٔ ی stale ی را ی reuse ی کند.

## اتصال (ی Wiring)

```ts
// امروز (بدون تغییر، همچنان معتبر)
new WebhookEndpointStore({ ..., sealKey: () => Buffer.alloc(32, k) })
// پذیرش تولیدی
const kp = new KmsEnvelopeKeyProvider({ wrappedDataKey, encryptionContext, unwrap: kmsDecrypt });
await kp.provision();          // در startup (و در خطاهای رمزگشایی)
new WebhookEndpointStore({ ..., sealKey: () => kp.sealKey() })
```

`buildProductionServer` ی همچنان ی هر ی `() y => y Buffer` ی را ی می‌پذیرد ی — ی بدون ی تغییر ی امضا.

## شواهد (ی G29، ی 5/5)

- G29-01 ی Static: ی ۳۲ بایت ی درست؛ ی اندازه/شکل ی غلط ی fail-closed ی در ی construction
- G29-02 ی Env: ی decode ی hex/base64؛ ی متغیر ی گمشده/کوتاه ی fail-closed
- G29-03 ی File: ی 0600 ی الزامی؛ ی دسترسی ی شل‌تر/فایل ی گمشده ی fail-closed؛ ی محتوای ی hex ی پذیرفته
- G29-04 ی KMS ی envelope: ی provision/unwrap؛ ی انقضای TTL ی fail-closed؛ ی provision ی با ی context ی غلط ی REJECT ی می‌شود ی در حالی که کلید ی کاری ی کش‌شده ی از ی fetch ی ناموفق ی جان ی سالم ی به ی در ی می‌برد (ی rotation-safe)؛ ی zeroize
- G29-05 ی round-trip ی واقعی ی AES-GCM ی از ی طریق ی provider ها ی (ی مسیر ی cipher ی store)
