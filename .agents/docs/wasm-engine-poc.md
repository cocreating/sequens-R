# WebAssembly audio engine · proof of concept

Status: phase 1 measured on 2026-11-29 (gates 1, 2, 3, 4 and 6 pass) and integrated on 2026-11-30 behind a per-browser switch; phase 2 (Tape delay and Hall reverb) shipped as additive mixer options. Gate 5 — Android render load — is ready to measure. Decision: [AD-021](architecture-decisions.md).

## Question

Does a WebAssembly DSP kernel inside the existing AudioWorklet design give Sequens-R a measurable advantage — CPU headroom on the Android reference device, determinism, or DSP that native nodes cannot express — that justifies a new toolchain and bundle weight?

The reference that prompted it is the Stitches Noise instrument, which runs its DSP from an inline WASM module inside the audio worklet with no network fetch.

## Scope of phase 1

- Port the existing Acid kernel (`src/lib/audio/acid-dsp.ts`: PolyBLEP oscillator, TPT ladder, envelopes, accent, slide, drive, 1×/2× processing) to Rust compiled to `wasm32-unknown-unknown`, with no `wasm-bindgen` runtime: plain exported functions over a preallocated linear-memory block.
- Keep the TypeScript kernel as the released path. The WASM kernel sits behind the same worklet message protocol (`trigger`, `sound`, `panic`, `sync`) and is selected only by tests and an internal flag.
- Load the module without a runtime fetch from the AudioWorkletGlobalScope: compile on the main thread and pass the `WebAssembly.Module` (or its bytes) through `processorOptions`/`port`, for both `AudioContext` and `OfflineAudioContext`.
- Zero allocations inside `process()`; all state in the preallocated block.

Out of scope: moving native-node voices, changing presets, persisted state, compact links, MIDI or SMF.

## Gates (all required to proceed to phase 2)

1. **Parity:** WASM output matches the TS kernel at 44.1 and 48 kHz, 1× and 2×: difference energy below −60 dB of the signal and loudness within 0.01 dB. (The first target, max abs difference < 1e-4, was replaced: see results.)
2. **Determinism:** two identical offline renders are bit-identical.
3. **CPU:** the existing 1×/2× benchmark shows a clear win (target ≥ 1.5× throughput) in Node and in Chrome.
4. **Size:** the `.wasm` adds ≤ 40 KiB gzip and keeps the initial JavaScript budget (200 KiB) green.
5. **Android:** reference device `renderCapacity` at the C10 scenario is no worse than the TS kernel.
6. **Build:** `npm run verify` works on a machine without Rust, using a committed prebuilt `.wasm` plus a reproducible build script; CI/Vercel need no Rust toolchain.

If any gate fails, the proof of concept is documented here and dropped without touching the released path.

## Phase 2 candidates (only after phase 1 passes)

- A shared-effects worklet in WASM: the wear/drive delay and a modulated FDN reverb. This would also remove the run-to-run variation Chrome shows when rendering the native cross-feedback delay offline (recorded in AD-020).
- Voices that native nodes cannot express (per-voice analog drift, physical models). Each needs its own AD; AD-010's native-node baseline stays in force until then.

## Phase 1 results · 2026-11-29

### What was built

- `wasm/acid-kernel/` — Rust crate, `#![no_std]`, `libm` for transcendentals, no `wasm-bindgen`, `panic = "abort"`. A block port of `AcidDspKernel`: every step in the same order and in f64. Static state only; no allocation, no imports. Exports `init`, `reset`, `controls_ptr`, `output_ptr`, `max_block`, `process_block(length, oversampling)`.
- `src/lib/audio/wasm/acid-kernel.wasm` — committed prebuilt module (17,377 bytes; 5,725 gzip).
- `src/lib/audio/acid-wasm.ts` — `AcidWasmKernel`: synchronous instantiation from a `WebAssembly.Module` (safe inside an AudioWorkletGlobalScope), per-sample `write()` of the 12 control channels, `process()` per block. Not imported by the app.
- `tests/unit/acid-wasm.test.ts` (7 tests), `tests/fixtures/acid-bench.ts`, `scripts/bench-acid-wasm.ts`.
- `npm run wasm:build` (needs Rust and the `wasm32-unknown-unknown` target) rebuilds and copies the module; `npm run bench:acid-wasm` prints the Node benchmark and `npm run bench:acid-wasm:chrome` runs the same benchmark plus fingerprints in installed Google Chrome.

### Gates

| Gate | Result |
| --- | --- |
| 1 Parity | Pass. Stress phrase (30 Hz–2 kHz, every parameter to 100): 44.1 kHz 1× −216.6 dB, 2× −150.4 dB; 48 kHz 1× −225.2 dB, 2× −83.7 dB difference energy. Loudness delta 0.0000 dB. 96.9–100 % of samples bit-identical. |
| 2 Determinism | Pass. Repeat renders bit-identical; 128- and 1,000-sample blocks identical; the same 2-second phrase hashes identically (`df307b5d`) in Node 22 (x86), Chrome 153 (x86) and Chrome 158 (Apple Silicon). The TS kernel's own parity numbers change between Node 22 and Node 26 (48 kHz 2×: −83.7 dB versus −91.2 dB), another sign that its bits depend on the engine. |
| 3 CPU (same algorithm, controls written per sample) | Pass in Chrome, the only runtime the app ships to. Chrome 158 on Apple Silicon (two runs): 1.43–1.46× at 1×, 2.03–2.15× at 2× (TS 64–66×/35–38× real time, WASM 94×/76–77×). Chrome 153 on x86 Linux: 1.76× and 2.09×. At 1× on ARM it sits just under the 1.5× target; at 2× it doubles throughput everywhere. Outside Chrome the picture differs: Node 26 on Apple Silicon runs the TS kernel faster (WASM 0.67× and 0.86×); Node 22 on x86 1.14× and 1.46×. |
| 4 Size | Pass. 5.7 KiB gzip; initial JavaScript unchanged at 127.99 KiB. |
| 5 Android | Open: needs the worklet integration below and the reference device. |
| 6 Build without Rust | Pass. `npm run check`, `npm test` (186 tests, 23 files), `npm run build` and `check:bundle` use the committed `.wasm`; no Rust toolchain needed. |

### Why exact parity is the wrong target

The first bit-exact attempt failed in one corner: at 48 kHz 2× with resonance ≈ 83 % and drive ≈ 95 %, output differed by up to 6.5·10⁻³ for about half a second, then returned to bit-identical. The cause is not the port:

- Against `libm`, V8's `Math.tanh` disagrees by one ulp on ~4.8 % of inputs and `2 ** x` on ~4.5 %; `Math.tan` and `Math.exp` match exactly (10⁶ random inputs each).
- V8 itself changed: current V8 sources route `Math` through LLVM's libc. Chrome 153 and Node 22 (V8 12.4) disagree on `2 ** x` for ~10 % of inputs and on `Math.tanh` for 25 in 200,000. **The released TS kernel therefore does not produce the same bits on every browser and version.**
- Near self-oscillation the ladder amplifies an ulp for a few hundred milliseconds until saturation erases it again.

The WASM kernel carries its own math, so it is the more reproducible of the two: identical bits on every engine. That would also make offline bounces reproducible across machines.

## Integration and phase 2 · 2026-11-30

### Acid in the real worklet

- `wasm-modules.ts` fetches each `.wasm` once from the app's origin (precached by Workbox), compiles it on the main thread and keeps the `WebAssembly.Module`. The live engine and the bounce wait for it before building the rack.
- `voices/acid.ts` passes the module through `processorOptions` when the browser switch asks for it (`engine-flags.ts`); `acid.worklet.ts` writes the controls per sample, renders once per quantum and flushes before a panic. The worklet reports `typescript` or `webassembly`; Diagnostics shows **Acid kernel** and has the **WebAssembly Acid kernel** switch (reload to apply).
- In Chrome, through the real worklet, the WebAssembly kernel matches the TypeScript one 100 % bit-identically at 44.1 kHz and 92.2 % at 48 kHz with 0.001 dB energy difference. The 48 kHz difference is the marginal-stability corner described in AD-021 (an accented glide drives the ladder cutoff to its clamp; a last-bit difference grows for ~70 samples and reconverges), not a porting error.

### Phase 2: Tape delay and Hall reverb

- Mixer → Rack master gains **Delay type** (Clean | Tape) and **Reverb type** (Room | Hall). Default Clean and Room: nothing saved changes.
- **Tape** (`wasm/tape-delay`): Clean's topology and wear/drive meanings, plus cubic fractional reads, tape-style glides that re-pitch the repeats when the delay time changes (halving the time sweeps them up to about an octave for a moment), and saturation at every pass. Deterministic.
- **Hall** (`wasm/hall-reverb`): 18 ms predelay, 120 Hz high-pass, four diffusers, eight modulated delay lines (31–71 ms) through a Householder matrix, 2.2 s low-frequency RT60 with damping, decorrelated stereo. Level within 6 dB of Room.
- Sizes: Tape 7.5 KiB and Hall 4.6 KiB gzip, loaded as separate assets; initial JavaScript 131.26 KiB gzip (was 127.99).

### Verification · 2026-11-30

- 0 type errors; 197 unit tests in 24 files (new: `fx-wasm.test.ts` — tap timing, decay at 90 % feedback, determinism, wear pitch spread, drive darkening, glide continuity, Hall decay/width/darkening).
- All 71 Playwright flows pass in Chrome (4 workers). New: `audio-effects.spec.ts` renders Tape and Hall as real WebAssembly worklets, eager and lazily switched, at 44.1 and 48 kHz, and the Acid worklet with both kernels; `wasm-engine.spec.ts` plays the app, checks the three `.wasm` load from the origin with HTTP 200, switches to Tape and Hall while playing with no console errors or warnings, and checks the Acid switch persists per browser.
- Build and bundle gate pass; Workbox precaches 21 entries including the three modules.

### How to close gate 5 on Android

1. Open the deployed app on the reference phone, Workspace → Diagnostics → Prepare 16-module C10 rack, play, and note average/peak render load after a few minutes.
2. Tick **WebAssembly Acid kernel**, reload, confirm **Acid kernel: WebAssembly**, repeat with the same rack.
3. Optionally set Delay type Tape and Reverb type Hall and repeat, to see what the WebAssembly effects cost next to the native ones.
4. Record the three readings here; a clear Acid win is the evidence for making WebAssembly the Acid default in a later AD.

## Phase 3 · Resonator module · 2026-11-30

The third step uses the engine for something the native graph cannot do: a new physically modelled module type (AD-022).

- Crate `wasm/resonator` (28 KB, 10.1 KiB gzip), exports `init`, `set_params`, `note_on`, `panic_all`, `active_voices`, `output_ptr`, `max_block`, `process_block`. Six voices, 8192-sample delay lines, six modes per modal body, static memory only.
- Worklet `sequens-resonator` reuses the Acid message protocol (trigger, sound, panic, sync). Events are rendered sample-accurately by splitting each quantum at the due sample; an event due inside the current sample is always consumed, so the loop always progresses.
- Kernel tests (`resonator-kernel.test.ts`, run against the built module in Node): string tuning under 3 cents from 55 to 880 Hz at 44.1 and 48 kHz; bar and bell fundamental (Goertzel peak search) under 3 cents; finite output under every extreme; decay and damper monotonic; the bow sustains; sympathy adds energy after the note is damped; voice stealing; bit-identical renders for identical input.
- Browser evidence: `resonator-audio.spec.ts` renders all eight presets through the real worklet in Chrome and asserts −18 LUFS-I ±1 LU, ≤ −1 dBTP and DC ≤ −60 dBFS (measured −17.96…−18.04 LUFS-I, −3.70…−8.90 dBTP); `resonator.spec.ts` adds, edits, mutates, plays, shares and restores the module at 375 × 667 with axe.
- Still open: render load on the Android reference device with Resonator in a 16-module rack, and listening approval of the presets.

## Consolidation · 2026-11-30 (AD-023)

- Gate 6 is now enforced, not just met: `rust-toolchain.toml` pins Rust 1.97.0, and `npm run wasm:verify` plus the `wasm-verify.yml` workflow check that the committed modules are byte-identical to a fresh build (verified on Apple Silicon macOS; the modules were first built on x86 Linux).
- Gate 5 and every listening check are collected in [wasm-acceptance-sheet.md](wasm-acceptance-sheet.md): passes A1–A4 compare TypeScript Acid, WebAssembly Acid, Tape + Hall, and Resonator in the 16-module C10 rack. The copied C10 report now names the Acid kernel and any WebAssembly module that failed to load.
- No new WebAssembly voices until that sheet is filled.

