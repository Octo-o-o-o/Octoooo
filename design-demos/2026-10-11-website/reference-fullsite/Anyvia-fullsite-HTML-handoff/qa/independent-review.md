# Independent local review

Reviewed 2026-10-11 UTC. Scope: the offline HTML handoff, uploaded V6 content, static relationships, and JavaScript interaction logic. No repository, deployment, Library upload, browser installation, or browser launch was performed.

## Result

- 37/37 static checks passed against the current `editable.html`, `styles.css`, `app.js`, and generated `index.html`.
- 34/34 focused interaction checks passed in a Node DOM stub.
- No blocking content-preservation or application-logic failure was found.
- Real browser rendering, native dialog behavior, font rasterization, accessibility-tree behavior, assistive technology, zoom, and viewport screenshots remain unverified. The DOM stub is deliberately not presented as a browser test.

## Content preserved

The comparison ignores layout whitespace and explicitly decorative `aria-hidden` content; visible copy remains live HTML.

- All four event labels/times/statuses and all four JavaScript record objects match the uploaded source, including the three evidence pairs per record.
- All three simulated decisions retain their exact feedback, including the statements that no real message is sent and no real authorization is granted.
- Memory copy, current delegation, unresolved item, user confirmation, and review/correction/deletion/export statements match.
- Reach introduction and the node-online, network-reachability, pairing, and available-work-party conditions match.
- Every privacy paragraph matches, including local storage, user-owned connections, encryption, recipient rules, relay/key boundaries, optional encrypted backup, revocation limitations, and the explicit target-design qualification.
- All three start steps and all five complete FAQ answers match.
- The four principal Agents contain only their icon and name. The original use descriptions and their introductory purpose sentence are absent. The ecosystem name matrix and account/history/record caveats remain.
- The footer retains the brand, signature, proposal date, and working explanation trigger. The explanation modal is updated to this handoff, with provenance, simulation, implementation, and browser-verification limits stated. Obsolete V1–V5 links were not carried into an offline package without those pages.

## Exact source identity

The packaged source copies were compared with the actual uploaded files and are byte-identical:

- `source/original-v6.html`: SHA-256 `d70f0e081db985fa9ae482e5a11f2037468d55d693f0b757f9a75775bfc011d5`
- `source/original-device-links.js`: SHA-256 `d55318010b3f2392219d232436998ef7cc4d9aa4fc85038fa9031e0d6b156b5e`

The original device-link script calculates two paths anchored to the device group and folio and redraws them on resize/font/image changes. It is retained as source, not executed in this redesigned layout. The new hero uses inline SVG for the Agent exchange and live paired direction labels for device access. Their exact on-screen geometry needs browser review.

## Interaction coverage

- Record selection, exclusive `aria-pressed`, reference numbers, actor, title, body, evidence, and feedback for every event
- Agree, reject, and modify demonstrations; delegated nested clicks; empty-area clicks
- Clearing old decision buttons/feedback when switching away and resetting the demonstration when returning
- Arrow-key wrapping, Home, End, focus movement, and leaving unrelated keys alone
- Every connection-details link opening the full FAQ disclosure
- Repeated modal open/close, trigger-focus restoration, inside clicks, and backdrop dismissal
- Attribute-based dialog fallback open/close and focus return
- No network action invoked by tested application flows

The fallback does not establish that older browsers without native dialog support have a modal focus trap or native Escape behavior. Modern native-dialog browser behavior is still a manual QA item.

## Static accessibility and package checks

- One main landmark and one H1; Chinese language declaration; all seven sections present
- 24 unique IDs, valid fragment destinations, and no broken ARIA ID references
- All 16 image elements explicitly specify alt text
- Polite/atomic record announcements, labeled modal, labeled close control, visible keyboard-focus styling, reduced-motion support, and force-hidden unavailable actions
- All 23 local runtime references exist in the editable package
- The standalone page matches editable body content and embeds the exact tested `app.js`
- All 23 standalone embedded payloads decode, with no linked runtime asset dependency. The optional official billing-reference link still requires internet when followed

## CSS risks found during review

Corrected during this review:

- Tiny mobile reach captions were replaced by a readable three-column live-HTML caption row
- Minimum sizes were added for mobile hero and privacy-card labels
- The overlapping desktop reach-caption boxes were separated

Also corrected before final packaging:

- Default copper text was changed from `#b85f3d` to `#a65134`. The new color on paper `#faf8f3` calculates to approximately 5.14:1, exceeding the 4.5:1 criterion for ordinary small text. The dark-story override is unchanged, and decorative SVG lines retain their original copper. The earlier 4.17:1 text-contrast finding is resolved. This deterministic color calculation is not a complete WCAG audit

No unresolved deterministic content, interaction, reference, or color-contrast issue was found in this scoped review; the browser checks below remain outstanding.

Recommended manual verification before production use: 320, 375, 680, 768, 900, 1200, and 1440px widths; 200% and 400% zoom; all four records including the longest fourth state; all FAQ disclosures expanded; modal keyboard navigation and Escape; no-JavaScript behavior; offline opening of `index.html`; and visual alignment of hero/reach/privacy captions with the illustrations.

## Reproduce

From the handoff directory:

```sh
python scripts/qa-content.py
node scripts/qa-interactions.cjs
```

The Python check uses the already-installed `lxml` package. The Node check uses only built-in Node modules. Machine-readable browser claims are intentionally not inferred from these tests. Full console outputs are saved beside this report as `static-test-results.txt` and `interaction-test-results.txt`.
