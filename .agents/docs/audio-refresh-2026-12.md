# Audio refresh · December 2026

Implemented on 2026-12-13 for Piano, Euclid and Drone. The existing preset IDs, parameter schemas, project and share formats, generators and MIDI output carry forward. Saved projects using these voices play the revised timbres through the same live and offline voice factory.

## Voice changes

| Voice | Audio change |
| --- | --- |
| Piano | The filter tracks pitch gently. Velocity and Bell shape a shorter FM attack and an upper partial that fades into the harmonic body. Filter resonance is lower at everyday Bell settings. |
| Euclid | Tone blends from harmonic body ratios into inharmonic metallic ratios. Velocity shapes the overtone level, modulation depth and filter attack. The overtone and modulation recede after each strike. |
| Drone | The cutoff follows each lane's pitch and glides alongside active pitch changes. When Motion and Shimmer are both present, the existing slow motion oscillator adds subtle detune to the secondary partial. Fresh notes set pitch and filter directly. |

The preset bank includes revised output trims for eight Piano, six Euclid and eight Drone presets. Contextual help describes the revised Piano Bell, Euclid Tone, and Drone Tone and Motion behavior. The [ambient catalog](demo-projects.md) exercises these voices in Filter Sunrise, Bucharest Tick and the sustained Drone projects.

## Verification and release

- `npm run verify` passed on 2026-12-13 with zero Svelte/TypeScript diagnostics, 216 unit tests, 76 Chrome tests, and a production PWA build of 136.42 KiB initial JavaScript gzip against the 200 KiB budget. Piano, Euclid and Drone all passed their loudness, true-peak and DC reference checks in `tests/e2e/phase77.spec.ts`, `tests/e2e/phase78.spec.ts` and `tests/e2e/drone-audio.spec.ts`.
- `npm run wasm:verify` rebuilt all four committed kernels byte-for-byte on the locally pinned toolchain. The **WebAssembly kernels** GitHub Actions workflow runs that comparison on Ubuntu for relevant pushes and pull requests. Vercel uses the committed WebAssembly files during its Vite build.
- The [shared acceptance sheet](wasm-acceptance-sheet.md) tracks hardware and listening evidence. The [demo render results](demo-projects.md#regeneration-and-verification) record the Chrome batch issue with Resonator separately from those gates.
