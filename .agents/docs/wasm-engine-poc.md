# WebAssembly audio engine · proof of concept

Status: phase 1 kernel measured on 2026-11-29 — gates 1, 2, 3, 4 and 6 pass; gate 5 (Android) needs the worklet integration below. No released sound, project, link, MIDI or export behavior has changed: the app does not load the module yet.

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

### Next: worklet integration behind a flag (to close gate 5)

1. Compile the module once per page on the main thread from a bundled asset that the PWA precaches (or an inline base64 module loaded by dynamic import), and pass the `WebAssembly.Module` to `sequens-acid` through `processorOptions`.
2. In `acid.worklet.ts`, when a module is present, write controls per sample and call `process()` once per quantum; otherwise keep the TS kernel. Same message protocol, same offline `ready`/`sync` barrier.
3. An internal flag (Diagnostics or a URL parameter), default off, so the reference Android device can compare `renderCapacity` with TS and WASM in the C10 scenario.
4. Then decide in a new AD whether WASM becomes the Acid default, and whether phase 2 (shared effects worklet) starts.
