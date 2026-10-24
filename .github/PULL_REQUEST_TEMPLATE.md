## Problem and resulting behavior

Describe the user-visible trigger and the change. Link the canonical plan or issue when applicable.

## Compatibility and validation

List the exact candidate, commands and results. Separate local/source checks, artifacts, simulator, physical device, real service, signing and remote CI. Include failures, skips and NOT_RUN conditions; self-checks are not independent approval.

Follow [candidate and merge completion](../CONTRIBUTING.md#candidate-and-merge-completion): identify the base commit and owned file scope (plus hashes for dirty candidates), applicable platforms/checks, baseline/introduced/unknown failures and their follow-up owner. Record independent review for contract, authorization, migration or gate changes and any affected evidence rerun after review. Gate changes include passing and failing counterexamples.

For contract, SDK, authorization or migration changes, identify all affected consumers and their checks. Confirm that grants, unknown receipts, command IDs and restore quarantine remain intact. Include UI interaction evidence when behavior changes.

## Delivery and recovery

Describe any configuration or migration step, retained rollback artifact and known limitations. Never include credentials, private message bodies or runtime databases. Public release, licensing and platform support decisions remain separate from this candidate.
