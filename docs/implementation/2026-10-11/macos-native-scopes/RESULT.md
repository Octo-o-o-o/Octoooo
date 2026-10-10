# macOS Claude / OpenCode controlled scopes — 2026-10-11

Implemented with official pinned arm64 binaries and actual macOS sandbox probes. No existing vendor account, production Keychain, browser account, or Grokbot credential was read. No paid provider task ran.

## Evidence

`anyvia-mac-native-final.json` and `.log` record 8 selected test files / 15 tests passed. The set covers both official native startup scopes, both official native processes receiving a streamed response through a real verified TLS test server, local relay authentication rejection, strict profile parsing, Claude managed lifecycle, and existing OpenCode model ceiling/Dispatch regressions. The TLS test server and credential are synthetic; successful streamed text is source-protocol evidence, not vendor-account or billing acceptance. Native binaries are real, not software replacements.

- Claude T11.990: OS deny-all network, private empty workspace, official SDK initialize, no account.
- OpenCode T11.991: exact controlled loopback listener, authenticated native HTTP, all native agents' final permissions deny `*`.
- Claude T11.992 and OpenCode T11.993: exactly one fixed-model upstream TLS request; provider key retained in host relay; child receives a random session relay token only; unrelated local request denied; final writer guard invoked; original native text returned.
- T11.994: production private config accepts exact fields and budget, rejects unknown keys and unsupported ceiling, does not read credential during parsing.
- Root TypeScript and scoped ESLint passed after changes.

Mac Claude's Bun runtime needs read-only `/usr/share/icu`; its temporary directories are explicitly set to owned `CLAUDE_CODE_TMPDIR`/`CLAUDE_TMPDIR`. Mac OpenCode 1.18.35 starts the V1 config loader while serving V2 native API: global `permission: {"*":"deny"}` and V1 `provider` configuration are used, and V2 `/api/agent` is independently checked for the actual final deny rule. No rule was relaxed to make native initialization pass.

## Explicit production configuration

Set `ANYVIA_CLAUDE_MAC_SCOPE_FILE` or `ANYVIA_OPENCODE_MAC_SCOPE_FILE` to an absolute owner-private JSON file. Both accept the same shape. Each scope root must already be an owner-private canonical directory; executable must be the installed official pinned binary, not an arbitrary program.

```json
{
  "root": "/absolute/private/runtime-root",
  "executable": "/absolute/official/native-binary",
  "hostId": "personal-mac",
  "profileId": "claude-owned-mac-anthropic",
  "model": {
    "credentialFile": "/absolute/private/explicit-anthropic-api-key",
    "recipientId": "my-explicit-anthropic-account",
    "maxOutputTokens": 4096,
    "maxCostMicros": 1000000
  }
}
```

For OpenCode choose a distinct profile ID such as `opencode-owned-mac-anthropic`. Omit `model` for genuinely offline diagnosis. Model configuration fixes Anthropic `claude-haiku-4-5-20251001`, destination and reviewed price evidence. The key is read only from the explicitly supplied private file during acquisition. It is never inherited from the shell or copied into child config. `accountEvidence` remains `not_verified` even with this file.

Native scopes expire after 110 seconds, close on cancellation, preserve unknown effects, and prohibit automatic retries. Retained process directories count against the shared controlled-process capacity. Parent composition integration and full application gates are tracked separately by the main task. No physical iPhone/iPad/Watch/Android journey, real Claude/OpenCode account, production installation, commit, push, or daily-use switch was performed by this implementation lane.
