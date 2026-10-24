# Original pairing recovery (Source16 / SDK44, wire 1.24 unchanged)

`@anyvia/contracts/host-integration-pairing-disposition` verifies a closed
`anyvia.host.integration-pairing-disposition/1` public file containing exactly
`format`, the complete original `invite`, the canonical signed `disposition`,
and the matching current Native `publicManifest`. Trust keys come from the
original enrolled Host and Original scope. Imported file keys never become
trust roots. The retained placement verifier checks its Gateway signature and
exact original proposal against the full original invite, without pretending
that an expired invitation is currently admissible.

The Native signer remains responsible for its original atomic absence/fence
proof. An existing approval returns the original approval. Unresolved Owner
confirmation or commit outcome cannot become a negative fact. In particular,
an old expired confirmation is not assumed absent. No new model, Source, task
or execution permission is conveyed by a disposition.

The enrolled Host first verifies both original invitation signatures and the
Native signature. It retains an exclusive local import intent before writing
the exact public completion file. Partial imports keep the same digest. A
negative intent prevents that old invite from entering its approval/profile
path. Missing intent/evidence is quarantined; no credential, profile, socket
probe or Native operation is produced by this import.

The ordinary Owner imports that file into the original setup. Its encrypted
Source16 record retains all same-fence directory observations (at most 16),
including their exact signed bytes. Import needs the current Original Owner
identity, boundary and Recovery; it does not need an active expired grant or a
new UV window. The Original setup/proposal/grant are unchanged. Known negative
facts fence concurrent old completion and queued reservation commits.

After the old grant ends, a separately confirmed new authorization may create
one child. It keeps the original operations, receivers, purposes, namespaces,
call/cost ceilings and exact Native workspace tuple. The new deadline belongs
only to the new grant. Its operation ID, child ID and parent link commit in one
Original transaction before crossing stores. The fresh Native directory is
bound by the signed negative fact. The actual Execution transaction rechecks
the same Original child, owner session/device/authority and Host generation.
Only the exact unprovisioned checkout and inert profile can be rebound; their
IDs, connection, target and Native identity remain unchanged. An existing
approved profile, active attempt, changed target or unknown lookup refuses the
rebind. The rebind audit and metadata update share one Execution transaction.

Lost ACKs retain the child and query its original reservation receipt; no new
operation or child is allocated. The UI reads the durable parent link before
each retry, and binds explicit confirmation to the setup, signed disposition,
complete input template and selected duration. It retains unknown request IDs.
Source16 is a forward reader fence; older readers must refuse it. Migration
does not delete, synthesize, settle or refund old receipts, grants or unknowns.

Native approval, current Original scope/identity/Recovery, a real signed Host
probe, directory approval/activation and Original connection registration
remain separate gates after a child invitation is issued. A timely approved
receipt may be imported after invite expiry only while its original grant is
still valid. Negative evidence never marks execution successful. SDK44 source,
build, installation, physical UI, joint protocol and long soak evidence must
be recorded separately.
