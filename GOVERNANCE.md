# Governance

Anyvia is a public, owner-maintained open-source project licensed under the [Apache License 2.0](LICENSE). Third-party libraries, fonts, and media assets retain their own licenses and notices; see [docs/asset-rights-inventory.json](docs/asset-rights-inventory.json) before redistributing bundled binary assets. Signed release binaries and platform support commitments remain separately authorized by the owner.

Changes use the same reviewable source and evidence regardless of contributor. Preserve wire compatibility, device grants, private message boundaries, durable command receipts and recovery state. Architecture decisions belong in `docs/adr`; current implementation status belongs in the execution record linked from `docs/README.md`.

The repository owner decides product scope, asset rights and supported platform commitments. Contributors propose source changes and reproducible tests. Reviewers must identify the exact candidate reviewed; self-checks are not independent approval. No additional maintainer or backup reviewer has been verified for this foundation effort. The current bus factor is one; do not infer team membership from Git authorship.

Public support and deprecation policy are drafts until approved. The proposed notice window is two stable release cycles and at least 180 days, whichever is later. Security exceptions require an explicit impact and recovery explanation. Existing device compatibility cannot be silently removed during refactoring.

Release requires a clean authorized commit, all applicable required checks, package provenance, verified third-party rights and platform-specific signing/install evidence. Local dirty candidates remain clearly labeled. Do not publish, change branch protection, or rewrite history as part of ordinary local validation.
