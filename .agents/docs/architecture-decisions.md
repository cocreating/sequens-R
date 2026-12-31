# Architecture decisions

This file records project-level choices that refine the SDD. Product behavior and phase gates remain governed by the SDD unless a decision is explicitly amended here.

## AD-001 · Product baseline

Status: accepted on 2026-08-22.

- Product name: **sequens-R**.
- Scope: v1 as defined by the SDD.
- Development and verification are local until a hosting approach is selected.
- Product and engineering language: English.
- The intended seed corpus is 40 original grooves distributed across six styles. During development, use one representative groove per style so the behavior can be tested before expanding the corpus at the end.

## AD-002 · SvelteKit evaluation

Status: accepted on 2026-08-23.

Decision: continue with **Svelte 5 + Vite** and do not migrate the application to SvelteKit at this stage.

Rationale:

- sequens-R is a single-screen, browser-only, offline-first instrument with no server data flow.
- SvelteKit would not improve AudioWorklet execution, event scheduling, synthesis, MIDI timestamping, or polyphony.
- The current initial JavaScript bundle is 43.16 KiB gzip, comfortably below the SDD's 200 KiB limit.
- SvelteKit's routing, layouts, server endpoints, and prerendering do not currently offset the additional SSR guards, adapter configuration, and migration surface required by the browser-only audio engine.
- The existing Vite PWA integration already supplies the required offline application shell.

Reconsider this decision if the application gains multiple URL-based sections, authentication, cloud persistence, server endpoints, or a public content site that materially benefits from prerendering or server rendering. Any migration must be benchmarked against the SDD performance budgets before acceptance.

## AD-003 · Local project persistence

Status: accepted on 2026-08-24.

Decision: persist a versioned project document in native IndexedDB through a small project-specific boundary; do not add a storage library.

- The document already contains `racks`, `activeRackId`, scenes, and settings even though the Phase 2 surface exposes one rack. This prevents a schema replacement when multi-rack UI arrives.
- URL-fragment patches remain independent drafts. Fragment decoding has priority and skips IndexedDB entirely; the draft becomes local only through explicit Save.
- IndexedDB values and history entries receive plain `$state.snapshot(...)` objects. Svelte proxies never cross clone or storage boundaries.
- Project import runs through the same migration and validation path as IndexedDB restoration.
- `navigator.storage.persist()` is requested from the explicit Save gesture; ordinary edits still autosave without prompting.
- New documents use `New Project` as their default name. Migration rewrites only the former exact default `Untitled Project`, preserving every user-authored project name.
- Versioned example documents may ship under `public/projects/` and enter the app only through the ordinary import/migration boundary. A validated `public/projects/index.json` catalog drives the Workspace demo picker. Each entry carries a required genre, and the current twenty schema-version-7 demos are grouped as seven Minimal Techno, seven Minimal House Techno, and six Ambient Techno & Breakbeats projects at 84–168 BPM. Every demo uses two or three musical modules with eight slots each and exposes Intro/Groove/Variation/Peak scenes drawn from slots 2, 0, 5, and 3 so the four scenes form one arc. Synth is not mandatory: a demo may omit it where the archetype has no lead voice. A demo declares at most four of the eight drum lanes, and every pattern slot is masked to that set, so the four-sound ceiling holds in all four scenes. Demos persist rack mix state and use the permanent Mixer panel. The original Basic Electro document remains an unlisted migration fixture rather than a catalog entry. All catalog files are regenerated with `npm run demos:generate`.

## AD-004 · Phase 3 export contract

Status: accepted on 2026-08-24.

- MIDI and WAV exports offer 1, 2, 4, or 8 bars, with 4 bars selected by default.
- A rack MIDI export is SMF Type 1 with a conductor track plus one track per sound-generating module. Each module also has its own MIDI export action.
- A WAV mix is a stereo PCM16 file rendered through `OfflineAudioContext` and the same internal voice classes used for live monitoring.
- Separate PCM16 WAV stems are delivered together in one uncompressed ZIP file. The ZIP writer is project-owned and dependency-free.
- Export code remains local-only and adds no runtime network access or third-party dependency.

## AD-005 · Phase 4 desktop state and sharing

Status: accepted on 2026-08-24.

- The desktop studio surface activates through the same `64rem` (1024 CSS px) media query in JavaScript and CSS. Core modules keep their existing mobile surface; Phase 4 desktop modules historically rendered a concise playback-only plate below that threshold. AD-009's implemented Phase 6 mobile editors supersede that historical restriction.
- The patch schema is version 2. Version 1 links remain readable because the five original module indexes are unchanged. New shareable desktop generators append indexes; Piano roll is rejected at the codec boundary and must travel in a project file.
- The project schema is version 2 and migrates version 1 documents. Piano-roll notes live in their active `PatternSlot` as `handEdited` pattern data. Recorded CC motion lives on its module. Either kind of local authored data makes the module non-shareable until the automation is cleared where applicable.
- Rack, history, and persistence boundaries clone the JSON-safe project domain explicitly. This strips Svelte proxies while preserving manual patterns and automation before they cross undo/history, IndexedDB, or audio snapshot boundaries.
- Module IDs use UUID-backed values rather than a process-local counter, preventing restored or imported projects from colliding with modules created later in the same session.
- CC automation is normalized both when the loop length changes and when a project crosses the import boundary, keeping every point inside its active loop.
- Multiple racks share one transport engine and only the active rack is published. Switching racks while playing uses the scheduler's existing immutable snapshot boundary, so the change lands on the next safe bar.
- File System Access is a desktop progressive enhancement. Unsupported environments and mobile continue through Blob downloads. Audio output selection similarly feature-detects `AudioContext.setSinkId()` and otherwise retains the system output.

## AD-006 · Phase 5 progressive enhancement and scenes

Status: accepted on 2026-08-24.

- The project schema is version 3. Scenes store only stable module-ID-to-slot assignments and migrate version 1/2 documents with an empty scene list. Launching publishes one immutable rack snapshot, so every assignment reaches the audio scheduler at the same bar boundary.
- Phase 5 does not implement Stabs, Rain, Sampler, or Performer. The SDD makes demonstrated usage a prerequisite for those backlog modules; no usage evidence was available during this phase.
- The Acid voice keeps its existing public scheduling interface while moving oscillator, accent/slide envelopes, and a four-stage zero-delay-feedback TPT ladder into one AudioWorklet. Live playback and offline bounce load the same processor.
- Media Session, position state, Screen Wake Lock, View Transitions, Web Animations, `content-visibility`, `scheduler.postTask`, and `AudioContext.renderCapacity` are progressive enhancements selected only through feature detection. Their original fallbacks were respectively in-app transport, no lock, immediate DOM updates, `requestAnimationFrame`, normal rendering, `setTimeout(0)`, and a fixed 16-module ceiling without render telemetry. AD-011 supersedes the last fallback with bounded platform-specific voice budgets.
- Persistence serialization runs at background priority after its existing debounce. The audio thread still consumes only immutable snapshots and never reads Svelte state.
- Playheads animate `transform` through Web Animations and receive one audio-clock correction per bar. Reduced-motion users get instant view changes and a discrete step-eased playhead, preserving essential position feedback without continuous sweeping motion.
- The diagnostics panel reports audio state, combined base/output latency, scheduler jitter, active voices, render load/underruns when available, and isolation state. It contains no telemetry or runtime network path.
- The accessibility gate combines semantic native controls, tab-pattern keyboard behavior, keyboard piano-note authoring/editing, focus recovery after deletion, reduced motion, visible focus, and automated axe/Chrome coverage.

## AD-007 · Layered contextual help

Status: accepted on 2026-08-24.

- Contextual Help has two explicit layers: a top-right General Help toggle for application panels and primary controls, plus an independent detailed Help toggle inside each desktop module. Neither mode changes or disables instrument behavior.
- General Help uses a fixed top-right readout so guidance remains visible while the user moves through the page. Module Help uses a stable readout inside its plate. Both avoid moving pointer-positioned tooltips, keep dense controls unobscured, and make longer explanations readable.
- General Help delegates `pointermove` and `focusin` through semantic `data-app-help-key` markers. Actual pointer movement is used so layout scrolling cannot overwrite a keyboard-focused description. Module Help delegates its local pointer/focus interest through `data-help-key`; schema-driven parameters resolve through their generator definition.
- Both Help buttons expose pressed state and persistent `aria-controls` relationships. Readouts are deliberately not live regions: keyboard users can reach the same controls and visible copy without generating noisy announcements on every pointer movement. Escape closes General Help even when focus is inside an input.
- The module header keeps DOM and visual focus order aligned: reorder, desktop full-width, collapse, the flexible editable name, then the actions disclosure occupy the first row. Collapse uses the same disclosure language as the rest of the app—a right chevron when closed and a down chevron when open. Monitor, solo, and mute share the second row. Selecting Help closes its disclosure and restores focus to the summary before contextual pointer/focus tracking resumes.

## AD-008 · Performance-first studio hierarchy and schema-driven controls

Status: accepted on 2026-08-24.

- At the time of this decision, the next product phase remained undefined until the existing studio hierarchy was consolidated. That consolidation is complete; AD-009 now defines Phase 6 as mobile editing parity.
- Transport, Random, Share, and module creation are the permanent performance path. The module rack remains in the document flow at full width on every surface; Workspace utilities stay out of that critical path until explicitly opened.
- Pause captures the scheduler's exact current beat, freezes every compositor playhead at that position, cancels internal and Web MIDI look-ahead, and sends MIDI Stop; Play reconstructs the audio-time origin from that beat and sends MIDI Continue. Stop remains a distinct reset-to-zero and panic action that hides the playheads.
- Tap BPM is an explicit post-SDD transport refinement. A compact header button visibly labelled `TAB` averages recent valid tap intervals and writes an integer from 20–300 BPM; manual edits also write integers. The native floating Tempo panel contains a prominent number input, a horizontal 20–300 range, ±1 buttons, half/double actions, and an additional Tap tempo button, preserving keyboard, pointer, and touch access without spending permanent header width. The 2026-09-10 refinement replaces the earlier vertical-slider layout; numeric edits normalize on blur or Enter, empty input restores the current tempo, and half/double actions disable when their result would exceed the supported range. Discrete tempo adjustments delimit undo groups. Existing project/share decoders retain tenth-BPM compatibility so older saved patches remain readable.
- Version 0.1.0 removes the former responsive transport relocation and the `header-initial-core-actions`, `header-core-actions`, and `header-end-actions` wrappers. One `app-header-controls` flex group now owns `transport-fields` followed directly by every global action on all viewport sizes; natural wrapping preserves one DOM/focus order and consistent button alignment without duplicated controls. Tempo uses its own native top-layer panel. Key combines root and scale in a single top-layer panel whose direct option-button grids replace both selects and remain open between selections; its dynamic accessible name exposes the current root and scale together. Random and Add Module remain in the same global sequence, and Add Module opens a native top-layer catalog of icon, name, and description buttons instead of maintaining a separate selected module type. The measured header height positions fixed studio popovers without overlap. A scroll-position-aware up-arrow is rendered only after 240 CSS px and honors reduced-motion preferences when returning to the document start.
- Project persistence, rack management, scenes, hardware, audio output, exports, shortcuts, and diagnostics remain fully available inside one top-layer `Workspace` panel. An icon-only toolbox button immediately after the compact TAB/Tempo/Key transport invokes the native popover; its accessible name remains `Workspace`.
- The shared rack mixer is the sole mixer surface, opened from the header immediately beside Workspace in a full-width top-layer panel. Mixer is no longer a module type or a New module option, and projects containing the retired type are rejected at validation rather than rendered as duplicate views. Its vertical faders write module level state, while adjacent segmented LED ladders read diagnostic peaks. PAN and SENDS are globally hidden by default and revealed from two heading toggles. Channels auto-fit toward three columns on narrow portrait mobile and four, five, or six as landscape/desktop width permits. Additional mixers remain out of scope until buses or submix routing exists.
- The popover is closed by default on every surface, supports explicit close, light dismiss, and Escape with focus restoration, and constrains its independently scrollable utility stack to the viewport. Removing the former sticky rail lets desktop module lanes use the complete studio width without maintaining separate expanded/collapsed layout states.
- Module headers retain reorder, monitor, solo, mute, and collapse as immediate controls. The desktop full-width toggle and chevron collapse precede the flexible name; the native per-module action disclosure follows the name. Help, duplicate, module MIDI export, and delete remain inside that disclosure.
- A desktop-only full-width toggle lets one module span every current lane for dense editing. It is local presentation state and does not alter the project document, generator output, or engine snapshot.
- Desktop modules flow through responsive CSS columns for a masonry-like layout: two columns at the desktop breakpoint and three on wide screens. A full-width module uses column spanning so it remains an isolated row.
- Module backgrounds are type-specific dark palette defaults. A native selector in each module action menu allows a user override; project normalization validates the palette and preserves the choice across save/import while missing legacy values receive the type default.
- Module plates present slots, mutation, pattern editing, and musical parameters before routing. MIDI output/channel, seed, copy, and automatic mutation scheduling live in `Output & advanced`; this is a presentation change only and does not alter project or patch schemas.
- `ParamDefinition.control` is the single source of UI control selection. Continuous performance parameters use rotary ranges, bounded integer parameters use steppers, short enumerations use segmented buttons, binary modes use switches, named modes use selects, and mixer levels use vertical faders on every viewport. Every custom presentation retains a native input or button surface and the existing generator schema remains module-agnostic.
- Drum lanes expose instrument names while retaining horizontal scrolling and native pressed buttons. All controls keep the 44 CSS px target, visible focus, labels, reduced-motion behavior, and automated axe coverage.
- Recognizable frequent actions use a compact icon-only command language across transport, sharing, creation, persistence, capture, hardware, and export. One local dependency-free Svelte renderer owns the selected outline SVG paths; every icon is decorative and every control keeps an explicit accessible name and 44 CSS px target. Ambiguous, destructive, recording, mutation, launch, routing, and module-menu commands retain visible text so compactness does not obscure consequence or state.

## AD-009 · Phase 6 mobile editing parity

Status: implemented with automated acceptance on 2026-08-25; physical Android acceptance remains open.

- Arp, Euclid, Piano roll, CC Control, and Mod become addable and editable below 1024 CSS px. The existing module types, parameter schemas, generators, project documents, patch indexes, scheduler snapshots, and audio/MIDI paths remain shared with desktop.
- Responsive presentation replaces capability gating. Desktop retains parallel lanes, global shortcuts, `AudioContext.setSinkId()`, and File System Access enhancements; those are not requirements for mobile parity.
- Dense mobile editors use progressive disclosure. The rack remains vertical and collapsible, only one dense body is expanded at a time, and Piano roll opens in a dedicated full-screen editing surface with explicit close and focus restoration.
- Horizontal scrolling is local to musical grids and editors, never the document. All critical actions retain native semantics or an accessible equivalent, visible focus, reduced-motion behavior, and 44 CSS px touch targets.
- UI visibility never controls audio or MIDI lifetime. Collapsed, off-screen, or temporarily hidden modules remain in the immutable engine snapshot and continue playing.
- The phase is accepted only with real Android evidence at 375 CSS px, now including all eleven module types after Synth, Drone, and Mixer-module retirement, and the C10 16-module/140-BPM load scenario. Desktop behavior and deterministic outputs must remain unchanged.
- The user's explicit 2026-08-25 amendment authorizes Phase 6 implementation while the already documented physical Phase 3 and Phase 5 acceptance evidence remains pending. It does not waive or mark those earlier gates complete.

## AD-010 · Phase 7 sound identity and mix

Status: specified and accepted on 2026-08-25; Phase 7.0 accepted, Phase 7.1–7.2 implementation/automated evidence completed, Drum, Bass, Acid, Chords, and Arp listening approved, Phase 7.7 Piano plus Phase 7.8 Euclid implementation/objective evidence completed, Phase 7.9 CC Control plus Phase 7.10 Mod automatically accepted, and Phase 7.11 v2-only library implementation completed by 2026-08-26. Mixer/Piano/Euclid listening, scheduler jitter, and physical Android C10 remain open.

- Phase 7 improves the internal monitor without changing deterministic pattern generation, Web MIDI events, MIDI clock, or SMF output. Generator parameters and sound parameters become separate validated contracts.
- Project schema 5 is the released-library boundary: schemas 0–4 normalize missing or retired sound IDs to each module family's current v2 default. Patch schema 4 rejects schemas 1–3 because the temporary registry rows were removed and their compact indexes are no longer meaningful.
- `RackModule.level` remains top-level for compatibility. `SoundState` adds engine version, stable preset ID, quantized macros, pan, and shared delay/reverb sends. `RackMixState` owns the single delay, reverb, and master configuration even when multiple Mixer UI modules exist.
- One `VoiceFactory` accepts `BaseAudioContext` and is the only voice mapping used by live monitoring and offline bounce. Continuous sound updates use short AudioParam ramps; topology/preset changes prepare outside scheduler callbacks and enter at the next note attack with a bounded crossfade.
- AudioWorklet voices expose readiness and a post-scheduling message barrier to offline rendering. Readiness/synchronization failure rejects deterministically, bounce releases every voice and shared graph through `finally`, and transport panic preserves future time-ordered sound changes while cancelling active notes.
- Chords uses eight persistent dual-oscillator/filter/envelope slots and one shared chorus contribution. Allocation selects an available slot, otherwise the quietest and then oldest voice, while protecting new attacks so supported five-note voicings remain intact.
- Arp uses four persistent dual-source pluck slots with velocity/gate articulation and deterministic earliest-ending/oldest allocation. It feeds the existing rack delay send and creates no private delay graph.
- Piano uses eight persistent bounded-FM/partial slots, deterministic earliest-ending/oldest allocation, velocity-dependent level/brightness, finite decay, and one shared tremolo LFO. Hand-authored patterns and MIDI output remain independent from its sound state.
- Euclid uses three persistent tuned-percussion chains keyed from its existing ring lanes. Active same-ring retriggers use a bounded 2.5 ms envelope crossfade rather than an instantaneous reset. Per-ring pitch, decay, tone, and stereo spread affect internal monitoring only; the generator, MIDI note/channel offsets, and SMF output remain independent from sound state.
- CC Control retains its append-only `silent-cc-v2` project/share preset and has an explicit null factory identity. It owns no internal voice, strip, panorama, or sends; live and offline rendering exclude it before audio-node construction while its MIDI automation path remains unchanged.
- Mod retains its append-only `silent-mod-v2` project/share preset and has an explicit null factory identity. Its three tempo-synchronised external MIDI CC LFOs own no internal voice, strip, panorama, sends, or audio modulation target; live and offline rendering exclude it before audio-node construction.
- Bass, Acid, Chords, Arp, Piano, Drums, and Euclid receive specialized voices in independent gated subphases. Mixer edits one shared graph. CC Control and Mod remain silent and do not gain internal modulation targets.
- The procedural engine is the acceptance baseline. Optional sample/impulse assets must be local, provenance-documented, legally redistributable, and removable without breaking the phase DoD.
- Released presets target −18 LUFS-I ±1 LU and ≤ −1 dBTP on deterministic eight-bar family phrases, using ITU-R BS.1770-5 measurements. Loudness matching precedes mandatory human A/B approval.
- The final audible catalog contains 12 Acid presets, 40 non-Acid presets (Bass 8, Chords 10, Arp 8, Piano 8, Euclid 6), and six Drum kits, plus explicit silent CC/Mod records. The retired Mixer preset position remains a reserved compact-wire gap so unrelated links keep their stable indexes without retaining a runtime Mixer type.
- Native Web Audio remains the engine. Tone.js, a second transport, cloud assets, user sampling, per-module convolution, and internal CC/Mod destinations are outside Phase 7.
- Phase 7 cannot be accepted without the existing C10 Android scenario at 16 active modules/140 BPM, all bundle/offline gates, live/bounce parity, migration/share evidence, and explicit listening approval for every audible family.
- Amendment, 2026-08-25, executed on 2026-08-26: the final library pass removes the temporary DSP/presets and performs a one-time local project/PWA cache invalidation. A release marker prevents repeat deletion, and Workbox uses a new Phase-7-v2 namespace. This supersedes permanent compatibility playback but does not waive listening, export, bundle, scheduler, or Android checks.
- Future changes for all eleven modules and the permanent Mixer are centralized in `module-improvement-roadmap.md`. That roadmap may propose work but cannot silently override accepted generator, MIDI, persistence, audio, performance, or accessibility contracts.
- The final Phase 7 gates use an in-app acceptance harness that prepares the fixed 16-module/140-BPM rack, aggregates ten minutes of worst observed browser diagnostics, accepts explicit physical measurements/listening decisions, and copies a Markdown report. The harness is evidence collection only: it cannot self-approve listening, infer physical MIDI jitter/xruns/UI profiling, persist acceptance, or replace the reference Android run.

## AD-011 · Adaptive Android audio budget and idle-work reduction

Status: implemented with automated acceptance on 2026-08-27; physical Android C10 validation remains open.

- The master derives pre-limiter headroom from the squared levels of audible, monitored modules that contain events. Neutral character bypasses the waveshaper completely, while non-zero character uses a dry/wet input crossfade. A fixed −2 dB output trim keeps the generated 5- and 14-module browser bounces below −1 dBTP without making either mix quieter than −24 LUFS-I.
- Live coarse-pointer surfaces at or below 64rem use five Chords slots, three Arp slots, four Piano slots, and a 32-voice rack budget. Other live surfaces use the released 8/4/8 pools and a 64-voice rack budget. Offline bounce retains the full pools. Voice stealing remains deterministic inside each family; the diagnostics panel exposes the active/budget count and dropped internal-note total.
- Muted, unmonitored, non-solo, empty-pattern, and control modules own no live internal DSP. Their voice graph is recreated when they become audible. Delay and convolution are constructed only after a non-zero return is requested, and per-module analysers exist only while a Mixer or Workspace meter surface is open.
- Acid precomputes stable smoothing coefficients, iterates a fixed parameter-key list, and bypasses sample-by-sample DSP for fully silent quanta with no pending event. Drum source accounting is capped at sixteen active entries.
- The clock posts every four render quanta while transport runs and every thirty-two quanta while idle. Scheduler-message jitter is the standard deviation of consecutive main-thread delivery interval errors, avoiding long-window browser clock drift while preserving the latency-corrected `getOutputTimestamp()` bridge used for Web MIDI timestamps.
- Hidden diagnostics poll every 500 ms and open meters every 100 ms. Closed Mixer/Workspace popovers do not render their heavy content, ordinary module plates do not receive changing meter objects, and step-grid active lookup is set-based.
- The automated regression renders real one-bar WAVs from 5- and 14-module racks, asserts audible output and true peak ≤ −1 dBTP, and runs alongside the existing per-family loudness gates. This is regression evidence only; it does not satisfy the required 16-module/140-BPM `renderCapacity`, xrun, frame-time, latency, listening, or hardware-MIDI measurements on the reference Android phone.

## AD-012 · Piano Roll authored-data and helper contract

Status: implemented with automated acceptance on 2026-08-28.

- A Piano slot may retain events whose `startStep` lies beyond its current loop length. The editor reads the complete stored pattern, while live scheduling and SMF export receive only events inside `[0, lengthSteps)`. Shortening is therefore reversible, project serialization needs no new field or schema version, and expanding the slot restores the exact authored events.
- Velocity and accent remain event data. Accent is an editor convenience that applies a velocity floor of 112 and stores the existing optional `accent` flag; lowering velocity below that floor clears the flag. Internal Piano level/brightness and outgoing MIDI continue to consume the same bounded velocity.
- Scale-degree and octave transforms rewrite only active authored events and enter rack history as one pattern edit. Chord highlighting and stamping consume an explicitly selected Chords module by stable module ID; deleting it falls back visibly to the first available source and never creates a hidden persisted dependency.
- Routed audition uses the existing `AudioEngine`, voice factory, module strip, MIDI manager, mute/solo/monitor truth table, and voice budgets. It creates no second preview voice or transport. Direct pitch-key audition is explicit; automatic audition during edits is opt-in editor state.
- The built-in melody library contains 20 original scale-degree phrases ordered from simple to advanced. Loading produces ordinary Piano events in the current project key, atomically replaces the active phrase, and synchronizes the slot's normal Length parameter to 16, 32, or 64 steps. The selection itself is not persisted and the loaded result remains project-only like every Piano pattern.
- Fit/50/75/100/150/200% zoom and harmony-source selection are presentation state. They do not enter projects, patches, engine snapshots, MIDI, or SMF output.

## AD-013 · Synth generative-lead module and additive schema boundary

Status: implemented with automated acceptance on 2026-08-31; human preset listening and physical Android C10 remain open.

- Synth owns the missing seed-driven lead role. It does not replace Bass, Acid, Arp, Chords, or the manually authored Piano roll.
- Its pure generator consumes only seed, quantized numeric parameters, and project key. Six phrase contours produce bounded monophonic events with a stable final tonic cadence; sound state cannot alter pattern, MIDI, or SMF output.
- One persistent monophonic Web Audio graph owns three selectable main oscillators, a blended/detuned secondary oscillator, one resonant low-pass filter, velocity-sensitive filter and amplitude envelopes, bounded saturation, and DC blocking. Continuous edits ramp existing nodes and scheduler callbacks allocate no reusable nodes.
- The same explicit `procedural-synth-v1` factory identity is used for live monitoring, mix bounce, and stems. Eight append-only procedural presets remain subject to listening acceptance.
- Project schema 6 accepts schemas 0–5. Patch schema 5 appends Synth after Mod and appends Synth presets after the Phase 7 catalog, preserving every earlier compact index. Patch schema 4 remains readable because this change is strictly additive; patch schemas 1–3 remain rejected.
- Compact links retain the existing safety boundary and omit hardware MIDI port/channel routes. Projects preserve full routing.
- The native schema-driven module plate provides keyboard/touch controls and contextual help on desktop and mobile. No custom editor, dependency, runtime network request, second transport, or CSS framework is introduced.

## AD-014 · Plan A mobile information hierarchy

Status: implemented with automated and visual-browser acceptance on 2026-08-31; the existing physical Android gate remains open.

- The shared header keeps one DOM/focus order but groups actions by intent. Playback leads, transport follows, and utilities come last. On narrow surfaces, scrolling beyond 160 CSS px applies a presentation-only compact state that retains Play/Stop, Tempo/Key, Workspace, Add, and Share.
- Mobile density is reduced through progressive disclosure rather than feature removal. Piano Melody and Transform tools use native `details`; desktop reuses the same snippets in its expanded toolbar.
- Below 30rem the module library is a safe-area-aware `100vw × 100dvh` dialog with a sticky internal header. Workspace project actions expose visible labels on mobile.
- Step grids retain deterministic data and local scrolling while increasing mobile cell width to 32 CSS px and exposing a Swipe cue. None of these choices change rack state, project or patch schemas, engine snapshots, MIDI, audio, or SMF output.

## AD-015 · Plan B mobile app shell

Status: implemented with automated and visual-browser acceptance on 2026-09-01; the existing physical Android gate remains open.

- Below the desktop breakpoint, the app uses a compact project/Tempo/Key context bar and a fixed safe-area-aware dock for Play/Pause, Stop, Add Module, and Mixer. Session utilities move into Workspace so the primary rack remains focused.
- Module plates retain one shared implementation and add a mobile summary row for activity, type, slot, monitor, solo, mute, and collapse/expand. Collapse remains part of the existing rack state, preserving drag-and-drop geometry and project restoration.
- Workspace, Mixer, and the module library become full-viewport mobile surfaces. Workspace provides sticky section navigation without creating a second routing or state model.
- Mobile steps are 40 CSS px wide and scroll locally. Portrait/landscape transitions must not introduce document-level horizontal overflow.
- Full-screen editing is intentionally not generalized. Piano retains its established dialog; all non-Piano editors remain inline per the user's 2026-09-01 amendment.

## AD-016 · Continuous Drone module and additive schema boundary

Status: implemented with automated acceptance on 2026-09-02; human preset listening and physical Android C10 remain open.

- Drone owns the continuous ambient-field role. Chords continues to own articulated harmonic progressions; Drone guarantees complete lane coverage and an uninterrupted tonic anchor across every loop.
- Its pure generator consumes only seed, quantized numeric parameters, and project key. Ordinary sustained `NoteEvent` records remain the single truth for internal monitoring, Web MIDI, SMF, project patterns, and compact sharing.
- Lane identity is stored in the existing optional event lane field. Adjacent events on one lane meet exactly at bar or loop boundaries; the internal voice cancels the outgoing release and glides persistent oscillators, while external MIDI retains explicit note gates.
- One bounded four-lane native Web Audio graph owns triangle fundamentals, sine partials, four filters/envelopes/panners, shared filter and panorama LFOs, one deterministic band-limited air source, and DC blocking. It uses the existing rack delay/reverb sends and creates no private reverb, sample asset, dependency, worklet, or transport.
- The specialized sustained-field UI visualizes long lane segments instead of rendering a large disabled sixteenth-note button grid. It remains semantically grouped, screen-reader summarized, and shared across mobile and desktop.
- Project schema 7 accepts schemas 0–6. Patch schema 6 appends Drone after Synth and appends all Drone presets after the existing catalog, preserving every earlier module and preset index. Patch schemas 4 and 5 remain readable; schemas 1–3 remain rejected.
- The same `procedural-drone-v1` factory identity is used for live monitoring, mix bounce, and stems. Eight presets are objectively gated at −18 LUFS-I ±1 LU, ≤ −1 dBTP, and DC ≤ −60 dBFS; these measurements do not replace human listening approval.

## AD-017 · Studio visual refresh

Status: implemented on 2026-09-04 with automated acceptance. All ten steps of the handoff's implementation order are in place and the full suite is green: 61 Playwright specs, 137 unit tests, `svelte-check` clean, production build within the 200 KiB budget. Human visual acceptance of the mixer, piano roll, workspace panels, and mobile dock remains open — the suite asserts structure, selectors, contrast, and touch targets, not whether the surface reads correctly.

- The refresh is a surface-language change only. The information architecture does not move: every panel, control, and affordance keeps its place and its behaviour, and the stores, generators, audio graph, scheduler, MIDI, export, and project serialization are out of scope. A visual change that appears to require a logic change is escalated rather than implemented.
- `.agents/docs/studio-refresh-handoff/` is the specification. `Studio Refresh.dc.html` is authoritative over the PNG captures, because the palette is authored in `oklch` and the captures are flattened to sRGB. The bundle's inline styles are references, not source: every value is translated into `tokens.css` custom properties, `base.css` shared classes, or a component-scoped `<style>` block.
- Five moves define it: module containers become milled plates rather than nested boxes; module identity moves from a whole-plate background tint to a 4px hue spine plus a type chip; `--signal` is reserved for playing/armed/selected/active and is never decoration and never a border; grids, meters, and segmented tracks sit in recessed wells; labels are condensed silkscreen and every number is tabular mono.
- Markup restructuring is permitted where the DOM exists only to carry a border or a tint. Every `data-testid`, `aria-label`, and accessible name is preserved, because `tests/e2e` queries by them. Style assertions that contradict the new language are amended in place with the reason recorded, not deleted.
- Landed one step per commit against a green suite. Token and font changes were landed alone and verified before any component was rewritten, so a refresh could be distinguished from a regression.
- **Three style assertions contradicted the new language and were amended rather than deleted**, each keeping its original intent: `phase2` asserted the signal colour on `border-top-color` and now asserts it on `background-color`; `phase4` asserted a distinct dark background per module and now asserts a distinct spine via `::before`, keeping the darkness ceiling against the plate itself; `tests/unit/module-color.test.ts` parsed the former hex tints for a per-channel darkness ceiling and now validates eleven distinct in-gamut oklch hues. The third lost real coverage — the darkness ceiling no longer applies to a spine hue — and is the weakest of the three.
- **Module plates do not clip.** `article` uses `overflow: visible` so the per-module actions menu, which is absolutely positioned inside the plate, is not cut off when the module is collapsed and the plate is only one row tall. The spine and progress bar carry their own radii in place of the former clip, and a plate with an open menu is raised to `z-index: 8` because each plate is its own stacking context via `view-transition-name`. The clip that actually cut the menu was not `overflow` but `content-visibility: auto` on `.module-list > article`, which implies paint containment; it is lifted while the menu is open.
- **The actions menu dismisses like a menu.** Once the plate stopped clipping, an open `details` menu genuinely painted over the module below and swallowed its clicks, which the clipping had hidden. It now closes on an outside pointer press and on Escape, restoring focus to its summary, and one-shot items — duplicate, export MIDI, delete, colour change — close it on selection. Move earlier/later deliberately leave it open: reordering is repeatable and the menu travels with its own module.
- **Opening a module's actions menu expands a collapsed module.** Adopted on 2026-09-04 at the user's explicit request, superseding the initial rejection. `collapsed` is rack state persisted in the project document and routed through the ordinary patch path, so this makes opening a menu a real, undoable project edit that autosave will persist — the trade accepted in exchange for the menu never opening against a one-row plate. The module is not re-collapsed on close.
- **Module identity colour.** `module-color.ts` offers eleven user-selectable plate tints while the handoff derives one hue per module *type*. Resolved on 2026-09-04 by keeping the eleven ids and labels and replacing only their `value` strings with the handoff hues, which are then rendered as the plate spine instead of the plate background. Only the id is persisted and validated, so `normalizeModuleColor`, the project schema, and every saved document are untouched, and the user's colour choice survives the refresh. The existing per-type defaults already align with the handoff hues by name — ember/Drums is orange, forest/Bass green, plum/Chords magenta, steel/CC grey — so the palette stays self-describing.

## AD-018 · Studio visual refresh: token contrast floor

Status: accepted on 2026-09-04, during the AD-017 implementation.

- Where a handoff recipe would drop text below WCAG AA, the accessibility gate wins and the deviation is recorded here.
- **Contrast floor.** Any text rendered below 14 CSS px uses `--text-muted` (58%) or lighter. `--text-dim` (52%) is reserved for text at 14px and above. Measured: `--text-dim` on `--n-825` is 3.72:1 and on `--n-680` is 3.29:1, both under the 4.5:1 that small text requires; `--text-muted` on `--n-825` is 4.78:1. This overrides the handoff's use of `--text-dim` for the status strip meta, the disclosure-row state summary, and secondary button labels.
- **Legacy module tints.** `--color-text-muted` and `--color-structure` are held at `--text-1` (72%) while module plates still carry the `--module-background` hex tints from `module-color.ts`. On those tints `--text-2` measures 3.70:1 and failed the `phase5` axe check in practice, not in theory. Both aliases are removed, and small labels move to `--text-2`, when ModulePlate replaces the tint with a hue spine.
- **Icon tones.** `Icon.svelte` keeps emitting `data-tone`, which `phase5` asserts, but the per-tone colours are dropped: icons inherit `currentColor`, and only `danger` retains a hue. The refresh has one accent.
- The `phase5` axe check is the gate for all of the above and is not to be relaxed to accommodate a recipe.

## AD-019 · Direct mutation controls and Drum step-range behavior

Status: implemented with automated acceptance on 2026-09-10.

- Drum mutation is an explicit deterministic overlay on the released groove, not a change to seed behavior for every existing pattern. Unmutated 16- and 32-step output therefore keeps its existing goldens.
- Levels 1–4 toggle 1, 3, 6, or 10 cells per 16-step bar and twice those counts over 32 steps. Level 1 is limited to secondary lanes; stronger levels may alter non-anchor kick and snare cells. Quarter-note kick anchors and backbeat snare anchors remain protected.
- The existing lane override bitset is the authorship boundary. A manually edited lane is excluded from mutation at every level, while untouched lanes remain generative. Revert restores the prior slot seed and full parameter map.
- A hidden `mutationDepth` generator parameter records the active overlay. Project schema 8 accepts schemas 0–7, and patch schema 7 appends the field after all existing Drum parameters while retaining patch-schema-4/5/6 decoding. This prevents older builds from silently presenting a mutated project or link as the base groove.
- Mutation strength is a direct-action strip shared by every mutating module: clicking levels 1–4 applies that change immediately, while Random records level 5 and regenerates from a fresh seed. The stored choice drives subsequent Auto Mutate cycles; Revert restores the exact pre-action slot without clearing that choice.
- Euclid cannot regenerate from a seed alone because its Bjorklund output is parameter-driven. Its bounded levels therefore mutate rotations, then hit counts, then ring lengths as intensity rises; Random regenerates all three ring structures and persists those parameters so projects and playback stay deterministic.
- Acceptance evidence: 0 Svelte/TypeScript diagnostics, 169 unit tests, production build and bundle gate, all 66 Playwright flows, and a live compact-viewport pass covering direct Level 1, Random, selected-state memory, and exact Revert.

## AD-020 · Shared delay character: wear and drive

Status: implemented with automated acceptance on 2026-11-29; loudness-matched listening approval and physical Android C10 remain open. Evidence: [delay-character.md](delay-character.md).

- The rack mix gains two additive controls on the existing single shared delay: **Delay wear** (tape/bucket-brigade transport irregularity) and **Delay drive** (saturation and darkening inside the feedback loop). Both are integers 0–100, default 0. At 0 the delay is the released clean delay; no saved project, link, demo or starter changes sound.
- Wear modulates both taps' `delayTime` with one shared wow (0.55 Hz) and flutter (6.7 Hz) — one transport — plus an independent seeded, cosine-smoothed, mean-free drift loop per tap (7.3 s and 8.9 s, so the pattern never repeats audibly). Depth scales with wear^1.5 and stays under 45 cents of worst-case pitch deviation at 100% and 20 cents at 50%. The modulators are created only the first time wear is used.
- Drive inserts a unity-small-signal tanh stage (2× oversampled, `k` = 1 + 3·drive) on the feedback path only, crossfaded against the clean path, and lowers the loop low-pass from 4.8 kHz towards 2.95 kHz. The first repeat stays clean; later repeats thicken and darken. The curve can only make the loop quieter, so the existing 90% feedback limit stays stable. The shaper is created only the first time drive is used.
- Rationale: the reference was the Stitches Noise instrument, whose sound comes from modelled transport and supply imperfection rather than from samples. These two controls bring the same principle to the shared space without new modules, dependencies, worklets, assets or per-module effects.
- Persistence: `ADDITIVE_RACK_MIX_KEYS` lets a stored mix without these keys normalize to 0; every released key remains mandatory. The compact link appends both after `masterCharacter`; trailing defaults are trimmed, so a link with wear and drive at 0 is byte-identical to before. **No schema bump:** project schema stays 8 and patch schema 7. Consequence, accepted deliberately: an older build opening a newer project that uses wear/drive plays the clean delay instead of refusing the file, and rejects such a link with "unknown parameters". A bump would instead make older (possibly PWA-cached) builds refuse every newer project. Revisit if silent fallback becomes a problem; this departs from the AD-019 precedent on purpose.
- Live monitoring, mix WAV and stems share the change through `RackAudioGraph`. Delay tail estimation is unchanged (drive only shortens tails).
- Finding recorded during verification: Chrome's `OfflineAudioContext` does not render the released cross-feedback delay bit-identically across two identical renders (differences up to ~3·10⁻³ after a few repeats). Tests therefore assert bounds, decay, darkening and pitch spread rather than byte equality.

## AD-021 · WebAssembly DSP engine: Acid kernel switch, Tape delay and Hall reverb

Status: implemented with automated acceptance on 2026-11-30; physical Android C10 with the WebAssembly kernels and listening approval of Tape and Hall remain open. Evidence: [wasm-engine-poc.md](wasm-engine-poc.md). Amends AD-010's native-node baseline for the shared effects only.

- Three Rust `no_std` crates in a Cargo workspace (`wasm/`) compile to `wasm32-unknown-unknown` with no imports and no allocation after instantiation: `acid-kernel`, `tape-delay`, `hall-reverb`. The compiled modules are committed under `src/lib/audio/wasm/` (5.8, 7.5 and 4.6 KiB gzip); `npm run wasm:build` regenerates them, and nothing else in the build, tests or Vercel needs Rust.
- Modules are fetched once from the app's own origin, compiled on the main thread and passed to AudioWorklet processors through `processorOptions` (an AudioWorkletGlobalScope cannot fetch). Workbox precaches `*.wasm`, so the offline shell keeps them. A module that fails to load is reported once and its feature falls back to the native/TypeScript path.
- **Acid:** the released TypeScript kernel stays the default. A per-browser switch (Workspace → Diagnostics → Experimental engines, stored in `localStorage`, never in projects or links) makes new Acid voices run the WebAssembly kernel; the worklet reports which kernel runs and Diagnostics shows it. Controls are written per sample and rendered once per quantum; a panic flushes the batch so the reset lands on the same sample. Purpose: compare render load on the Android reference device before any default change.
- **Shared effects:** two additive mix fields, `delayType` (0 Clean, 1 Tape) and `reverbType` (0 Room, 1 Hall), default 0. Clean and Room are the released native graphs, now passing through unity gains so a type change is a 50 ms crossfade; with both at 0 the signal path is numerically unchanged. Tape and Hall are AudioWorklet nodes created the first time they are chosen. Tape keeps Clean's topology (two cross-fed taps, 160 Hz/4.8 kHz loop filters, ±0.72 pans) and its wear/drive meanings, adding cubic fractional reads, tape-style re-pitching glides when the delay time changes, and saturation at every pass. Hall is a modulated eight-line FDN (2.2 s RT60, damping, decorrelated stereo), level-matched to Room within 6 dB.
- Persistence follows AD-020: `ADDITIVE_RACK_MIX_KEYS` gains both fields; the compact link appends them after `delayDrive` with trailing defaults trimmed; no project or patch schema bump. An older build plays Clean/Room for a project that chose Tape/Hall and rejects such a link.
- Live and bounce share the graph: both register `fx.worklet` and load the modules before building the rack. WebAssembly effects render bit-identically on every engine; the native Clean/Room paths keep the Chrome run-to-run variation recorded in AD-020.
- Finding, not changed here: the released Acid ladder is marginally stable when an accented glide drives the cutoff to its 0.42 × sample-rate clamp at the default resonance. There, a last-bit difference in `tanh`/`pow` grows for a few dozen samples before reconverging, so the TS kernel's exact waveform depends on the V8 version. A future Acid revision could keep the loop gain below 1 at the clamp; that is an audible change and needs its own listening gate.

## AD-022 · Resonator: a physically modelled WebAssembly module

Status: implemented with automated acceptance on 2026-11-30; human preset listening, physical Android C10 with Resonator in the 16-module rack, and the link-budget decision below remain open. Evidence: [wasm-engine-poc.md](wasm-engine-poc.md) § Phase 3.

- A twelfth module type, **Resonator**, appended after Drone. Its voice is the first module voice that exists only in WebAssembly: a fourth Rust `no_std` crate (`wasm/resonator`, 10.1 KiB gzip) runs in the `sequens-resonator` AudioWorklet. There is no TypeScript twin, deliberately: the module tests the AD-021 path end to end rather than duplicating a kernel.
- Model: six voices, each a Karplus-Strong string (first-order Thiran allpass tuning plus loss-filter delay compensation, under 3 cents from 55 to 880 Hz at 44.1 and 48 kHz) or a bank of six two-pole modal resonators (bar, bell and glass ratio sets). Exciters are pluck, mallet strike, and a stick-slip bow. Three sympathetic strings retune, least recently used first, to each played pitch class folded into 110–440 Hz. Output passes a DC blocker and a tanh guard. Sound controls: Material (String/Bar/Bell/Glass), Exciter (Pluck/Strike/Bow), Tone, Decay, Damper, Position, Sympathy, Width.
- Loudness: the materials differ by about 20 dB in raw output (a modal body integrates the mallet's contact energy; a string does not). A fixed per-material × per-exciter level table in the kernel brings them within a few dB, and the eight presets (Night Harp, Silk Koto, Wood Bar, Temple Bell, Glass Bowl, Bowed String, Singing Glass, Hammered Wire) carry calibrated output trims to −18 LUFS-I ±1 LU with true peaks ≤ −3.7 dBTP and DC ≤ −115 dBFS.
- Generator: deterministic, key-aware Rain, Pulse, Chime and Strum styles with Steps, Density, Octave, Range, Gate and Dynamics; the first event is an anchor at step 0, and mutation levels 1–3 keep it and every start step.
- Fallback: if WebAssembly cannot load, the worklet reports `kernel: 'unavailable'`, the voice warns once and stays silent; MIDI output and every other module keep working. A silent module was preferred to a second, differently sounding engine.
- Persistence: project schema 9 accepts schemas 0–8; patch schema 8 appends Resonator, its presets and its default colour (new **Amber** colour) without changing earlier compact indexes, and still decodes patch schemas 4–7.
- **Link budget — resolved in AD-023.** The SDD contract (≤ 400 bytes for a five-module rack) holds for every type including Resonator; the eleven-module every-type test keeps 440 bytes as an accepted growth ceiling.

## AD-023 · Consolidating the WebAssembly engine before it grows

Status: implemented on 2026-11-30. Physical Android C10 and listening remain open and are now gathered on one sheet: [wasm-acceptance-sheet.md](wasm-acceptance-sheet.md).

AD-021 and AD-022 shipped three WebAssembly steps before the Android gate of [wasm-engine-poc.md](wasm-engine-poc.md) closed. This decision stops adding WebAssembly voices until the sheet is filled, and closes the engineering gaps that do not need a person.

- **Reproducible kernels.** `rust-toolchain.toml` pins Rust 1.97.0 with the `wasm32-unknown-unknown` target. With that toolchain the four committed `.wasm` files rebuild byte-identically on Apple Silicon macOS and x86 Linux. `npm run wasm:verify` (`scripts/verify-wasm.mjs`) rebuilds with `--locked` and fails if any committed module differs; it never overwrites them. The GitHub workflow `wasm-verify.yml` runs it whenever `wasm/`, the committed modules, the toolchain file or the wasm scripts change. Vercel still builds without Rust. Changing the toolchain version changes the bytes, so it is a deliberate rebuild-and-commit step.
- **Link budget.** The SDD contract is ≤ 400 bytes for a five-module rack. A new test draws 200 random five-module racks from all eleven linkable types, Resonator included and repeats allowed: the worst case is 290 bytes. The every-type test (one module of each of the eleven types) is more than twice the SDD rack; it is a growth monitor with an accepted 440-byte ceiling (427 today). A future type that pushes it past 440 must shorten the encoding first.
- **Silent Resonator is explained.** `wasm-modules.ts` records modules that failed to load. Diagnostics shows **WebAssembly modules: All loaded / Unavailable: …**, and pressing Play with a Resonator in the rack when its module failed shows an alert: the module is silent, its MIDI output and the other modules still work. A TypeScript twin stays deferred (AD-022).
- **Comparable C10 reports.** The C10 tracker records the Acid kernels seen and any unavailable WebAssembly module, and the copied report prints both, so TypeScript and WebAssembly runs can be told apart.
- **Order of what follows**, from the sheet's results: an AD on the default Acid kernel and retiring the TypeScript one; whether Tape and Hall can become defaults; Resonator preset and mobile-polyphony fixes; the AD-021 ladder-filter decision; only then new WebAssembly voices.

## AD-024 · Orbit for Drums and Euclid

The rack keeps its compact step grid. Opening Orbit mounts one native modal for the chosen module, even with multiple instances in the rack. Closing or pressing Escape restores focus to its trigger. The transport, BPM, rack history, active slot, project autosave and compact links all use the existing paths.

- **Drums.** Each step has a circular angle determined by the global swing and its position in the 16- or 32-step loop. The generator and editor share `drumStepTime`. The outer ring is the selected lane. A drag previews the edited pattern locally and commits one change on release. Occupied destinations keep both hits. A lane edit uses the unsigned override mask already used in the compact grid. Editing the first bar at 16 steps preserves existing manual steps 17–32.
- **Euclid.** Each ring reads its own length from `Pattern.laneLengths`. Turn gestures change the selected rotation modulo its length. Steps, Hits and Rotation still describe a Bjorklund pattern, including empty and full rings. The editor keeps the generator editable.
- **Timing.** Only the visible editor reads the scheduler's current beat, with a separate phase for each ring. Pausing freezes the hands and stopping clears them. The existing bar-boundary publication rules apply to edits and solo changes. Reduced motion snaps hands to steps and suppresses hit pulses.
- **Solo.** Lane preview filters the live engine snapshot for the selected module and temporarily makes it the solo source. Closing the editor republishes the rack. The preview stays outside history, projects, shared links and exports.
- **Regression coverage.** `tests/unit/orbit.test.ts` covers swung hit selection, move collisions, rotation, unsigned masks, slot isolation, independent cycle lengths and transient solo. `tests/unit/scheduler.test.ts` checks the transport position across pause, restart and stop.

Acceptance for the first release used Chrome and the production PWA build. The rack kept the compact grid. The editor passed pointer move and rotation, one-gesture undo, 16/32 switching including step 32, reload, focus return, independent 16/12/9 cursors, and viewport checks from 320 to 1440 px. Chromium touch emulation exercised a circular toggle at 375 px. Axe found no violations in either dialog. The automated gates passed with zero Svelte diagnostics, 219 unit tests, 76 browser tests, 142.74 KiB initial JavaScript gzip (200 KiB limit) and four matching WebAssembly kernels. Physical Android checks remain on the existing acceptance sheet.

## AD-025 · Orbit Melody for Acid and Bass

Status: implemented with automated acceptance on 2026-12-28.

- **Shared melodic projection.** `src/lib/orbit/melody.ts` (`projectMelody`, `activeMelodyNoteIndex`, pitch/step formatters) projects any monophonic or fractional melodic `Pattern` into pitch, scientific octave, exact fractional `startStep`, duration, velocity/intensity, rests, accents, slides (including resolved glide targets) and end-of-cycle arc segments split cleanly at the `1 → 0` boundary. Silent patterns retain one valid track and full-cycle rest span; constant-pitch lines center cleanly at `pitchNorm = 0.5`.
- **Schema-driven controls and capability boundaries.** `acid` and `bass` register in `src/lib/orbit/adapters.ts` using `controlsFromSchema` against `acidParamSchema` and `bassParamSchema` directly, guaranteeing real parameter bounds (`steps` 4–32, Bass `style` options, `gate` 5–100, etc.) and preserving active slot and seed on every edit. `OrbitControl` adds optional `options` for discrete selects, and `formatEventCount` separates melodic `note`/`notes` from rhythmic `hit`/`hits`.
- **No fabricated persistence or incompatible codecs.** Because Acid and Bass store only deterministic seed + numeric parameters, their Orbit adapters omit manual per-note editing, lane solo (`event.lane === undefined`), and Orbit's rhythmic MIDI import/export codec (no Drums GM map). Standard SMF Type 1 export remains on ModulePlate and Workspace, and produces byte-identical events under both Acid kernels (TypeScript and WebAssembly).
- **Presentation and engine isolation.** `OrbitWheel.svelte` and `OrbitEditor.svelte` render melodic pitch-radial arcs, octave guides, slide curves, accents, rests, note strip and inspector from `track.melody` without instrument-specific branches. No generators, DSP, worklets, voices, scheduler, schemas, links or dependencies changed.
- **Automated acceptance.** `svelte-check` 0 errors/warnings, `svelte-autofixer` 0 issues, 235 unit tests across 29 files, production PWA build at 153.76 KiB gzip (≤ 200 KiB), 87/87 Playwright E2E tests (including Orbit Core/MIDI/Melody, Bass/Acid audio suites, WASM engine, no-audio editing, length extremes 4 and 32, silence, key changes, reload persistence, reduced motion, 320–1440 px visual verification, and 0 axe violations). Physical mobile touch remains outside emulation.

## AD-026 · Orbit Melody for Synth and Arp

Status: implemented with automated acceptance on 2026-12-30.

- **Reused melodic projection and generic context metadata.** `synth` and `arp` register in `src/lib/orbit/adapters.ts` on top of `projectMelody` (`src/lib/orbit/melody.ts`) and `controlsFromSchema` against `synthParamSchema` and `arpParamSchema`. `OrbitAdapter.tracks` accepts an optional `OrbitTrackContext` (`{ rackModules }`) and `OrbitTrack` adds an optional `context?: string` badge rendered generically by `OrbitEditor.svelte` without instrument-specific branches.
- **Synth representation.** Displays phrase contour (`Motif`..`Drift`), pitch range, octave range (`1–3 oct`), cycle duration (`8–64 steps`) and gate (`10–100%`) alongside the wheel's pitch-radial contour, duration arcs and cadence accents. `OrbitWheel.svelte` caps outer step labels to major beats above 32 steps so 40–64 step Synth cycles remain legible.
- **Arp representation and real Chords context.** Represents direction (`Up`, `Down`, `Up / down`, `Random`), rate resolution (`1/4` through `1/32` with exact half-step fractional phases and dense target sizing for 32-note patterns), span (`1–4 oct`) and gate (`5–100%`). When **Follow chords** is active, `OrbitEditor` derives patterns through `modulePattern(module, musicalKey, rackModules)`, using the rack's authoritative first Chords module and surfacing its name (`Following <name>`) or fallback state (`No Chords · Key fallback` / `Key chord`). Edits to Chords, scene switches, or Chords deletion/undo update Arp's Orbit view reactively without writing any derived notes into Arp's `PatternSlot`.
- **Automated acceptance.** `svelte-check` 0 errors/warnings, `svelte-autofixer` 0 issues, 239 unit tests across 29 files, production PWA build at 154.26 KiB gzip (≤ 200 KiB), 91/91 Playwright E2E tests (including Synth 8–64 steps, cadence-only `density=0`, independent multiple instances, Arp `1/32` and `1/4` resolution, Follow Chords origin change/removal/scenes/undo without slot writes, touch selection, 320–1440 px layout without overflow, and 0 axe violations). Physical mobile touch remains outside emulation.

## AD-027 · Orbit for Resonator excitations and Drone continuous fields

Status: implemented with automated acceptance on 2026-12-31.

- **Event view vs continuous-field view without instrument branches.** `resonator` and `drone` register in `src/lib/orbit/adapters.ts` over two orthogonal projections: Resonator extends `src/lib/orbit/melody.ts` (`overlapCount`, `maxOverlap`, `activeMelodyNoteIndices`, and declarative `synthesisTail`/`tailSegments`/`tailWraps`) while Drone introduces `src/lib/orbit/field.ts` (`projectFieldLane`, `activeFieldSegmentIndex`, `harmonicStackAt`, `formatBarSpan`) for `kind: 'continuous-field'`. `OrbitWheel.svelte` and `OrbitEditor.svelte` render purely from `track.melody` or `track.field` without instrument-type conditionals.
- **Musical duration distinct from synthesis tail and envelope.** Resonator separates each excitation’s solid musical gate arc (`event.durationSteps`, exact MIDI duration) from its translucent dashed synthesis ring tail computed declaratively from `SoundState` (`decay`, `damper`, `material`, `exciter`) and `bpm`, including clockwise wrapping across the `1 → 0` boundary. Drone separates each voice’s continuous musical span (`durationBars`, `durationBeats`, `durationSteps`) from its declarative synthesis envelope (`Attack`, `Release tail`, `Glide` from `SoundState`). Neither samples PCM, reads audio nodes, nor queries any WASM kernel per frame; `src/lib/orbit/` retains zero runtime imports from `src/lib/audio/`.
- **Overlapping voices, harmonic evolution and long cycles without invented attacks.** Resonator highlights all concurrently sounding overlapping excitations simultaneously (`activeMelodyNoteIndices`) and reports peak voice overlap (`maxOverlap`). Drone renders 2–4 concentric continuous rings across 1–8 bar (16–128 step) cycles with bar-based dial markers (`B1`..`B8`), uninterrupted tonic anchor, subtle bar-boundary glide seams (including loop-boundary wrap seams when final-bar pitch differs from bar 1), proportional continuous lane spans, overlapping harmonic stack inspection, and transient lane **Solo** via `toEngineSnapshot`. Shrinking Drone’s voice count while a higher lane is selected clamps `activeIndex` safely without mutating state in effects.
- **Resonator musical availability without WASM audio (AD-022 / AD-023).** `App.svelte` forwards a non-blocking availability notice to `OrbitEditor` when `unavailableWasmModules().includes('resonator')`. Resonator’s Orbit view, generator controls, undo/redo, slot persistence and SMF MIDI export remain completely functional even when the browser cannot load `resonator.wasm`.
- **Automated acceptance.** `svelte-check` 0 errors/warnings, `svelte-autofixer` 0 issues on `OrbitWheel.svelte`, `OrbitEditor.svelte` and `App.svelte`, 247 unit tests across 30 files, production PWA build at 160.10 KiB gzip (≤ 200 KiB), 95/95 Playwright E2E tests (including stopped playback, Resonator overlapping Strum voices, synthesis tail wrap, blocked-WASM Orbit editing + SMF export, long 8-bar / 128-step 4-voice Drone fields, loop-boundary wrap transitions, lane Solo, multiple independent instances, touch selection, visual verification at 320–1440 px without overflow, and 0 axe violations). Physical mobile touch remains outside emulation.

## AD-028 · Orbit Harmony for Chords

Status: implemented with automated acceptance on 2026-12-31.

- **Shared harmonic projection reusing existing chord context.** `src/lib/orbit/harmony.ts` (`projectHarmony`, `activeHarmonyChordIndex`, `activeHarmonyVoiceIndices`, `formatChordBars`) projects polyphonic harmonic progressions onto `OrbitTrack.harmony`. When `chords` (`src/lib/orbit/adapters.ts`) runs inside `OrbitEditor`, it reuses `chordEventsForModule` from `src/lib/state/rack.ts` to group chord windows while keeping every real `NoteEvent` reference, exact fractional `startStep`, `strumOffsetSteps`, per-voice `durationSteps`, `velocity`, and cycle-wrap arc segments intact. `OrbitTrackContext` adds optional `musicalKey` and `module` so `OrbitEditor.svelte` and `OrbitWheel.svelte` remain free of instrument-type branches.
- **Simultaneous voices, strum, arbitrary cycle lengths, inversions, rests and tonal context.** `projectHarmony` never assumes one chord per bar, supporting Chords' full `length` (1–8) × `duration` (4–32, step 4) range from 4 steps (1 beat) to 256 steps (16 bars, with bar-based dial markers above 32 steps). It analyzes chord voicings against `musicalKey` for chord symbols, Roman numerals, diatonicity and slash-chord inversions (`1st inv`..`4th inv`), handles silent patterns and inter-chord rests cleanly, and activates individual voices at their real staggered onset phases during playback.
- **Schema-driven editing and live downstream propagation.** `controlsFromSchema(chordsParamSchema, params)` exposes all four real Chords controls (`length`, `quality`, `duration`, `strum`) while preserving active slot and seed. Edits propagate reactively through the existing rack state to **Arp** (`Follow chords` via `modulePattern`) and **Piano** (`chordEventsForModule` chord highlight/stamp) without writing derived notes into Arp or changing schemas, links, DSP, worklets, scheduler or SMF export. `track.context` surfaces active downstream consumers (`Feeds Arp & Piano`).
- **Automated acceptance.** `svelte-check` 0 errors/warnings, `svelte-autofixer` 0 issues on `OrbitWheel.svelte` and `OrbitEditor.svelte`, 253 unit tests across 31 files (including `tests/unit/orbit-harmony.test.ts`), production PWA build at 166.04 KiB gzip (≤ 200 KiB), 99/99 Playwright E2E tests (including `tests/e2e/orbit-harmony.spec.ts` covering stopped playback, simultaneous vs 100% strummed 9th chords, 1×4 and 8×32 extremes, scale changes, live propagation to Arp and Piano, undo/redo, slot/seed preservation, reload persistence, polyphonic SMF export, playhead pause/stop with reduced motion, multiple independent instances, emulated touch at 375 px, 320–1440 px layout without overflow, and 0 axe violations). Physical mobile touch remains outside emulation.
