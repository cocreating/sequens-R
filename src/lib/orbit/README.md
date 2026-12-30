# Orbit Core & Melody (2026-12-30)

Extends AD-024, AD-025 and AD-026. Drums, Euclid, Acid, Bass, Synth and Arp are registered. Orbit 2.0 edits musical parameters. Audio Engine 2.0 owns sound, routing and timing. Neither depends on the other's implementation. No new dependencies, serialized fields, migrations, share codes, generator changes, DSP or scheduler changes.

### Contract and data flow

- `src/lib/orbit/core.ts` defines `OrbitAdapter`, `OrbitTrack` (with optional `detail` and `context` metadata), `OrbitTrackContext`, `OrbitControl` (numeric ranges and discrete option lists), `formatEventCount`, MIDI capabilities and circular hit testing. The supported pattern families are rhythm, polyrhythm, melody, harmony, continuous field, modulation and automation.
- `src/lib/orbit/melody.ts` provides the shared melodic projection (`projectMelody`, `activeMelodyNoteIndex`, `midiPitchName`, `midiOctave`, step/duration formatters). It preserves pitch, scientific octave, exact fractional `startStep`, duration, velocity/intensity, rests, accents, slides (including wrap-around slide targets) and end-of-cycle arc wrapping split cleanly into two clockwise segments.
- `src/lib/orbit/adapters.ts` owns the partial registry keyed by `ModuleType` (`drums`, `euclid`, `acid`, `bass`, `synth`, `arp`) plus shared helpers `controlsFromSchema` and `melodyTrack`. Both ModulePlate and App use the same lookup. A missing entry hides the trigger and prevents mounting an editor. The existing compact grid stays available.
- App supplies the selected module, key and rack context. OrbitEditor derives the active slot's `Pattern` through `modulePattern`. An adapter projects stable ordered rings with positive cycle lengths in steps, original `NoteEvent` references and an ordered array of sectors with normalized phase in [0,1), activity and optional scalar value (plus `melody` for melodic adapters). Keep at least one ring, including for silence. Event counters use `formatEventCount` to separate melodic `note`/`notes` from rhythmic `hit`/`hits`.
- The scheduler's beat multiplied by `Pattern.stepsPerBeat` feeds the shared or per-ring playhead. Only the visible dialog polls it. No clock or audio node belongs in an adapter. Selection is by active outer lane or nearest ring; melodic tracks add circular and strip note/rest selection with a dedicated inspector. Solo relies on the existing transient lane filter and is enabled only when events carry matching lane indices (Drums and Euclid; disabled on monophonic Acid and Bass).
- Gesture methods are optional. Omit unsupported operations and return the input params for rejected moves. Drag previews always derive from the original pattern, cancel discards them and release commits once. Controls derive bounds, steps, units and options from the real generator schema where applicable. Simple edits call the existing parameter callback. A compound change returns all numeric params and uses its control key for history coalescing. The rack owns slots, undo, persistence and sharing.
- Drums uses the shared drum mask helpers, swung phases, 16/32 steps and one hand. Euclid uses independent lane lengths and generator controls. Resizing clamps hits and wraps rotation in one edit. Each can enable MIDI import and export independently. OrbitMidi owns file selection and the local library. Acid and Bass omit rhythmic MIDI import/export and manual per-note edits because their generative schemas do not store manual notes; standard module SMF export remains available through ModulePlate and Workspace. Existing SMF metadata, Web MIDI and project exports are unchanged.

### Adding an adapter

1. Confirm the authoritative pattern, resolution, lane mapping and edit path. Reuse existing rack operations. For an editor that must write notes or automation directly, add a typed callback into the existing rack update path first. Do not encode note data as synthetic numeric parameters.
2. Implement the projection, selection, transport display, controls and allowed operations. Use a fixed lane order across edits. Enable Solo only if the projection matches the snapshot's lane indices. Omit MIDI capabilities unless its codec supports the module.
3. Exercise silence, boundaries, determinism, slot isolation, history, cancellation, keyboard and touch, reduced motion and MIDI round trips (or SMF equivalence where applicable). Register the module once in the registry and update the explicit allowlist test. Keep instrument branches out of the dialog and wheel.
4. Run `npm run check`, `npm test`, `npm run build`, `npm run check:bundle` and `npm run test:e2e -- tests/e2e/orbit`. Compare the production UI at 320, 375, 800 and 1440 CSS pixels.

### Verification and handoff (2026-12-28)

#### Phase 01 · Orbit Core (Drums and Euclid)

Baseline was clean main at `4fd9a0a`. The two adapters and shared editor are implemented.

- Svelte check passed with zero diagnostics. All 230 unit tests passed across 28 files. Vite production build passed and JavaScript gzip was 147.31 KiB of 200 KiB. No changes to the Rust, WASM, worklet or audio paths.
- Chrome checks covered Space, drag and single undo, rotation, redo, Solo following selection, independent playheads, pause and stop. A local file fixture previewed 30 hits and loaded into Drums. Euclid loaded a library clip. Undo restored both. Unit tests cover SMF round trips for each adapter.
- Compared production builds at actual viewport widths of 320, 375 and 1440 px. Both editors had square wheels and no horizontal overflow. All six Orbit Playwright tests passed. Physical mobile testing remains a separate check.

#### Phase 03 · Orbit Melody (Acid and Bass)

Baseline was clean main at `25b148c`. Added `src/lib/orbit/melody.ts`, extended `core.ts`, `adapters.ts`, `OrbitWheel.svelte`, `OrbitEditor.svelte`, and `module-help.ts`. No changes to generators, DSP, worklets, voices, scheduler, schemas or dependencies.

- `npm run check` passed with 0 errors and 0 warnings; `svelte-autofixer` reported 0 issues on `OrbitWheel.svelte` and `OrbitEditor.svelte`.
- `npm test` passed with 235 unit tests across 29 files (including new `tests/unit/orbit-melody.test.ts` covering pitch, octave, fractional starts, duration arcs, end-of-cycle wrapping, velocity/intensity, rests, accents, slides, silence, 4–32 step extremes, key changes, seed/slot preservation, real schema bounds, and Acid TS/WASM MIDI equivalence).
- `npm run build` and `npm run check:bundle` passed at 153.76 KiB gzip (200 KiB budget; 35 precached PWA entries).
- `npm run test:e2e -- tests/e2e/orbit tests/e2e/phase73.spec.ts tests/e2e/phase74.spec.ts tests/e2e/wasm-engine.spec.ts` passed (16/16) and the full E2E suite `npm run test:e2e` passed (87/87), covering no-audio operation, wheel/strip/keyboard/touch selection, inspector, silence, 4/32 extremes, key changes, playhead pause/stop and reduced motion, Acid TS/WASM SMF byte equality, reload persistence, axe accessibility (0 violations), and visual inspection at 320, 375, 800 and 1440 px. Physical mobile touch testing remains outside browser emulation.

#### Phase 07 · Orbit Melody (Synth and Arp)

Baseline was clean main at `88b1b21`. Reused `src/lib/orbit/melody.ts`, extended `core.ts` (`OrbitTrackContext`, `OrbitTrack.context`), registered `synth` and `arp` in `adapters.ts`, updated `OrbitEditor.svelte`, `OrbitWheel.svelte` (64-step label spacing and 32-note dense target sizing for `1/32` Arp), and `module-help.ts`. No changes to generators, DSP, worklets, voices, scheduler, schemas or dependencies.

- `npm run check` passed with 0 errors and 0 warnings; `svelte-autofixer` reported 0 issues on `OrbitWheel.svelte` and `OrbitEditor.svelte`.
- `npm test` passed with 239 unit tests across 29 files (extending `tests/unit/orbit.test.ts` and `tests/unit/orbit-melody.test.ts` to cover Synth contour/range/duration and 8–64 step extremes, `density=0` cadence, Arp direction/`1/4`–`1/32` resolution/span/gate, real `modulePattern` Chords context, Chords origin change/disappearance, scenes, multiple instances, and zero derived notes written into Arp slots).
- `npm run build` and `npm run check:bundle` passed at 154.26 KiB gzip (200 KiB budget; 35 precached PWA entries).
- `npm run test:e2e -- tests/e2e/orbit-core.spec.ts tests/e2e/orbit-midi.spec.ts tests/e2e/orbit-melody.spec.ts tests/e2e/synth.spec.ts tests/e2e/phase4.spec.ts` passed (25/25) and the full E2E suite `npm run test:e2e` passed (91/91 in 44.0 s), covering Synth 8–64 steps and multiple instances, Arp `1/32` and `1/4` rates, Follow Chords live updates/scenes/removal/undo without slot writes, touch selection, 320–1440 px layout without overflow, and 0 axe violations. Physical mobile touch testing remains outside browser emulation.
