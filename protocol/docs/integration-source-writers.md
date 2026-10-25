# Source writer protocol candidate — 1.23

The shared wire describes three independently authorized writers:
`result_export` to an original-approved `external_a2a_client`,
`artifact_produce` to the actual `native_artifact_store`, and `message_persist`
to the actual `native_conversation_store`. A model/capture/read permission is
not transferable to these purposes. Every real writer still requires Original
grants, complete current Native provenance, Source quotas/deletion state,
receiver registration and live final checks. A schema, signature or installed
SDK alone grants no permission. The current Anyvia Original authorizer rejects
these writers until their production lifecycle is implemented.

`results.prepareExport`, `readExport`, `validateExport` and `getExport` are
separate Original commands with distinct stable operation IDs. The prepare
command ID is the durable export journal ID. Its parent digest is derived after
staging; it never appears recursively inside its own intent. Read and validate
retain that exact parent and journal ID. Unknown phases are queried under the
same IDs; a new nonce cannot disguise a replacement of an unknown operation.

The export controller root identifies the actual export journal/revision/fence;
its parent identifies the independent Original read-phase command. Production
and message roots likewise identify their actual writer journals, never the
producer Task or a reservation version. Reservation IDs/revisions remain
separate intent fields. Original prepare-parent expectations must come from the
locally persisted command/effect, not the incoming Native signature itself.

Preparation discovers metadata and the complete graph before opening any body.
It pins actual selected object IDs, ordering, pagination/truncation and current
version domains. Reading obtains independent Source admission, assembles and
persists immutable bytes and signs their receipt. Validation obtains a fresh
nonce-bound observation for the same pending writer/receipt and rechecks every
current Source/Native boundary. Each JSON response or SSE frame/reconnect is an
independent durable writer. Final synchronous guards run after the last await.
A completed socket write proves only the local transport outcome.

An export body is bounded to 524288 bytes per admitted writer. Larger results
need actual scoped pagination/selection; truncation cannot silently change the
prepared selection. Artifact/message reservations are bounded to 10485760 bytes.
Initial production/message intents contain no output digest or self-referential
closedSnapshotDigest. A separate signed admission observation records the real
accepted Source set and complete snapshot before generation/first durable write.
The later commitment records the actual bytes, immutable manifest where
applicable, reservation and observed post-write versions. Unknown filesystem/SQL
outcomes retain the reservation and cannot replay the producer/model.

`conversation` uses the original Session CAS revision. `conversation_body` uses
the persisted M169 context-body generation covering session/message writers,
including direct SQL, deletion and same-ID recreation. Real baseline zero is
allowed only in the context-body version domain; it does not authorize historical
body access. Missing original versions are rejected. Message intent pins both
conversation revisions. The initial user copy may use the observed lifecycle
`not_created` with a null Run; existing user/assistant messages require an actual
Run. A null/erased/unknown Run is not evidence of `not_created`.

Native store IDs and configuration/retention/access revisions come from the
original persisted store authorities. Retention policy is not a destruction
guarantee. Signed admission/commitments are historical facts; receivers still
check current authority, Source status and exact final byte boundaries. SDK40,
its strict history schemas, tarball and receipt/drain behavior remain immutable.
