---------------- MODULE G09M3LifecycleArithmeticLemma ----------------
EXTENDS Integers, Naturals

(*
  Small arithmetic facts used by the source-level lifecycle induction.
  Cardinalities are natural numbers; the counter is an integer.
*)

THEOREM IncrementedSumIdentity ==
    \A a, b \in Nat :
      \A n \in Int :
        n = a + b => n + 1 = a + (b + 1)
OBVIOUS

THEOREM IncrementedSumIdentityLeft ==
    \A a, b \in Nat :
      \A n \in Int :
        n = a + b => n + 1 = (a + 1) + b
OBVIOUS

THEOREM LeqAfterIncrement ==
    \A x, y \in Int :
        x <= y => x <= y + 1
OBVIOUS

=============================================================================
