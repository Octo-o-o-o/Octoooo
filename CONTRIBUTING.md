# Contributing to Anyvia

Start with [the development guide](docs/architecture-development.md) and the affected package or product. [Contracts](protocol/README.md) describe shared wire inputs; [architecture decisions](docs/adr/0001-modular-foundation.md) explain the current boundaries. Historical execution plans are reference material, not additional daily gates. Public license and maintainer assignments await the owner; local examples and private packages do not grant redistribution rights. Preserve third-party notices.

Use the exact development runtime in `.node-version` (currently 22.23.2; the existing runtime floor remains 22.13, and local delivery records the native SQLite ABI/OS/CPU), pnpm 11.20.0, Python 3. A C11 compiler and browser engines are needed only for their explicit checks. Install project dependencies with `pnpm install --frozen-lockfile`. Prepare Chromium with `PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium`. Do not copy personal `.env` files or start actual Agent services.

Three runnable entry points:

1. Client: `pnpm test:delivery` builds `@anyvia/client`, gateway-only and static Web, copies them outside the repository, then exercises pairing, task continuation, receipts, reconnect and revocation in Chromium. The browser never receives the fixture owner credential. The SDK authority is `packages/client/src`; `src/client` is a compatibility facade; it has no DOM, storage, owner credential or gateway imports.
2. Connector: the same delivery exports `connector/examples/connector.mjs`; `node examples/connector.mjs` from that connector directory checks captured Claude hook and Aindle usage normalization, missing/unknown values and denied control. Public control contracts and pinned HTTP instances live in `packages/connector-api`; register external hosts through the owner-approved startup file described in `examples/connector-host/README.md`. Core queue authority remains in `apps/gateway/src/modules/agent-input`. Hooks do not imply resume/write support. Do not read transcripts or credentials for fixtures.
3. Platform product: `pnpm test:architecture-package` exports and compiles the production Tab5 page parser in a C host, with sanitizer and bounded page memory, and runs the shared behavior vectors. Swift `swift test` in `surfaces/mobile/apple` and Android `:core:testDebugUnitTest` use existing shared golden fixtures. UI, sensors, push and lifecycle belong to their products.

Run focused tests while editing (`pnpm test tests/<name>.test.ts`). Run `pnpm build` once after dependency or contract changes to prepare workspace exports. The checks are split by their prerequisites:

| Command | Purpose / prerequisites |
| --- | --- |
| `pnpm gate` | Daily check: one complete build, lint, types, generated Web client, workspace boundaries and Node tests. No browser or C compiler required. |
| `pnpm gate:full` | Core CI: daily check plus evidence-tool tests, built entrypoint smoke, native C sanitizer and decoder isolation tests, Chromium tests and gateway end-to-end. Requires Chromium and a C11 compiler. |
| `pnpm test:browser` | Legacy Web and React products in Chromium; requires `pnpm build` and installed Chromium. |
| `pnpm test:browser:all` | Adds Firefox/WebKit for the legacy Web; React tests currently use Chromium only. Install these engines first. |
| `pnpm test:tooling` | Evidence/manifest tools and the historical connection-probe matrix; included in `gate:full`. |
| `pnpm test:native` | Shared firmware protocol, bounded text and the real decoder pressure check; files run serially. Requires the platform decoder sandbox as well as a C compiler. |
| `pnpm test:smoke` | Executes existing build outputs; run `pnpm build` first. |

Success screenshots are optional: set `ANYVIA_TEST_SCREENSHOTS=1` when running browser tests to capture review images. Behavior, geometry and contrast assertions always run; screenshots are not pixel-diff checks.

Use `python3 scripts/r6-isolated.py` before a check when the shell contains personal runtime settings. Public core CI runs `gate:full` plus external package-consumer checks on PRs and main pushes. Unrelated feature-branch pushes no longer duplicate PR jobs; superseded runs are cancelled. `test:architecture-package`, `test:delivery` and `test:workspace-packages` validate distinct distributed products; run them when changing contracts, SDK exports or packaging, and before releasing those products. The public CI retains these consumer checks.

Native CI has separate Apple, Android and Linux workflows: each runs for its own product or shared-contract changes, with shared mobile fixtures also triggering Apple/Android; Windows candidate CI runs for Windows and shared runtime/build changes. npm installer and macOS DMG validation are manual through **Package candidates** (`workflow_dispatch`), or `pnpm test:installer` / `pnpm test:desktop` locally. Run the affected installer before distributing a package. Asset-rights inventory is a release check, not a daily code gate. Local checks do not prove remote CI, installation, signing or physical-device acceptance. Finish with `git diff --check`. Historical plans and evidence describe older gates; the commands above define the current development workflow. `scripts/verify-r6.py` provides per-command logs for the same Chromium-based core checks; `--all-browsers` explicitly adds Firefox/WebKit, `--core` selects only the daily gate (mutually exclusive with `--all-browsers`), and `--surface-lab` adds the historical concept-demo screenshot sweep. Browser files use at most two workers; full multi-engine runs retain engine ordering.

Keep HTTP paths, handshake versions and resource schema versions separate. Do not edit generated validators or `web/client.js`; run `pnpm build:web-client` after changing the TS client and include its resulting bytes. `pnpm gate` checks that `web/client.js` matches its TS source. Keep old exports usable. Changes to shared contracts always run all public checks, regardless of the apparent size of a diff.

Release and rollback instructions: [local delivery](docs/architecture-delivery.md). Never delete pending attention intents, unknown commands, native bindings, backups or someone else's work to make a migration pass. Submit reviewable source changes with exact tests, untested conditions and build/sign/install/device evidence separated; never call fixture results real Agent acceptance.

Repository snapshots and validation outputs under `artifacts/` are not root test inputs. Run a snapshot's checks from that snapshot's own root; the main Vitest run includes only `tests/**/*.test.ts` so it cannot mix candidates or count the same tests repeatedly.

`apps/web` builds separate React Device and Owner products. The local candidate defaults to the React artifacts; `apps/web/legacy` remains an explicitly selected rollback artifact. Full AF05 acceptance still follows the execution record. Production builds use the dedicated Node runner to force `NODE_ENV=production`, including when invoked from a test process. Test the two static origins with `tests/web-products.test.ts`; a different URL path is not an origin boundary.

Review the generated [asset rights inventory](docs/asset-rights-inventory.json) before a public release. Regenerate with `pnpm exec tsx scripts/inventory-assets.ts` and verify with `--check`. It covers the stated asset extensions across tracked and nonignored untracked files, not all source-license obligations or Git history. Hashes and nearby notices do not prove ownership; unresolved entries block redistribution approval, not local testing.
