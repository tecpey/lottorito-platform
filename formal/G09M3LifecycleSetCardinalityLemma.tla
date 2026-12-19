---------------- MODULE G09M3LifecycleSetCardinalityLemma ----------------
EXTENDS FiniteSetTheorems

(*
  Generic set-cardinality fact used by the G09 M3 lifecycle accounting
  preservation proof. The TLAPS library is pinned indirectly by the
  checksum-pinned TLAPS distribution in the CI workflow.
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

=============================================================================
