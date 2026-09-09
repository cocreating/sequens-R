# Shared space and keyboard tracking

Implemented following the September timbre refresh. Shared effects and keyboard tracking are complete with targeted automated verification. Listening approval for this block and physical Android performance acceptance remain open.

## Sound changes

- Shared delay: each left/right tap now passes through a 160 Hz high-pass and 4.8 kHz low-pass before both its output and cross-feedback. Every repeat loses bass and treble. Four reusable native filters are allocated only when the shared delay is enabled and disconnected on disposal.
- Feedback damping uses Web Audio's **dB Q** for low/high-pass filters: `20 * log10(sqrt(1/2))` (approximately −3.01 dB). This gives a non-peaking Butterworth response, preserving decay even at the supported 90% feedback limit. See the [Web Audio Q contract](https://www.w3.org/TR/webaudio-1.0/#dom-biquadfilternode-q).
- Shared reverb: one deterministic 1.6-second stereo convolution impulse with 18 ms predelay, different early-reflection times per channel, smooth bipolar reflection pulses, a diffuse noise tail with progressively lower cutoff, low-frequency suppression and a final 150 ms taper. No downloaded assets or per-voice reverbs. The existing two-second export tail accommodates this impulse.
- Synth/Bass/Chords/Arp: partial keyboard tracking moves cutoff more slowly than note frequency. Reference notes: MIDI 60/36/60/72; tracking amounts: 30%/25%/25%/30%. Existing controls retain their reference-register meanings. Each polyphonic slot keeps its pitch for continuous Tone changes; monophonic voices do the same for Cutoff changes.
- Tracking changes no MIDI pitches or pattern data. No new persisted fields or preset IDs; saved sessions hear the updated processing. Acid, Piano, Euclid and Drone voice filters are unchanged.

## Verification

- `tests/unit/audio-tone.test.ts`: reference pitch, partial tracking, sample-rate bounds, deterministic stereo impulse, predelay, finite samples, DC and tapered ending.
- `tests/e2e/audio-effects.spec.ts`: builds a test-only bundle of the production rack graph and renders native OfflineAudioContext impulses at 44.1 and 48 kHz. Tests both initial and lazy effect activation, 90% delay feedback, spectral smoothing of later repeats, delay energy decay, reverb stereo decorrelation, darker late tail and post-tail silence. The fixture is outside the production bundle.
- Existing four voice-reference suites cover all 34 affected presets; current output trims pass the existing loudness, peak and DC gates without recalibration.
- Subjective approval of this new effects block and hardware render-capacity measurements remain open.

### Completed checks

- Type checking: zero errors and warnings.
- Unit suite: 141 tests passed across 21 files.
- 13 targeted browser tests passed across voice-reference, native effects, mixer/state, MIDI/export and Synth interaction suites. This includes mix WAV and zipped WAV stems.
- Production build and bundle gate passed: 125.22 KiB gzip against the 200 KiB JavaScript budget.
- Full browser suite and physical Android profiling were not run. The impulse bench found a feedback resonance during development; the dB-Q correction above fixed the growing tail and both rate-specific decay regressions now pass.

## Reproduce the checks

```sh
npm run check
npm test
npm run build
npm run check:bundle
npx playwright test tests/e2e/audio-effects.spec.ts tests/e2e/synth-audio.spec.ts tests/e2e/phase73.spec.ts tests/e2e/phase75.spec.ts tests/e2e/phase76.spec.ts tests/e2e/phase7.spec.ts tests/e2e/phase3.spec.ts tests/e2e/synth.spec.ts --workers=1
```

The recorded 13 browser passes came from targeted runs during implementation, rather than one full-suite invocation. Browser-generated audition files remain ignored under `test-results/`.
