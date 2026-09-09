# Audio refresh · September 2026

Implemented on 2026-09-09 to reduce metallic timbres in Synth, Bass, Arp and Chords. Shared effects and Acid remain future work. Automated verification is complete; listening approval and physical Android performance remain open.

## Implemented

- Synth/Bass: quadratic resonance mapping retains emphasis at high settings with a gentler normal range. Filter envelopes use bounded octave amounts instead of large linear cutoff multipliers.
- Synth: Shape blends clean and gently saturated audio before the low-pass filter. Shape zero is clean. Both branches use 2× WaveShaper oversampling so their resampling delay matches, avoiding comb filtering when mixed. The help text describes Shape's additional function. No new persisted parameter.
- Bass: existing drive uses 2× oversampling.
- Synth/Bass: amplitude retriggers retain the held tail instead of jumping to near-zero. Synth filter decay cannot precede its attack peak for long attack settings.
- Arp: gentler brightness/resonance coupling and less abrupt attacks.
- Chords: exponential 120 ms decay to sustain (shortened for short gates) replaces the amplitude step at note-off. Voice allocation estimates follow the decay and exponential release.
- Recalibrated the 34 affected preset output trims using the existing reference phrases at −18 LUFS-I, without changing measurement thresholds.

## Compatibility and scope

Existing project/link shapes, preset IDs, generators and MIDI contracts remain intact. Existing presets now use the revised timbres and output trims; this is an audible change when opening saved sessions, not a bit-identical legacy sound mode. Live/bounce continue to use the shared voice factory.

No changes to master EQ/limiter, delay, reverb, oscillator algorithms, Acid or mobile polyphony. Two resampling paths per Synth and one per Bass add CPU cost. Android hardware render-capacity acceptance and subjective listening remain outstanding; automated browser emulation does not establish hardware performance or sonic preference.

## Reproduction and evidence

- `npm run check`, `npm test`, `npm run check:bundle`.
- Browser references: `tests/e2e/synth-audio.spec.ts`, `phase73.spec.ts`, `phase75.spec.ts`, `phase76.spec.ts`.
- UI/persistence regressions: `tests/e2e/synth.spec.ts`, `phase7.spec.ts`.
- New unit regression checks continuity of the chord allocation envelope at attack/decay/gate boundaries.
- Local ignored audition files: `output/playwright/audio-refresh/before/` and `after/`. Baselines were rendered before code changes with the same browser and reference tests. Comparison WAVs contain the original phrase, one second of silence, then the revised phrase, loudness matched using the project's LUFS analysis.

The reference tests establish loudness, peak and DC bounds (plus chord mono compatibility), not a measured aliasing improvement. Audition material is deliberately local and is not shipped in the app bundle.

## Final verification · 2026-09-09

- Type checking: zero errors and warnings.
- Unit suite: 138 passing tests across 20 files.
- Eight targeted Chrome tests passed across the four reference suites, Synth interaction/persistence and Phase 7 mixer/state coverage. After the final Synth path-delay and trim adjustment, its reference suite passed again; unrelated suites were not rerun.
- All 34 revised reference presets measured −18.074 to −17.955 LUFS-I; the highest measured true peak was −1.508 dBTP. Existing −18 ±1 LU, ≤−1 dBTP and <−60 dBFS DC thresholds remain unchanged. Chords mono-retention checks also passed.
- Production build succeeded; JavaScript is 124.64 KiB gzip against the 200 KiB budget.
- Full `npm run verify` was not run in this refresh; the evidence above is the unit suite and targeted browser coverage.
- Four local comparisons are under `output/playwright/audio-refresh/comparisons/`: Synth Signal, Bass Roundhouse, Chords Velvetframe and Arp Threadlight. Each plays the original phrase, one second of silence, then the revised phrase, both matched to −18 LUFS-I. These ignored WAVs are not included in Git.

## Follow-up

The user subsequently reported trying the refresh and authorized the [shared-space and keyboard-tracking block](audio-space-and-tracking.md). That document supersedes the effects scope above; hardware performance acceptance remains open.
