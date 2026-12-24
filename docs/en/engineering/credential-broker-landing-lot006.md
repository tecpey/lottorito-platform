# LOT-006 Credential Broker — Per-Tenant DB Roles (P-01 Hardening Gate)

**Document ID:** LOT-OPS-006 | **Version:** 1.3.6 | **Status:** V19 candidate proof passed; runtime capability separation and identity gates remain open; no deployable runtime verified | **Date:** 2026-12-24

## English

### Scope
This record covers the LOT-006 database-identity capability. V4 introduced per-tenant role mapping and provisioning. V19 adds a restrictive identity ceiling to the trusted GUC executor path and removes direct tenant ledger DML. The reviewed repository still has no composed/deployable runtime entrypoint; the concrete runtime trust mode and LOGIN identity remain undecided/unproved.
### Research basis (deep search, December 2026)
- The common pattern `USING (tenant_id = current_setting('app.tenant_id'))` trusts a **label the session writes**, not an **identity the database authenticated** — any role with table privilege can forge the GUC (practicaldev/herokuapp, 2026-12).
- Separate credentials only isolate when **the policy is written in terms of them**; the policy must key on `session_user` (only `SET SESSION AUTHORIZATION` — superuser-only — or a real login changes it; `SET ROLE` cannot), through a STABLE `SECURITY DEFINER` mapping function (VOLATILE helpers measured at ~1,900 ms/query vs ~0.3 ms STABLE on PostgreSQL 17 — now-next.nl, 2026-10).
- Tenant roles must not inherit one another's identity or trusted executor membership. A shared backend LOGIN is a separate trusted-service model: V19 restricts its GUC path to authenticated `session_user` members of `lottorito_app`; the exact role graph and transaction-scoped `SET ROLE` path still require end-to-end proof.
- Least-privilege runtime role: `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`, no TRUNCATE grant; migrations run as a separate owner role; CI runs cross-tenant read/insert/update/delete tests as the runtime role (skycloak multi-tenant checklist, 2026-12).

### What landed
- **V4 migration** (`platform/db/migrations/V4__tenant_credential_broker.sql`):
  - `private_creds.tenant_role_map` — role_name → (tenant, product) binding, unique role CHECK (tamper protection: the map changes only through the SECURITY DEFINER provisioning function);
  - `resolve_tenant_id()` / `resolve_product_id()` — **STABLE SECURITY DEFINER** resolvers keyed on `session_user`, fail-closed (unknown session_user → NULL → default-deny);
  - `tenant_role_binding()` — fail-closed reader so callers never read the map directly;
  - `provision_tenant_role(uuid, text)` — SECURITY DEFINER provisioning owned by `creds_owner` (a LOGIN role with CREATEROLE — PG16+ confines CREATEROLE administration to roles it created itself): deterministic role name `lot_<uuid32>_<product>`, V4 actually granted direct SELECT/INSERT/UPDATE/DELETE on `ledger_accounts`, `financial_effects`, `posting_requests`, `ledger_journals` and `ledger_lines`, with `ledger_outbox` SELECT-only; this was a confirmed overgrant later removed by V19; idempotent map upsert;
  - session_user-keyed policies on the six ledger tables were permissive and OR-combined with the executor GUC policies. They did **not** cross-neutralise forged GUCs: a tenant LOGIN invoking SECURITY DEFINER `post_journal` could satisfy the executor policy with a forged GUC. V19 adds a restrictive identity ceiling; see the PostgreSQL 18.7 proof below.
- **TS broker** (`platform/src/tenants/credential-broker.ts`): deterministic role naming, provisioning through V4, idempotent fail-closed resolution via the SECURITY DEFINER reader.
- **Test harness note**: PGlite exposes no password authentication, so the original broker tests emulated tenant LOGINs with `SET LOCAL SESSION AUTHORIZATION`. The follow-up PostgreSQL 18.7 CI proof used real Tenant A/B TCP LOGINs plus a disposable trusted-backend LOGIN; it did not test a concrete platform pool/runner.

### Defects found during the build — fixed and recorded
1. `format('GRANT EXECUTE ON FUNCTION %I ...')` quoted the whole signature as a single identifier → grant failed with "could not find a function"; fixed to inline signature `public.post_journal(text, uuid, uuid, jsonb)`.
2. `resolveTenantRole` originally read `tenant_role_map` directly (privilege denied) → replaced with the fail-closed SECURITY DEFINER reader `tenant_role_binding()`.
3. Tests initially counted the wrong fixture table (`financial_effects` is born only via `post_journal`; the seeded table is `ledger_accounts`) — expected counts corrected to the fixture (2 rows for tenant A).
4. Provisioning role-creation rights: `creds_owner` needed CREATEROLE + grantable privileges `WITH GRANT OPTION` for the SECURITY DEFINER provisioning path.

### Historical evidence — 8/8 broker tests via PGlite (useful but insufficient for SECURITY DEFINER policy composition)
1. deterministic + idempotent provisioning, fail-closed on malformed product id;
2. TS broker resolves existing bindings and **fails closed** on unknown ones (via the SECURITY DEFINER reader);
3. map tamper protection: a tenant login cannot UPDATE the map (no direct grants);
4. **direct-SELECT PGlite control:** forging `app.tenant_id` did not expose Tenant B through a direct SELECT; this test did not cover the SECURITY DEFINER posting path, which was later shown vulnerable;
5. tenant roles cannot read each other (identity isolation, 2 vs 0);
6. `SET LOCAL ROLE` to another tenant's role is **refused** (no identity-sharing membership);
7. WITH CHECK rejects stamping a row with another tenant's ids;
8. trusted executor path (`ledger_executor` + GUC) still works alongside the tenant-login policies, and the tenant login then sees the posted journal evidence.
The historical suite passed **36/36** (8 broker + 28 prior ledger/outbox/tenant), but it did not cover the real-login forged-GUC path through SECURITY DEFINER. The subsequent PostgreSQL 18.7 proof reproduced that gap and led to V19.

### V19 candidate proof — real PostgreSQL 18.7 (2026-12-24)

- CI run: https://github.com/tecpey/lottorito-platform/actions/runs/51647423227
- Tested commit: `5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f`
- Result: **13/13 passed**, 0 failed, 0 skipped.
- V19 SQL SHA-256: `7bfd230f8c4b411f3e7d0bfdcbeec7852291464896f29282c43045e6166e1938`
- Artifact ZIP SHA-256: `301d17167d746b358122d488588c418f71c6e7be977d796733b1b9333550c7e1`
- Real TCP-authenticated Tenant A/B LOGINs proved that forged tenant and product GUCs are denied through SECURITY DEFINER; direct account UPDATE/DELETE and direct INSERT to all six ledger relations are denied.
- Positive controls proved that tenant posting, trusted-backend posting and Outbox claim/ack remain functional. Existing and newly provisioned tenant roles retain SELECT plus `post_journal` EXECUTE only; `creds_owner` and `lottorito_app` have no direct ledger DML.
- All six ledger tables retain ENABLE+FORCE RLS and the V19 restrictive identity ceiling.
- Exact branch migration inventory: V1–V10, V12–V16, V19. V11 is absent; V17/V18 were not in this branch/run.
- The trusted-backend positive control used a disposable CI LOGIN that is a member of `lottorito_app`. The deployed `TenantPool` session identity and actual use of `resolveTenantRole` remain unproven. V19 is a branch-only candidate, not Production approval.

### Runtime identity audit — 2026-12-24
See [LOT-SEC-RUNTIME-DB-001](../security/runtime-db-identity-audit-2026-12-24.md). The static audit found no composed/deployable runtime entrypoint in the reviewed `platform/src/` tree. `TenantPool` uses one `connectionString` and tenant GUC; it does not call the credential broker or select a role. `resolveTenantRole` has no runtime call site in the reviewed source. The V19 CI proof did not exercise a concrete `TenantPool` adapter or direct ledger/outbox table operations under the intended executor roles. Therefore the runtime LOGIN, membership graph and role-switching contract remain unknown—not merely an unverified deployed setting.

### Runtime capability matrix — 2026-12-24

See [LOT-SEC-RUNTIME-DB-MATRIX-001](../security/runtime-db-identity-capability-matrix-2026-12-24.md). Follow-up source review found that lottorito_app currently conflates the V19 trusted-context marker with post_journal, outbox, and broker capabilities; V19 does not identity-bind the V3 outbox delivery-state tables; TenantPool does not set product GUC; OutboxRelay has no transaction/context adapter in the reviewed class; PayoutService's direct ledger_accounts read has no proved shared-app read capability; creds_owner is LOGIN + CREATEROLE; and V4 tenant_role_binding does not explicitly place pg_temp last, but its table reference is schema-qualified; the broader SECURITY DEFINER search_path inventory still needs review and normalization. The matrix's hybrid model is a provisional recommendation only, not an accepted ADR.

### Evidence discipline
All evidence remains synthetic-only. The original slice used PGlite; the V19 proof used a disposable PostgreSQL 18.7 CI database with password-authenticated TCP logins. The static runtime audit is repository-only. No production system, real partner, real money flow, deployment or external database was accessed.

### Remaining (owner-gated)
- Decide explicitly between the shared trusted-backend LOGIN model and per-tenant/product LOGIN pools, by component (API, payout worker, outbox worker, broker/management).
- Specify and test the dedicated LOGIN attributes and exact membership graph, including `INHERIT` and `SET` options; verify `NOSUPERUSER`, `NOBYPASSRLS`, no `CREATEROLE`, and no unintended role membership.
- Implement and test a concrete transaction adapter that establishes tenant/product context and only the required `SET LOCAL ROLE` for each operation; prove pool reuse and concurrent tenant isolation.
- Add fail-closed startup/readiness identity checks; readiness must not report ready when its database probe or identity contract is absent.
- If per-tenant LOGIN mode is selected, define secret issuance/rotation/revocation and pool-capacity strategy. Production credential issuance remains owner-gated.
- Re-run the supported complete migration chain with V17/V18 integrated where applicable, then audit remaining SECURITY DEFINER functions and runtime composition before release.

## فارسی

### دامنه
این سجل قابلیت هویت دیتابیسی LOT-006 را پوشش می‌دهد. V4 نگاشت و Provisioning نقش مستقل Tenant را معرفی کرد. V19 سقف هویتی restrictive به مسیر Executor مبتنی بر GUC مورد اعتماد اضافه و DML مستقیم Tenant روی Ledger را حذف می‌کند. در مخزن بررسی‌شده هنوز نقطهٔ ورود Composition/Runtime قابل استقرار وجود ندارد؛ مدل اعتماد Runtime و هویت LOGIN واقعی هنوز انتخاب یا اثبات نشده‌اند.
### مبانی تحقیق (دیپ‌سرچ، دسامبر ۲۰۲۶)
- الگوی رایج `USING (tenant_id = current_setting('app.tenant_id'))` به **برچسبی که session می‌نویسد** اعتماد می‌کند نه **هویتی که دیتابیس احراز کرده** — هر نقشی با دسترسی جدول می‌تواند GUC را جعل کند (practicaldev/herokuapp، 2026-12).
- اعتبارنامه‌ی جدا فقط وقتی tenants را ایزوله می‌کند که **policy بر اساس آن نوشته شده باشد**؛ policy باید بر `session_user` کلید بخورد (فقط `SET SESSION AUTHORIZATION` — ویژه‌ی superuser — یا لاگین واقعی آن را عوض می‌کند؛ `SET ROLE` نمی‌تواند)، از طریق تابع نگاشت STABLE `SECURITY DEFINER` (توابع VOLATILE روی PostgreSQL 17 حدود ۱۹۰۰ms در هر کوئری در برابر ~۰٫۳ms برای STABLE اندازه‌گیری شده‌اند — now-next.nl، 2026-10).
- نقش‌های Tenant نباید هویت یکدیگر یا عضویت در Executor مورد اعتماد را به ارث ببرند. LOGIN مشترک Backend یک مدل جداگانه و مبتنی بر اعتماد به سرویس است: V19 مسیر GUC آن را به `session_user` احرازشدهٔ عضو `lottorito_app` محدود می‌کند؛ گراف دقیق Role و مسیر `SET ROLE` در محدودهٔ تراکنش همچنان به اثبات End-to-End نیاز دارند.
- نقش runtime کم‌حق: `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`، بدون grant متناقض TRUNCATE؛ مهاجرت‌ها با نقش owner جدا اجرا می‌شوند؛ CI تست‌های read/insert/update/delete بین‌tenant را با نقش runtime اجرا می‌کند (چک‌لیست multi-tenant اسکای‌کلاک، 2026-12).

### آنچه فرود آمد
- **مهاجرت V4** (`platform/db/migrations/V4__tenant_credential_broker.sql`):
  - `private_creds.tenant_role_map` — اتصال role_name → (tenant, product)، CHECK یکتایی نقش؛ نقشه فقط از طریق تابع provisioning از نوع SECURITY DEFINER تغییر می‌کند؛
  - `resolve_tenant_id()` / `resolve_product_id()` — resolverهای **STABLE SECURITY DEFINER** کلید‌شده بر `session_user`، fail-closed (session_user ناشناخته → NULL → default-deny)؛
  - `tenant_role_binding()` — reader fail-closed تا فراخوان‌ها هرگز نقشه را مستقیم نخوانند؛
  - `provision_tenant_role(uuid, text)` — provisioning SECURITY DEFINER متعلق به `creds_owner` (نقش LOGIN با CREATEROLE — در PG16+ مدیریت CREATEROLE فقط به نقش‌هایی که خودش ساخته محدود می‌شود): نام نقش قطعی `lot_<uuid32>_<product>`، V4 مجوز مستقیم SELECT/INSERT/UPDATE/DELETE روی `ledger_accounts`، `financial_effects`، `posting_requests`، `ledger_journals` و `ledger_lines` اعطا می‌کرد و `ledger_outbox` فقط SELECT داشت؛ این بیش‌مجوزی اثبات و در V19 حذف شد؛ upsert idempotent نقشه؛
  - policyهای کلید‌شده بر session_user در V4 از نوع permissive بودند و با policyهای GUC مربوط به Executor از طریق OR ترکیب می‌شدند. این دو هویت جعل GUC را خنثی نمی‌کردند: LOGIN مربوط به Tenant می‌توانست از مسیر SECURITY DEFINER تابع `post_journal`، policy مربوط به Executor را با GUC جعلی برآورده کند. V19 سقف هویتی restrictive اضافه می‌کند؛ اثبات PostgreSQL 18.7 در ادامه آمده است.
- **برورکر TS** (`platform/src/tenants/credential-broker.ts`): نام‌گذاری قطعی نقش، provisioning از طریق V4، resolution idempotent و fail-closed از طریق reader SECURITY DEFINER.
- **یادداشت هارنس تست**: PGlite احراز هویت با رمز ندارد؛ بنابراین تست‌های اولیه LOGINهای Tenant را با `SET LOCAL SESSION AUTHORIZATION` شبیه‌سازی کردند. اثبات بعدی PostgreSQL 18.7 در CI از LOGINهای واقعی TCP برای Tenant A/B و یک LOGIN موقت Backend استفاده کرد؛ اما Pool/Runner واقعی پلتفرم را آزمایش نکرد.

### عیوب یافت‌شده در ساخت — رفع و ثبت‌شده
1. `format('GRANT EXECUTE ON FUNCTION %I ...')` کل امضا را به‌عنوان یک identifier واحد نقل‌قولی می‌کرد → grant با «could not find a function» شکست خورد؛ به امضای درون‌خطی `public.post_journal(text, uuid, uuid, jsonb)` اصلاح شد.
2. `resolveTenantRole` در ابتدا `tenant_role_map` را مستقیم می‌خواند (دسترسی رد شد) → با reader fail-closed تعویض شد.
3. تست‌ها در ابتدا جدول fixture اشتباه را می‌شمردند (`financial_effects` فقط با `post_journal` متولد می‌شود؛ جدول seed شده `ledger_accounts` است) — انتظارها به fixture (۲ ردیف برای tenant A) اصلاح شد.
4. حقوق ساخت نقش در provisioning: `creds_owner` به CREATEROLE + دسترسی‌های grantable با `WITH GRANT OPTION` برای مسیر provisioning SECURITY DEFINER نیاز داشت.

### شواهد تاریخی — ۸/۸ تست برورکر با PGlite (هویت شبیه‌سازی‌شده؛ نه LOGIN واقعی TCP)
۱. provisioning قطعی + idempotent، fail-closed روی product بد؛ ۲. برورکر TS bindingهای موجود را resolve و ناشناخته‌ها را **fail-closed** رد می‌کند؛ ۳. محافظت دستکاری نقشه: لاگین tenant نمی‌تواند map را UPDATE کند؛ ۴. **کنترل مستقیم SELECT در PGlite:** جعل `app.tenant_id` دادهٔ Tenant B را در SELECT مستقیم افشا نکرد؛ این تست مسیر ثبت SECURITY DEFINER را پوشش نمی‌داد و در ادامه همان مسیر آسیب‌پذیر تشخیص داده شد؛ ۵. نقش‌های tenant نمی‌توانند همدیگر را بخوانند (۲ در برابر ۰)؛ ۶. `SET LOCAL ROLE` به نقش tenant دیگر **رد می‌شود**؛ ۷. WITH CHECK درج ردیف با شناسه‌های tenant دیگر را رد می‌کند؛ ۸. مسیر executor مورد اعتماد کنار policyهای tenant-login کار می‌کند و لاگین tenant سپس شواهد ژورنال پست‌شده را می‌بیند.
سوئیت تاریخی **۳۶/۳۶** (۸ برورکر + ۲۸ تست قبلی Ledger/Outbox/Tenant) موفق بود، اما مسیر جعل GUC با LOGIN واقعی از داخل SECURITY DEFINER را پوشش نمی‌داد. اثبات بعدی PostgreSQL 18.7 این شکاف را بازتولید کرد و به V19 منجر شد.

### اثبات Candidate مربوط به V19 — PostgreSQL واقعی 18.7 (۲۰۲۶-۱۲-۲۴)

- اجرای CI: https://github.com/tecpey/lottorito-platform/actions/runs/51647423227
- Commit آزموده‌شده: `5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f`
- نتیجه: **۱۳/۱۳ موفق**، بدون شکست یا Skip.
- SHA-256 فایل SQL مربوط به V19: `7bfd230f8c4b411f3e7d0bfdcbeec7852291464896f29282c43045e6166e1938`
- SHA-256 فایل ZIP آرتیفکت: `301d17167d746b358122d488588c418f71c6e7be977d796733b1b9333550c7e1`
- LOGINهای Tenant A/B با احراز هویت واقعی TCP اثبات کردند که جعل GUC مربوط به Tenant و Product از مسیر SECURITY DEFINER رد می‌شود؛ UPDATE/DELETE مستقیم حساب و INSERT مستقیم به هر شش رابطهٔ Ledger نیز رد شدند.
- کنترل‌های مثبت نشان دادند ثبت Tenant، ثبت Backend مورد اعتماد و Claim/Acknowledge در Outbox همچنان کار می‌کنند. نقش‌های موجود و تازه‌Provisionشدهٔ Tenant فقط SELECT و EXECUTE روی `post_journal` دارند؛ `creds_owner` و `lottorito_app` فاقد DML مستقیم Ledger هستند.
- هر شش جدول Ledger دارای ENABLE+FORCE RLS و سقف هویتی restrictive مربوط به V19 هستند.
- موجودی دقیق Migrationهای شاخه: V1 تا V10، V12 تا V16 و V19. فایل V11 موجود نیست و V17/V18 در این شاخه/اجرا حضور نداشتند.
- کنترل مثبت Backend با LOGIN موقت CI که عضو `lottorito_app` بود انجام شد. هویت نشست واقعی `TenantPool` مستقر و استفادهٔ واقعی از `resolveTenantRole` هنوز اثبات نشده است. V19 فقط Candidate روی شاخه است، نه تأیید Production.

### ممیزی هویت Runtime — ۲۰۲۶-۱۲-۲۴
به [LOT-SEC-RUNTIME-DB-001](../security/runtime-db-identity-audit-2026-12-24.md) مراجعه شود. ممیزی ایستای منبع، نقطهٔ ورود Composition/Runtime قابل استقرار در درخت بررسی‌شدهٔ `platform/src/` پیدا نکرد. `TenantPool` از یک `connectionString` مشترک و GUC مربوط به Tenant استفاده می‌کند؛ برورکر اعتبارنامه را فراخوانی یا Role مستقلی انتخاب نمی‌کند. برای `resolveTenantRole` در منبع بررسی‌شده Call Site اجرایی پیدا نشد. اثبات CI مربوط به V19 نیز Adapter واقعی `TenantPool` یا عملیات مستقیم جدول‌های Ledger/Outbox تحت Roleهای Executor موردنظر را اجرا نکرد. بنابراین LOGIN واقعی Runtime، گراف عضویت و قرارداد تغییر Role هنوز نامشخص‌اند؛ صرفاً یک تنظیم مستقرِ بررسی‌نشده نیستند.

### انضباط شواهد
تمام شواهد سنتتیک هستند. اسلایس اولیه از PGlite استفاده کرد؛ اثبات V19 از دیتابیس موقت PostgreSQL 18.7 در CI با LOGINهای TCP و احراز هویت رمزدار استفاده کرد. ممیزی ایستای Runtime فقط از منبع مخزن استفاده کرد. هیچ سیستم Production، شریک واقعی، جریان پول واقعی، استقرار یا دیتابیس بیرونی استفاده نشده است.

### باقی‌مانده (gated مالک)
- انتخاب صریح میان مدل LOGIN مشترک Backend مورد اعتماد و Poolهای LOGIN مستقل Tenant/Product، به تفکیک مؤلفه (API، Worker پرداخت، Worker Outbox، Broker/Management).
- تعیین و آزمون ویژگی‌های LOGIN اختصاصی و گراف دقیق عضویت Role، شامل گزینه‌های `INHERIT` و `SET`؛ اثبات `NOSUPERUSER`، `NOBYPASSRLS`، نبود `CREATEROLE` و نبود عضویت ناخواسته.
- پیاده‌سازی و آزمون Adapter تراکنشی واقعی که Context مربوط به Tenant/Product و فقط `SET LOCAL ROLE` لازم برای هر عملیات را برقرار کند؛ اثبات استفادهٔ مجدد از Pool و ایزولاسیون هم‌زمان Tenantها.
- افزودن کنترل هویت Fail-Closed در Startup/Readiness؛ اگر DB Probe یا قرارداد هویت وجود ندارد، Readiness نباید `ready` گزارش کند.
- اگر مدل LOGIN مستقل Tenant انتخاب شد، سیاست صدور/چرخش/ابطال Secret و راهبرد ظرفیت Pool تعریف شود. صدور اعتبارنامهٔ Production همچنان gated مالک است.
- زنجیرهٔ کامل Migrationهای پشتیبانی‌شده با V17/V18 در صورت کاربرد یکپارچه و مجدداً اجرا شود؛ سپس توابع SECURITY DEFINER باقی‌مانده و Composition Runtime پیش از انتشار ممیزی شوند.


### Follow-up red-team evidence — shared-backend Outbox bypass (2026-12-24)

The PostgreSQL 18.7 test on commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 reproduced a cross-tenant Outbox state transition: Tenant B created a real event through its authenticated LOGIN; the shared-backend CI LOGIN, a member of lottorito_app, forged Tenant B GUCs, claimed the event through V3 SECURITY DEFINER claim_outbox_events, and acknowledged it. The 17/17 suite result is a characterization success, not a security acceptance result. [CI run](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541) · [artifact](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477) · artifact SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517.

This confirms that V19's six-relation Ledger ceiling does not secure the V3 Outbox delivery-state tables or V16 requeue audit path against a shared trusted LOGIN. lottorito_app currently has both the V19 trusted-context marker role and EXECUTE on Outbox/broker/posting functions. A shared LOGIN must therefore be treated as a multi-tenant authority for the Outbox path, not as a tenant-isolated identity. If the threat model requires SQL injection under the API LOGIN to remain tenant-confined, the shared-GUC model is not acceptable for tenant-facing access. The Outbox worker needs a separately authenticated, narrowly scoped and auditable identity contract.

The red-team test is intentionally retained until remediation; invert its expected result to denial after the Outbox identity ceiling and capability split are implemented. No production remediation or deployment has occurred.


### Additional red-team result — shared-backend Ledger authority

The expanded PostgreSQL 18.7 suite also reproduced a Tenant B journal post by the shared-backend LOGIN after it forged Tenant B GUCs. This is the intended behavior of V19's trusted-backend branch: any authenticated session classified as a lottorito_app member is allowed to supply tenant/product GUC context. The same LOGIN also reproduced Outbox claim/ack, dead-letter metrics and audited requeue. Run 51653458541, tested commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072, artifact 17796200477, SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. Result 17/17 is a successful characterization of three cross-tenant authority paths, not a security PASS. If API SQL injection must remain tenant-confined, the shared-GUC model is unsuitable for tenant-facing financial access; per-tenant/product authenticated LOGINs are the recommended target. Outbox needs its own separately authenticated and narrowly scoped identity contract.


### Broker capability characterization — arbitrary tenant provisioning

The 17/17 PostgreSQL 18.7 characterization suite also proved that the shared-backend LOGIN can invoke provision_tenant_role for an arbitrary Tenant D UUID. The SECURITY DEFINER function created a deterministic NOLOGIN role and a tenant_role_map binding. Because the role is NOLOGIN, this is not credential takeover; it is unauthorized broker provisioning authority exposed to the API LOGIN, with role/map namespace pollution and resource-consumption potential. The API LOGIN must not inherit broker EXECUTE grants. A distinct broker identity needs explicit target-tenant authorization, auditable issuance, rate controls and secret-manager integration. Run 51653458541; commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072; artifact 17796200477; ZIP SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. This is a red-team characterization result, not a security PASS.


### PostgreSQL role-membership primitive validated

The isolated PG18.7 suite now verifies that a dedicated marker membership granted with INHERIT FALSE and SET FALSE is still detectable with pg_has_role(...,'MEMBER') while it conveys neither inherited privileges nor SET ROLE. This can separate trust classification from service capability grants. It is not a reason to grant the marker to the shared API LOGIN: that would preserve the cross-tenant GUC authority already reproduced. Keep Ledger, Outbox and Broker markers separate and assigned only to dedicated service identities. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.
