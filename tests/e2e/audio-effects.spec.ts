import { expect, test } from '@playwright/test';
import { build } from 'vite';
import type { renderEffect } from '../fixtures/audio-effects';

declare global { interface Window { AudioEffectsBench: { renderEffect: typeof renderEffect } } }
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
