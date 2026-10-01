# Windows implementation and release handoff

Source input is the verified 2026-09-27 handoff: base commit `9defe0da9949c5a8b67e0b58d9fffae57a597754`, candidate fingerprint `88721757be45b939740ee8e5900623f7c0e2911cc2b39b8465f26166f1fc4ec7`. The candidate patch and all overlay files are retained before Windows changes. GitHub main alone is not this input.

The Windows x64 app bundles Node 22.23.2, ABI-127 SQLite, self-contained .NET 10.0.12 and fixed WebView2 154.0.4258.37. It owns its child through a Windows Job Object, validates gateway HMAC identity before using an owner bearer, and keeps the embedded owner panel restricted to the exact local origin. The real NTFS module rejects foreign/broad ACLs, hardlinks, reparse points and alternate streams, and pins paths while private handles remain open. Image decoding now runs in an LPAC AppContainer with OS memory/time limits and no network capability.

Windows repairs also cover file-URL entry points, path separators and containment during restore, private temporary directories, actual ACL-based access checks, 64-bit NTFS identities, executable argument parsing, CLI lifetime cleanup, optional process discovery and portable observation hooks. Test fixtures use actual Windows ACLs and native synthetic CLI executables; these fixture binaries are excluded from delivery.

Validation on the existing Windows 11 x64 Insider developer host:

- Full isolated `pnpm gate`: lint, TypeScript, web rebuild check, 1518 tests passed with 4 conditional skips, 62 Chromium tests passed, real gateway/two-surface end-to-end chain passed, production build passed.
- Two skipped host C protocol tests subsequently passed with Visual Studio Clang and repository-pinned cJSON. The other two are macOS-only `plutil` and APFS case-folding checks. Windows historical 1.0 migration tests retain old gateway/store/schema/authorization code and backport only the NTFS boundary; POSIX runs keep the historical source untouched.
- Independent packaged Node/browser/C consumers: 14 checks passed, including missing-resource counterexamples and sanitizer-enabled C compilation/execution. Clang 19 emits `interception_win: unhandled instruction` notices on this Insider host: no sanitizer finding was reported, but complete interception coverage is not claimed.
- Packaged delivery smoke and SDK/product boundaries passed. Native NTFS checks: 8 passed. Decoder checks without Node permissions passed for external-file denial, staging-write denial, network denial, clean environment, memory exhaustion and deadline enforcement.
- Actual staged-app UI: initialization, running status, opening embedded panel, native PNG file selection, preview and native ZIP save completed. ZIP entries and CRC verified. This is distinct from the installed programmatic acceptance evidence.
- Final installer acceptance, exact EXE hash, screenshots and source replay proof are recorded in the return archive. The installed walkthrough tests real WinForms/WebView2, including HTTP redirects, but labels DOM-driven actions as programmatic.

No Windows publisher signing credential or clean VM was available. Anyvia binaries and installer are unsigned; Microsoft/Node vendor signatures are retained. Do not claim a clean-machine result, a full logout/login cycle, physical tray-menu acceptance, real LAN/hardware/paid-model validation or completed public signing. A developer-tool-free PATH is only the scope of the installed-host test. The return archive provides exact remaining items and a Mac release prompt. No website or GitHub Release is published by the Windows task.

Mac integration must consume the complete pushed branch (including original handoff candidate), rerun POSIX/macOS gates, rebuild and sign/notarize Mac artifacts. New Windows source code does not update existing Mac binaries. Publisher signing and clean Windows acceptance are required before describing the Windows artifact as a verified public release.
