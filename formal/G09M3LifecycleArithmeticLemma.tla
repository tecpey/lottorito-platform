---------------- MODULE G09M3LifecycleArithmeticLemma ----------------
EXTENDS Integers

(*
  Arithmetic identity used to isolate the counter/cardinality update
  from the much larger source transition context.
*)

THEOREM IncrementedSumIdentity ==
    \A a, b, n \in Int :
        n = a + b => n + 1 = a + (b + 1)
OBVIOUS

=============================================================================
