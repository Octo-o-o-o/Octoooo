# Gate and test simplification — 2026-10-07

Two complete cycles separated removal from worthwhile reinforcement. Each removal phase used two independent read-only adversarial reviewers; each reinforcement phase used two fresh reviewers with cross-checking before implementation. The starting revision was `8e095f5`.

## Result

Daily `gate` builds once and runs lint, type checking, generated-client consistency, AST boundaries and Node behavior tests. Browser, native C, built-entrypoint smoke and evidence-tool tests have explicit commands; `gate:full` retains all of them plus gateway end-to-end. Windows explicitly retains evidence-tool coverage.

Removed eight firmware source-shape suites, their redundant allowlist companion, obsolete source/document wording assertions, a mocked listener test that never exercised its listener, a duplicate boundary checker and duplicate CI/build/test invocations. Preserved independent package consumers, real migration behavior, authorization, recovery, native sanitizers, layout and contrast assertions. Success screenshots are opt-in; they were never pixel-diff oracles.

Historical migration tests consume frozen inputs captured from the real old Gateway instead of rebuilding/running it for every test. The probe's large validation matrix directly invokes the real validator, retaining CLI positive/negative cases and subprocess inspection tests. External package consumers reuse only npm downloads, retaining fresh installations and integrity checks.

Public CI runs on PRs and main with superseded-run cancellation. Native/Windows jobs use input path filters. Installer/macOS packaging and asset-rights checks have explicit release/manual entry points; this is a documented coverage change, not a claim that daily checks still test installers. See CONTRIBUTING.md for commands.

## Minimal reinforcement

- Smoke tests distinguish expected exit status from spawn failure or timeout.
- Native host tests use pinned repository cJSON; missing input fails setup.
- Both HTTP transports retain the protected-route anonymous rejection matrix.
- Four synchronous native test processes have explicit timeouts.
- GT3 fixture generation tests write only to temporary output, preserving 18 tracked generated files.
- A valid synthetic Feishu receipt rejects independent PID, generation, profile and working-directory mismatches.
- The existing browser detail flow checks untrusted HTML as exact text and verifies no injected node exists.

No new testing framework, production feature or simulated firmware runtime was introduced.

## Local evidence

Final full validation passed: 1327 Node tests, 311 tooling tests, 1 build smoke, 3 native C tests, 79 Chromium tests and gateway end-to-end. GT3's 37 Python tests and 2 Node bridge tests passed. Lint, types, generated output consistency, boundaries and actionlint passed. Architecture, delivery and workspace package consumers passed separately. GT3 generated files remained unchanged.

The final validation runner (including GT3, full gate, delivery/workspace consumers and actionlint) took 206.25 seconds. Node tests took 49.89 seconds; the preceding cycle took 72.89 seconds. Tooling took 4.67 seconds separately. These are individual local observations with different daily-test scope, not equal-coverage performance benchmarks. Browser tests took 116.90 seconds. No old full-gate timing baseline was captured.

Review covered the versioned gate/test entry points and candidate removals; it does not prove every remaining assertion irreducible. Local logs and complete original reviewer reports are retained under ignored `artifacts/gate-simplification-20261007/` and `artifacts/gate-simplification-round2/`. Remote CI is authoritative for the pushed revision and is recorded by the pull request; local results alone do not establish remote success.

## Local checkout cleanup

The scan inspected 883 Git locations under the workspace, known agent worktree/task roots, Documents, Desktop, Downloads and temporary directory, excluding dependency/build caches. It found the primary checkout and two old artifact copies with broken Git pointers. Both copies were archived outside the repository and every regular file/symlink was verified against the archive (1849 and 1854 entries) before removal, reclaiming about 440 MB. No valid secondary worktree was found. Unrelated remote branches were not deleted.

Physical devices, real providers, signing/release, Firefox/WebKit and installer candidates were not part of this local validation. A separately existing user-reply SVG is preserved unchanged in this update.
