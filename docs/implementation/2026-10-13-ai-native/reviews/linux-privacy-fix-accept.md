# Linux privacy fix independent acceptance

Date: 2026-10-13. Candidate: `f37c1eb100c617cda9e4a7c8b187d40c75cb9af7`; previous reviewed candidate: `34b5486da2348dee26d98d6904e104e704cfbffe`. Fresh reviewer with no implementation role. Source inspection was read-only; only this report was written. No source edits, device access, deployment, or push.

## Verdict and scope

**Targeted P1 fix: ACCEPTED.** The old authorization projection re-entry defect described in `linux-privacy-review.md` is closed by the current source and supported by the two new regression checks in the supplied passing native test run. No new blocking regression was found in the inspected change and adjacent authorization/cancellation paths.

**Full privacy runtime / whole-device acceptance: INCOMPLETE.** This is not an unconditional GREEN for the device feature. The exact integrated authorization-changed/delayed-reauthentication/re-entry scenario has not been run by this reviewer, and the added tests cover its components rather than the complete event sequence. Physical input, ALSA capture/playback, target device display behavior, and real narrower-scope reauthorization remain unverified.

## Source evidence

1. `GatewaySession.cpp:378-379` still routes `authorization_changed` to `start(endpoint_)`. In `start`, lines 106-121 increment request epochs, abort old HTTP work and the socket, set authentication false, erase consumption, erase usage/activity/source collections and all three summaries, and invoke `clear_personal_view`. Cleanup occurs before saved credentials are loaded and before a new connection opens. Therefore the previous grant's already-applied items cannot remain on screen after refresh.
2. `GatewaySession.cpp:730-738` now also runs on `start`. It increments personal-view/voice generations and erases transcript, reply, confirmation, project queue, active project session, project notice, project arrays, and conversation ID; `cancel_voice` clears voice IDs and stops the timer. Project callbacks compare view generation and connection epoch. Snapshot callbacks compare `snap_epoch_`; the next snapshot's first page resets `snap_acc_` before application (`GatewaySession.cpp:541,549`). The retained accumulator is therefore not an alternative path that restores old rows.
3. `main.cpp:383-385` observes an authenticated-to-unauthenticated change and synchronously returns an active focus view to public mode. `return_to_public` cancels capture, mutes speech, resets overlays/selections and personal session state. Its nested changed signal does not loop: `was_authenticated_` is updated before the call and `public_standby_` is set before session cleanup.
4. `main.cpp:574-580` refuses entry when paired but not currently authenticated. Both public touch (`main.cpp:728`) and the public physical-voice route (`main.cpp:641`) call this same entry function. Thus a saved token cannot reopen the curtain while reauthentication is pending. The voice route returns immediately after entry, so the first press cannot initiate capture. Unpaired entry still opens pairing; after a real `auth.ok`, entry can proceed, but old rows have already been removed pending the new snapshot.
5. Alternative invalidation paths were checked: `device_revoked`/`auth_failed` call `clear_pair`; ordinary reconnect clears cached collections and invalidates epochs. The new entry condition applies only at explicit curtain entry; feature-off navigation retains its prior path. Shared `start` cleanup intentionally removes obsolete conversation/project state when reconnecting through that path.

## Tests and actual run evidence

Windows candidate and WSL independent clone `/home/octoooo/WorkSpace/Anyvia-ai-native-20261013` both resolved to the full candidate hash above and were clean when checked. `git diff 34b5486..HEAD --check` passed. The reviewer read the actual `/tmp/anyvia-linux-auth-fix.json` and `.log` through the configured WSL adapter; no native suite was rerun by the reviewer.

The run receipt records exit 0, status completed, duration 110.027 seconds, UTC start `2026-10-13T05:52:53.238676+00:00`, finish `2026-10-13T05:54:43.260748+00:00`. The log records checkout of `f37c1eb` at line 4. Its independently checked SHA-256 matches the receipt: `4a9e044257616a926df2e1f695f015b5ddb2a2aee677bb5c48541b529bf91f81`.

Native environment in the log: Debian 12 container, Qt 5.15.8, x86_64, GCC 12.2.0. Evidence includes Qt application compile/link and staged installation, core CTest 1/1, reconnect 10/10, presentation 8/8, TTS 8/8, consumption binary execution followed by later suites, and successful motion handlers. The checked `run-isolated.sh` uses `set -eu`, runs reconnect/presentation/consumption/TTS/motion sequentially, and finishes by generating eight previews. The completed receipt and terminal log support successful completion of this script. Compiler warnings about member initialization order and an unused parameter are present; they are not new in this 24-line fix and did not fail compilation.

- `test_presentation.cpp:51-64` seeds activity/source rows plus private usage/reply/project strings, invokes `start`, and asserts removal and loss of authentication. The log explicitly records `authorizationRestartClearsOldProjectionAndVoice` PASS at line 192. This validates cleanup behavior independently of a network handshake.
- `test_motion.cpp:104-109` taps the actual public entry while a retained token is unauthenticated, asserts the curtain remains, then clears pairing and checks pairing entry without recording. The motion executable succeeds at log line 276.
- Existing reconnect, cancellation, mute/late-work, avatar, and TTS parser checks also pass in the supplied run. This provides regression evidence for adjacent behavior, not universal proof of absence of regressions.

## Remaining evidence boundaries

The presentation test uses an invalid endpoint and does not send the `authorization_changed` protocol event, save/reload a real test credential, hold a valid reauthentication response, or assert a post-reauthentication rendered snapshot. `usages_` is asserted empty without being seeded; inbox/task summaries are cleared in source but not asserted by that test. The motion test switches focus mode on an already-created window and does not exercise environment-flag construction or a live authenticated-to-unauthenticated transition. These are limitations of regression coverage, not evidence that the source defect remains.

The earlier report's full-device limitations remain open: physical key/panel interactions, actual microphone cancellation, hardware audio silence, real display frames, DirectTTS playback integration, and legacy end-to-end playback. No new evidence here should be described as target Linux hardware acceptance or an executed full authorization-refresh UI scenario.
