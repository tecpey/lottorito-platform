# V24 — Membership Cancel Contract Implementation

**Document ID:** LOT-SEC-V24-CANCEL-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on real PostgreSQL)
**Implements:** Issue #171 — completes the lifecycle documented in the V18 header
**Related:** V23 membership hardening, P-13 characterization, owner design doc #172

## 1. Contract

`private.cancel_member_change(p_change_id uuid, p_actor text, p_reason text DEFAULT NULL) RETURNS jsonb`

- **Only the proposer** may cancel their own change (inverse of four-eyes: the maker owns the withdrawal) — any other actor is refused with `maker violation`.
- **Only pending changes** (`status = 'proposed'`) can be withdrawn; an approved change must be rejected by another admin (V18/V23 behavior preserved).
- Serialized against approve/apply/reject under the same per-(tenant, product) advisory lock introduced in V23 — a cancel racing an approval yields exactly one terminal state.
- Reason is optional but recorded when present; `session_user` recorded in the audit detail (V23 pattern).

## 2. Layers

| Layer | Change |
|---|---|
| Migration | `V24__membership_cancel_contract.sql` — one new SECURITY DEFINER function + ownership/grant mirroring V18/V23 |
| Service | `MembershipAdminService.cancel(changeId, actor, reason?)` |
| Route | `POST /membership/changes/:id/cancel` (body: optional `reason ≤ 512`; actor from verified session subject) |
| Error mapping | `maker violation` and `not cancellable` map to HTTP 403 like other membership guard failures |

## 3. What V24 does NOT change

- Approve/apply/reject semantics are untouched (only V23 four-eyes on reject and the V23 lock apply).
- No schema change: the `cancelled` status value was already allowed by the V18 check constraint.

## 4. Evidence

- Full stack V1–V24 applies cleanly on a fresh real PostgreSQL 16.2 database.
- `platform/test/membership.v24.cancel.pg.test.ts` (self-contained, skip-guarded):
  - P24-01 only the proposer can cancel; another admin refused — PASS
  - P24-02 an approved change can no longer be withdrawn by the proposer — PASS
  - P24-03 cancel races approve concurrently: exactly one terminal state wins, DB state consistent — PASS
  - P24-04 a cancelled change cannot be approved, applied, or rejected; audit carries `session_user` — PASS
- PGlite service/route suite `membership.admin.test.ts` extended with M9 (cancel contract end-to-end incl. terminal-state refusals) — M1–M9 all PASS.
- Full regression: all PGlite groups 0 failures; PB suite 14/14; lane pg 8/8; batch-lease pg 4/4; V23 suite 3/3.
- Documentation governance PASSED (130 pairs, 222 links).

## 5. Operational notes

- Cancelled changes remain in the table and audit (append-only) for forensics; they are terminal and cannot be reopened — propose a new change instead.
- The route requires a verified session subject; unauthenticated calls are rejected 403 before reaching the service.
