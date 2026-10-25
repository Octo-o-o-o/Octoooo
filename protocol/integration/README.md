# Integration contract 1.24.0

SDK43 adds the canonical signed `not_approved_fenced` pairing disposition.
It retains the original invitation pins, complete dual signatures and immutable
Native fence. It is negative evidence only. SDK44 adds the public Host envelope
and Source16 Owner recovery path without changing the 1.24 wire schema or 104
operations. The old invitation/grant remain unchanged. A separately confirmed
new Original grant persists one linked child intent before any Execution
reservation rebind, preserving the connection, target, checkout, profile and
Native IDs. Unknown outcomes query that same child. See
`integration-pairing-disposition.md` and `integration-pairing-recovery.md`.

This candidate keeps the previous 100 operations and adds
`results.prepareExport`, `results.readExport`, `results.validateExport` and
`results.getExport`. Result export, artifact production and message persistence
use distinct Source/2 controllers, receivers and purposes. Their journals bind
the actual Original parent and Native writer identity, revision and fence;
reservation revisions belong to a separate domain. Prepared results, body
receipts, nonce-bound final observations and writer admissions do not grant
Source permission or prove a production HTTP/SSE write. See
`integration-source-writers.md`. The current Original writer paths remain
unavailable until their complete production lifecycle is implemented.

The candidate also retains 33 null-workspace Namespace vectors plus 67
rejected execution-domain conversions. The explicit Namespace
operation table grants no capability. Its real Execution resource is bound by
the signed invitation, the Native approval's inviteDigest and short Host2
ticket; workspace tickets reject that resource kind. Use the exported canonical
Namespace tuple/set functions and `assertIntegrationNamespaceTicket` after
normal signature verification against Native's ORIGINAL accepted invitation.
Actual Native ACL/Source checks and replay filtering are still required.
SDK33 adds the signed strong-authentication exchange and scoped Memory read
vectors. SDK34 adds the Native consumer with explicit authority ownership and
the separately retained Recovery floor; SDK33 has no production equivalent of
that entry point. SDK39 / wire1.21 requires a nullable actual wire lease on Plan entities, so ordinary resume can preserve that exact lease rather than infer it from object revision. See `integration-plan-lease.md` in the artifact. SDK40 / wire1.22 adds an Original artifact-operation Source controller with distinct current read and Host transfer uses. Its exact parent, immutable manifest and current Source/Native/Host authorization are required; see `integration-artifact-source.md`. The N−1 wire artifact is the immutable SDK42 / 1.23 tarball and strict decoder, including every original runtime export and its Namespace, strong-authentication and Plan vectors. Earlier archives retain their original bytes. The current candidate does not establish Native installation, joint execution or 72-hour acceptance.

The producer runtime is a small ES module adapter over an exactly pinned normal
npm dependency. Run `npm ci --ignore-scripts` in the artifact directory before
`node validate.mjs`; copy its tarballs, package.json and package-lock.json, never
node_modules. A consuming application may install the exact current tarball as
`@anyvia/contracts`; the adapter checks its package and wire version at startup.
The N−1 adapter uses the original frozen tarball under a separate npm alias and
its original schema/fixtures. The old artifact bytes remain unchanged. This
clock repair preserves frozen previous packages and their strict decoders.

`memory.compilerGet` is a separate scoped command. Its result carries the
original Native signed `octodesk.native.memory-compiler-state/1` envelope,
including current contract/schema pins, Source-owned persisted request nonce,
actual compiler ID/revision even when revoked, original Source registration
ID/revision, exact receiver binding, connection and instance identity. An active
registration must match its top-level ID/revision; revoked observations retain
those minimal identities with null registration/binding. The paired Native
instance key signs the full current envelope. This observation does not create
a Source data grant, approve an incoming compiler, or prove an engine write.
When compilerGet was introduced in 1.18, its N−1 decoder was the original
1.17 SDK29 tarball. That historical archive remains immutable; substituting
its old version pins cannot enable the command.

The ordinary Gateway Source endpoint is an internal mTLS Host binding at
`POST /v1/execution/host/integration/memory-source`. Its JSON body is the exact
signed `memory-source-request/2`, and its response is the exact original
`memory-source-response/2`. Host enrollment is not Source permission. The
Gateway rechecks the original Personal link, scope, recipient, data context,
dedicated Source key, Native policy and independent Recovery head; the final
Execution transaction checks the current actor/device/generation and Host
profile. Source metadata is durable before the response leaves.

The Host carries metadata through a separate encrypted FULL-commit queue in
its existing database. A complete page and its cursor commit together; Native
tombstones and payload expiry remove private caches while retaining minimal
business identities/digests. An unknown response preserves the original ID.
The queue never sends a cached proof without another successful current
Source check. These transport components do not establish Native compiler
trust, bodyless proposal preparation, real engine injection or joint product
acceptance; those retain separate required gates.

Native source requests use the original instance key; original cloud Memory
uses require a separately registered cloud processor key and original session
authorization. Signed poll pages preserve contiguous outbox sequence and explicit
tombstones. Responses bind the original durable business snapshot and recipient
revision. The original Native database persists a response before ACK; that ACK
does not prove engine injection or completion. A receiving engine still performs
its own fresh source-status exchange immediately before the actual boundary.
The complete ordered Native lineage object binds the actual native entity and
every original edge (local-owned edges omit body/title); its digest is
`integrationDigest(completeNativeLineage)`. Every foreign edge must exactly match
one dependency/proof. The actual Native producer/reader must derive and recheck
that full snapshot from its original database; this helper cannot establish DB
authenticity. Every current envelope and original approval uses the exact
current schema pin. An old schema is usable only through its original decoder.
Anyvia-owned packet entries carry `sourceAccessRef`, an opaque durable source
handle resolved back to current original DataAccess grants for the actual B/use;
it is not a grant ID or permission. Native-owned entries use null and retain
their original Native authorization path. `deliveryId` remains the original
persisted per-entry delivery identity, never a replacement packet/grant ID.
Old foreign packets missing the handle need explicit original authorization and
a newly controlled packet; historical receipt decoding does not promote them.

Memory source status consumers construct `IntegrationMemorySourceStatusExchange`
with the original proposal-bound proof, send its copied `request` to the trusted
registration endpoint, and immediately call `verify(status, originalTrust)`.
The exchange generates an unpredictable request ID and nonce, captures local
wall and monotonic clocks, and consumes any response attempt once. Each read,
review and commit boundary requires a new original authorization check. This
helper does not grant transport or source access and must not become a cache.

Freshness uses the signed nonce, proof digest and the maximum of both local
elapsed intervals, strictly less than the signed status TTL. A paused monotonic
clock across suspend cannot conceal an expired wall interval. Rollback, invalid
clock values and reaching the TTL fail closed. Absolute key/proof/grant expiry
also requires an independent local clock: the permitted source-clock uncertainty
is explicitly bounded to 5000ms. Expiry is checked against local response time
plus that uncertainty, shortening validity instead of extending expiry. A key
must already be valid at local response time minus that uncertainty. This
applies independently to both the status signer and the proof signer, including
two separately registered keys during rotation. The signed
source check cannot predate local request time minus uncertainty, and its issue
time cannot exceed local response time plus uncertainty. Greater drift fails
closed and requires clock repair. Source/recovery observations and proof
dependencies retain their original authority-clock relationships. A fresh nonce
alone never permits an expired key to backdate its own authorization.
`verifyIntegrationMemorySourceStatus` now takes an explicit three-field local
observation for deterministic vectors. Its old two-number call is refused.
The independent-clock and suspension vectors are protocol evidence only.
Frozen 1.12.1 retains its consumer FAIL for a future proof key hidden behind an
already valid status key. Its original decoder is for historical receipts and
drain only; it must not authorize new source disclosures. The new two-key vector
keeps that failure reproducible and requires conservative validity for both.

Every receipt includes `operationUsage`, charged only to that original business
operationId. Entity usage remains the object's cumulative usage and must not be
charged again for get, pause, cancel, or other controls. Native run/iteration/plan
step billing belongs to the operation that started or carries that work's budget.
Only native observed cost with billingFinal=true and its evidenceDigest settles
the operation's reserved cost. Unknown delivery or billing remains reserved;
missing facts never become zero. Rejected work has verified observed cost zero.
Known controls with no model execution also report verified zero for that command,
without changing the original run's accounting or asserting it has stopped.
The minimal original-operation query preserves operationUsage and native IDs but
does not disclose content. Reading a successful command is distinct from the
referenced object's current execution state. Previous 1.10.0 remains frozen.

Schedule `scopeGrantRef` and loop lease `grantRef` refer to the original Personal
parent integration-scope grant signed in pairing. The enclosing command's
`grantRef` is its individual original Personal Dispatch child grant. Native
workspace scopeAuthorizationId remains a separate opaque native authorization,
resolved and revalidated by the approved canonical workspace mapping; a picker
nonce is never a long-lived grant.

Every schedule template includes `trustedTemplateId:string|null`. Event triggers
require a non-null native registered trusted template compatible with that source.
The existing native template and context-reference compiler owns its instructions;
external template input or event body cannot substitute executable instructions.
Time schedules may use null. Unsupported source/template combinations reject.
`cause.trusted_event.sourceWatermark` is the original source's decimal sequence,
bound to source and stable ruleId. Persist it before handoff and compare with the
definition's effectiveWatermark on each new admission. Editing takes effect at
that durable source boundary; a restored pending event without its original
causal evidence must not execute. Event identity remains source+ruleId+eventId,
independent of revision. The golden scheduleEvents vectors include both definition
and occurrence. Previous draft 1.9.0 is frozen with its own strict decoder; new
writes cannot downgrade these fields. There is still no previous production
integration release.

`resultDigest` is required: the canonical digest of the original non-null result,
or null when that revision never had one. Minimal queries and erasure can set
result=null while preserving its original resultDigest. Non-null results must
match it. `integrationReceiptDigest` hashes every receipt field except result
and reason, retaining resultDigest and operationUsage. Same-revision full/minimal
views therefore have one identity; changing resultDigest or any identity, usage,
native ID, state, receivedAt or evidence field needs a new native revision.
Native responses remain signed in full. Reason/result content may be removed
without erasing the operation's replay fence or accounting evidence.

Memory tombstone and permission invalidation requests/entities carry the full
original `namespace` with opaque namespaceId and owner identity. It is required
and non-null for entityType/objectType=memory, and null for other objects. Keys
for records and deletion fences include that full namespace plus recordId;
identical recordIds in different namespaces are different objects. Namespace
deletion epochs remain separate from the event/connection recovery floor.
Invalidate controlled projection history and staged snapshots as well as the
visible record; rebuild uncertain derivatives from a fresh authorized snapshot.
The original native authority must also invalidate its affected context lineage.

Every numeric budget maximum is an actual maximum: the string `0` is zero
allowance, never an unlimited sentinel. New model iterations needing tokens or
cost cannot use zero allowance, and maxToolCalls=0 permits no tools. A provider
unable to enforce requested hard limits refuses them. A human's unlimited cost
authorization does not remove the soak runner's finite resource guards.
`artifacts.manifest` returns kind=list plus cursor, including the single-ID case.

`task.append` and `session.append` require an explicit budget for the new model
work, including queued input and checkpoint continuation. It is reserved by the
original Execution effect and rechecked on actual admission. `session.bind`
binds/observes the existing object and starts no model execution or automatic
takeover of local work. Any later model execution requires append plus its
explicit budget. Steer is restricted to the already authorized current run and
cannot enlarge its original budget or start a new model iteration.

`task.history`, `session.history`, `loop.iterations`, `loop.checkpoints`,
`schedule.history`, `schedule.missed` and `artifacts.manifest` require strict
`{cursor: string | null, limit: 1..100}`. Start with null and follow the returned
history/list cursor until null; a short page is not an end marker. Each cursor
binds a fixed source revision, original actor/connection/target and current
visibility/Memory lineage. Revalidate those permissions on every page; forget or
revocation invalidates the captured snapshot. The native provider bounds pages
by actual encoded bytes as well as count to fit its transport frame, without
discarding the remaining authorized history. A stale cursor requires a new
authorized snapshot, never a new execution of an earlier business operation.

`replication.recoveryStatus` carries a fresh Recovery Authority read and explicit
source namespace heads. The two scalar minimum epochs are connection recovery
floors; they must never be compared with all namespaces' record epochs. A record
reference uses its original namespace's current deletion head at preparation and
again at real engine injection. Namespace `permissionEpoch` is the source's
visibility/permission head, separate from connection revocation. Every namespace
used must be covered; missing, regressed or older than 60 seconds closes injection
and new-iteration admission. Host polls the original authorities at least every
20 seconds while authorized work is active. Cached business backups are not fresh
authority evidence. `recordsDigest` hashes the complete verified RA read; the
authenticated short command binds that evidence to the connection and recipient.

`schedule.transferPrepare.sourceBoundary` is required and non-null for from=anyvia: the Anyvia source has durably blocked new triggers and drained existing pending/unknown occurrences, and supplies its exact scheduledThrough/eventWatermark/sourceRevision. For from=octodesk it is null and the native source reads its own durable boundaries. Prepare blocks new native occurrence admissions. Fence combines those source boundaries with the native occurrence-ledger watermark after resolving all running/unknown work. Commit/activate must match that same full tuple and original source revision. A transfer never invents a scan boundary from last-fired time. The previous frozen 1.4 candidate is included with its own strict decoder and vectors for receipt/drain compatibility checks; it cannot admit new 1.5 commands missing the source boundary.

Schedules dispatch real occurrences through `schedule.fireOccurrence`, including immutable occurrenceId, authority/epoch, source schedule revision, scheduledAt/expiry and time/event/replay cause. Editing a definition does not change an already admitted occurrence. Manual replay carries a separately authorized replayIntentId. Imported OctoDesk references do not enable an Anyvia timer. A transfer fence binds exactly `{scheduleId,transferId,from,to,previousEpoch,nextEpoch,scheduledThrough,eventWatermark,watermark,sourceRevision,unresolvedOperationIds}`. `scheduledThrough` is the UTC scanned-through instant, `eventWatermark` the original source sequence, and `watermark` the native occurrence ledger sequence; they are distinct boundaries. A safe fence has no unresolved/active operations, opposite authorities and nextEpoch=previousEpoch+1. The shared helper hashes only those named fields. Registry CAS uses `integrationScheduleRegistryDigest(fence,fenceReceiptDigest)`. Commit and activate echo the full tuple, transferId and ledger watermark; expectedEpoch is previousEpoch for both, so activation can CAS the still fenced old target epoch to nextEpoch. Activation resumes from those exact scan/event boundaries after checking the live registry, not from a guessed current time. A digest is evidence integrity, not authority: the original authenticated Personal grant, old authority drain and registry CAS still authorize the transition. Unknown or missing evidence keeps both sides fenced.

`artifacts.patch` requires either a bounded inline UTF-8 unified diff or an authorized registered artifact reference (whole_file or unified_diff_utf8). patchDigest is the exact source bytes digest; baseDigest protects the current destination, including human edits. Original handler approval and path/symlink/CAS checks remain mandatory. `artifacts.deliveryReceipt` records authenticated `recipient_verified` with native artifact ID/revision/digest, verified byte count and receiver receipt digest. Sending the last chunk is not delivery evidence. A read response may contain fewer bytes than requested to respect the bounded transport frame; resume at actual verified bytes.

Pairing approval is a portable public signed artifact (`pairing-approval.schema.json`), not a new permission. The invite adds receivers/purposes and maxGrantExpiresAt derived from original Personal permission. Invite expiresAt is only its approval deadline. Native grantExpiresAt is separate and cannot exceed that maximum or the live original permission. Native UI defaults to one day, caps at ninety days, and may shorten both. Approval contains the full fixed identities, inviteDigest (hash of the entire dual-signed invite), public instance SPKI, credentialId, grantRef, grantExpiresAt/approvedAt, granted subset arrays and their scopeDigest, bindingDigest and instance proof. Digest helpers use exactly the named keys in the exported functions; arrays preserve wire order. Proof signs canonical bytes of the whole approval excluding proof. Verify helpers require externally pinned keys, bind invite and scope subsets, and reject widened deadlines/subjects. They do not create or renew an original Personal grant. A native approval made before invite expiry may be reimported later while its original authorization remains live. Fixture pairing keys are public synthetic test context only; its declared fixturesDigest is a synthetic signing context to avoid a signature/hash self-reference and is not an installation manifest.

`connection.discovery` returns a bounded `catalog` result, separate from the capability negotiation manifest. Its optional cursor/limit paginate native workspaces, agents and skills after original ACL filtering. Each entry has its native opaque ID/name/source/revision and independent supported/enabled/authorized/ready flags, plus a bounded reason and reasonCode. Ready requires the first three flags and a null reasonCode. Missing account/model/provider configuration is represented by null, never a synthetic ID. Workspace canonicalIdentity is still pinned. Unauthorized titles/counts are omitted by the source authority; the flags never authorize disclosure themselves. Capability manifest workspaces remain fully configured bound execution targets. Catalog fixture resources are synthetic protocol vectors, not observed product state.

`requiredIntegrationExtensions(command)` defines the shared mandatory negotiation set: durable-control for commands except probe/health/discovery/operation.get, execution-control for task/session/plan/loop/approval/artifacts/usage, schedules for schedule operations, event-recovery for events/snapshot, memory-provenance for Memory operations or any payload carrying a nonempty Memory packet list or packet. A missing required URI rejects before business transmission; it never strips constraints. Instance signatures do not authorize another tenant/connection's events, snapshots, or operation receipts.

This is a private protocol candidate. `node validate.mjs` checks actual hashes and every fixed request vector without repository dependencies. It does not run an Agent or establish joint acceptance. Install the tarball with `npm install --ignore-scripts <tarball>` for `@anyvia/contracts/integration` and `@anyvia/contracts/integration-digest` exports. Protocol, package, SDK and executable versions are independent.

Schema IDs use `https://anyvia.octoooo.com/spec/integration/1.1`; extension URIs remain under `https://anyvia.octoooo.com/spec/integration/1/extensions/<name>/v1`. These identifiers are reserved by this project; this artifact supplies their specification and does not assert that the URLs have been published. Each of durable-control, execution-control, schedules, memory-provenance, event-recovery has its own URI. Advanced operations require the matching URI plus durable-control. Missing negotiation rejects the operation without dropping constraints.

Canonical JSON is the existing strict `canonicalHost` encoding: sorted object keys, UTF-8, no lone surrogate, negative zero, unsafe integer, sparse array or non-JSON object. `integrationPayloadDigest` binds operation, payload, target, identity, connection/authority epochs, revision and original grant. RPC request IDs, trace and deadline do not change business identity. Persist the operation before submitting. Same identity and digest returns its existing receipt. Unknown outcomes only reconcile the existing operation; they are never replay permission.

Local transport is NDJSON on the existing protected OctoDesk socket with a separate `anyvia-integration` profile. Request schema is `ipc.schema.json`. Every request has a fresh nonce, issuedAt, scoped credential ID and an Ed25519 proof over canonical request without `proof`. The private key stays in Host. Provider persists replay protection, derives principal/binding from approved pairing, verifies the fixed instance/host/workspace/scope/epochs, and expires/revokes credentials. The human-cli token is never used by this profile. No arbitrary method/URL tunnel exists. Maximum request/response is 1 MiB; deadline is 10 seconds. Response is `{protocol,requestId,requestNonce,result,error,proof}`; error is null or `{code,message}`. Provider signs canonical response without proof using the pinned instance Ed25519 key. Host verifies that signature, request ID and nonce before interpreting any result. `command` body is `{command,signedTicket}`, with a Gateway Ed25519 Host2 ticket. `queryOperation` body is only `{connectionId,connectionEpoch,tenantId,actorId,operationId,payloadDigest}`; it cannot disclose forgotten payload or create work. Events/snapshot use their explicit schemas; ACK uses stream identity and durable sequence. Pairing approval and private key provisioning occur through product UI on each authority, outside this business IPC interface. `pairing-invite.schema.json` fixes all approved identities, keys, grant/scopes and expiry. Gateway and Host sign canonical invite excluding gatewayProof and hostProof. Key fingerprints are SHA256 of DER SPKI. Native approval rechecks both instance/Host fingerprints and the exact invite; no self-asserted local-user principal is accepted.

Host2 tickets use `base64url(canonical({kid,ticket})).base64url(Ed25519 signature over first segment bytes)`. Issuers are explicitly pinned. Ticket2 is a short admission proof (maximum 10 seconds); it does not extend execution-task lifetime. Long loop root leases remain separate, scoped and bounded. `commandDigest=integrationDigest(command)` binds the complete command. `bindingDigest=integrationBindingDigest(command)` fixes protocolVersion, contractVersion, schemaDigest, tenantId, actorId, deviceId, hostId, octodeskInstanceId, connectionId, connectionEpoch, workspaceId, objectId, expectedRevision, authorityEpoch and grantRef. Golden bindingVectors provide exact canonical results for every operation. Gateway/Host compare all ticket identities and revalidate original Personal permission at the final handoff. Host v1 remains strict and unchanged. Unknown majors reject.

Memory packets contain bounded entries paired one-to-one with the fixed record references. `integrationContentDigest(content)` is SHA256 of exact UTF-8 content bytes. `memoryPacketDigest` hashes the whole packet excluding its contentDigest field. `assertMemoryPacket` checks digest, revision, recipient/purpose/location/expiry/deletion epoch and explicit host/model transfer flags. Entries bind deliveryId and original authorizationRef; these are references to live original permissions, not self-granting booleans. The source authority and actual engine must recheck original ACLs at send/injection. Prepared is not used. Forget invalidates these packets and all controlled derivatives/continuations; the metadata query cannot reintroduce their text. The normalized `fixturesDigest` is `integrationFixturesDigest` over parsed fixture files with only golden.capabilities.fixturesDigest replaced by SELF_REFERENCE_EXCLUDED. Per-file fixtureHashes still verify every exact byte, including that field.

Receipt accepted means durable inbox, never native success. Native IDs remain distinct. Pause/cancel is not confirmed stopped until native safe-point/terminal evidence. A2A final Task stays final; continuation creates a new Task. MCP Task TTL never removes business receipts/replay fences. Source observations never grant execution. Hard budgets require native enforcement evidence; Memory used requires engine injection evidence. Namespace IDs stay opaque, with local→local_user, account→account_user, department→department, org→organization label mapping. Snapshots replace only after all pages/hash/watermark/permission checks and cannot override tombstones.

There is no previous production integration release. The first 1.0.0 draft is retained with its original hashes and four review findings. New code rejects that draft's write schema rather than silently downgrading required constraints; existing receipts remain reconciliation data. Manifest records no published production release and separately identifies the included strict N−1 draft tarball. Existing Host1 compatibility is separately tested. A real previous integration release is required for the corresponding production part of J21/P08; draft rejection is not that acceptance.

`reference-peer.mjs` is a signed-request/reply, durable-idempotency development peer. It always rejects native work with REFERENCE_PEER_NO_NATIVE_EXECUTION; its conformance cannot count as OctoDesk execution or joint acceptance. Supply a private development config with hostPublicKey, instanceSigningKeyFile, credentialId, connectionId, hostId and fixed capability manifest, plus a private journal path. It never reads provider accounts, model keys or product databases.

Task/session entity checkpoint is a real native safe point or null. Pending or unknown tool effects cannot produce it. Read get/history on the original object; terminal A2A tasks require a new task with continuationOf and retain the original native context lineage.
# Memory source proofs

`@anyvia/contracts/integration-memory-source` is a Node-only export. The source
proof, fresh-status request/response and operator-registration JSON Schemas are
included with the same package and schema digest as the command contracts.
These types do not create a source grant, a namespace ACL or an operator trust
registration. A proof cannot register its own key, endpoint or recipient.

The format-1 proof is retained for strict compatibility. It is not the
format-2 actual-subject authorization or a metadata preflight. Never call the
legacy diff-taking cloud prepare API with foreign-source content to obtain an
ID. Use the lifecycle flow below. Preserve the original authority's actual
`serviceInstanceId/orgId/userId/namespaceId`, proposal ID, prepared base revision
`1`, clientRequestId, preparedPayloadDigest, contentDigest, sourceSetDigest and
expiry. Keep these values after a submit advances the native row to revision 2.
Query unknown outcomes by that original ID/key; TTL never releases the key.

`proposalContentDigest` is the native `contentDigest` over canonical full diff
excluding top-level sources. `sourceSetDigest` is the native digest over its
original sources array. Treat both as opaque prepare results. The source record
has a separate contentDigest and sourceRefDigest. Do not substitute a body-text
hash, a record-set hash or client-invented native proposal identity.

Each external native source edge has a `nativeSource.sourceId` and edgeDigest
over the complete original edge. The original prepared row supplies the expected
edges. After signature checks, call `assertIntegrationMemorySourceCoverage` to
reject missing, extra, duplicate or substituted edges and duplicate records.
Keep ordinary native source edges and their existing checks; do not remove them
to make external-source verification pass.

The original namespace/operator registry supplies the registration, public-key
pins, HTTPS status endpoint, client mTLS identity, exact recipients/namespaces,
purposes/locations and rights. It grants no target propose/review/apply permission.
Every source authorization reference must come from its original source authority.
Host transfer, model send, capture, review and forget are distinct permissions.

For final submit and later review/apply, fetch fresh status with a new nonce and
requestId. Bind the complete proof digest. Verify the response signature, current
registration/key, elapsed request window (at most 30 seconds), source namespace
head and independently verified recovery head. The producer must read its actual
source grants, current record and Recovery Authority during that check; a cached
or unavailable authority cannot generate authorized status. The consumer still
rechecks the original target ACL, revision and native prepared identity.

Unauthorized status contains only `not_authorized` and the signed request
envelope. It contains no source head, titles or counts. Neither prepared nor
authorized status proves engine injection, active Memory application or model
causal use. The public vectors are wire fixtures and do not establish native or
joint acceptance.

# Memory lifecycle and actual recipients (1.13)

`@anyvia/contracts/integration-memory-lifecycle` is a Node-only entry. The five
proposal commands are `memory.resolveProposalTarget`, `memory.compileProposal`,
`memory.prepareProposal`, `memory.submitPreparedProposal` and
`memory.getPreparedProposal`. Compilation accepts only a reference to an original
pending proposal (exact revision/diff digest) or a real run's registered artifact.
It does not accept caller diff/action/source edges. Original capture/Tasks/
Artifacts must resolve the complete immutable input and known lineage. Local
pending ID, durable compilation reference and real cloud proposal ID are distinct.
`memory.resolveRecipients` is the separate scope-filtered Host/model/user receiver
directory. A catalogue entry or installed model is not a registered receiver.

The compiler signs the complete original edge coverage and original native three
digest domains. Source authority verifies that original compiler registration and
every original source grant before issuing a content-free `sourcePreflight`.
No source IDs, titles, counts, lineage or bodies leave for the cloud before that
preflight. The original cloud `source_digest_only_v1` branch reserves its own
UUID/revision1 with absent body. Legacy diff prepare/three-field submit cannot
select this branch. Query the same original key/ID after any unknown outcome.

`verifyIntegrationMemorySourcePreparation` verifies digest-only scalar claims
against the original authenticated cloud recipient. Final source proofs bind the
returned real UUID/preparedRevision1 and the signed original compilation. A's
preparation target remains immutable; actual reader/reviewer B is a separate
subject with a separate original source grant. Query, read, Host transfer, model
send, capture, review, apply and forget are separate uses. A partial metadata grant
cannot expose a whole dependent record. Forget metadata does not authorize reading
deleted source content or deleting unrelated original files/mail.

Operator registration pins actual instance/principal/workspace/agent, exact Host
identity or native model/route/config and non-secret credential revision, original
endpoint binding, location policy and configuration epoch. Native model fingerprint
is its opaque composite string; native endpointBinding retains raw64hex encoding.
Unknown configuration/credential revisions or processing location fail closed for
active use. Never infer processing location from a provider domain or packet flag.

`authorizeIntegrationMemorySourceUse` performs a receiver-owned fresh nonce and
local wall/monotonic exchange against the fixed registered endpoint. Recheck
original native ACL/identity/consent/config before and after every await. Do this
before each read/review/apply/Host transfer/provider send/retry/fallback/resume;
a post-send receipt cannot authorize earlier bytes. `freshSourceStatuses` carried
in metadata are transport evidence only. The accepting service must do its own
exchange. `verifyIntegrationMemorySourceSubmissionAuthorization` checks the signed
full compilation and every source with its own fresh exchanges. Its output only
qualifies for the original service's durable body permit (at most15s); it is not
a grant, permit, proposal decision or engine-use receipt. The original body gate
must revalidate before JSON/body processing and atomically consume its permit with
the original row CAS. Waiting for a commit fence can expire the exchange; query
unknown instead of minting a new operation/UUID. The helpers do not implement that
native storage/engine boundary by themselves. Native and joint acceptance remain
separate from these public synthetic wire vectors.


## Closed private Memory source profile

The 1.15 authoring candidate adds `anyvia.integration.memory-source-exchange/2`. Its strict private request/response/poll/page and Native/cloud-owned durable ACK use own-authority projections. The original Native full reader, actual use/recipient digest, complete coverage, current registration and receiving caller nonce checks remain mandatory. A signature or a caller expected list does not prove the original graph. Legacy v1 source transport cannot satisfy this profile. Registration /3 chooses a real HTTPS endpoint or the fixed Host outbox; no placeholder listener is implied.

Compiler-signed `memory-private-preparation` is authorized opaque metadata for the original cloud bodyless reserve. Its cloud receiver must perform its own fresh source exchanges. It is not a body permit, engine-used receipt, review decision or execution grant. `verifyIntegrationMemoryPrivateCleanupAck` only verifies an exact accepted original journal pair after expiry/revocation; it never admits work or clears business idempotency receipts.

The artifact bundles the detailed `source-authority-profile.md`. Runtime producer/registry/UI and real Native acceptance are separate unresolved engineering. The previous SDK23 / 1.14 candidate is preserved with its original strict schemas and tarball.

## Strong authentication and workspace read

The 1.20 / SDK33 candidate includes integration-strong-authentication.md, separate signed UV request/proof/status/page/ACK DTOs, and all 14 sensitive-operation vectors. Native admission requires original transactional once-consumption; a verifier, transport ACK or cached proof is not execution. Workspace compiler read vectors preserve the separate later model_send authority. Both remain subject to installation and joint gates.
