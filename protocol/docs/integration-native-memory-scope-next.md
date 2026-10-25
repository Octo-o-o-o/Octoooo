# Independent Native Memory in contract 1.19 (authoring)

This is the explicit Private/2 addition under implementation, not product or
joint acceptance. The original Source/1 decoder retains its old nested domains.
The existing task/session/plan/loop and exact Agent model route are unchanged.

`subject.kind = native_memory` binds the actual Native instance ID/fingerprint,
the original `local_user` or `account_user` principal and the opaque OctoDesk
Memory namespace. It has no workspace, Agent ID or fabricated scope authorization
row. The namespace owner system must be `octodesk`; the existing owner kinds
and identity remain unchanged. Per-use ACL evidence belongs to the controller,
so record/action constraints do not silently change a registered recipient's
identity. A digest or Source proof does not itself grant permission.

The actual controller has kind `anyvia_memory_operation` or
`native_memory_operation`. Its `root` has kind `memory_operation`, and
`id`, `revision`, `fence`, `method` from the original durable Native operation or
UI-action journal. It binds the above actual subject plus
`nativeAuthorizationDigest`, environment, budget and approval snapshots;
`lease` is exactly null. The authorization digest commits to original namespace
and principal facts, actual action/record constraints and the original ACL
decision. Each final reader still repeats the actual Layered authorization.
A list/query may use a
`memory_operation` native entity identified by that real journal. Existing
records/proposals use their actual IDs and revisions only after they exist.

An Anyvia-origin controller retains the complete original 15-field parent
command binding and effect/Personal dispatch identity. Its operation ID and
method must equal the journal root. `workspaceId` is exactly null for this
controller. Workspace task/plan/loop controllers retain their actual non-null
workspace; no synthetic workspace is accepted for independent Memory.

The Original Execution directory persists an actual
`native_memory_namespace_set` resource. `namespaceTarget` contains that
`targetId` and `namespaceSetDigest` in the Gateway/Host signed pairing invitation;
Native's existing signed approval binds its complete `inviteDigest`. A null
workspace Host2 ticket must repeat that same target. Native verifies it against
its ORIGINAL accepted invitation, never a mutable current placement supplied by
the Host. Workspace tickets cannot contain a Namespace target. Namespace scope
changes need a new connection epoch/CAS; the same epoch cannot replace the
target ID or set, and existing effects retain their original target binding.

Use the public SDK `integrationNamespaceIdentities` and
`integrationNamespaceSetDigest` functions. Keys are canonical serialization of
all four MemoryNamespace fields, sorted by UTF-16 code units without locale or
identity normalization; duplicates are rejected. This resource set contains
only actual `ownerSystem=octodesk` tuples. Extra Anyvia Source namespaces in
the scope/approval retain their independent Source rights and are excluded
from this Native resource digest.

Null command eligibility is the explicit `INTEGRATION_NAMESPACE_OPERATIONS`
table, not a prefix rule or capability grant. Actual model routes,
prepareContext/contextReceipt, legacy sourceRunId-based propose, Tasks, Plans,
Loops, Schedules and artifacts require their own real execution targets.
Operation queries must recheck the original operation and Namespace. Native
must filter old event/snapshot/receipt bodies against current Namespace and
Source permissions; connection isolation alone is insufficient. The strict
original 1.18 decoder and vectors remain available for history/drain, never
retagged as current admission.
Native UI actions require their own controlled, durable original action entry.
Unknown or reconciling entries keep the same identity and only reconcile;
terminal entries cannot be reopened. A heartbeat may extend an actual worker
lease without retagging the original operation revision or fence.

Before every original read, disclosure, capture or modification, Native
rechecks its principal, namespace ACL, journal state/revision/fence and target.
Source independently rechecks original Anyvia DataAccess rights, provenance,
deletion/permission watermarks, receiver and fresh Recovery head. Waiting for
Source status or relaying a signed response does not authorize the final
Native writer. The final original writer consumes its authorization exactly
once in its own durable transaction; cancel ACKs and relay ACKs do not prove
use or stop.

Native user and Host receivers may use the namespace subject. Cloud receivers
continue to bind the real service/org/user/namespace and cloud authorization;
the namespace controller remains the original Native caller. Private compiler
projections may bind the namespace subject without an Agent. `native_model`
continues to require the existing real model/Agent route. Ordinary Memory
query/read/review/apply/correct/forget does not imply `model_send`.
