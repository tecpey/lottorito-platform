---------------- MODULE G09M3LifecycleSetCardinalityLemma ----------------
EXTENDS G09M3WorkerLeaseGeneration, FiniteSetTheorems

(*
  Generic set-cardinality facts used by the G09 M3 lifecycle accounting
  preservation proof. FiniteSetTheorems is loaded from the checksum-pinned
  TLAPS distribution. Extending the canonical model and theorem module in
  this same module keeps the FiniteSets operators in one module graph.
*)

THEOREM FreshSingletonUnionCardinality ==
    ASSUME
        NEW S,
        NEW x,
        IsFiniteSet(S),
        x \notin S
    PROVE
        /\ IsFiniteSet(S \cup {x})
        /\ Cardinality(S \cup {x}) = Cardinality(S) + 1
BY FS_AddElement

THEOREM EmptySetIsFinite ==
    /\ IsFiniteSet({})
    /\ Cardinality({}) = 0
BY FS_EmptySet

=============================================================================
