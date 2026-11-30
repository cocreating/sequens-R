import { describe, expect, it } from 'vitest';
import { SCALE_INTERVALS } from '../../src/lib/core/theory/scales';
import { createDefaultSound, presetsFor, soundForPreset } from '../../src/lib/audio/sound';
import { VOICE_FACTORY } from '../../src/lib/audio/voice-factory';
import { frequencyForResonatorMidi, resonatorRingSeconds } from '../../src/lib/audio/voices/resonator';
import { RESONATOR_STYLES, resonatorGenerator } from '../../src/lib/generators/resonator';
import { deserializeRack, normalizeRack, serializeRack } from '../../src/lib/share/codec';
import { createModule, toShareableRack, createRackState } from '../../src/lib/state/rack';
import { STARTER_RACK } from '../../src/lib/share/starter';
import { moduleHelpFor } from '../../src/lib/ui/module-help';
import { SOUND_PARAM_SCHEMAS } from '../../src/lib/audio/sound';

const context = Object.freeze({ key: Object.freeze({ root: 7, scale: 'dorian' as const }), bars: 1 });

describe('Resonator generator', () => {
  it('keeps all four styles deterministic, distinct, in key, in range and inside the loop', () => {
    const signatures = new Set<string>();
    for (let style = 0; style < RESONATOR_STYLES.length; style += 1) {
      const params = { ...resonatorGenerator.defaults, style, density: 70, steps: 32 };
      const pattern = resonatorGenerator.generate(0x5e50_7a70, params, context);
      expect(resonatorGenerator.generate(0x5e50_7a70, params, context)).toEqual(pattern);
      expect(pattern.lengthSteps).toBe(32);
      expect(pattern.events.length).toBeGreaterThan(2);
      expect(pattern.events[0]?.startStep).toBe(0);
      for (const event of pattern.events) {
        expect(SCALE_INTERVALS.dorian.includes((event.pitch - context.key.root + 120) % 12)).toBe(true);
        expect(event.velocity).toBeGreaterThanOrEqual(1);
        expect(event.velocity).toBeLessThanOrEqual(127);
        expect(event.startStep + event.durationSteps).toBeLessThanOrEqual(pattern.lengthSteps);
        expect(event.durationSteps).toBeGreaterThan(0);
      }
      signatures.add(JSON.stringify(pattern.events.map(({ startStep, pitch }) => [startStep, pitch])));
    }
    expect(signatures.size).toBe(4);
  });

  it('follows density, register and length', () => {
    const sparse = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, density: 0 }, context);
    const dense = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, density: 100 }, context);
    expect(sparse.events.length).toBe(1);
    expect(dense.events.length).toBeGreaterThan(sparse.events.length);
    const low = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, octave: 2, range: 1 }, context);
    const high = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, octave: 6, range: 1 }, context);
    expect(Math.max(...low.events.map(({ pitch }) => pitch))).toBeLessThan(Math.min(...high.events.map(({ pitch }) => pitch)));
    const short = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, length: 10 }, context);
    const long = resonatorGenerator.generate(9, { ...resonatorGenerator.defaults, length: 100 }, context);
    expect(Math.max(...long.events.map(({ durationSteps }) => durationSteps))).toBeGreaterThan(Math.max(...short.events.map(({ durationSteps }) => durationSteps)));
  });

  it('mutates repeatably, keeps the anchor below intensity four, and stays in key', () => {
    const params = { ...resonatorGenerator.defaults, density: 80 };
    const base = resonatorGenerator.generate(81, params, context);
    for (const intensity of [1, 2, 3, 4] as const) {
      const mutated = resonatorGenerator.mutate(base, 81, intensity, params, context);
      expect(resonatorGenerator.mutate(base, 81, intensity, params, context)).toEqual(mutated);
      if (intensity < 4) {
        expect(mutated.events[0]).toEqual(base.events[0]);
        expect(mutated.events.map(({ startStep }) => startStep)).toEqual(base.events.map(({ startStep }) => startStep));
      }
      expect(mutated.events.every((event) => SCALE_INTERVALS.dorian.includes((event.pitch - context.key.root + 120) % 12))).toBe(true);
    }
  });
});

describe('Resonator sound contract', () => {
  it('ships eight distinct presets covering every material and exciter, and one factory identity', () => {
    const presets = presetsFor('resonator');
    expect(presets).toHaveLength(8);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(8);
    expect(new Set(presets.map(({ params }) => params.material))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(presets.map(({ params }) => params.exciter))).toEqual(new Set([0, 1, 2]));
    expect(createModule('resonator', 42).sound).toEqual(createDefaultSound('resonator'));
    expect(VOICE_FACTORY.identify({ type: 'resonator', sound: soundForPreset('resonator', 'resonator-core-v1') }).implementationId).toBe('wasm-resonator-v1');
  });

  it('maps pitch and ring time sensibly', () => {
    expect(frequencyForResonatorMidi(69)).toBeCloseTo(440, 8);
    expect(resonatorRingSeconds(0, 0)).toBeCloseTo(0.25, 6);
    expect(resonatorRingSeconds(100, 0)).toBeCloseTo(12, 6);
    expect(resonatorRingSeconds(100, 100)).toBeCloseTo(0.08, 6);
  });

  it('explains every sound control specifically', () => {
    for (const definition of SOUND_PARAM_SCHEMAS.resonator) {
      const help = moduleHelpFor(`sound:resonator:${definition.key}`, 'resonator', 'Resonator', definition);
      expect(help.title).not.toBe('Sound parameter');
    }
  });

  it('round-trips a Resonator with its sound through a link', async () => {
    const rack = createRackState(STARTER_RACK);
    const module = createModule('resonator', 0x0a11_ce55);
    module.params = { ...module.params, style: 3, density: 77 };
    module.sound = { ...soundForPreset('resonator', 'resonator-bell-v1'), params: { ...soundForPreset('resonator', 'resonator-bell-v1').params, sympathy: 91 } };
    rack.modules.push(module);
    const shareable = toShareableRack(rack);
    expect(await deserializeRack(await serializeRack(shareable))).toEqual(normalizeRack(shareable));
  });
});
