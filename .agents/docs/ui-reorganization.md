# Studio UI reorganization evidence

Status: implementation complete on 2026-08-24; follow-up refinements and current regression acceptance recorded through 2026-09-01.

This is the UI consolidation completed before Phase 6 was defined. It changes hierarchy and control presentation without changing generator output, project persistence, share encoding, or export formats. Its later transport refinement adds exact-beat Pause/Resume scheduling and MIDI Continue behavior. The resulting vertical mobile rack, disclosures, schema-driven controls, and performance-first hierarchy became the foundation used by the implemented Phase 6 mobile editors.

Phase 6 implementation and evidence are recorded separately in `phase-6-mobile-studio.md`; this file remains the record for the cross-phase consolidation and its subsequent desktop refinements.

## Delivered

- Version 0.1.0 keeps one coherent header DOM/focus order but now groups it by intent: Play/Pause and Stop lead the playback actions, TAB/Tempo/Key form transport, and Workspace/Mixer/Add Module/Random/Share/Help form utilities. TAB acts immediately; Tempo opens a native top-layer whole-number BPM editor/vertical slider, while Key opens one persistent combined panel containing direct root-note and scale option grids. Selecting either musical value leaves the panel open so both can be adjusted in one interaction. Each compact trigger retains an explicit value-aware accessible name.
- Tap BPM averages up to six valid taps, resets after intervals outside the supported 20–300 BPM range, and writes a whole-number tempo. The Tempo panel exposes a prominent labelled number input, a native horizontal 20–300 range, ±1 buttons, half/double actions, and an in-panel Tap tempo button. Keyboard, pointer, and touch access do not depend on hover, and manual entry also writes whole values.
- Pause preserves the current transport beat, freezes the header/grid/piano playheads on it, and clears scheduled internal/MIDI events; Play continues from that beat while Stop resets to zero and hides the playheads.
- Responsive branding that shows `Local generative MIDI`, a build-derived current-version badge, and `sequens-R` on desktop, then reduces to `s-R` without the subtext on mobile.
- Mobile critical path with the rack directly after the sticky header controls and Workspace removed from document flow.
- Desktop studio with three full-width parallel module lanes at 1440 CSS px.
- Workspace utilities live in a top-layer floating panel opened by an icon-only toolbox button immediately after the compact TAB/Tempo/Key transport. The native popover supports light dismiss and Escape, restores focus to its trigger, and scrolls internally within the viewport.
- The rack mixer is the only mixer UI: an always-available full-width top-layer panel opened by the header button beside Workspace. Mixer is absent from New module and retired Mixer modules are not retained or rendered. Channel gain uses keyboard-accessible native vertical faders with hardware-style caps and bottom-up fill; channels and the rack master pair them with live 12-segment green/amber/red dBFS LED ladders.
- The mobile `s-R` title is presented as a padded circular mark. After 160 CSS px of document scroll, the sticky header enters a compact single-row state: branding, Tap, Mixer, Random, and Help yield to Play/Stop, Tempo/Key, Workspace, Add, and Share. Once the document has scrolled 240 CSS px, a fixed icon-only up-arrow appears near the safe-area bottom edge; it returns to the top smoothly unless reduced motion is requested.
- The floating mixer starts with PAN and SENDS hidden to prioritize channel levels. Two pressed-state toggles in its heading reveal or hide PAN and both send controls across every channel. Narrow mobile portrait targets three channels per row when the available width permits; the same auto-fitting grid expands through four, five, or six columns on wider phones in landscape and desktop surfaces.
- Each channel orders its heading first, then the vertical level area, then optional rotary controls. The LED ladder sits immediately beside the vertical fader, with the meter first and level control second. When revealed, PAN occupies the first rotary row and Delay/Reverb share the second row on desktop; mobile keeps the rotary group vertically compact so more channels fit across the panel.
- Workspace grouping for project, racks, scenes, hardware MIDI, audio output, shortcuts, music export, and diagnostics.
- Workspace project actions show visible Undo, Redo, Save, Export, Import, and Demos labels on mobile while retaining their icons and accessible names. The Demos action opens a native popover that lists the validated `public/projects/index.json` catalog and activates a selected project through the standard import boundary.
- Compact module headers whose first row follows reorder → desktop full-width → collapse → flexible editable name → actions; monitor, solo, and mute occupy a balanced second row. Collapse uses right/down chevrons for closed/open state. The actions disclosure contains Help, duplicate, module MIDI export, and delete.
- Desktop-only per-module full-width toggles that span all current lanes without changing saved project or playback state.
- Desktop modules use responsive CSS columns as a masonry-like layout (two columns from 1024 px, three from 1440 px); full-width modules span every column while mobile remains a single vertical rack.
- Each module type receives a distinct dark default theme color. The module actions menu exposes a labelled palette selector, and the selected color is normalized, saved in project files, and restored through import/migration.
- Musical-first module bodies: slots, mutation, grid/editor, and parameters precede `Output & advanced` routing, seed, and automatic mutation controls.
- Schema-driven control language:
  - rotary native ranges for Swing, Humanize, Density, Fill, Drive, Gate, Decay, Strum, CC values, and LFO depth/fade/center;
  - steppers for counts, ranges, octaves, notes, channels, loop lengths, and Euclidean values;
  - segmented controls for short discrete choices such as 16/32 steps, piano length/mode, and MIDI channel grouping;
  - switches for binary Follow chords and LFO enable states;
  - selects for named styles, qualities, shapes, rates, and longer enumerations;
  - vertical native range faders for mixer levels on every viewport.
- Rotary parameters delegate to an independent Svelte 5 `RotaryKnob` component. Its SVG arc and indicator remain visual decoration around a native range input; vertical Pointer Events dragging uses pointer capture, Shift increases pixels per domain step, and double click restores the schema default. Component-specific CSS properties keep the visual layer themeable without coupling it to generator definitions or adding a runtime dependency.
- Named Kick, Snare, Closed hat, Open hat, Clap, Tom, Rim, and Perc drum lanes.
- Icon-only affordances for recognizable frequent actions: Play/Pause, Stop, Share, General Help, Random, Undo/Redo, Save, project export/import/demo discovery, rack creation/duplication, scene capture, hardware connect/refresh, music exports, and piano-note creation. The module creation action deliberately keeps its `Add Module` text label. Ambiguous or higher-consequence controls such as Delete, Mutate/Revert, scene launch, recording, advanced routing, and module-menu commands retain visible text.
- The final Phase 7 UI pass replaces platform-dependent emoticons and text glyphs with one local, dependency-free `Icon.svelte` renderer containing the selected 24 px outline Heroicon paths. SVGs inherit `currentColor`, remain decorative, and share consistent stroke, sizing, focus, pressed-state, disabled-state, and high-contrast behavior without loading an icon font or external asset.
- A restrained semantic palette makes the command language easier to scan and remember: green marks positive/play/create actions, amber pause and file operations, red stop/destructive results, blue navigation/share, violet creative/workspace actions, cyan audio/hardware, and yellow help. Active filled controls deliberately return their icon to inherited foreground color so state contrast remains stronger than category color.

## Accessibility and behavior

- Rotary controls retain `input[type=range]`, value text, arrow-key semantics, a visible focus ring on the rotary face, and native input/change events.
- Rotary pointer and touch gestures snap to the schema step, commit once at the gesture boundary, retain horizontal touch panning, and preserve the existing coalesced undo contract.
- Steppers combine labelled number inputs with 44 px decrement/increment buttons and disabled boundaries.
- Segmented choices use a labelled group of pressed-state buttons; binary controls use native checkboxes.
- The native Workspace popover remains stable through rack edits and asynchronous status updates, closes through its explicit button, light dismiss, or Escape, and restores focus to the toolbox invoker. Module advanced disclosures preserve their user-selected open state independently.
- Selecting module Help closes the actions disclosure and restores focus to its summary, preventing the relocated panel from obscuring the second-row switches.
- Mobile and desktop keep semantic landmarks, heading order, live status/error regions, touch targets, reduced motion, and the existing contextual-help data model.
- Decorative SVG icons are marked `aria-hidden="true"` and cannot receive focus; text-labelled controls keep their visible name while icon-only controls use explicit accessible names.
- The former module-type select has been removed. The visibly and programmatically named `Add Module` header action opens a native top-layer dialog containing ten keyboard-focusable module choices, each with an icon, name, and concise purpose statement. Mixer is intentionally absent because its permanent header panel is the sole rack-mix surface. Below 30rem the catalog occupies the full `100vw × 100dvh`, respects safe-area insets, and keeps its heading/Close row sticky. Choosing one adds it immediately, closes the library, and preserves the 16-module limit.
- Piano's dense Melody and Transform control groups use closed native disclosures on mobile and remain expanded in the desktop toolbar. Step grids use 32 CSS px mobile cells, local horizontal scrolling, and a visible Swipe affordance without introducing document-level overflow.
- Icon-only controls retain explicit accessible names, pressed state where applicable, and 44 px touch targets.
- Mixer PAN and SENDS visibility toggles expose dynamic Show/Hide accessible names and pressed state; hiding either group removes its controls from the keyboard and accessibility trees.

## Visual evidence

- Selected target: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-ui-implementation/00-source-proposed.png`
- Final desktop: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-ui-implementation/06-desktop-final.png`
- Final mobile: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-ui-implementation/08-mobile-final.png`
- Final desktop comparison: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-ui-implementation/09-desktop-comparison-final.png`
- Final mobile comparison: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-ui-implementation/10-mobile-comparison-final.png`
- Historical emoticon baseline, desktop: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-emoticon-review/03-desktop-after.png`
- Historical emoticon baseline, mobile: `/Users/jasubal/.codex/visualizations/2026/08/24/01a03398-7145-7633-ba81-cc6a8803de2e/sequens-r-emoticon-review/04-mobile-after.png`
- Version 0.1.0 desktop header: `/Users/jasubal/AllMyCoding/AllmyMusicApps/Sequens-R/output/playwright/v010-desktop.png`
- Version 0.1.0 mobile header: `/Users/jasubal/AllMyCoding/AllmyMusicApps/Sequens-R/output/playwright/v010-mobile.png`

## Automated acceptance

The full command is `npm run verify`. The 2026-09-01 regression passed strict Svelte/TypeScript diagnostics with no errors or warnings, 129 unit tests, all 59 Playwright tests, the production PWA build, and the initial-JavaScript gate at 120.12 KiB gzip against 200 KiB. Browser coverage includes the ten-choice module catalog, permanent Mixer, responsive mixer columns, hidden global PAN/SENDS controls, mobile and desktop channel editing, responsive masonry columns, full-width module spanning, project round trips, sharing, sound rendering, and accessibility flows.

Latest complete execution on 2026-08-29 after the version 0.1.0 header consolidation and module-header disclosure refinement:

```text
svelte-check: 0 errors, 0 warnings
Vitest: 123 tests passed across 18 files
production PWA build: 116.82 KiB gzip initial JavaScript / 200 KiB; 413.96 KiB across 10 offline-shell entries
Playwright Chrome: 56 checks passed
scheduler-message jitter: 0.286 ms σ
performance mix evidence: 5 modules −15.20 LUFS-I / −2.68 dBTP; 14 modules −13.52 LUFS-I / −1.52 dBTP
```

Plan A mobile regression on 2026-08-31 passes 130 unit tests across 19 files, the production PWA build at 119.73 KiB initial JavaScript gzip against the 200 KiB budget, and all 58 Playwright checks. Before/after evidence and the implemented mobile contract are indexed in `mobile-optimization-audit/README.md`.

## Tempo panel refinement — 2026-09-10

The Tempo popover now pairs a large editable BPM readout with ±1 buttons, a horizontal 20–300 range, half/double actions, and an in-panel Tap tempo button. Half/double actions disable when their result would exceed the supported range. Numeric edits normalize on blur or Enter; empty input restores the current tempo. Each button action ends its undo group. The compact header stays unchanged. This supersedes the previous vertical tempo-slider layout.

Validation for this refinement: Svelte/TypeScript reports zero errors and warnings; 8 existing Phase 5 browser checks and 2 dedicated tempo checks pass; 12 targeted tap-tempo and persistence unit tests pass. The production build passes with 125.67 KiB gzip initial JavaScript against the 200 KiB budget. Dedicated browser checks cover 1440 px desktop and 360 px mobile layouts, numeric normalization, range boundaries, half/double actions, Tap tempo access, Escape dismissal and focus restoration, horizontal overflow, and serious/critical accessibility violations. Local visual evidence: `output/playwright/tempo-1440.png` and `output/playwright/tempo-360.png`. This was targeted validation, not a new full-suite run.
