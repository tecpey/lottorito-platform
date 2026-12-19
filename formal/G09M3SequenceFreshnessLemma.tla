---------------- MODULE G09M3SequenceFreshnessLemma ----------------
EXTENDS Integers

THEOREM FreshBySequenceBound ==
    ASSUME
        NEW CONSTANT S,
        NEW CONSTANT n \in Int,
        NEW CONSTANT x,
        NEW CONSTANT k \in Nat,
        \A e \in S : e[k] <= n,
        x[k] \in Int,
        x[k] = n + 1
    PROVE x \notin S
OBVIOUS

=============================================================================
