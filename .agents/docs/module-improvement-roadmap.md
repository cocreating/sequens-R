# Module improvement roadmap

Status: living technical and product roadmap created after the Phase 7 v2-only library cut on 2026-08-26.

The generative lead [Synth module plan](synth-module-plan.md) is implemented with automated acceptance. Human preset listening and physical Android C10 evidence remain open.

This is the single forward-looking reference for every sequens-R module. It records the shipped contract, known limitations, safe extension points, candidate improvements, and the evidence required before any change is accepted. The SDD and phase documents remain authoritative for released requirements and historical evidence; when this roadmap conflicts with an accepted phase contract, the accepted contract wins until an explicit architecture decision changes it.

## 1. Shared module contract

Every rack module owns:

- a stable ID, editable name, module color, collapse/full-width UI state, mute, solo, monitor, internal level, MIDI route, and eight pattern slots;
- a deterministic uint32 seed and quantized generator parameters;
- mutation state with four bounded intensities plus full Random, scheduled mutation, and one-step revert;
- a generated or manually authored `Pattern` expressed in sixteenth-note steps;
- a versioned `SoundState` containing a released preset ID, quantized sound macros, panorama, and shared delay/reverb sends;
- project persistence through schema 8. Compact links use patch schema 7, retain additive patch-schema-4/5/6 decoding, and deliberately exclude Piano, recorded CC automation, and device-specific MIDI routes.

The following invariants apply to every future module improvement:

1. The same seed, generator parameters, musical key, and required context must reproduce the same pattern exactly.
2. Sound parameters must not change pattern events, outgoing Web MIDI, MIDI clock, or SMF bytes.
3. Generator parameters may change musical events but must not silently rewrite sound state.
4. Live monitoring, mix bounce, and stem bounce must use the same `VoiceFactory` and rack effect topology.
5. Reusable oscillators, filters, gains, panners, and modulation stages are allocated outside scheduler callbacks. Single-use `AudioBufferSourceNode` creation is allowed.
6. Continuous sound changes use bounded ramps. Retriggers, stealing, panic, disposal, and offline synchronization must not click, hang, produce NaN/Infinity, or retain DC above the project gate.
7. CC Control, Mod, and Mixer remain control-only unless a later phase explicitly introduces an internal routing matrix. They must not acquire an implicit voice.
8. MIDI remains opt-in. Selecting an external output disables internal monitoring to avoid doubling but does not alter the saved generator.
9. All visible controls need keyboard and touch operation, visible focus, contextual help, reduced-motion safety, and axe serious/critical coverage.
10. Any added initial asset or dependency must preserve the 200 KiB gzip JavaScript budget, 400 KiB initial/offline-shell budget, no runtime CDN dependency, and physical Android C10 budgets.

## 2. Shared improvement priorities

Priority meanings:

- **P0 — acceptance:** required to close an existing release gate or prevent data/audio loss.
- **P1 — next value:** meaningful musical or workflow improvement with a bounded implementation path.
- **P2 — exploration:** useful direction that needs discovery, profiling, or product validation first.
- **Deferred:** intentionally outside the current product contract.

Cross-module work should generally happen in this order:

1. Close Phase 7 listening, scheduler-jitter, and physical Android C10 gates.
2. Add automated parameter-boundary, panic/disposal, live-versus-bounce, and migration tests before extending DSP.
3. Improve musical editing and module-to-module context without creating a second transport or breaking deterministic generation.
4. Consider new synthesis/sample techniques only after measuring bundle, memory, polyphony, and offline-render cost.

## 3. Drums

Orbit (AD-024) adds an expanded editor for all eight lanes. Step toggles, moving hits and circular rotation use the manual masks. Swing remains a module-wide parameter. The rack retains its compact grid.

### Released contract

- Generator: six deterministic styles — Four, Broken, Latin, Electro, Half-time, and Odd — over 16 or 32 steps.
- Generator controls: Steps, Style, Swing, and Humanize. Eight hidden uint32 lane masks plus an override bitset persist step edits. A hidden mutation-depth value reproduces the selected level in projects and compact links.
- Event model: eight lanes mapped from MIDI notes 36–43, with deterministic velocity/timing variation and direct step toggling.
- Mutation: one click on levels 1–4 toggles 1/3/6/10 deterministic cells per 16-step bar, scales to 2/6/12/20 over 32 steps, preserves foundational kick/snare downbeats, and excludes every manually overridden lane. Random fully reshuffles generated lanes while retaining manual overrides.
- Sound engine: `ProceduralDrumVoice`; eight preallocated lane buses and two deterministic rendered buffer variants per lane. Triggering creates only the required one-shot buffer source.
- Sound controls: Tone, Punch, Decay, Pan, Delay send, and Reverb send.
- Released kits: Foundation, Fracture, Solar, Voltage, Weight, and Tilt.
- Default routing: MIDI channel 10. Separate lanes currently share that channel.

### Known limitations

- Lane identity is fixed to eight internal roles and MIDI notes; users cannot remap note numbers per lane.
- Tone/Punch/Decay are global macros rather than per-lane sound controls.
- Step editing stores binary on/off masks; per-step velocity, probability, ratchets, flam, and microtiming are unavailable.
- Kit synthesis is rendered when the voice is built; it is not a continuous per-hit synthesis graph.

### Improvement backlog

- **P1:** per-step velocity/accent and probability while preserving a compact deterministic representation and editable 32-step masks.
- **P1:** persistent lane mute/solo and optional GM note mapping with explicit project/link schema treatment. Orbit Solo is temporary.
- **P1:** per-lane macro offsets for tune, decay, and level, exposed progressively so mobile remains compact.
- **P2:** deterministic ratchets, flam, rolls, and conditional fills that remain stable across loop boundaries and mutation.
- **P2:** user-authored kit variants built from procedural recipes, not arbitrary runtime downloads.
- **Deferred:** user sample import until the sampling/storage/provenance backlog is explicitly approved.

### Required evidence for changes

- Golden patterns for all six styles and edited lane masks; deterministic 16/32-step mutation fixtures.
- Every lane/kit/variant finite, distinct, DC-safe, and level-matched; no trigger-time reusable-node allocation.
- MIDI note/channel mapping and exported SMF verified independently from internal sound macros.

## 4. Bass

### Released contract

- Generator: monophonic key-aware bass lines with Anchor, Walk, Pulse, Round, Dub, and Jump strategies.
- Generator controls: Style, Steps, Range, Density, Drive (MIDI velocity), Octave, and Gate.
- Sound engine: one persistent monophonic voice with preallocated sine/square/saw sources, one-octave sub oscillator, resonant low-pass filter, dry/drive crossfade, amplitude envelope, and legato glide.
- Legato rule: glide happens only when a note begins before the previous gate ends; separate notes retrigger.
- Sound controls: Wave, Cutoff, Resonance, Envelope, Drive (audio saturation), Glide, Sub, Pan, and sends.
- Released presets: Roundhouse, Clearline, Shortwood, Undertow, Ember, Orbit, Block, and Nightfloor.

### Known limitations

- Strictly monophonic; no controlled duophony or chord mode.
- Generator Drive and Sound Drive share a label but affect different domains; contextual help is required to distinguish them.
- Filter topology is a `BiquadFilterNode`, not the Acid worklet's four-stage nonlinear model.
- Glide behavior is gate-overlap based and has no explicit always/legato/off mode.

### Improvement backlog

- **P1:** clearer domain labeling in dense/mobile views for MIDI Drive versus Sound Drive.
- **P1:** generator rhythm controls for rests, syncopation, tie probability, and phrase cadence without changing the six released styles.
- **P1:** selectable glide policy (off, legato, always) with deterministic tests and no stuck pitch automation.
- **P2:** optional filter models behind the same macro contract, benchmarked against the current persistent graph.
- **P2:** scale-degree constraints, approach notes, and chord-following context shared with Chords rather than duplicated harmonic logic.
- **Deferred:** polyphonic Bass unless a real workflow demonstrates the need.

### Required evidence for changes

- Monophonic allocation and overlap fixtures at 20–300 BPM; pitch and cutoff ramps remain finite and bounded.
- Generator/MIDI goldens for all styles and any harmonic-context mode.
- Saturation harmonic analysis, loudness matching, panic/disposal, and physical Android CPU evidence.

## 5. Acid

### Released contract

- Generator: key-aware monophonic acid phrases with Fill, Steps, Range, and generator Decay controls. Events can carry Accent and Slide flags.
- Sound engine: dedicated `sequens-acid` AudioWorklet with PolyBLEP saw/square oscillator, four-stage TPT low-pass processing, bounded resonance, filter/amplitude envelopes, accent, slide, saturation, DC blocking, readiness, and offline sync barrier.
- Slide rule: a new note glides only when it overlaps an outgoing event marked Slide; otherwise the envelope retriggers.
- Sound controls: Wave, Cutoff, Resonance, Env amount, Decay, Accent, Slide, Drive, Pan, and sends.
- Released presets: Pulsewire, Clearcut, Hollow, Razorleaf, Rubberline, Neoncoil, Nighttrace, Scorch, Liquidstep, Pinpoint, Lowcurrent, and Glasswire.

### Known limitations

- One voice and one filter model; no oscillator tuning, pulse width, or alternative envelope curves.
- Generator Decay controls note/MIDI duration while Sound Decay controls internal envelopes.
- Worklet failure is surfaced, but there is no user-facing recovery action beyond restarting audio/app state.
- No pattern-level editor dedicated to accents, slides, ties, or octave transposition.

### Improvement backlog

- **P0:** keep profiling scheduler/worklet interaction while the browser jitter gate remains open; do not hide host jitter by relaxing the metric.
- **P1:** explicit Acid step editor for note, rest, accent, slide, and octave while preserving deterministic generator fallback and Undo.
- **P1:** user-facing worklet recovery/status diagnostics with safe graph reconstruction outside scheduler callbacks.
- **P1:** clearer labels for generator Decay versus Sound Decay on narrow screens.
- **P2:** additional bounded filter/envelope character modes implemented inside the existing worklet message contract.
- **P2:** deterministic phrase transforms such as rotate, transpose, invert accents, and density-preserving mutate.

### Required evidence for changes

- Extreme-parameter renders at supported sample rates; finite PCM, DC, true-peak, and loudness gates.
- Worklet readiness/failure/sync tests for live and offline paths.
- Accent/slide transition fixtures, click tests, and unchanged MIDI/SMF output for sound-only edits.

## 6. Chords

### Released contract

- Generator: key-aware progressions of 1–8 chord events with Triad, 7th, 9th, Sus 2, or Sus 4 voicings.
- Generator controls: Chords, Quality, Duration, and Strum.
- Sound engine: eight persistent dual-oscillator slots with per-slot filters, envelopes, and stereo placement plus one shared chorus contribution.
- Allocation: an available slot first; otherwise the quietest and then oldest slot, protecting supported multi-note voicings.
- Sound controls: Tone, Attack, Release, Width, Chorus, Pan, and sends.
- Released presets: Velvetframe, Slowbloom, Softpress, Drawline, Prismveil, Feltcut, Horizon, Undercanopy, Daybreak, and Cloudcurrent.

### Known limitations

- One global Quality applies to the whole progression; there is no per-step chord editing or inversion control.
- Harmony follows the project key but cannot yet express borrowed chords, secondary dominants, or explicit degree sequences.
- Eight slots can steal voices with long releases or dense ninth chords.
- Shared chorus has one character and no exposed rate/depth split.

### Improvement backlog

- **P1:** editable scale-degree progression with inversion and octave per chord, stored deterministically and consumable by Arp/Bass.
- **P1:** voicing controls for close/open/drop styles with voice-leading cost tests and MIDI export parity.
- **P1:** visualize slot pressure/stealing when long Release meets dense voicings.
- **P2:** controlled harmonic tension options (borrowed/sus/add tones) that never imply a copyrighted progression library.
- **P2:** chorus character modes behind the existing shared topology and mono-compatibility gate.
- **Deferred:** unlimited polyphony; retain a bounded voice ceiling for mobile performance.

### Required evidence for changes

- Golden pitch sets and deterministic voice-leading fixtures in every key/scale.
- Eight-slot allocation, stealing, release, panic, and mono-retention tests.
- Arp follow-context and SMF regressions whenever the chord data contract changes.

## 7. Permanent mixer

### Released contract

- Permanent full-width panel opened from the header beside Workspace; it is not available from New module.
- Provides the only UI surface over the rack's shared audio graph and never creates a pattern or voice.
- Channel controls: internal level, solo, mute, panorama, delay send, reverb send, and meters for audible modules.
- Responsive presentation: three compact channels per narrow portrait row where width permits, expanding to four, five, or six columns in landscape and desktop; each channel places its LED meter directly beside its vertical fader before the optional PAN and send controls.
- PAN and SENDS start hidden across all channels and are revealed independently by accessible pressed-state heading toggles. On desktop, PAN occupies the first knob row and Delay/Reverb share the second.
- Rack controls: Delay division, Delay feedback, Delay return, Reverb return, Master character, and master meter.
- Shared graph: cross-feedback stereo delay (Clean native or Tape WebAssembly, with optional wear and drive), one reverb (Room procedural convolution or Hall WebAssembly FDN), headroom stage, soft clipper, and live meter taps.

### Known limitations

- There are no buses, submixes, or additional mixer instances; introduce those routing concepts before considering another mixer surface.
- No channel EQ, insert effects, groups, sends beyond delay/reverb, automation, or scene morphing.
- Metering is diagnostic rather than a calibrated mastering display.
- Delay and reverb character choices are fixed; bundled demos are fetched on demand and are not part of the offline shell.

### Improvement backlog

- **P0:** obtain explicit listening approval for neutral/space/character directions and the final mixed starter rack.
- **P0:** validate the shared graph and 16-module/140 BPM load on the physical Android reference device.
- **P1:** gain staging guidance, peak-hold/clip indication, and clearer pre/post-send semantics.
- **P1:** compact channel EQ or tone trim only if profiling shows the shared graph remains inside C10.
- **P1:** scene-safe mixer snapshots and deterministic interpolation, with no hidden changes to generator state.
- **P2:** additional shared effect characters or effect bypass, keeping a single bounded graph.
- **Done (2026-11-29, AD-020):** Delay wear and Delay drive add tape/BBD character to the single shared delay, default off. Listening and Android profiling remain open; see [delay-character.md](delay-character.md).
- **Done (2026-11-30, AD-021):** Delay type (Clean | Tape) and Reverb type (Room | Hall) add WebAssembly effect characters to the single shared graph, default Clean/Room. Listening and Android profiling remain open; see [wasm-engine-poc.md](wasm-engine-poc.md).
- **Deferred:** arbitrary plugin/insert routing, per-module convolution, or DAW-style unlimited buses.

### Required evidence for changes

- Live/mix/stem parity, channel isolation, solo/mute truth table, and tail-completion tests.
- Loudness, true peak, DC, mono, meter accuracy, and no-feedback-runaway analysis.
- Explicit A/B listening notes and physical Android render-capacity/UI-frame measurements.

## 8. Arp

### Released contract

- Generator: Up, Down, Up/down, or seeded Random traversal at 1/4–1/32 rates, spanning 1–4 octaves.
- Generator controls: Direction, Rate, Span, Gate, Follow chords, and Octave.
- Harmonic context: when enabled, follows the first Chords module; otherwise derives tones from the project key.
- Sound engine: four persistent dual-source pluck slots with deterministic available/earliest-ending/oldest allocation.
- Sound controls: Tone, Brightness, Decay, Character, Pan, and sends.
- Released presets: Threadlight, Dewpluck, Crystalstep, Softpixel, Needledrop, Copperkey, Nightbead, and Quickglass.

### Known limitations

- Follows only the first Chords module and offers no explicit context-source selector.
- Pattern has no hold, repeat, skip, ratchet, latch, or per-step octave lane.
- Four voices can steal long-decay notes at dense rates.
- Random direction is seed-stable but has no user-visible phrase-shape constraints.

### Improvement backlog

- **P1:** explicit Chords source selection by stable module ID, with graceful fallback when the source is deleted.
- **P1:** deterministic pattern modes for order, octave sequence, skip/repeat, and rhythm masks.
- **P1:** visual indication of source chord and current traversal position without coupling visibility to playback.
- **P2:** latch/hold workflow and chord capture, designed for keyboard and touch.
- **Implemented performance baseline (2026-08-27):** mobile live playback uses three Arp slots inside the shared 32-voice rack budget; full live/offline profiles retain four. Further adaptation still requires Android profiling and must preserve deterministic stealing.

### Required evidence for changes

- Goldens for every direction/rate/span/source combination and source deletion/reorder cases.
- Four-slot maximum-rate allocation, gate/decay separation, panic, and shared-delay topology tests.
- Cross-device link round trips and unchanged MIDI/SMF for sound-only edits.

## 9. Euclid

### Released contract

- Generator: three independent Bjorklund rings. Each ring owns Steps (2–16), Hits (0–16, clamped to its step count), Rotation, and MIDI Note.
- MIDI channels: Together uses the module channel; Separate adds channel offsets 0–2.
- Event lanes preserve ring identity and independent lane lengths.
- Mutation: level 1 rotates one ring, level 2 rotates all rings, level 3 also changes their hit counts, and level 4 regenerates ring lengths, hits, and rotations. Random performs the same full structural regeneration from a fresh seed; every result remains reversible.
- Sound engine: exactly three persistent tuned-percussion chains with carrier, overtone, FM modulator, filter, envelope, and panner. Active-ring retriggers use a 2.5 ms crossfade.
- Sound controls: Tone, Decay, Spread, Pan, and sends.
- Released palettes: Orbit, Shards, Cairn, Circuit, Tide, and Skein.

### Known limitations

- Sound macros are global; ring contours are distinct but not independently editable.
- Rings emit fixed velocities and lack probability, accent, mute, or per-ring length scaling beyond Steps/Hits.
- Separate-channel mode assumes the next two MIDI channels are available.
- Orbit edits rotation by dragging, buttons or slider. Note editing stays in the rack controls.

### Improvement backlog

- **P1:** per-ring mute, velocity/accent, and optional probability with deterministic loop behavior.
- **Implemented P1:** Orbit provides a three-ring editor with independent loop cursors, keyboard controls and a compact mobile layout. See AD-024.
- **P1:** validate/warn when channel offsets would exceed MIDI channel 16.
- **P2:** per-ring sound offsets for tune/decay/tone/pan while retaining exactly three chains.
- **P2:** polymetric reset/phase options and deterministic ring-to-ring mutation.

### Required evidence for changes

- Bjorklund goldens for boundary hits/steps/rotations and independent lane lengths.
- Three-chain allocation and dense same-ring click tests; palette loudness and DC gates.
- Together/Separate MIDI channel fixtures, including channel-16 boundary behavior.

## 10. Piano roll

### Released contract

- Manual editor rather than a generative phrase source. Each of eight slots stores its own authored pattern.
- Generator/editor controls: 16/32/64-step Length and Chromatic/In key pitch mode.
- Note operations: add, move, resize, keyboard edit, delete, project-key snapping, per-note velocity/accent, and scale-degree/octave phrase transposition.
- Navigation and harmony: Fit plus 50/75/100/150/200% zoom, scrollable pitch keyboard, scale/chord-tone highlighting, selectable Chords sources, chord stamping, and routed live audition.
- Melody library: 20 original key-aware examples ordered from simple to advanced; loading one atomically replaces the phrase and selects its native 16/32/64-step loop.
- Loop shortening is non-destructive: notes beyond the active boundary stay in the project slot, remain silent and absent from MIDI export, and return when the loop expands.
- Sharing: Piano data is project-only and intentionally rejected by compact links.
- Sound engine: eight persistent electric-piano slots with carrier, 3.01-ratio FM strike, 2.005 partial, filter, envelope, panner, and one shared tremolo LFO.
- Sound controls: Tone, Bell, Decay, Tremolo, Pan, and sends.
- Released presets: Amberkey, Velvet tine, Silver bell, Tinewire, Mufflekey, Night felt, Sun tine, and Reed shimmer.

### Known limitations

- No quantize, copy/paste, multi-select, or loop-range selection.
- Harmony source selection is editor-local rather than part of the saved Piano slot contract.
- Built-in melodies are fixed authored examples rather than seed-driven generators; they become ordinary editable Piano notes after loading.
- Project-only sharing makes quick cross-device links impossible for authored phrases.
- Eight voices can steal notes in dense chords with long Decay.

### Improvement backlog

- **P0:** explicit listening approval for all Piano directions before altering the default/demo musical content.
- **Implemented P1 (2026-08-28):** per-note velocity lane, accent marking with an audible velocity floor, and diatonic phrase transposition through rack Undo/Redo.
- **P1:** multi-select, copy/paste, duplicate, and quantize with full Undo boundaries.
- **Implemented P1 (2026-08-28):** non-destructive length changes with persisted overflow notes excluded from playback and MIDI export.
- **Implemented P1 (2026-08-28):** accessible zoom/scroll, pitch keyboard, optional routed audition, selectable Chords context, chord-tone highlighting, and chord stamping.
- **Implemented P1 (2026-08-28):** 50% and 75% compact zoom, octave transforms, and 20 progressively structured key-aware melody examples with atomic loop-length synchronization.
- **P2:** a new compact-link representation only after a size/security design proves bounded payloads and compatibility.
- **P2:** sustain-pedal or articulation lanes, with MIDI and internal-envelope semantics specified separately.

### Required evidence for changes

- Pointer, touch, and keyboard editing tests at both mobile reference heights; focus restoration from the full-screen dialog.
- Exact project round trips for all eight slots, velocity, selection-independent state, and Undo/Redo.
- Eight-slot stealing, dense chord, tremolo sharing, panic, and sound-versus-MIDI independence tests.

## 11. CC Control

### Released contract

- External-MIDI-only module with `silent-cc-v2`; no internal voice, strip, panorama, or sends.
- Four controls, each with CC number, absolute MIDI channel, and current value.
- Loop length: 1–8 bars. Movement recording captures quantized automation points for the four value knobs.
- Recorded automation makes the module project-only; static CC modules remain compact-link shareable.
- Static values and recorded points export through the MIDI/SMF control-event path.

### Known limitations

- Only four controls and one flat automation lane per control.
- Recording captures UI movement rather than incoming hardware MIDI learn.
- No thinning/smoothing, curve shapes, point editor, overdub modes, or named CC dictionary.
- Channels are absolute per control and separate from the module's base route semantics.

### Improvement backlog

- **P1:** MIDI learn for CC number/channel with explicit permission and conflict feedback.
- **P1:** accessible automation lane editor, point deletion, thinning, and deterministic interpolation rules.
- **P1:** overdub/replace/touch/latch recording modes with clear loop-boundary behavior.
- **P2:** user labels and a standard CC-name dictionary without changing encoded numeric values.
- **P2:** bounded compact sharing for small automation sets, gated by payload-size tests.
- **Deferred:** implicit internal synth destinations; these require a separately designed modulation matrix.

### Required evidence for changes

- Exact timestamp/value/channel fixtures, loop shrink/clamp cases, MIDI denial/recovery, and SMF inspection.
- Project migration and local-only classification tests for recorded data.
- Proof that live/bounce/stems still allocate no internal audio nodes.

## 12. Mod

### Released contract

- External-MIDI-only module with `silent-mod-v2`; no internal voice, strip, panorama, sends, or internal target.
- Three independent tempo-synchronised LFOs.
- Per LFO: Enabled, CC, Channel, Shape, Rate, Depth, Fade, Center, and Unipolar/Bipolar mode.
- Shapes: sine, triangle, square, saw up, and saw down. Rates span 1/4 beat through 8 beats; loop length is 1–8 bars.
- Seeded generation produces bounded MIDI CC events and exports them through SMF.

### Known limitations

- Fixed control-rate event density and no user control over smoothing/resolution.
- No phase offset, retrigger mode, one-shot envelope, sample-and-hold, or cross-LFO relationships.
- No MIDI learn or destination naming.
- Internal modulation is deliberately absent.

### Improvement backlog

- **P1:** phase offset, transport-retrigger/free-run policy, and one-shot/fade-out modes with deterministic timelines.
- **P1:** configurable but bounded output resolution, with MIDI bandwidth warnings and event-count budgets.
- **P1:** MIDI learn and destination labels shared with CC Control.
- **P2:** sample-and-hold and seeded random shapes, explicitly stable across export and loop boundaries.
- **P2:** simple LFO relationships such as shared phase or integer ratios, without creating feedback graphs.
- **Deferred:** internal destinations until a modulation-routing phase specifies target discovery, smoothing, cycles, persistence, UI, and C10 cost.

### Required evidence for changes

- Boundary tests for every shape/rate/mode, 0–127 clamping, fade, phase, loop reset, and maximum event counts.
- Web MIDI timestamp and SMF equality across repeated seeds.
- Proof that live/bounce/stems remain audio-node-free.

## 13. Module interaction roadmap

Potential interactions must use stable IDs and explicit source selection. Deleting or duplicating a source must have a deterministic fallback and must never leave a hidden dependency.

- **Chords → Arp:** replace “first Chords module” with explicit source selection while preserving automatic fallback for migrated projects.
- **Chords → Bass:** optional scale-degree/chord-tone guidance; generator output changes, sound does not.
- **Scenes → Mixer:** capture rack mix and channel state only after interpolation and launch-boundary semantics are specified.
- **CC/Mod → internal targets:** deferred to a dedicated routing design. It must prevent cycles, bound update rates, smooth targets, distinguish project/link support, and preserve external-only defaults.
- **Piano/Drums manual data → compact links:** requires a new bounded encoding rather than silently inserting large payloads into patch schema 5.

## 14. Data and migration rules for future modules

- Never repurpose an existing parameter key, preset ID, or compact index for a different meaning.
- Adding a parameter requires a default that reproduces the previous behavior and migration tests from every supported project schema.
- Adding/reordering presets requires a patch-schema decision before release.
- Removed runtime behavior must not survive as hidden DSP. If compatibility is intentionally dropped, use an explicit schema/cache boundary and document the data loss/mapping.
- Manual/editor data belongs in project documents until a separate compact representation is proven safe and ≤400 bytes in randomized coverage.
- Bundled demo JSON is on-demand content, not part of the initial PWA shell. Demo changes require listening approval when they change audible defaults or mix balance.

## 15. Definition of done for any module improvement

An improvement is not complete until all applicable items are recorded:

- product intent and priority, with out-of-scope behavior stated;
- generator golden changes reviewed intentionally;
- project and compact-link migrations/round trips;
- Web MIDI and SMF parity or explicitly accepted output changes;
- live, mix WAV, and stem parity through the shared factory;
- finite PCM, DC, loudness, true peak, clicks, panic, disposal, and voice-ceiling evidence;
- Svelte/TypeScript, unit/property, Playwright desktop/mobile, and accessibility results;
- bundle/offline-shell budgets and no new runtime network dependency;
- quiet-host scheduler result and physical Android C10 evidence when audio/UI load changes;
- loudness-matched human listening approval for any audible DSP, preset, default, starter, or demo change;
- documentation updates here, in the relevant architecture decision, and in the active phase evidence.

## 16. Suggested next sequence

1. Close current Phase 7 acceptance: use the Workspace → Diagnostics acceptance harness on the reference Android phone, record the full ten-minute C10 report, and complete Mixer, Piano, Euclid, and final mixed-starter listening. The local browser scheduler-message gate passed after the 2026-08-27 interval-jitter correction; physical MIDI jitter remains part of C10.
2. Run a short product-use observation period before choosing module expansion work.
3. Prefer workflow depth first: Piano editing, explicit Chords context sources, CC automation editing, and Drum per-step expression.
4. Add synthesis breadth only when listening feedback identifies a concrete missing role.
5. Design internal modulation, sample import, or additional modules as separate phases rather than incremental hidden scope.

## 17. Synth

### Implemented contract

- Generator: deterministic key-aware monophonic lead phrases with Motif, Climb, Fall, Answer, Orbit, and Drift contours.
- Generator controls: Phrase, Steps, Density, Range, Octave, Gate, and Repeat. A zero-density phrase retains one final tonic cadence.
- Mutation: levels 1–2 preserve cadence while changing bounded phrase details, level 3 changes phrase structure while retaining cadence, and level 4 creates a new deterministic phrase.
- Sound engine: one persistent monophonic graph with three selectable main oscillators, one blended/detuned secondary oscillator, resonant low-pass filter, velocity-sensitive filter envelope, amplitude envelope, mild saturation, and DC blocking.
- Sound controls: Wave, Shape, Cutoff, Resonance, Filter env, Attack, Release, Glide, Pan, and shared sends.
- Presets: Signal, Soft arc, Dayline, Hollow point, Quick pulse, Twin path, Night signal, and Glass current.
- Persistence: project schema 6 and patch schema 5 append Synth without changing any earlier compact index. Patch schema 4 remains readable because the new rows are additive.

### Open acceptance and backlog

- **P0:** loudness-matched human approval of all eight presets and physical Android C10 evidence with Synth in the 16-module rack.
- **P1:** observe real phrase use before changing defaults or adding controls.
- **P2:** explicit Chords source selection by stable module ID with visible deletion fallback.
- **P2:** deterministic rotate, invert-contour, and scale-degree transpose transforms.
- **Deferred:** manual note editing, polyphony, user wavetables/samples, and internal modulation routing.

## 18. Drone

### Implemented contract

- Generator: deterministic key-aware continuous fields with Rooted, Open fifths, Suspended, Cluster, Undertones, and Wandering layouts.
- Generator controls: Field, 1/2/4/8-bar Cycle, two-to-four Voices, Register, Spread, Changes, and Tension. Lane zero is one uninterrupted tonic anchor; every upper lane covers the complete cycle with adjacent sustained events.
- Mutation: level 1 changes one upper-lane velocity, level 2 replaces one upper lane, level 3 regenerates all upper lanes, and level 4 regenerates the complete deterministic field. Levels 1–3 preserve the exact anchor.
- Sound engine: four persistent lanes with triangle fundamentals, sine partials, low-pass filters, envelopes, panorama, one shared slow filter LFO, one shared panorama LFO, and one deterministic band-limited air source. Adjacent events on one lane glide without retriggering or dropping the envelope.
- Sound controls: Body, Tone, Motion, Air, Shimmer, Width, Attack, Release, Pan, and shared sends.
- Presets: Warm Halo, Deep Current, Quiet Choir, Silver Air, Tidal Glass, Night Bloom, Frozen Light, and Open Sky.
- Presentation: a compact sustained-field timeline replaces the sixteenth-note button grid while retaining a semantic, screen-reader-readable summary.
- Persistence: project schema 7 and patch schema 6 append Drone after Synth without changing earlier compact indexes. Patch schemas 4 and 5 remain readable.

### Open acceptance and backlog

- **P0:** human listening approval for all eight presets and physical Android C10 evidence with Drone in the 16-module rack.
- **P1:** observe real ambient arrangements before changing the default field, motion, or envelope balance.
- **P2:** explicit Chords source selection by stable module ID with visible fallback semantics.
- **P2:** optional Freeze performance workflow only after its project, scene, MIDI-note-off, and transport semantics are specified.
- **Deferred:** samples, granular processing, per-module convolution, arbitrary modulation routing, and unlimited voice counts.

## 19. Resonator

### Implemented contract

- Generator: deterministic key-aware Rain (scattered notes), Pulse (a wandering steady beat), Chime (chord-tone cascades) and Strum (rolled chord tones) styles. Controls: Style, Steps (8–64), Density, Octave, Range, Gate and Dynamics. The first event is an anchor at step 0, and durations never cross the loop end.
- Mutation: level 1 swaps pitches on two events, level 2 swaps pitch and velocity on four, level 3 on every non-anchor event, level 4 regenerates the pattern. Levels 1–3 keep the anchor and every start step.
- Sound engine: the Rust/WebAssembly physical model of AD-022 — Karplus-Strong string or six-mode modal bar, bell or glass, excited by pluck, strike or bow, with three sympathetic strings. Six voices with oldest-first stealing.
- Sound controls: Material, Exciter, Tone, Decay, Damper, Position, Sympathy, Width, Pan, and shared sends.
- Presets: Night Harp, Silk Koto, Wood Bar, Temple Bell, Glass Bowl, Bowed String, Singing Glass and Hammered Wire.
- Persistence: project schema 9 and patch schema 8 append Resonator after Drone without changing earlier compact indexes.

### Open acceptance and backlog

- **P0:** human listening approval for all eight presets and physical Android C10 evidence with Resonator in the 16-module rack (pass A4 and table B of [wasm-acceptance-sheet.md](wasm-acceptance-sheet.md)).
- **Resolved (AD-023):** link budget. Five-module racks with Resonator stay at or below the SDD 400 bytes (worst 290); the every-type rack keeps 440 as its ceiling.
- **P1:** a Resonator body as a shared insert, so other modules can excite it, only after its routing and CPU cost are specified.
- **P2:** per-mode material editing and sympathetic tuning to a chosen chord.
- **Deferred:** a TypeScript fallback engine; sample-based exciters.
