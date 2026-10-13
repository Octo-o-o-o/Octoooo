# ADR 0001: Modular foundation and compatibility boundaries

Status: adopted local implementation decisions; external acceptance and public release remain incomplete. Date: 2026-09-30. Canonical scope and evidence: [plan](../plan/2026-09-29-modular-open-source-foundation.md), [execution record](../review/2026-09-29-modular-foundation-execution.md).

## Context and decision

Keep one repository and five independently built workspaces: contracts, client, connector-api, Gateway and Web. Public consumers use package exports; root src and controlled schema/browser mirrors preserve compatibility. Application modules depend on ports and shared values, never concrete HTTP, SQLite, UI or Agent adapters. AST checks include forbidden-edge and cycle failures. SQLite remains the local write authority; synchronous UnitOfWork commits nested afterCommit work only after the outer transaction succeeds. No network wait belongs inside a SQLite transaction.

Gateway bootstrap composes storage, application services and named lifecycle workers. Protocol adapters own HTTP/WS parsing, authentication envelopes and session state; application services own business authorization and mutations. Fastify 5.12.5 is adopted behind the stable handler interface: explicit route registration plus raw hooks preserve body, Origin, TLS, WS and method-rejection behavior. Node transport remains a tested fallback, with exactly one selected listener/write path. Unknown external outcomes are recorded and queried, never automatically replayed.

React/TypeScript/Vite produces separate Device and Owner products, both using the shared client but different credential scopes. The native bridge is restricted to the exact verified Owner main frame. Legacy assets remain an explicit rollback choice, not a second default implementation. UI-only deployment is tested against a previous Gateway. Returning to legacy requires explicit pairing; do not restore stale credentials or roll back the business command ledger.

## Toolchain and platform decisions

- **ADOPTED:** TypeScript 7.0.2 compiler. Build no longer rewrites product source or uses createProgram for output; tooling that inspects ASTs uses the explicit TypeScript 6.0.2 compatibility API alias. Public declarations and outside-repository consumers are tested.
- **RETAINED_WITH_EVIDENCE:** Node 22.23.2 and better-sqlite3 12.11.1. Isolated Node 24.21.0 with SQLite12 crashed in environment cleanup. SQLite13.0.3 passed the targeted retry but needs Node-API10, above the existing Node22.13 floor. No silent floor increase or daily-runtime replacement. See toolchain logs in the execution record.
- **RETAINED_WITH_EVIDENCE:** better-sqlite3 remains the default after six node:sqlite spike cases. A successful database backup does not prove safe recovery of external commands, revoked grants or sync cursors; recovery quarantine remains mandatory.
- **RETAINED_WITH_EVIDENCE:** Qt5 remains the GM800 default. Qt6.4.2 built and passed offscreen suites in Debian12 ARM64, but LinuxFB, ALSA and physical input acceptance are missing. Shared fixes apply to both paths.
- **BLOCKED_EXTERNAL:** OpenCode adapter and isolated host exist, but the real free-provider control attempt returned403. Loopback Connector tests prove neither real model execution nor AF06-B acceptance. Resume only with an authorized usable provider/isolated instance, preserving source/instance/host binding and unknown readback.

## Consequences and rollback

Package and wire exports remain compatible; application facades can be retired only under an approved version/deprecation policy. Runtime support is not inferred from successful compilation. Platform catalogue distinguishes host build, simulator, physical device, signing, background/offline and soak evidence, with unconfirmed maintenance assignments left unclaimed.

Rebuild and verify from the [development guide](../architecture-development.md). Use the [delivery guide](../architecture-delivery.md) for temporary installation, backup quarantine, forward migration, rollback and separately authorized signing/publication. A dirty local candidate can carry hashes and provenance but cannot be labeled a clean release HEAD. Apache-2.0 is only a license candidate until ownership and third-party rights are resolved; unknown assets remain blocked for redistribution.
