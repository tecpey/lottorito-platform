---------------- MODULE G09M3LifecycleArithmeticLemma ----------------
EXTENDS Integers

(*
  Small arithmetic facts used by the source-level lifecycle induction.
  Keeping these as standalone theorems avoids expanding the full worker
  transition relation inside arithmetic proof obligations.
*)

THEOREM IncrementedSumIdentity ==
    \A a, b, n \in Int :
        n = a + b => n + 1 = a + (b + 1)
OBVIOUS

THEOREM LeqAfterIncrement ==
    \A x, y \in Int :
        x <= y => x <= y + 1
OBVIOUS

=============================================================================
