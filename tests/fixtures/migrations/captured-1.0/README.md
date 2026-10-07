# Real 1.0 migration inputs

These synthetic fixtures were captured on 2026-10-07 from the unmodified Gateway at
`91abbe099988f81ae06805687503e47ff1b9cbc3`, using the existing helpers in `tests/helpers`.
They contain disposable fixture credentials only; they have never authenticated a real service.

- `online`: two approved devices, unread/read/dismissed activities and their original routing events.
- `offline-rotate`: approval without device authentication, creation with no delivery, then credential rotation.

Each SQL file preserves all old tables, rows and indexes plus `user_version` and `application_id`.
JSONL is the original event log; metadata keeps the credentials, activity IDs and routing-envelope
hashes emitted by the old helper. Capture verifies a SQL round trip against every table and
schema object. Only machine-specific output paths are removed from metadata. IDs and timestamps
are intentionally fixed once captured; recapture produces different synthetic IDs and times.

The current Gateway still performs the real migration in `core-daily.test.ts`. All three behavior
scenarios remain: historical visibility, offline rotation, and revoke/reapproval isolation.
Tests verify old routing hashes remain unchanged. No old Gateway code runs in the daily suite.

To recapture, use a POSIX checkout containing that historical commit and installed project dependencies:

```sh
python3 tests/helpers/capture-legacy-1.0.py
python3 scripts/r6-isolated.py pnpm test tests/core-daily.test.ts
```

The capture helper creates a temporary archive and invokes both original seeding helpers through
real HTTP/WebSocket APIs. Do not replace these files with rows produced by the current Store or
handwritten approximations. Regeneration requires history; normal tests work with shallow clones
and source exports. Windows consumes the same SQL/JSONL without running the POSIX-only old runtime.
