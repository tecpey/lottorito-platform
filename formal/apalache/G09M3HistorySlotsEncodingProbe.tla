---------------- MODULE G09M3HistorySlotsEncodingProbe ----------------
EXTENDS Naturals, Integers, FiniteSets

CONSTANTS Workers

ASSUME Cardinality(Workers) = 2

ConstInit == Workers = {"W0", "W1"}

SlotIndices == 1..12
NoOwner == "none"
NoToken == "no-token"
TokenValues == {"claim-token-alpha", "claim-token-beta", "claim-token-gamma"}
WorkStates == {"ready", "claimed", "completed", "quarantined"}
ProtectedOps == {"heartbeat", "complete", "retry", "park"}

AcceptedRecordDomain ==
    (Workers \X {"worker-service"} \X (0..2) \X
     ({NoToken} \cup TokenValues) \X (0..2) \X (0..4) \X
     (0..1) \X (0..2) \X ({NoToken} \cup TokenValues) \X
     (0..1) \X WorkStates \X WorkStates \X {"tenant-A", "tenant-B"} \X
     {"installation-A", "installation-B"} \X (0..2) \X
     (0..2) \X ProtectedOps \X (0..2) \X (1..10) \X (1..12))

ClaimRecordDomain ==
    ((0..2) \X (1..2) \X Workers \X {"worker-service"} \X
     ({NoToken} \cup TokenValues) \X TokenValues \X
     (0..2) \X (0..4) \X (1..4) \X (0..1) \X
     WorkStates \X {"tenant-A"} \X {"installation-A"} \X
     {"claim", "reclaim"} \X (1..12))

DefaultAcceptedRecord ==
    <<"W0", "worker-service", 0, NoToken, 0, 0, 0, 0, NoToken,
      0, "ready", "ready", "tenant-A", "installation-A",
      0, 0, "heartbeat", 0, 1, 1>>

DefaultClaimRecord ==
    <<0, 1, "W0", "worker-service", NoToken, "claim-token-alpha",
      0, 0, 1, 0, "ready", "tenant-A", "installation-A", "claim", 1>>

VARIABLES acceptedPresent, acceptedRecord, claimPresent, claimRecord

vars == <<acceptedPresent, acceptedRecord, claimPresent, claimRecord>>

Init ==
    /\ acceptedPresent = [i \in SlotIndices |-> FALSE]
    /\ acceptedRecord = [i \in SlotIndices |-> DefaultAcceptedRecord]
    /\ claimPresent = [i \in SlotIndices |-> FALSE]
    /\ claimRecord = [i \in SlotIndices |-> DefaultClaimRecord]

TypeOK ==
    /\ acceptedPresent \in [SlotIndices -> BOOLEAN]
    /\ acceptedRecord \in [SlotIndices -> AcceptedRecordDomain]
    /\ claimPresent \in [SlotIndices -> BOOLEAN]
    /\ claimRecord \in [SlotIndices -> ClaimRecordDomain]

AcceptedIndices == {i \in SlotIndices : acceptedPresent[i]}
ClaimIndices == {i \in SlotIndices : claimPresent[i]}

AcceptedProjection == {acceptedRecord[i] : i \in AcceptedIndices}
ClaimProjection == {claimRecord[i] : i \in ClaimIndices}

SlotBounds ==
    /\ Cardinality(AcceptedIndices) <= 10
    /\ Cardinality(ClaimIndices) <= 2
    /\ Cardinality(AcceptedIndices) + Cardinality(ClaimIndices) <= 12

AddAccepted ==
    /\ ~acceptedPresent[1]
    /\ acceptedPresent' = [acceptedPresent EXCEPT ![1] = TRUE]
    /\ acceptedRecord' = [acceptedRecord EXCEPT ![1] = DefaultAcceptedRecord]
    /\ UNCHANGED <<claimPresent, claimRecord>>

AddClaim ==
    /\ ~claimPresent[1]
    /\ claimPresent' = [claimPresent EXCEPT ![1] = TRUE]
    /\ claimRecord' = [claimRecord EXCEPT ![1] = DefaultClaimRecord]
    /\ UNCHANGED <<acceptedPresent, acceptedRecord>>

Next == AddAccepted \/ AddClaim \/ UNCHANGED vars

=============================================================================

\* Probe harness uses pinned Apalache 0.63.0; diagnostic-only.
