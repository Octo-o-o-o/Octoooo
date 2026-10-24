# Original strong authentication exchange (1.20 authoring candidate)

This is the SDK33 wire and Anyvia producer/carrier contract. It is not evidence of a Native installation, real UV ceremony, engine execution or joint acceptance. SDK32 / 1.19.0-candidate.2 and all earlier tarballs remain immutable.

The 14 sensitive operations retain their existing fail-closed admission requirement. A strongAuthRef, current transport ticket, signed Native approval, or Owner login is not a UV proof. The Original Anyvia operation challenge must already have a cryptographically verified WebAuthn UV ceremony and be consumed by the same Original dispatch. The wire producer reopens that Original encrypted challenge, original scope and persistent final command. It binds the input digest, full command digest, payload digest, original scope grant separately from the final child execution grant, owner link, Native-signed owner mapping, authority/vault/restriction watermarks and independent Recovery observation.

Native records its challenge before sending it. The owner-mapping is a historical Native identity fact signed by the pinned instance key, bound to the original invite and approval scope; it does not grant current rights. Native opaque principal identifiers, including slashes and Unicode, remain Native identifiers. Native must derive mapping/principal/confirmation from its original user and pairing records, not from a caller's asserted actor.

The strongRequests and strongResponse are independent authenticated IPC methods. Host opens and probes the exact socket before sending metadata. The former accepts strong-poll, returning a Native-signed strong-page; the latter carries the exact signed Gateway strong-response and returns a Native-signed strong-ack. A page has a continuous sequence and request or tombstone entries. Tombstones bind the complete signed request digest and retain acknowledged/expired/revoked identities without rehydrating private payloads. Cursor and all page members commit in one Host transaction. An ACK means the original Native decision was persisted; it is never an execution, provider-use or terminal task receipt.

Host's separate strong worker uses its own additive encrypted journal in the original Host database. It posts to the mTLS route /v1/execution/host/integration/strong-authentication. This worker is independent of the command and Source workers so an awaiting command cannot block its own UV response. Every retry first rechecks the same original request through Gateway. It never sends a cached proof after a failed fresh check. Request/response bytes are removed on expiry or a terminal receipt while non-replayable identity digests remain.

Gateway persists proof and response on the original consumed challenge before any successful transport write. An identical Native challenge returns the same signed bytes and original expiry; changed content with the same ID conflicts. A second admission challenge cannot replace an unknown first admission. Execution-stage status uses a separately persisted phase=execution challenge referencing that exact consumed proof; it does not authorize a second consumption. Requests and proofs last at most 120 seconds, responses at most 30 seconds, with a 5-second uncertainty margin. The Native verifier also requires the same boot and less than 10 seconds measured wall/monotonic response delay. Do not extend a ceremony or generate a new operation to bypass expiry/unknown.

Native must verify the signed response against its current original issuer registration and exact trusted binding. The verifier returns evidence only. Native must re-read connection/scope/mapping/Recovery/challenge state and consume the proof exactly once in the same original SQLite transaction that accepts the command. There must be no asynchronous wait inside that transaction. Rollback also rolls back proof consumption. After an unknown commit, query the original journal; do not issue another admission nonce or effect. At execution, query current status for the same proof and recheck the actual original boundary immediately before work.

Anyvia's final response writer revalidates current Original authority and Execution identity synchronously after the last asynchronous check. Peer implementation of the original Native transaction, issuer registry, status challenge, restart recovery and real user authentication remains separately required. Public synthetic vectors cover all 14 operation bindings and signed substitutions; they cannot close those product acceptance requirements.

## Workspace Memory read before compilation

### SDK34 Native verifier authority split (wire unchanged)

`verifyIntegrationStrongResponseForNative` takes the original verified command,
decoded original Host2 ticket, accepted approval, pinned Native key and current
Gateway issuer registration. It independently reconstructs every Native-known
binding field: the dispatch ID comes from `ticket.origin.id`, the child grant
from the command, and the parent scope grant from the original approval. Never
pass the entire response binding as an expected binding.

Only scopeGrantRevision, scopeDigest, ownerLinkDigest, authorityEpoch, vaultGeneration and
restrictionSequence are Anyvia-owned assertions. The consumer verifies both
Gateway signatures before accepting those fields and retains the full strict
binding/current/proof checks. This authorityEpoch belongs to the Original
Personal vault; the command/ticket authorityEpoch belongs to Execution and
is checked separately. They must not be equated. It requires a separate original Native Recovery
row, installed by another previously verified Gateway Recovery command. That
row supplies a pinned authority fingerprint, minimum sequence/digest and its
verifiedAt; both verification and observedAt must remain within 60 seconds.
The new response cannot roll back that head or fork its digest at equal sequence.
This is Gateway-attested independent Recovery observation, not Native direct
verification of a Recovery authority signature.

Native still rechecks current command admission, ticket validity, connection,
issuer, native user, scope, Recovery row and nonce immediately before the atomic
original journal.accept/proof-once-consume transaction. The SDK result grants
no right and performs no persistence. Missing Original Recovery state remains
fail-closed. SDK33 candidate.2 is immutable and lacks this production consumer
entry point; its successful synthetic codec tests do not resolve that gap.

At later execution, the original Host2 ticket may be historical only when the
Native original journal proves that this exact command was accepted and this
exact proof was consumed atomically while that ticket was valid. A decoded
ticket, signed response, or SDK verifier result alone does not prove this
durable admission fact. Execution still requires the current command deadline,
connection, scope, issuer, Native user, independent Recovery head and fresh
execution-phase status response. Its separately persisted challenge ID and
nonce refer to the original consumed proof ID and digest; the admission nonce
and accepted operation remain unchanged. An unknown admission is query-only.
This clarifies the existing wire; it does not renew a ticket or UV ceremony.

The existing Source/2 receiver supports a separately approved native_user binding with a complete native workspace/principal/scope subject and uses=['read'], at an explicitly approved native processing location. The original durable compilation identity/revision exists before the first task/history body read and is the nativeEntity for this use; it is not a fabricated provider attempt. The read source grant and receiver registration are independent of the model receiver. The later model_send must bind its actual final provider request/attempt and exact model receiver. The memoryWorkspaceRead vectors accept the workspace read and reject reusing it for model send. Actual original readers and compiled-context invalidation remain product responsibilities.
