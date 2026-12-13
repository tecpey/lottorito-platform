---------------- MODULE A0ToA2MappingObligations ----------------
EXTENDS A0ToA2Refinement

(*
  Diagnostic-only obligations for the finite baseline:
  Workers = {W0, W1}, LeaseDuration = 2, Mutation = "none".
  This module does not modify either canonical model.
*)

ClaimEventRecordDomain ==
    (0..MaxGeneration) \X
    (1..MaxGeneration) \X
    Workers \X
    {"worker-service"} \X
    ({NoToken} \cup TokenValues) \X
    TokenValues \X
    (0..MaxTime) \X
    (0..(MaxTime + LeaseDuration)) \X
    (1..(MaxTime + LeaseDuration)) \X
    (0..1) \X
    WorkStates \X
    {"tenant-A"} \X
    {"installation-A"} \X
    {"claim", "reclaim"} \X
    (1..12)

POFiniteClaimEventDomain ==
    claimEvents \subseteq ClaimEventRecordDomain

ClaimEventGenerations ==
    {e[2] : e \in claimEvents}

ClaimEventGenerationRange ==
    ClaimEventGenerations \subseteq 1..claimGeneration

ClaimEventGenerationInjective ==
    \A e1, e2 \in claimEvents :
        e1[2] = e2[2] => e1 = e2

ClaimEventGenerationCoverage ==
    ClaimEventGenerations = 1..claimGeneration

POMap04FiniteSetDerivation ==
    ( /\ POFiniteClaimEventDomain
      /\ ClaimEventGenerationRange
      /\ ClaimEventGenerationInjective
      /\ ClaimEventCountMatchesGeneration
      /\ claimGeneration \in 0..MaxGeneration
    ) => ClaimEventGenerationCoverage

POMap05ChoiceWitnessUnique ==
    A0ToA2MappingWellDefined

POMap06EmptyEventIdentity ==
    A2NoClaimEventMatches

POA0Type ==
    TypeOK

POA2Type ==
    A2TypeOK

=============================================================================
