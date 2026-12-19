---------------- MODULE TLAPSStrictExitCodeNegativeControl ----------------
EXTENDS Naturals

(*
  CI-only negative control: a strict TLAPS invocation must reject this
  deliberately false theorem. This file is never part of the product model.
*)
THEOREM DeliberatelyFalse == 1 = 2
OBVIOUS

=============================================================================
