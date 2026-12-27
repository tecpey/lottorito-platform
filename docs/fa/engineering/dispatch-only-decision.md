# تصمیم dispatch-only برای P-11/P-12/P-15B (LDR-129)

**شناسه سند:** LOT-OPS-CI-129 | **نسخه:** ۱.۰.۰ | **وضعیت:** پیاده‌سازی‌شده (PR #202)

## زمینه

سه workflow ی legacy ی شاخه‌های پژوهشی (P-11 Platform Role Reachability، P-12 Executor Capability Isolation، P-15B Capability Boundary) برای شاخه‌های پژوهشی‌ای می‌اجراند که هنگام merge ی PR های پژوهشی ی TLA+ آرشیو شدند. پس از آرشیو، هر سه روی هر PR ی عادی و هر push به main شکست می‌خوردند:

- مسیر PR: completed=failure روی #196 تا #200 (در لیست ی check-run ها)
- مسیر push ی main: completed=failure روی 6d7a111 و 6f9f087

## زنجیره ی تصمیم

۱. PR #199: trigger های pull_request بازنشسته شدند (dispatch + push باقی ماند).
۲. PR #200: trigger های push بازنشسته شدند (فقط dispatch) — اما گیت‌هاب همچنان تعریف‌های کهنه ی trigger را روی push های بعدی به main ارزیابی می‌کرد (تأخیر ی انتشار).
۳. PR #202 (این PR): فایل‌های workflow به‌کلی از main حذف می‌شوند. تعاریفشان در شاخه‌های آرشیو باقی است و در صورت نیاز با `git checkout archive/... -- .github/workflows/<file>` قابل بازیابی‌اند.

## نتیجه

گیت‌های PR دقیقاً دو موردند: PB suite (16.16 + 18.7) و Docs Governance. هیچ چک ی legacy روی PR ها یا push ها اجرا نمی‌شود.
