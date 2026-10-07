# Implementation and rule simplification — third cycle

Starting revision: `b0f6931`. Removal commit: `d301022`. Two independent read-only reviewers challenged the removal candidates; two fresh reviewers cross-checked the subsequent reinforcement. Original reports and execution evidence are retained locally under `artifacts/gate-simplification-round3/`.

## Removed avoidable work

- Split native CI into Apple, Android and Linux workflows with direct product/input path filters. Each actual build/test job is unchanged. Shared mobile fixtures trigger both mobile jobs; canonical and mirrored wire-schema changes conservatively trigger all three. A Windows, GT3 or unrelated surface edit no longer launches every native platform.
- Removed duplicate forced browser-file serialization. A maximum of two workers bounds resources; engine groups still run sequentially. All existing assertions remain.
- Made `verify-r6.py` default to the current Chromium core scope. Firefox/WebKit require `--all-browsers`; per-command logs, exit codes and environment isolation remain.
- Removed the development guide's redundant prebuild and blanket demand for two full gates on every edit. CONTRIBUTING defines current checks; historical plans explain decisions and prior acceptance, not additional daily rules.
- Removed five unused internal exports: `restrictedPolicy`, `kimiWireFiles`, `activityHttpEntries`, `CUBISM_ENABLED`, and `AI_STUDIO_ENABLED`. They had no tracked consumers; real authorization, session discovery, routing and media capability checks remain. The private Gateway package does not publish these subpaths. This does not claim to prove absence of arbitrary external deep imports.

The resulting workflow YAML is longer because three independent triggers replace one broad trigger; the benefit is fewer unrelated jobs, not fewer lines. No speculative production rewrite was made. Repository ports, transaction boundaries, private filesystem handling, cleanup/redaction helpers and migration facades have real consumers and responsibilities. Removing them simply because they are abstractions would add risk without demonstrated benefit. Independent package consumers validate different distributed products and remain in public CI.

## Minimal reinforcement and real failures

`verify-r6.py --help` previously scheduled the entire gate; unknown arguments silently selected defaults. A small standard-library parser now provides help and rejects unknown/contradictory scope flags before any child process or evidence directory is created. Core/all-browser exclusivity clarifies selection; it is not presented as a newly introduced bug.

The first all-engine run had 194 passes and five WebKit failures in existing route-injection tests. The same five failed under the original serial configuration, excluding the new file concurrency as their cause. The controlled pages allowed Service Worker registration while tests depended on Playwright routing. Only those five cases now block Service Workers in their test contexts; original response/assertion/media/CSP checks and timeouts remain. Other contexts keep their normal Service Worker behavior. The SW did not cache these APIs; the issue was routing visibility for controlled pages. The five fixed cases passed, followed by a full all-engine pass.

## Windows CI follow-up

The first Windows run failed a handwritten RPC fixture and the native decoder stress test. The former spawned its own protocol client and never invoked the product adapter; its stderr observation raced with stdout on Windows. It was removed because `official-quota-runtime.test.ts` already exercises the actual collector and checks the complete four-method sequence with a synchronous request log.

The decoder log showed child creation at 7344 ms and the existing 8-second deadline being reached. That establishes startup delay, not a proven cause. Its entire stress case, including three simultaneous requests, one 429, two successes, RSS checks and its original test timeout, moved to `avatar-isolation.test.ts` in the required native group. Native files now run serially in both the package command and direct Windows project invocation. Production deadlines, memory limits, sandbox boundaries and other tests using real decoding are unchanged; this is scheduling isolation, not a claim that all decoder work is exclusive or that arbitrary startup delays are solved.

## Validation

A subsequent Windows run passed the Node and native groups, then failed delivery on `EBUSY` while deleting the decoder's temporary `node.exe` after child close. Cleanup now uses Node's built-in recursive removal retries on Windows (five retries, 100 ms linear backoff); exhaustion still throws. The delay is per failed filesystem operation, not a whole-directory wall-clock bound, and synchronous retries can delay the event loop. The decoder's configured deadline and sandbox limits are unchanged. Both fresh reviewers cross-checked this narrow follow-up; actual Windows delivery remains the acceptance check.

| Check | Result |
| --- | --- |
| Full core gate after removal | 1327 Node + 311 tooling + 1 smoke + 3 native C + 79 Chromium tests, plus gateway end-to-end: passed |
| CI follow-up local checks | 49 affected Node tests and all 4 native tests passed; lint/typecheck/actionlint/diff checks passed |
| Final browser run | 199 tests across Chromium, Firefox and WebKit: passed |
| Runner selection | Eight isolated script-execution cases: default/core/all/surface selection and zero-child help/error handling passed; child commands were recorded rather than executed in this matrix |
| Distributed package consumers | Architecture contracts, delivery and workspace packages: passed |
| Lint / type checking / actionlint / diff whitespace | Passed |

Chromium's unchanged 79-test scope took 64.32 seconds versus the previous serial observation of 116.90 seconds (about 45% lower wall time in these local runs). These are individual measurements, not a controlled multi-run benchmark. The removal-stage full gate took 141.528 seconds; the final 199-test all-engine browser run took 152.23 seconds. No platform-job savings are claimed as measured.

Review enumerated current workflows, scripts, test entries and exported source identifiers, then examined candidate removal call paths, public exports and browser resource ownership. Deep semantic review was targeted, not a proof that every implementation or assertion in the repository is minimal. Unchanged signing, real providers and physical-device acceptance were not performed. Remote checks for the pushed and merged commits are recorded by their GitHub PR and Actions runs.
