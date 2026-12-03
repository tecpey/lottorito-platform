# G09 M3 A0/A2 Claim-Event Representation Ablation

**Document ID:** LOT-AFFILIATE-G09-M3-CLAIM-EVENT-ABLATION-001  
**Version:** 0.1.0  
**Status:** Diagnostic research only; not an M3 acceptance change.

## Purpose

Measure the isolated state-space and throughput effect of replacing the full claimEvents record set while keeping the PR #81 A0 transition relation, full acceptedHistory, constants, worker/request/lock interleavings, guards, mutation cases, and TLC toolchain unchanged.

A2 is derived directly from the immutable PR #81 baseline SHA a0e89d11012aeef6bd25959bdf38dc92eae29654, not from A1. A0 versus A2 therefore changes only the representation of Claim Event history.

## Representation

A2 replaces the set of full Claim Event tuples with four compact state components:

- claimEventCount: monotonic number of accepted claim/reclaim events;
- consumedClaimTokens: set of every committed claim token, preserving non-reuse fencing;
- claimEventSequences: set of event sequence numbers, preserving sequence uniqueness/completeness checks;
- lastClaimEvent: complete latest Claim Event record, sufficient for event-local predicates checked in every reached TLC state.

The event sequence formula becomes:

Cardinality(acceptedHistory) + claimEventCount + 1

The three event-producing actions (InitialClaim, Reclaim, CompetingReclaim) update all four components atomically. All other actions leave them unchanged.

## Preserved obligations

The A2 model retains:
- claim generation advances exactly once;
- claim/reclaim event well-formedness and source-state requirements;
- token non-reuse;
- claim-event count equals generation;
- lifecycle sequence uniqueness and completeness against the unchanged full accepted history;
- latest claim token consistency.

Event-local predicates are checked against lastClaimEvent. TLC checks invariants on every reached state, so each newly emitted event is checked before a later event can overwrite the snapshot. The summary-coherence invariant also requires the latest record's token and sequence to be present in their compact sets. This does not reconstruct the complete historical event payload; the compact token and sequence projections preserve only the historical facts needed by the listed Core invariants.

## Experimental protocol

- Baseline: PR #81 head a0e89d11012aeef6bd25959bdf38dc92eae29654.
- One-factor comparison: A0 versus A2; A0 model/config are byte-for-byte from the baseline.
- TLA+ Tools v1.7.4 / TLC 2.19, pinned JAR SHA-256 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- Java 17, 1 GiB heap, one TLC worker, seed 1, fingerprint seed 0.
- Sequential execution on the same GitHub-hosted runner; 600-second diagnostic budget per variant.
- Capture exact model/config/runner hashes, last TLC progress line, depth if completed, exit status, and raw logs/artifact.

A 10-minute sample is a performance diagnostic only. Timeout/cancellation is incomplete, never PASS. A single pair is a screening result, not a statistical performance claim. If a material difference appears, repeat paired runs under the same pinned environment before making a performance decision.

## Explicit non-goals

A2 does not replace A0, prove refinement, prove complete audit reconstruction, approve A3, authorize merge/deployment, or close M3. No semantic bound is reduced. No claim-event payload history is silently discarded from the acceptance model.

## Runner instrumentation note

The previous A0/A1 runner attempted to match a TLC progress line as if generated and distinct-state counts were adjacent. Actual TLC output inserts throughput fields between them, leaving the TSV summary empty even though the raw logs contain progress. The A0/A2 runner records the complete final Progress line verbatim to avoid brittle parsing and preserve source evidence.

## Required A0-to-A2 refinement relation (not yet proved)

For each A0 state, the candidate mapping is:

- claimEventCount = Cardinality(claimEvents);
- consumedClaimTokens = {e[6] : e ∈ claimEvents};
- claimEventSequences = {e[15] : e ∈ claimEvents};
- lastClaimEvent is NoClaimEvent when claimEvents is empty; otherwise it is the unique event with the greatest sequence number;
- all non-Claim-Event state variables, including acceptedHistory, map identically.

The proof obligation is inductive: establish the relation in Init, then for every A0 action show that its A2 counterpart preserves the relation. Explicitly cover InitialClaim, Reclaim, CompetingReclaim, every protected mutation, and every rejected operation. Rejected operations must leave all four compact summaries unchanged.

The TLC A0/A2 paired run measures performance only. It does not prove this relation. A separate refinement/step-simulation check and cross-model negative controls remain mandatory before A2 can be considered as a Core candidate.
