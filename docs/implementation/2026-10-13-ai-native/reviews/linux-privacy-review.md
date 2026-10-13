# Linux privacy independent review

Candidate: `34b5486da2348dee26d98d6904e104e704cfbffe`; base `d270470`; reviewed commits `115730c` and `34b5486`. Fresh reviewer, read-only source inspection, 2026-10-13. Source checkout was clean before review. No source edits, Git writes, push, deployment, or remote changes were performed.

Verdict: **RED / runtime acceptance INCOMPLETE**. One blocking authorization cleanup path remains. Docker build/test execution and hardware acceptance were not observed by this reviewer; source inspection is not a native runtime pass.

## P1: Re-entering during authorization refresh exposes the previous grant's cached items

Primary changed location: `surfaces/linux/display/src/session/GatewaySession.cpp:728-736` (`clear_personal_view`). Related changed location: `surfaces/linux/display/src/app/main.cpp:574-578` (`enter_personal`).

Trigger: In focus mode, authenticate and populate inbox/tasks/usage; receive the existing `error` message with `code=authorization_changed`; before reauthentication/new snapshot completes, press the public entry button or physical voice button. The same issue can persist after narrower reauthorization until its snapshot has replaced the old data.

Code trace:

- `GatewaySession.cpp:376-377` routes `authorization_changed` to `start(endpoint_)`.
- `start`, lines 102-135, invalidates auth and aborts requests, but does not clear `activities_`, `sources_`, or `usages_`; it reloads the saved token.
- `main.cpp:383-385` detects lost auth and calls `return_to_public`. That path calls the new `clear_personal_view`, which clears voice/project data but leaves those personal item collections and their summary strings intact.
- `main.cpp:574-578` permits entry without requiring current authentication. `GatewaySession.h:92` defines `paired()` only as token non-emptiness; `main.cpp:435` therefore permits rendering after the saved token is reloaded even while `is_authenticated()` is false.
- `main.cpp:1946` reads the surviving activity collection in `draw_inbox`; usage rendering similarly reads it at line 1753. Thus the previous grant's personal contents are visible during an authorization-invalid interval.

Alternative paths checked: normal `reconnect` explicitly clears these collections, and `clear_pair` also clears them, so neither disproves the separate `authorization_changed -> start` path. Snapshot/request epochs prevent pre-change requests from applying, but do not erase already stored rows. The public curtain hides content only until explicit re-entry and does not itself validate authorization. This is not a claim that a public tap should implement Owner authentication: the issue is rendering contents after the existing device grant has become invalid and before a new grant has been established.

Needed correction: clear stale personal item state on this auth transition and prevent focus-mode entry/render/capture from treating a persisted pairing token as current authorization. Add a runtime regression for `authorization_changed` with delayed reauthentication and a seeded private inbox item.

## Covered without another concrete blocker

- Default focus curtain is set before `session_->start`; `paintEvent` returns through anonymous public rendering before personal widgets. Avatar drawing is suppressed in public mode.
- Public tap outside entry stays public. Entry and the first physical voice press only open the curtain; neither starts capture.
- Idle return, panel off, and observed authenticated-to-unauthenticated transition call the cancellation/cleanup path. Capture is canceled and voice/project selections are reset.
- Voice turn/audio IDs are cleared, and the new project callbacks compare personal-view generation plus connection epoch. Ordinary late voice/project responses cannot reopen the overlay through those paths. The snapshot/consumption cache continues updating while public, but that alone does not remove the curtain.
- Focus speech mute is enabled before connection start and has no focus-mode unmute caller. Reply speech, Direct mode attention, assigned HITL work, discovery, and gateway live checks enforce mute; cancellation invalidates/aborts in-flight playback. No concrete auto/HITL/DirectTTS bypass was found by inspection.
- Feature-off rendering/navigation takes existing paths; shared project generation checks and SpeechOutput changes were inspected for compatibility, but legacy runtime regression was not executed here.

## Evidence limitations

The added motion test mutates `focus_experience_` on an existing window; it does not test construction with the environment flag or a real authenticated-to-unauthenticated transition. The added speech test exercises gateway mute callbacks; it is not a DirectTTS runtime test. No new project late-response regression is present in this diff. Native Qt build, offscreen suite outcomes, real ALSA capture cancellation, physical buttons/panel, screen image QA, and legacy playback remain unverified by this reviewer. Author-supplied build results must be tied to this exact candidate before counting toward acceptance.
