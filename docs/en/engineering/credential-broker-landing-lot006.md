# LOT-006 Credential Broker — Per-Tenant DB Roles (P-01 Hardening Gate)

**Document ID:** LOT-OPS-006 | **Version:** 1.1.0 | **Status:** Credential broker slice landed | **Date:** 2026-12-23

## English

### Scope
This record covers the LOT-006 slice: closing the P-01 production-hardening gate by replacing the shared GUC identity on the six ledger tables with **database-authenticated identity** — one DB role per tenant, policies keyed on `session_user`, provisioned through a least-privilege credential broker. This is the verified V4 scope, not a claim that every domain table or SECURITY DEFINER capability in the platform uses session_user.

### Research basis (deep search, December 2026)
- The common pattern `USING (tenant_id = current_setting('app.tenant_id'))` trusts a **label the session writes**, not an **identity the database authenticated** — any role with table privilege can forge the GUC (practicaldev/herokuapp, 2026-12).
- Separate credentials only isolate when **the policy is written in terms of them**; the policy must key on `session_user` (only `SET SESSION AUTHORIZATION` — superuser-only — or a real login changes it; `SET ROLE` cannot), through a STABLE `SECURITY DEFINER` mapping function (VOLATILE helpers measured at ~1,900 ms/query vs ~0.3 ms STABLE on PostgreSQL 17 — now-next.nl, 2026-10).
- Tenant roles share **privileges** through grants but never **identity**: no tenant role is a member of another, and no shared app role is a member of all of them. Over a shared login, `SET ROLE` was measured to leak tenants; a per-tenant login is the only variant where an injected statement cannot leave its tenant (now-next.nl role-per-tenant measurements).
- Least-privilege runtime role: `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`, no TRUNCATE grant; migrations run as a separate owner role; CI runs cross-tenant read/insert/update/delete tests as the runtime role (skycloak multi-tenant checklist, 2026-12).

### What landed
- **V4 migration** (`platform/db/migrations/V4__tenant_credential_broker.sql`):
  - `private_creds.tenant_role_map` — role_name → (tenant, product) binding, unique role CHECK, zero direct DML grants (tamper protection: the map changes only through the SECURITY DEFINER provisioning function);
  - `resolve_tenant_id()` / `resolve_product_id()` — **STABLE SECURITY DEFINER** resolvers keyed on `session_user`, fail-closed (unknown session_user → NULL → default-deny);
  - `tenant_role_binding()` — fail-closed reader so callers never read the map directly;
  - `provision_tenant_role(uuid, text)` — SECURITY DEFINER provisioning owned by `creds_owner` (a LOGIN role with CREATEROLE — PG16+ confines CREATEROLE administration to roles it created itself): deterministic role name `lot_<uuid32>_<product>`, least-privilege grants (no TRUNCATE), read-only `ledger_outbox` (evidence rows are born via `post_journal`, never hand-inserted), idempotent map upsert;
  - session_user-keyed policies on the six ledger tables (`TO PUBLIC` + resolver, OR-combining permissively with the existing executor GUC policies — the two identities cross-neutralise forged-GUC and forged-role attacks).

### Boundary limitation discovered in payout V6–V11
The V4 broker's `session_user` policies cover only the six ledger tables listed above. They do not automatically extend to payout destinations/instructions (V6), payout outbox/escalations (V7), reconciliation (V8), break resolution (V9), batch runs (V10), or execution lanes/attempts (V11). Source review found those payout tables use `ledger_owner` owner policies keyed on transaction-local `app.tenant_id` / `app.product_id`, with SECURITY DEFINER functions consuming that context. The V11 executor ACL test does not prove which real LOGIN principals can assume `ledger_executor`, and no production payout-worker credential/pool path is currently evidenced. Therefore the V4 forged-GUC test result applies to its six ledger tables only; do not generalize it to payout. Issue #144 tracks the full V6–V11 payout identity boundary. Production payout activation remains blocked until role membership, trusted worker credentials/pool, and adversarial forged-GUC tests are demonstrated or a database-authenticated tenant identity model is approved.
- **TS broker** (`platform/src/tenants/credential-broker.ts`): deterministic role naming, provisioning through V4, idempotent fail-closed resolution via the SECURITY DEFINER reader.
- **Test harness note**: PGlite exposes no password authentication, so tests emulate a per-tenant LOGIN with `SET LOCAL SESSION AUTHORIZATION` (superuser-only in PostgreSQL — exactly the immutability production logins rely on). Production credential issuance (passwords via secret manager) is **owner-gated** and recorded as the remaining slice in LOT-OPS-006.

### Defects found during the build — fixed and recorded
1. `format('GRANT EXECUTE ON FUNCTION %I ...')` quoted the whole signature as a single identifier → grant failed with "could not find a function"; fixed to inline signature `public.post_journal(text, uuid, uuid, jsonb)`.
2. `resolveTenantRole` originally read `tenant_role_map` directly (privilege denied) → replaced with the fail-closed SECURITY DEFINER reader `tenant_role_binding()`.
3. Tests initially counted the wrong fixture table (`financial_effects` is born only via `post_journal`; the seeded table is `ledger_accounts`) — expected counts corrected to the fixture (2 rows for tenant A).
4. Provisioning role-creation rights: `creds_owner` needed CREATEROLE + grantable privileges `WITH GRANT OPTION` for the SECURITY DEFINER provisioning path.

### Evidence — 8/8 broker tests on real PostgreSQL semantics via PGlite
1. deterministic + idempotent provisioning, fail-closed on malformed product id;
2. TS broker resolves existing bindings and **fails closed** on unknown ones (via the SECURITY DEFINER reader);
3. map tamper protection: a tenant login cannot UPDATE the map (no direct grants);
4. **forged `app.tenant_id` GUC gains nothing** — a tenant-A login forging tenant B's GUC still sees only tenant A's rows;
5. tenant roles cannot read each other (identity isolation, 2 vs 0);
6. `SET LOCAL ROLE` to another tenant's role is **refused** (no identity-sharing membership);
7. WITH CHECK rejects stamping a row with another tenant's ids;
8. trusted executor path (`ledger_executor` + GUC) still works alongside the tenant-login policies, and the tenant login then sees the posted journal evidence.
Full suite: **36/36 tests passing** (8 broker + 28 prior ledger/outbox/tenant) — `tsc` strict + `node --test`.

### Evidence discipline
All evidence remains synthetic-only (PGlite and node:test). No production system, real partner, real money flow, deployment or external database was accessed.

### Remaining (owner-gated)
- Production credential issuance: per-tenant LOGIN passwords minted via secret manager, delivered out-of-band (never through the platform data path); rotation policy.
- PgBouncer per-tenant pools (login-per-tenant requires a pool per tenant) — deployment-shape decision, owner-gated with vendor/region.

## فارسی

### دامنه
این سجل اسلایس LOT-006 را پوشش می‌دهد: بستن گیت سخت‌سازی تولید P-01 با جایگزینی هویت GUC مشترک برای دسترسی رو-به-tenant با **هویت احرازشده‌ی دیتابیس** — یک نقش DB به‌ازای هر tenant، policyهای کلید‌شده بر `session_user`، صدور از طریق برورکر اعتبارنامه‌ی کم‌حق.

### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- الگوی رایج `USING (tenant_id = current_setting('app.tenant_id'))` به **برچسبی که session می‌نویسد** اعتماد می‌کند نه **هویتی که دیتابیس احراز کرده** — هر نقشی با دسترسی جدول می‌تواند GUC را جعل کند (practicaldev/herokuapp، 2026-12).
- اعتبارنامه‌ی جدا فقط وقتی tenants را ایزوله می‌کند که **policy بر اساس آن نوشته شده باشد**؛ policy باید بر `session_user` کلید بخورد (فقط `SET SESSION AUTHORIZATION` — ویژه‌ی superuser — یا لاگین واقعی آن را عوض می‌کند؛ `SET ROLE` نمی‌تواند)، از طریق تابع نگاشت STABLE `SECURITY DEFINER` (توابع VOLATILE روی PostgreSQL 17 حدود ۱۹۰۰ms در هر کوئری در برابر ~۰٫۳ms برای STABLE اندازه‌گیری شده‌اند — now-next.nl، 2026-10).
- نقش‌های tenant **دسترسی‌ها** را از طریق grant به اشتراک می‌گذارند اما هرگز **هویت** را: هیچ نقش tenant عضو نقش tenant دیگر نیست و هیچ نقش app مشترک عضو همه‌ی آن‌ها نیست. روی لاگین مشترک، `SET ROLE` اندازه‌گیری‌شده tenants را نشت می‌دهد؛ لاگین per-tenant تنها گونه‌ای است که یک جمله‌ی تزریقی نمی‌تواند از tenant خود خارج شود (اندازه‌گیری‌های now-next.nl).
- نقش runtime کم‌حق: `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`، بدون grant متناقض TRUNCATE؛ مهاجرت‌ها با نقش owner جدا اجرا می‌شوند؛ CI تست‌های read/insert/update/delete بین‌tenant را با نقش runtime اجرا می‌کند (چک‌لیست multi-tenant اسکای‌کلاک، 2026-12).

### آنچه فرود آمد
- **مهاجرت V4** (`platform/db/migrations/V4__tenant_credential_broker.sql`):
  - `private_creds.tenant_role_map` — اتصال role_name → (tenant, product)، CHECK یکتایی نقش، صفر grant مستقیم DML (محافظت در برابر دستکاری: نقشه فقط از طریق تابع provisioning SECURITY DEFINER تغییر می‌کند)؛
  - `resolve_tenant_id()` / `resolve_product_id()` — resolverهای **STABLE SECURITY DEFINER** کلید‌شده بر `session_user`، fail-closed (session_user ناشناخته → NULL → default-deny)؛
  - `tenant_role_binding()` — reader fail-closed تا فراخوان‌ها هرگز نقشه را مستقیم نخوانند؛
  - `provision_tenant_role(uuid, text)` — provisioning SECURITY DEFINER متعلق به `creds_owner` (نقش LOGIN با CREATEROLE — در PG16+ مدیریت CREATEROLE فقط به نقش‌هایی که خودش ساخته محدود می‌شود): نام نقش قطعی `lot_<uuid32>_<product>`، grantهای کم‌حق (بدون TRUNCATE)، `ledger_outbox` فقط-خواندنی (ردیف‌های شواهد با `post_journal` متولد می‌شوند، هرگز دستی درج نمی‌شوند)، upsert idempotent نقشه؛
  - policyهای کلید‌شده بر session_user روی شش جدول لجر (`TO PUBLIC` + resolver، به‌صورت permissive با policyهای GUC executor موجود OR-combine می‌شوند — دو هویت، حملات جعل-GUC و جعل-نقش را متقابلاً خنثی می‌کنند).
- **برورکر TS** (`platform/src/tenants/credential-broker.ts`): نام‌گذاری قطعی نقش، provisioning از طریق V4، resolution idempotent و fail-closed از طریق reader SECURITY DEFINER.
- **یادداشت هارنس تست**: PGlite احراز هویت با رمز ندارد، پس تست‌ها لاگین per-tenant را با `SET LOCAL SESSION AUTHORIZATION` شبیه‌سازی می‌کنند (در PostgreSQL فقط-.superuser — دقیقاً همان تغییرناپذیری که لاگین‌های تولیدی به آن تکیه دارند). صدور اعتبارنامه‌ی تولیدی (رمزها از طریق secret manager) **gated مالک** است و به‌عنوان اسلایس باقی‌مانده در LOT-OPS-006 ثبت شده.

### عیوب یافت‌شده در ساخت — رفع و ثبت‌شده
1. `format('GRANT EXECUTE ON FUNCTION %I ...')` کل امضا را به‌عنوان یک identifier واحد نقل‌قولی می‌کرد → grant با «could not find a function» شکست خورد؛ به امضای درون‌خطی `public.post_journal(text, uuid, uuid, jsonb)` اصلاح شد.
2. `resolveTenantRole` در ابتدا `tenant_role_map` را مستقیم می‌خواند (دسترسی رد شد) → با reader fail-closed تعویض شد.
3. تست‌ها در ابتدا جدول fixture اشتباه را می‌شمردند (`financial_effects` فقط با `post_journal` متولد می‌شود؛ جدول seed شده `ledger_accounts` است) — انتظارها به fixture (۲ ردیف برای tenant A) اصلاح شد.
4. حقوق ساخت نقش در provisioning: `creds_owner` به CREATEROLE + دسترسی‌های grantable با `WITH GRANT OPTION` برای مسیر provisioning SECURITY DEFINER نیاز داشت.

### شواهد — ۸/۸ تست برورکر روی معناشناسی واقعی PostgreSQL با PGlite
۱. provisioning قطعی + idempotent، fail-closed روی product بد؛ ۲. برورکر TS bindingهای موجود را resolve و ناشناخته‌ها را **fail-closed** رد می‌کند؛ ۳. محافظت دستکاری نقشه: لاگین tenant نمی‌تواند map را UPDATE کند؛ ۴. **جعل GUC `app.tenant_id` هیچ بهره‌ای ندارد** — لاگین tenant-A با جعل GUC tenant-B فقط ردیف‌های A را می‌بیند؛ ۵. نقش‌های tenant نمی‌توانند همدیگر را بخوانند (۲ در برابر ۰)؛ ۶. `SET LOCAL ROLE` به نقش tenant دیگر **رد می‌شود**؛ ۷. WITH CHECK درج ردیف با شناسه‌های tenant دیگر را رد می‌کند؛ ۸. مسیر executor مورد اعتماد کنار policyهای tenant-login کار می‌کند و لاگین tenant سپس شواهد ژورنال پست‌شده را می‌بیند.
مجموعه‌ی کامل: **۳۶/۳۶ تست سبز** (۸ برورکر + ۲۸ قبلی) — `tsc` strict + `node --test`.

### انضباط شواهد
همه‌ی شواهد فقط سنتتیک است (PGlite و node:test). هیچ سیستم تولیدی، شریک واقعی، جریان پول واقعی، استقرار یا دیتابیس بیرونی در دسترس یا استفاده نبوده.

### باقی‌مانده (gated مالک)
- صدور اعتبارنامه‌ی تولیدی: رمزهای LOGIN per-tenant از طریق secret manager، تحویل out-of-band (هرگز از مسیر داده‌ی پلتفرم)؛ سیاست چرخش.
- استخرهای PgBouncer per-tenant (لاگین-per-tenant نیازمند یک استخر به‌ازای هر tenant) — تصمیم شکل استقرار، gated مالک با وندر/ناحیه.
