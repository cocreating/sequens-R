# WebAssembly audio engine · proof of concept

Status: planned on 2026-11-29; not started. No released sound, project, link, MIDI or export behavior changes until the gates below pass and an architecture decision accepts the result.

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

1. **Parity:** for every Acid preset and the existing reference phrases, WASM output matches the TS kernel within a stated tolerance (target: max abs difference < 1e-4, identical loudness within 0.05 LU), at 44.1 and 48 kHz, 1× and 2×.
2. **Determinism:** two identical offline renders are bit-identical.
3. **CPU:** the existing 1×/2× benchmark shows a clear win (target ≥ 1.5× throughput) in Node and in Chrome.
4. **Size:** the `.wasm` adds ≤ 40 KiB gzip and keeps the initial JavaScript budget (200 KiB) green.
5. **Android:** reference device `renderCapacity` at the C10 scenario is no worse than the TS kernel.
6. **Build:** `npm run verify` works on a machine without Rust, using a committed prebuilt `.wasm` plus a reproducible build script; CI/Vercel need no Rust toolchain.

If any gate fails, the proof of concept is documented here and dropped without touching the released path.

## Phase 2 candidates (only after phase 1 passes)

- A shared-effects worklet in WASM: the wear/drive delay and a modulated FDN reverb. This would also remove the run-to-run variation Chrome shows when rendering the native cross-feedback delay offline (recorded in AD-020).
- Voices that native nodes cannot express (per-voice analog drift, physical models). Each needs its own AD; AD-010's native-node baseline stays in force until then.
