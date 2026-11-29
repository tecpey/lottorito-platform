# G09-A23 M3 — Worker Lease & Claim Generation Model

**Document ID:** LOT-AFFILIATE-G09-A23-M3  
**Version:** 0.1.11  
**Status:** MODEL DRAFT — Option A Stage 1 correction; exact-head TLC validation and independent review pending  
**Parent:** [A23 formal protocol model/test strategy](affiliate-g09-a23-formal-protocol-model-test-strategy.md)  
**Normative proposal:** [ADR-001 — WorkItem Claim, Lease and Fencing](adr-001-workitem-claim-lease-fencing.md)  
**Scope:** Synthetic Affiliate ingress WorkItem lifecycle only. No external or financial side effects.

## 1. Purpose and proof boundary

This finite TLA+ model explores the safety contract for one durable WorkItem and two worker processes. It models durable claim ownership, generation fencing, lease expiry, serialization, protected transitions and selected negative controls.

A TLC result applies only to this model, its constants, bounds, assumptions and checked properties. It does not prove production runtime correctness, database isolation semantics, cryptographic token entropy, external-resource fencing, disaster recovery or financial safety.

## 2. State domain — Option A

The only M3 WorkItem states are:

| State | Meaning |
|---|---|
| READY | Eligible for an initial claim |
| CLAIMED | The only claim-owning and lease-bearing state |
| COMPLETED | WorkItem completed |
| QUARANTINED | Removed from the normal worker cycle |

PROCESSING and FAILED are not M3 states. StartProcessing is not an M3 operation or transition. No reclaim path exists from any state other than expired CLAIMED.

## 3. Operation contract

| Operation | Required source | Destination | Generation |
|---|---|---|---|
| Initial Claim | READY | CLAIMED | +1 |
| Reclaim | expired CLAIMED | CLAIMED | +1 |
| Heartbeat | valid CLAIMED | CLAIMED | unchanged |
| Complete | valid CLAIMED | COMPLETED | unchanged |
| Schedule Retry | valid CLAIMED | READY | unchanged |
| Worker Park | valid CLAIMED | QUARANTINED | unchanged |

Initial Claim and Reclaim are separate actions with separate guards. Both successful claim actions atomically update owner, fresh token, generation, lease expiry and state. Retry never resets or reuses generation.

## 4. Request admission, authorization and transition guards

Request admission is independent of current-state authorization. A protected request is allowed to reach its operation-specific guard even when the current state is invalid for that operation. requestExpectedState is captured from the operation contract: READY for Initial Claim and CLAIMED for Reclaim and worker-protected operations. It is not copied from the current WorkItem state.

The model defines distinct guards for Initial Claim, Reclaim, Heartbeat, Complete, Schedule Retry and Worker Park. The protected-operation guards independently require the expected state, authenticated principal binding, generation, token, lifecycle version, tenant, installation and lease validity.

Operator-initiated quarantine and Cancel/Revoke are outside this M3 proof scope. They must not be silently folded into Worker Park.

## 5. Lease and serialization semantics

Lease validity is strict: persistenceTime < leaseExpiry. Expiry is persistenceTime >= leaseExpiry.

The guard evaluates persistence time after acquiring the modeled serialization point. Heartbeat cannot revive an expired lease. A competing reclaim is modeled only from expired CLAIMED; it atomically advances generation and replaces owner, token and lease.

The model's scalar request context represents one pending request for this WorkItem. A separate competing-reclaim action explores the case where another claimant wins while that request waits.

## 6. Model invariants

| Invariant | Intended property |
|---|---|
| TypeOK | Variables remain in declared finite domains |
| RequestLockCoherence | Request and serialization ownership are coherent |
| SingleClaimOwner | Only CLAIMED carries owner, token and active lease |
| InitialClaimOnlyFromReady | Every initial-claim event records prior state READY |
| GenerationHighWaterNeverRegresses | Current generation equals its monotonic high-water mark |
| ClaimAdvancesExactlyOnce | Every claim event advances generation by one |
| ClaimEventWellFormed | Claim history records valid owner, token and lease facts |
| ClaimTokenNeverReused | No two successful claim generations reuse a token in this finite model |
| ClaimEventCountMatchesGeneration | Claim event count matches the bounded generation |
| ClaimTokenIsLatest | Active token corresponds to current generation |
| HeartbeatDoesNotAdvanceGeneration | Heartbeat preserves generation |
| EveryAcceptedMutationWasAuthorized | Accepted protected mutations satisfy recorded authorization/time predicates |
| GuardFailureHasZeroMutation | Legacy mutation-counter diagnostic; not a protected-tuple proof |
| LeaseNeverRenewedAfterExpiry | Accepted heartbeat never renews an already expired lease |
| LifecycleEventSequenceUnique | Claim and accepted-mutation records have unique shared ordinals |
| LifecycleEventSequenceComplete | Combined event ordinals form a contiguous sequence |

GuardFailureHasZeroMutation currently checks model mutation metadata only. It does not prove that each protected field is unchanged. Stage 2 must introduce a real protected-tuple snapshot and compare it after rejection.

## 7. Negative controls

| Mutant | Injected defect | Expected oracle |
|---|---|---|
| prelock_time | Uses a pre-lock lease observation | EveryAcceptedMutationWasAuthorized |
| worker_clock | Uses worker-local clock as authority | EveryAcceptedMutationWasAuthorized |
| stale_generation | Omits generation binding | EveryAcceptedMutationWasAuthorized |
| wrong_token | Omits token binding using a non-matching in-domain token | EveryAcceptedMutationWasAuthorized |
| wrong_tenant | Omits tenant binding | EveryAcceptedMutationWasAuthorized |
| wrong_installation | Omits installation binding | EveryAcceptedMutationWasAuthorized |
| stale_lifecycle | Omits lifecycle-version guard | EveryAcceptedMutationWasAuthorized |
| stale_state | Omits Initial Claim source-state guard | InitialClaimOnlyFromReady |
| expired_heartbeat | Allows heartbeat after lease expiry | EveryAcceptedMutationWasAuthorized |
| heartbeat_generation | Advances generation during heartbeat | HeartbeatDoesNotAdvanceGeneration |
| guard_mutates | Mutates legacy mutation metadata on rejection | GuardFailureHasZeroMutation |

A mutant is valid only if it reaches the intended defective path and produces the expected counterexample. A timeout, cancellation, missing trace or unrelated invariant failure is not an expected counterexample.

## 8. Bounded assumptions

- Exactly two worker processes; both share the same abstract authenticated principal.
- Lease duration: 2 model-time units.
- Generation range: 0..2.
- Persistence time range: 0..2.
- Worker clock offsets: -1..+1.
- Three symbolic token values for at most two successful claims.
- One scalar pending-request context per modeled WorkItem.
- A finite mutation/history budget is used for exploration.

These are model bounds, not production recommendations, operational limits or cryptographic claims. Symmetry reduction is used only for the two-worker abstraction; its soundness remains an assumption requiring review.

## 9. Exclusions and limitations

This model does not establish production database locking, isolation or time-source behavior; cryptographic entropy, token secrecy or transport security; external-service fencing; recovery-incarnation safety after restore or rollback; operator quarantine or cancellation policy; or runtime, queue, IAM, payment, wallet, ledger or settlement correctness.

No financial or external side-effect capability is modeled.

## 10. Evidence status and acceptance

The model remains NOT ACCEPTED until the exact commit SHA has:
1. Static syntax and configuration validation;
2. Complete TLC baseline exhaustion with no invariant violation;
3. Each of the eleven mutant runs producing its intended, independently inspected counterexample;
4. Preserved logs, traces, hashes and environment/toolchain metadata;
5. Independent review of the model, assumptions, bounds and traces;
6. Persian/English semantic parity.

A cancelled, timed-out, infrastructure-failed or unexecuted run is never PASS.

## 11. Change history

- 0.1.11 — Option A Stage 1: removes PROCESSING, FAILED and StartProcessing; separates Initial Claim and Reclaim; introduces operation-specific guards; makes admission independent of current-state validity; adds InitialClaimOnlyFromReady; redirects the stale-state mutant to the Initial Claim source-state guard.
- 0.1.10 — introduced nondeterministic fresh symbolic claim tokens and a shared event sequence across claim and accepted-mutation histories.
