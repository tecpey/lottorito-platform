---------------- MODULE G09M3SequenceFreshnessLemma ----------------
EXTENDS Integers

SequenceBound(S, n, k) ==
    \A e \in S : e[k] <= n

THEOREM FreshBySequenceBound ==
    ASSUME
        NEW CONSTANT S,
        NEW CONSTANT n,
        NEW CONSTANT x,
        NEW CONSTANT k,
        SequenceBound(S, n, k),
        x[k] = n + 1
    PROVE x \notin S
<1> SUFFICES ASSUME x \in S PROVE FALSE
<1>1 x[k] <= n
    BY SequenceBound, x \in S DEF SequenceBound
<1> QED
    BY <1>1

=============================================================================
