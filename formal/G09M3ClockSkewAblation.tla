---------------- MODULE G09M3ClockSkewAblation ----------------
EXTENDS A0ToA2Refinement

(*
  Diagnostic restriction only.
  The canonical A0/A2 modules and their Next operators are not modified.
  Under Mutation = "none", this experiment removes only transitions that
  change workerClock. Every other transition remains available.
*)
ClockSkewAblatedNext ==
    Next /\ UNCHANGED workerClock

ClockSkewAblatedSpec ==
    Init /\ [][ClockSkewAblatedNext]_vars

ClockSkewPinned ==
    workerClock = [w \in Workers |-> 0]

ClockSkewAblationTransitionSubset ==
    [][ClockSkewAblatedNext]_vars => [][Next]_vars

=============================================================================
