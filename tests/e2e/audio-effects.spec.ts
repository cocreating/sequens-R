import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { readFileSync } from 'node:fs';
import type { renderAcidKernels, renderDelayCharacter, renderEffect, renderWasmEffect, WasmBench } from '../fixtures/audio-effects';

declare global { interface Window { AudioEffectsBench: { renderEffect: typeof renderEffect; renderDelayCharacter: typeof renderDelayCharacter; renderWasmEffect: typeof renderWasmEffect; renderAcidKernels: typeof renderAcidKernels } } }
let bench: string;
let wasm: WasmBench;

async function bundleScript(entry: string, name: string): Promise<string> {
  const result = await build({ configFile: false, publicDir: false, logLevel: 'error', build: { write: false, lib: { entry, name, formats: ['iife'] } } });
  const output = Array.isArray(result) ? result[0]! : result;
  if (!('output' in output)) throw new Error(`Expected one bundle for ${entry}`);
  const chunk = output.output.find((item) => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error(`Missing script for ${entry}`);
  return chunk.code;
}

test.beforeAll(async () => {
  const bytes = (name: string) => Array.from(readFileSync(`src/lib/audio/wasm/${name}.wasm`));
  wasm = {
    fxWorklet: await bundleScript('src/lib/audio/fx.worklet.ts', 'SequensFxWorklet'),
    acidWorklet: await bundleScript('src/lib/audio/acid.worklet.ts', 'SequensAcidWorklet'),
    tapeDelay: bytes('tape-delay'),
    hallReverb: bytes('hall-reverb'),
    acid: bytes('acid-kernel'),
  };
  const result = await build({ configFile: false, publicDir: false, logLevel: 'error', build: {
    write: false, lib: { entry: 'tests/fixtures/audio-effects.ts', name: 'AudioEffectsBench', formats: ['iife'] },
  } });
  const bundle = Array.isArray(result) ? result[0]! : result;
  if (!('output' in bundle)) throw new Error('Expected one benchmark bundle');
  const chunk = bundle.output.find(item => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing benchmark script');
  bench = chunk.code;
});

for (const sampleRate of [44_100, 48_000]) {
  test(`shared effects decay cleanly at ${sampleRate} Hz, including lazy activation`, async ({ page }) => {
    await page.goto('/');
    await page.addScriptTag({ content: bench });
    for (const lazy of [false, true]) {
      for (const effect of ['delay', 'reverb'] as const) {
        const result = await page.evaluate(({ effect, sampleRate, lazy }) => window.AudioEffectsBench.renderEffect(effect, sampleRate, lazy), { effect, sampleRate, lazy });
        expect(result.finite).toBe(true);
        expect(result.peak).toBeLessThan(0.9);
        if (effect === 'delay') {
          expect(result.firstRepeat.power).toBeGreaterThan(1e-12);
          expect(result.nextRepeat.power).toBeGreaterThan(1e-12);
          expect(result.nextRepeat.brightness).toBeLessThan(result.firstRepeat.brightness * 0.85);
          expect(result.lateDelay.power).toBeLessThan(result.earlyDelay.power * 0.5);
        } else {
          expect(result.earlyTail.power).toBeGreaterThan(1e-12);
          expect(result.lateTail.power).toBeLessThan(result.earlyTail.power * 0.001);
          expect(result.lateTail.brightness).toBeLessThan(result.earlyTail.brightness);
          expect(Math.abs(result.earlyTail.correlation)).toBeLessThan(0.95);
          expect(result.silence.power).toBeLessThan(1e-15);
        }
      }
    }
  });
}

for (const sampleRate of [44_100, 48_000]) {
  test(`delay wear and drive stay bounded, keep decaying and change the repeats at ${sampleRate} Hz`, async ({ page }) => {
    await page.goto('/');
    await page.addScriptTag({ content: bench });
    for (const lazy of [false, true]) {
      const off = await page.evaluate(({ sampleRate, lazy }) => window.AudioEffectsBench.renderDelayCharacter(sampleRate, 0, 0, lazy), { sampleRate, lazy });
      expect(off.finite).toBe(true);
      expect(off.jitter.shaped).toBeLessThan(0.02);
      const worn = await page.evaluate(({ sampleRate, lazy }) => window.AudioEffectsBench.renderDelayCharacter(sampleRate, 100, 0, lazy), { sampleRate, lazy });
      expect(worn.finite).toBe(true);
      expect(worn.peak).toBeLessThan(0.9);
      expect(worn.jitter.clean).toBeLessThan(0.02);
      expect(worn.jitter.shaped).toBeGreaterThan(worn.jitter.clean * 5 + 0.05);
      expect(worn.shaped.late.power).toBeLessThan(worn.shaped.early.power * 0.5);
      const driven = await page.evaluate(({ sampleRate, lazy }) => window.AudioEffectsBench.renderDelayCharacter(sampleRate, 0, 100, lazy), { sampleRate, lazy });
      expect(driven.finite).toBe(true);
      expect(driven.peak).toBeLessThan(0.9);
      expect(driven.shaped.repeats.brightness).toBeLessThan(driven.clean.repeats.brightness);
      expect(driven.shaped.late.power).toBeLessThanOrEqual(driven.clean.late.power * 1.01);
      expect(driven.shaped.late.power).toBeLessThan(driven.shaped.early.power * 0.5);
    }
  });
}

for (const sampleRate of [44_100, 48_000]) {
  test(`Tape delay and Hall reverb run as WebAssembly worklets, eager and lazy, at ${sampleRate} Hz`, async ({ page }) => {
    await page.goto('/');
    await page.addScriptTag({ content: bench });
    for (const lazy of [false, true]) {
      const tape = await page.evaluate(({ sampleRate, lazy, wasm }) => window.AudioEffectsBench.renderWasmEffect('tape', sampleRate, lazy, wasm), { sampleRate, lazy, wasm });
      expect(tape.finite).toBe(true);
      expect(tape.peak).toBeLessThan(0.9);
      expect(tape.wasm.early.power).toBeGreaterThan(1e-12);
      expect(tape.wasm.late.power).toBeLessThan(tape.wasm.early.power * 0.5);
      // Same topology and filters as Clean: comparable level, but its own rendering (it ran).
      expect(tape.wasm.early.power).toBeGreaterThan(tape.native.early.power * 0.5);
      expect(tape.wasm.early.power).toBeLessThan(tape.native.early.power * 2);
      expect(tape.changeDb).toBeGreaterThan(-60);

      const hall = await page.evaluate(({ sampleRate, lazy, wasm }) => window.AudioEffectsBench.renderWasmEffect('hall', sampleRate, lazy, wasm), { sampleRate, lazy, wasm });
      expect(hall.finite).toBe(true);
      expect(hall.peak).toBeLessThan(0.9);
      expect(hall.wasm.early.power).toBeGreaterThan(1e-12);
      // Longer than Room: more energy a second later, relative to its start.
      expect(hall.wasm.mid.power / hall.wasm.early.power).toBeGreaterThan(hall.native.mid.power / hall.native.early.power);
      expect(hall.wasm.late.power).toBeLessThan(hall.wasm.early.power * 1e-3);
      expect(Math.abs(hall.wasm.early.correlation)).toBeLessThan(0.95);
      // Calibrated near Room's level (within 6 dB) so switching type does not jump in loudness.
      expect(hall.wasm.early.power).toBeGreaterThan(hall.native.early.power / 4);
      expect(hall.wasm.early.power).toBeLessThan(hall.native.early.power * 4);
    }
  });
}

test('the Acid worklet runs the WebAssembly kernel when asked and matches the TypeScript kernel', async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: bench });
  for (const sampleRate of [44_100, 48_000]) {
    const result = await page.evaluate(({ sampleRate, wasm }) => window.AudioEffectsBench.renderAcidKernels(sampleRate, wasm), { sampleRate, wasm });
    expect(result.kernels).toEqual(['typescript', 'webassembly']);
    expect(result.finite).toBe(true);
    expect(result.signal).toBeGreaterThan(1);
    console.info(`acid worklet ${sampleRate} Hz: identical ${(100 * result.identicalShare).toFixed(1)}%, energy delta ${result.energyDeltaDb.toFixed(3)} dB, difference ${result.differenceDb.toFixed(1)} dB`);
    // Same controls, same batching: almost every sample is bit-identical (all of them at 44.1 kHz). The
    // released ladder is marginally stable when an accented glide drives the cutoff to its clamp, where
    // a last-bit difference in tanh/pow grows for a few dozen samples and then reconverges; the TS kernel
    // shows the same sensitivity between V8 versions (wasm-engine-poc.md). So: identity, not equality.
    expect(result.identicalShare).toBeGreaterThan(0.85);
    expect(Math.abs(result.energyDeltaDb)).toBeLessThan(0.5);
    expect(result.tail).toBeLessThan(1e-3);
  }
});
