import { expect, test } from '@playwright/test';
import { build } from 'vite';
import type { renderDelayCharacter, renderEffect } from '../fixtures/audio-effects';

declare global { interface Window { AudioEffectsBench: { renderEffect: typeof renderEffect; renderDelayCharacter: typeof renderDelayCharacter } } }
let bench: string;
test.beforeAll(async () => {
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
