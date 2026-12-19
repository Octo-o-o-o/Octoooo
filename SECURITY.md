# Security reporting

Do not post credentials, recordings, private transcripts, device tokens, databases or exploitable deployment details in public issues. Report security vulnerabilities privately to `octoooo@octoooo.com` (or via GitHub Private Vulnerability Reporting if enabled on the repository). Response times are best-effort for an owner-maintained project.

For an authorized local assessment, provide the affected version and candidate hash, prerequisites, minimal synthetic reproduction, expected authorization boundary and observed result. Keep private evidence outside the repository. Do not test against other users' devices or Agent sessions.

The primary boundaries are owner/source/device identity, object grants and revisions, connector instances, media decoder isolation, browser origins and signed desktop bridges. A capability declaration is not a grant. Unknown delivery must be reconciled and must never be retried automatically.

Current support and release acceptance are recorded in the development and delivery guides. An old signed artifact does not establish security acceptance for a changed candidate.

## Maintenance and exceptions

The owner-maintainer coordinates updates; each candidate names the work package responsible for its runtime dependencies, development tools and separately pinned third-party fixtures. Lockfiles, patches, install-script permissions and fixture hashes must be reviewed together. Run dependency vulnerability assessment when changing dependencies and before distribution; keep network-dependent advisory checks distinct from reproducible offline gates. A successful install or an empty advisory result is not a security assessment.

Before submitting a candidate, inspect its changed content for credentials, private keys, personal paths and runtime data, including ordinary source and documentation files. Run `pnpm check:secrets --staged` for the actual Git index, `pnpm check:secrets --changed` for worktree changes and nonignored untracked files, or `pnpm check:secrets --base <ref>` for the merge-base-to-HEAD candidate used by PR CI. The high-confidence scanner reports paths/lines/rules without secret values, handles UTF-16 text and ignores diff-driver suppression. Unsupported known text encodings fail closed. It is not a full history scan or a guarantee that arbitrary secrets are absent. `.gitignore` is not a credential scanner. If a secret is found, stop distribution, revoke or rotate it through the authorized owner process, and record the incident without copying the value into logs.

Synthetic fixture exceptions in `.github/secret-scan-exceptions.json` require an exact file/rule/content fingerprint, reason and review trigger; broad fixture-directory exclusions are not allowed. Run `pnpm audit --json` with the pinned package manager for the root lockfile, then assess runtime reachability separately from development tools. Fixed official binaries and separately frozen npm fixture locks require their own provenance/security review; a clean root audit does not cover them. Never rewrite historical fixture provenance merely to clear an advisory.

For an advisory or scanner exception, record the dependency/finding identifier, affected version/candidate, production reachability, impact, mitigation, responsible work package, and explicit review trigger or technical expiry. Keep the original failure visible; an exception must not grant broader credentials, remove unknown outcomes or claim unsupported signing/device acceptance. Do not invent remediation deadlines on behalf of the owner. Reassess on dependency, exposure or mitigation changes and before release.
