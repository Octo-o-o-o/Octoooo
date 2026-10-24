# Standalone artifact Source boundary — retained 1.22 profile

The artifact-operation protocol was applied and frozen in SDK40/wire1.22.
SDK39/1.21 and SDK40/1.22 artifacts remain immutable. This profile does not
enable Native14, constitute Source permission, prove a database snapshot, or
establish real Native/engine/installation/joint acceptance. The new writer
contracts are described separately in integration-source-writers.md.

`anyvia_artifact_operation` describes the real Original IntegrationJournal
operation (connection/principal/operation identity, revision and fence), its
retained verifiedDispatch parent and actual workspace. It never borrows the
producer Task as the current consumer. Its root method is artifacts.manifest,
artifacts.read or artifacts.patch; lease is null. The original command digest
and binding digest retain the real payload and its scope, including byte range.

The artifact must already have an immutable manifest, produced at the original
producer's final artifact registration writer under that producer's actual
Source context. If the first manifest lookup would need body bytes to compute
digest, this branch refuses it. Reading bytes first and then claiming that the
new digest was authorized is prohibited. The producer writer remains a required
separate implementation, not inferred from an exported manifest.

For a task/list manifest response, each artifact's actual read and Host transfer
has a distinct original durable useOperationId with its own closed snapshot.
All retain the same real Original parent/root operation; no synthetic child
command is created. Every current foreign ancestor is discovered from original
metadata before any body is opened. One tainted later ancestor rejects the
whole unapproved read; an earlier clean ancestor must not be opened first.

`original_dispatch` has resultDigest null and is subject to the real current
claim/fence/lease/deadline checks. `completed_receipt_read` requires the original
completed receipt's actual resultDigest; it authorizes no execution and must
not reopen the expired deadline or replay the original operation. It still
requires current principal, connection epoch, grant, workspace canonical path,
scopeAuthorization revision, immutable artifact/version/producer identity,
complete current lineage, namespace ACL/epochs/expiry and original Source rights.

Only independent read and host_transfer uses are supported by this branch.
Workspace native_user/read and native_host/host_transfer registrations must be
real Native operator-approved registrations; namespace receivers or model_send
records cannot be relabeled. The existing SDK34 receiver codec already permits
native(workspace)+native_host, but that shape does not implement registration.
Original Host key fingerprint, connection epoch, Host and device must remain
current at the final writer/disclosure. Each use has its own once journal,
source proof and fresh receiving nonce/status. Unknown retains its original
identity and reservation. Source status cannot create or renew business scope.

The full snapshot remains private. Each Source receives only its actual route's
complete dependencies plus the exact artifact/controller binding, never other
Source bodies or the private commitment nonce. The same real controller is
retained on status requests; source body or result delivery is not inferred
from accepted relay ACKs. Native final synchronous checks and reader disposal
remain required even when all protocol helpers succeed.

For this standalone Original artifact branch, `read` requires the current
`native_user` receiver. `host_transfer` requires `native_host` and exact
hostId/deviceId/connectionId/connectionEpoch/Native instance equality with
parent A.commandBinding. These are the destination Host's identities, never
Source B's transport connection. Installation and current Host public key are
verified from actual receiver registration at the final writer; the request
cannot register a Host. A different destination needs a separately authorized
Original operation; relabeling this operation or reusing the producer grant
does not create it. The parent Native instance must equal the current signing
Native instance, even when Source transport B uses another connection.
