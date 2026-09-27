# Contributing to Anyvia

Start with [the development guide](docs/architecture-development.md), [contracts](protocol/README.md) and [architecture](docs/review/2026-09-22-architecture-consolidated-final.md). Public license and maintainer assignments await the owner; local examples and private packages do not grant redistribution rights. Preserve third-party notices.

Use Node 22.13+ (local delivery includes a native SQLite binary and records the exact Node ABI/OS/CPU), pnpm 11.20.0, Python 3, and a C11 compiler. Install project dependencies with `pnpm install --frozen-lockfile`. Prepare Chromium with `pnpm exec playwright install chromium`. Do not copy personal `.env` files or start actual Agent services.

Three runnable entry points:

1. Client: `pnpm test:delivery` builds `@anyvia/client`, gateway-only and static Web, copies them outside the repository, then exercises pairing, task continuation, receipts, reconnect and revocation in Chromium. The browser never receives the fixture owner credential. The SDK lives in `src/client`; it has no DOM, storage, owner credential or gateway imports.
2. Connector: the same delivery exports `connector/examples/connector.mjs`; `node examples/connector.mjs` from that connector directory checks captured Claude hook and Aindle usage normalization, missing/unknown values and denied control. Register a capability only with a real handler in `src/connectors/registry.ts`; control still uses `src/agent-input/port.ts`. Hooks do not imply resume/write support. Do not read transcripts or credentials for fixtures.
3. Platform product: `pnpm test:architecture-package` exports and compiles the production Tab5 page parser in a C host, with sanitizer and bounded page memory, and runs the shared behavior vectors. Swift `swift test` in `surfaces/mobile/apple` and Android `:core:testDebugUnitTest` use existing shared golden fixtures. UI, sensors, push and lifecycle belong to their products.

Run focused tests while editing. Before delivery run `python3 scripts/r6-isolated.py pnpm gate`, `python3 scripts/r6-isolated.py pnpm test:architecture-package`, `python3 scripts/r6-isolated.py pnpm test:delivery`, `pnpm exec tsx scripts/check-architecture-boundaries.ts`, and `git diff --check`. Each command must succeed independently. Required CI is described in `.github/workflows/public-checks.yml`; writing that file does not prove remote checks ran. Native/device gates remain additional requirements when affected.

Keep HTTP paths, handshake versions and resource schema versions separate. Do not edit generated validators or `web/client.js`; run `pnpm build:web-client` after changing the TS client and include its resulting bytes. `pnpm gate` checks that `web/client.js` matches its TS source. Keep old exports usable. Changes to shared contracts always run all public checks, regardless of the apparent size of a diff.

Release and rollback instructions: [local delivery](docs/architecture-delivery.md). Never delete pending attention intents, unknown commands, native bindings, backups or someone else's work to make a migration pass. Submit reviewable source changes with exact tests, untested conditions and build/sign/install/device evidence separated; never call fixture results real Agent acceptance.

Repository snapshots and validation outputs under `artifacts/` are not root test inputs. Run a snapshot's checks from that snapshot's own root; the main Vitest run excludes `artifacts/**` so it cannot mix candidates or count the same tests repeatedly.
