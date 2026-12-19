---------------- MODULE G09M3LifecycleArithmeticLemma ----------------
EXTENDS Integers, Naturals

(*
  Small, universally quantified arithmetic lemmas used by the source-level
  lifecycle induction. These avoid implicit NEW CONSTANT proof contexts,
  which TLAPS does not instantiate as an ordinary universally quantified
  theorem when referenced by name.
*)

THEOREM SequenceBoundWeakening ==
    \A S :
      \A k \in Nat :
        \A n, m \in Int :
          (n <= m /\ \A e \in S : e[k] <= n)
            => \A e \in S : e[k] <= m
OBVIOUS

THEOREM IncrementedSumIdentity ==
    \A a, b, n \in Int :
        n = a + b => n + 1 = a + (b + 1)
OBVIOUS

=============================================================================
