---- MODULE RailInboxMonotonicIntake_TTrace_1798402173 ----
EXTENDS Sequences, TLCExt, Toolbox, Naturals, TLC, RailInboxMonotonicIntake

_expression ==
    LET RailInboxMonotonicIntake_TEExpression == INSTANCE RailInboxMonotonicIntake_TEExpression
    IN RailInboxMonotonicIntake_TEExpression!expression
----

_trace ==
    LET RailInboxMonotonicIntake_TETrace == INSTANCE RailInboxMonotonicIntake_TETrace
    IN RailInboxMonotonicIntake_TETrace!trace
----

_inv ==
    ~(
        TLCGet("level") = Len(_TETrace)
        /\
        now = (0)
        /\
        persistCount = ()
        /\
        payState = ("approved")
        /\
        inbox = ([e1 |-> [state |-> "applied", kind |-> "approve", attempts |-> 1, owner |-> "none", leaseUntil |-> 1, version |-> 1], e2 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]])
        /\
        journals = (0)
    )
----

_init ==
    /\ now = _TETrace[1].now
    /\ payState = _TETrace[1].payState
    /\ persistCount = _TETrace[1].persistCount
    /\ inbox = _TETrace[1].inbox
    /\ journals = _TETrace[1].journals
----

_next ==
    /\ \E i,j \in DOMAIN _TETrace:
        /\ \/ /\ j = i + 1
              /\ i = TLCGet("level")
        /\ now  = _TETrace[i].now
        /\ now' = _TETrace[j].now
        /\ payState  = _TETrace[i].payState
        /\ payState' = _TETrace[j].payState
        /\ persistCount  = _TETrace[i].persistCount
        /\ persistCount' = _TETrace[j].persistCount
        /\ inbox  = _TETrace[i].inbox
        /\ inbox' = _TETrace[j].inbox
        /\ journals  = _TETrace[i].journals
        /\ journals' = _TETrace[j].journals

\* Uncomment the ASSUME below to write the states of the error trace
\* to the given file in Json format. Note that you can pass any tuple
\* to `JsonSerialize`. For example, a sub-sequence of _TETrace.
    \* ASSUME
    \*     LET J == INSTANCE Json
    \*         IN J!JsonSerialize("RailInboxMonotonicIntake_TTrace_1798402173.json", _TETrace)

=============================================================================

 Note that you can extract this module `RailInboxMonotonicIntake_TEExpression`
  to a dedicated file to reuse `expression` (the module in the 
  dedicated `RailInboxMonotonicIntake_TEExpression.tla` file takes precedence 
  over the module `RailInboxMonotonicIntake_TEExpression` below).

---- MODULE RailInboxMonotonicIntake_TEExpression ----
EXTENDS Sequences, TLCExt, Toolbox, Naturals, TLC, RailInboxMonotonicIntake

expression == 
    [
        \* To hide variables of the `RailInboxMonotonicIntake` spec from the error trace,
        \* remove the variables below.  The trace will be written in the order
        \* of the fields of this record.
        now |-> now
        ,payState |-> payState
        ,persistCount |-> persistCount
        ,inbox |-> inbox
        ,journals |-> journals
        
        \* Put additional constant-, state-, and action-level expressions here:
        \* ,_stateNumber |-> _TEPosition
        \* ,_nowUnchanged |-> now = now'
        
        \* Format the `now` variable as Json value.
        \* ,_nowJson |->
        \*     LET J == INSTANCE Json
        \*     IN J!ToJson(now)
        
        \* Lastly, you may build expressions over arbitrary sets of states by
        \* leveraging the _TETrace operator.  For example, this is how to
        \* count the number of times a spec variable changed up to the current
        \* state in the trace.
        \* ,_nowModCount |->
        \*     LET F[s \in DOMAIN _TETrace] ==
        \*         IF s = 1 THEN 0
        \*         ELSE IF _TETrace[s].now # _TETrace[s-1].now
        \*             THEN 1 + F[s-1] ELSE F[s-1]
        \*     IN F[_TEPosition - 1]
    ]

=============================================================================



Parsing and semantic processing can take forever if the trace below is long.
 In this case, it is advised to uncomment the module below to deserialize the
 trace from a generated binary file.

\*
\*---- MODULE RailInboxMonotonicIntake_TETrace ----
\*EXTENDS IOUtils, TLC, RailInboxMonotonicIntake
\*
\*trace == IODeserialize("RailInboxMonotonicIntake_TTrace_1798402173.bin", TRUE)
\*
\*=============================================================================
\*

---- MODULE RailInboxMonotonicIntake_TETrace ----
EXTENDS TLC, RailInboxMonotonicIntake

trace == 
    <<
    ([now |-> 0,persistCount |-> [e1 |-> 0, e2 |-> 0],payState |-> "requested",inbox |-> [e1 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0], e2 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]],journals |-> 0]),
    ([now |-> 0,persistCount |-> [e1 |-> 1, e2 |-> 0],payState |-> "requested",inbox |-> [e1 |-> [state |-> "pending", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0], e2 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]],journals |-> 0]),
    ([now |-> 0,persistCount |-> [e1 |-> 1, e2 |-> 0],payState |-> "requested",inbox |-> [e1 |-> [state |-> "pending", kind |-> "approve", attempts |-> 1, owner |-> "relay-w1", leaseUntil |-> 1, version |-> 1], e2 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]],journals |-> 0]),
    ([now |-> 0,persistCount |-> ,payState |-> "approved",inbox |-> [e1 |-> [state |-> "applied", kind |-> "approve", attempts |-> 1, owner |-> "none", leaseUntil |-> 1, version |-> 1], e2 |-> [state |-> "none", kind |-> "approve", attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]],journals |-> 0])
    >>
----


=============================================================================

---- CONFIG RailInboxMonotonicIntake_TTrace_1798402173 ----
CONSTANTS
    EventIds = { "e1" , "e2" }
    LeaseTicks = 1
    MaxAttempts = 2
    MaxTime = 3

INVARIANT
    _inv

CHECK_DEADLOCK
    \* CHECK_DEADLOCK off because of PROPERTY or INVARIANT above.
    FALSE

INIT
    _init

NEXT
    _next

CONSTANT
    _TETrace <- _trace

ALIAS
    _expression
=============================================================================
\* Generated on Sun Dec 27 20:09:38 UTC 2026