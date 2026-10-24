# Plan lease projection — 1.21 candidate

This draft is not a published SDK or product acceptance evidence. Existing
1.20 / SDK34 artifacts remain immutable. The current candidate must be built,
normally installed, independently reviewed and checked by both peers before use.

Every current Plan entity contains `lease: LoopLease | null`. Native projects
the actual retained wire lease from its Original mapping. An unstarted Plan,
or a Plan possessing only a Native Owner lease, returns null. Object revision,
checkpoint revision and lease revision are independent; no receiver may infer
one from another or synthesize a wire lease from local Owner permission.

Ordinary `plan.resume` reuses the exact current lease and checkpoint and
requires Original per-operation user verification. It does not implicitly
renew a lease. Native rechecks current grant, connection, model, scope,
Memory, checkpoint/environment/deletion epoch, user verification and object
CAS at its real writer.

Native rejects a lower lease revision. The same revision is accepted only
when the complete canonical lease is unchanged and still valid. A higher
revision is an explicit renewal: compare the complete old/new lease after
removing only revision, issuedAt and expiresAt; every remaining field must
match. It cannot widen root, grant, authority, workspace, operations, tools,
recipients, Memory, budget or offline policy. Current authority and time
checks still apply. A larger revision alone grants nothing.

The previous frozen 1.20 decoder remains strict for existing history and
drain. Its Plan entity has no lease field. Historical objects retain their
actual version/schema; they are never retagged as 1.21 admission inputs.

Peer coordination on 2026-10-24 identified the absent projection and the
previous Native revision/policy checks. Native reports r271 component checks
covering lower revision, same-revision time extension and higher-revision
budget expansion. These are peer author checks, not installation or joint
execution evidence. Real Native/model execution and 72-hour acceptance remain
unrun at this drafting point.
