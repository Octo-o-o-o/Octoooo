# Windows handle-bound private removal (incremental)

2026-10-09. `removePrivateSync(path, { ino, dev, type })` requires the identity retained when the caller selected its owned object. `ino` is bigint (or a safe integer), `dev` is the Windows volume serial from Node stat, and `type` is file or directory. Missing native support fails closed; no pathname unlink fallback exists. The fixed development/package addon search paths are unchanged.

The native operation pins every ancestor without FILE_SHARE_DELETE, opens the target with DELETE/READ_CONTROL/FILE_READ_ATTRIBUTES and OPEN_REPARSE_POINT, validates protected owner-only ACL, rejects reparse points and multiple links, and compares file ID, volume serial and type. SetFileInformationByHandle(FileDispositionInfo) marks that exact handle for deletion. The target is closed before releasing ancestor pins. Windows rejects nonempty directories. There is no DeleteFile(path) or RemoveDirectory(path) after validation.

Build uses the existing scripts/build-windows-native.ps1, repository-local Node 22.23.2 headers/library and artifacts/windows-native output. No administrator invocation or global runtime change. Repackaged applications must include the rebuilt addon; older addons reject this operation instead of silently weakening protection.

Tests/windows-private-remove.test.ts SEC03.942/943 exercise successful file/empty-directory removal, mismatched ID/volume/type, nonempty directory, replaced file, junction ancestor and hardlink refusal. Existing private-fs regression is run alongside. These are incremental native tests; attachment/decoder integration race regressions are owned by the root agent. Non-Windows GC support remains incomplete and must report retained_for_safety until a platform-specific anchored implementation is verified. Unlink is not forensic erasure of OS media or external backups.

Stable evidence: `test-results/complete-upgrade/20261009T133958843404Z-windows-private-handle-remove-volume`: 163 passed, 1 preexisting skip, source/artifact fingerprints unchanged; TypeScript and ESLint passed.
