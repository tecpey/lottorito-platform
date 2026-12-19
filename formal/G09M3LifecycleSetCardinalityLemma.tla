---------------- MODULE G09M3LifecycleSetCardinalityLemma ----------------
EXTENDS G09M3WorkerLeaseGeneration

FS == INSTANCE FiniteSetTheorems
          WITH Cardinality <- Cardinality,
               IsFiniteSet <- IsFiniteSet

(*
  Generic set-cardinality facts used by the G09 M3 lifecycle accounting
  preservation proof. The TLAPS library is pinned indirectly by the
  checksum-pinned TLAPS distribution in the CI workflow. The explicit
  INSTANCE substitutions keep its operators aligned with the canonical
  worker model's FiniteSets operators.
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
BY FS!FS_AddElement

THEOREM EmptySetIsFinite ==
    /\ IsFiniteSet({})
    /\ Cardinality({}) = 0
BY FS!FS_EmptySet

=============================================================================
