# Shared delay character · wear and drive

Implemented on 2026-11-29 after studying the Stitches Noise instrument, whose sound quality comes from modelling the imperfections of physical devices (transport wow and flutter, sagging supplies, bucket-brigade clocks, tape spacing loss) with seeded randomness instead of plain LFOs or samples. Decision: [AD-020](architecture-decisions.md). Automated verification is complete; listening approval and physical Android performance remain open.

## Sound changes

Two new Rack master knobs, both default 0 (off):

- **Delay wear** — the repeats waver like worn tape or an analog bucket-brigade delay. Shared wow 0.55 Hz and flutter 6.7 Hz move both taps together; each tap adds its own seeded, smoothed drift, so the movement is irregular and never loops audibly. Worst-case pitch deviation: under 45 cents at 100%, under 20 cents at 50%.
- **Delay drive** — each pass through the loop saturates softly (tanh, 2× oversampled, unity gain for small signals) and gets darker (loop low-pass 4.8 kHz → about 2.95 kHz). The first repeat stays clean; later ones thicken. It can only make the loop quieter, so 90% feedback stays stable.

Suggested starting points for listening: wear 25–40 with feedback 50–65 for a gentle tape echo; wear 70+ for a seasick dub delay; drive 60+ with feedback 80+ for repeats that wear away into a dark wash.

Since AD-021 the same two knobs also drive the WebAssembly **Tape** delay type, with the same depths and curves; Tape adds cubic reads, re-pitching glides on time changes and saturation at every pass. See [wasm-engine-poc.md](wasm-engine-poc.md).

## Compatibility

- Additive and off by default: projects, links, demos and starters sound exactly as before.
- No project or patch schema bump (see AD-020 for the trade-off). Links with both controls at 0 are byte-identical to earlier links.
- Help text for the Mixer button mentions the new controls. The knobs render automatically from `RACK_MIX_SCHEMA`, after Delay feedback.

## Verification · 2026-11-29

- Type checking: 0 errors, 0 warnings.
- Unit suite: 179 tests in 22 files, including `tests/unit/delay-wear.test.ts` (depth bounds and monotonicity, deterministic seamless drift loops, drive identity/unity slope/oddness/never-louder, loop cutoff bounds at low sample rates, legacy mix normalization, link round-trip and size).
- Browser suite: all 68 Playwright flows passed (Chrome, 4 workers). `tests/e2e/audio-effects.spec.ts` adds native OfflineAudioContext renders at 44.1 and 48 kHz, eager and lazy activation: wear and drive stay finite and below 0.9 peak, still decay under 90% feedback; drive darkens repeats and is never louder than the clean loop; wear spreads a 1 kHz tone's zero-crossing intervals (≈0.6 samples standard deviation against ≈0.0004 for the clean delay).
- Production build and bundle gate: 127.99 KiB gzip against the 200 KiB budget (+2.8 KiB).
- Not run: physical Android C10 profiling and loudness-matched listening.

### Method notes

- The pitch test uses 50% feedback. At 90% a sine's onset excites the loop's comb modes, which ring for seconds and spread zero crossings even in the clean delay.
- The sine is kept quiet so the loop never reaches the master limiter.
- Chrome does not render the released cross-feedback delay bit-identically across two identical offline renders, so no test asserts byte equality.

## Reproduce

```sh
npm run check
npm test
npm run build
npm run check:bundle
npx playwright test tests/e2e/audio-effects.spec.ts tests/e2e/phase7.spec.ts tests/e2e/phase3.spec.ts --workers=1
```

## Open

- Listening approval: compare wear/drive against the clean delay at matched loudness on a few starters.
- Physical Android render capacity with wear and drive both active.
- Possible next steps from the same study: seeded per-voice analog drift (pitch/cutoff), a tape mode for Master character, and a modulated FDN reverb as an alternative to the fixed impulse.
