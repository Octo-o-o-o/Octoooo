# Fixed artifact comparison — independent targeted acceptance

Result: GREEN for this targeted fix only. This is not nine-device delivery acceptance.

Candidate reviewed 2026-10-13:
- apps/web/src/owner/personal-artifacts.tsx SHA256 7556865F67600AACEB63AD799C2107C890B373D5102E2DAFBD581F94B983C421
- apps/web/src/owner/personal-artifact-compare.tsx SHA256 D497276F2CC1A6AFE29CACF9C018AD6A747CD40067CC32D358FD16A4E9926694

Source review confirmed: same-artifact version records accumulate without replacing the selected pair; changed immutable records fail closed; list refresh preserves detail; successful delete clears detail before reloading list; comparison remounts on artifact or workspace authority lifetime changes; hidden/unmounted reads abort and ignore late bytes; downloads validate size/hash and comparison makes no writes. Existing revision feedback and acceptance continue using explicitly selected version ID/hash and current artifact revision; comparison selection does not authorize either action.

Rebuilt the real React fixture and independently reran scripts/verify-ai-native-focus.mjs browser: 24 groups passed, Chrome 155.0.8059.40, zero page errors.

Supplemental independent browser repro test-results/ai-native-focus/reviewer-compare.cjs used a temporary HTTP response transform of the fixture (production files unchanged). It passed: genuinely adding v3 retains v1/v2 and their verified displayed content; list refresh retains comparison; successful deletion unmounts comparison; conflicting immutable metadata clears detail. Zero page errors.

No blocking new permission, deletion or version-feedback regression found within this change. Network responses are deterministic fixtures, not live Gateway or real Agent acceptance. Physical device, native build and full plan completion remain outside this review.
