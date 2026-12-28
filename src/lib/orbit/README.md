# Orbit Core (2026-12-28)

Extends AD-024. Only Drums and Euclid are registered. Orbit 2.0 edits musical parameters. Audio Engine 2.0 owns sound, routing and timing. Neither depends on the other's implementation. No new dependencies, serialized fields, migrations, share codes, generator changes, DSP or scheduler changes.

### Contract and data flow

- `src/lib/orbit/core.ts` defines `OrbitAdapter`, `OrbitTrack`, MIDI capabilities and circular hit testing. The supported pattern families are rhythm, polyrhythm, melody, harmony, continuous field, modulation and automation. The last five are extension points only.
- `src/lib/orbit/adapters.ts` owns the partial registry keyed by `ModuleType`. Both ModulePlate and App use the same lookup. A missing entry hides the trigger and prevents mounting an editor. The existing compact grid stays available.
- App supplies the selected module, key and rack context. OrbitEditor derives the active slot's `Pattern` through `modulePattern`. An adapter projects stable ordered rings with positive cycle lengths in steps, original `NoteEvent` references and an ordered array of sectors with normalized phase in [0,1), activity and optional scalar value. Keep at least one ring, including for silence. Preserve coincident events, fractional timing, pitch, duration, velocity and CC information. The current wheel draws onsets and activity. Future value curves and direct note editing need a renderer or edit operation before enabling those modules.
- The scheduler's beat multiplied by `Pattern.stepsPerBeat` feeds the shared or per-ring playhead. Only the visible dialog polls it. No clock or audio node belongs in an adapter. Selection is by active outer lane or nearest ring. Solo relies on the existing transient lane filter and is cleared on unmount.
- Gesture methods are optional. Omit unsupported operations and return the input params for rejected moves. Drag previews always derive from the original pattern, cancel discards them and release commits once. Range controls describe their bounds, value, step and unit. Simple edits call the existing parameter callback. A compound change returns all numeric params and uses its control key for history coalescing. The rack owns slots, undo, persistence and sharing.
- Drums uses the shared drum mask helpers, swung phases, 16/32 steps and one hand. Euclid uses independent lane lengths and generator controls. Resizing clamps hits and wraps rotation in one edit. Each can enable MIDI import and export independently. OrbitMidi owns file selection and the local library. The adapter supplies the preview function, bar window, map visibility, feedback and exporter. Existing SMF metadata, Web MIDI and project exports are unchanged.

### Adding an adapter

1. Confirm the authoritative pattern, resolution, lane mapping and edit path. Reuse existing rack operations. For an editor that must write notes or automation directly, add a typed callback into the existing rack update path first. Do not encode note data as synthetic numeric parameters.
2. Implement the projection, selection, transport display, controls and allowed operations. Use a fixed lane order across edits. Enable Solo only if the projection matches the snapshot's lane indices. Omit MIDI capabilities unless its codec supports the module.
3. Exercise silence, boundaries, determinism, slot isolation, history, cancellation, keyboard and touch, reduced motion and MIDI round trips. Register the module once in the registry and update the explicit allowlist test. Keep instrument branches out of the dialog and wheel.
4. Run `npm run check`, `npm test`, `npm run build`, `npm run check:bundle` and `npm run test:e2e -- tests/e2e/orbit`. Compare the production UI at 320, 375 and 1440 CSS pixels.

### Verification and handoff (2026-12-28)

Baseline was clean main at `4fd9a0a`. The two adapters and shared editor are implemented. The architecture log under `.agents/docs/` was read-only in this session. This document supplements AD-024.

- Svelte check passed with zero diagnostics. All 230 unit tests passed across 28 files. Vite production build passed and JavaScript gzip was 147.31 KiB of 200 KiB. No changes to the Rust, WASM, worklet or audio paths.
- Chrome checks covered Space, drag and single undo, rotation, redo, Solo following selection, independent playheads, pause and stop. A local file fixture previewed 30 hits and loaded into Drums. Euclid loaded a library clip. Undo restored both. Unit tests cover SMF round trips for each adapter.
- Compared production builds at actual viewport widths of 320, 375 and 1440 px. Both editors had square wheels and no horizontal overflow. Matching captures were obtained for each dialog at all three widths with a neutral backdrop, isolating the dialog from the underlying rack.
- All six Orbit Playwright tests passed in the developer’s local macOS Terminal, as confirmed by the developer. The local Playwright last-run report records `passed` with no failed tests. Coverage includes emulated touch, keyboard, drag, history, rotation, Solo, playheads and MIDI download and reimport. Automated Orbit acceptance is complete.
- The restricted Codex shell aborted Chrome with SIGABRT before assertions. If this recurs, run the focused Playwright command above in the local Terminal. No project permission changes were required for the successful run. Physical mobile testing remains a separate check.
