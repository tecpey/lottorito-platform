---------------- MODULE G09M3ViewAbstractionSanity ----------------
EXTENDS Naturals

CONSTANT Mutation

ASSUME Mutation \in {"none", "hidden_guard"}

VARIABLES visible, hidden

vars == <<visible, hidden>>

Init ==
    /\ visible = 0
    /\ hidden = 0

HiddenStep ==
    /\ hidden = 0
    /\ hidden' = 1
    /\ UNCHANGED visible

VisibleStep ==
    /\ visible = 0
    /\ IF Mutation = "hidden_guard"
          THEN hidden = 1
          ELSE TRUE
    /\ visible' = IF Mutation = "hidden_guard" THEN 2 ELSE 1
    /\ UNCHANGED hidden

Next ==
    \/ HiddenStep
    \/ VisibleStep

Spec == Init /\ [][Next]_vars

VisibleBounded == visible \in {0, 1}

VisibleView == visible

=============================================================================