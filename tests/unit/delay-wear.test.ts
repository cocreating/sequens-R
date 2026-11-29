import { describe, expect, it } from 'vitest';
import {
  createDelayDriftCurve,
  createDelayDriveCurve,
  DELAY_DRIFT_LOOPS,
  delayLoopLowpassHz,
  delayWearDepths,
  delayWearMaxCents,
} from '../../src/lib/audio/rack-graph';
import { ADDITIVE_RACK_MIX_KEYS, DEFAULT_RACK_MIX, normalizeRackMixState, RACK_MIX_SCHEMA } from '../../src/lib/audio/sound';
import { deserializeRack, normalizeRack, serializeRack } from '../../src/lib/share/codec';
import { STARTER_RACK } from '../../src/lib/share/starter';

describe('delay wear (tape/BBD transport)', () => {
  it('is exactly off at zero and grows monotonically', () => {
    expect(delayWearDepths(0)).toEqual({ wow: 0, flutter: 0, drift: 0 });
    expect(delayWearMaxCents(0)).toBe(0);
    let previous = -1;
    for (let wear = 0; wear <= 100; wear += 5) {
      const cents = delayWearMaxCents(wear);
      expect(cents).toBeGreaterThan(previous);
      previous = cents;
    }
  });

  it('keeps repeats musical: under 45 cents at full wear and under 20 cents at half', () => {
    expect(delayWearMaxCents(100)).toBeGreaterThan(20);
    expect(delayWearMaxCents(100)).toBeLessThan(45);
    expect(delayWearMaxCents(50)).toBeLessThan(20);
    expect(delayWearMaxCents(150)).toBe(delayWearMaxCents(100));
  });

  it('never moves a tap far enough to approach zero delay', () => {
    const depths = delayWearDepths(100);
    // The shortest tap is a sixteenth note at 300 BPM: 50 ms.
    expect(depths.wow + depths.flutter + depths.drift).toBeLessThan(0.005);
  });

  it('builds deterministic, finite, centred drift loops that wrap seamlessly', () => {
    for (const sampleRate of [44_100, 48_000]) {
      const curves = DELAY_DRIFT_LOOPS.map(({ seed, seconds }) => createDelayDriftCurve(sampleRate, seed, seconds));
      DELAY_DRIFT_LOOPS.forEach(({ seed, seconds }, index) => {
        const curve = curves[index]!;
        expect(curve.length).toBe(Math.round(sampleRate * seconds));
        expect(createDelayDriftCurve(sampleRate, seed, seconds)).toEqual(curve);
        let peak = 0;
        let sum = 0;
        let largestStep = 0;
        let finite = true;
        for (let i = 0; i < curve.length; i += 1) {
          finite &&= Number.isFinite(curve[i]!);
          peak = Math.max(peak, Math.abs(curve[i]!));
          sum += curve[i]!;
          if (i > 0) largestStep = Math.max(largestStep, Math.abs(curve[i]! - curve[i - 1]!));
        }
        expect(finite).toBe(true);
        expect(peak).toBeLessThanOrEqual(1 + 1e-6);
        expect(peak).toBeGreaterThan(0.5);
        expect(Math.abs(sum / curve.length)).toBeLessThan(0.15);
        // The loop point is no larger a jump than the curve's own steepest sample step.
        expect(Math.abs(curve[0]! - curve[curve.length - 1]!)).toBeLessThanOrEqual(largestStep + 1e-6);
      });
      expect(curves[0]!.subarray(0, 4_096)).not.toEqual(curves[1]!.subarray(0, 4_096));
    }
  });
});

describe('delay drive (loop saturation)', () => {
  it('is the identity at zero', () => {
    const curve = createDelayDriveCurve(0, 9);
    expect(Array.from(curve)).toEqual([-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]);
  });

  it('keeps unity small-signal gain, stays odd and monotonic, and never exceeds the clean loop', () => {
    for (const drive of [1, 25, 60, 100]) {
      const curve = createDelayDriveCurve(drive, 2_049);
      const centre = 1_024;
      const step = 2 / 2_048;
      expect((curve[centre + 1]! - curve[centre - 1]!) / (2 * step)).toBeCloseTo(1, 3);
      let monotonic = true;
      let neverLouder = true;
      let odd = true;
      for (let i = 1; i < curve.length; i += 1) {
        const input = i / 2_048 * 2 - 1;
        monotonic &&= curve[i]! >= curve[i - 1]!;
        neverLouder &&= Math.abs(curve[i]!) <= Math.abs(input) + 1e-6;
        odd &&= Math.abs(curve[i]! + curve[curve.length - 1 - i]!) < 1e-6;
      }
      expect({ monotonic, neverLouder, odd }).toEqual({ monotonic: true, neverLouder: true, odd: true });
    }
    expect(createDelayDriveCurve(100, 2_049)[2_048]!).toBeLessThan(0.26);
  });

  it('darkens repeats from the released 4.8 kHz and respects low sample rates', () => {
    expect(delayLoopLowpassHz(0, 48_000)).toBe(4_800);
    expect(delayLoopLowpassHz(0, 44_100)).toBe(4_800);
    expect(delayLoopLowpassHz(100, 48_000)).toBeGreaterThan(2_900);
    expect(delayLoopLowpassHz(100, 48_000)).toBeLessThan(3_000);
    expect(delayLoopLowpassHz(50, 48_000)).toBeLessThan(4_800);
    expect(delayLoopLowpassHz(0, 8_000)).toBe(3_200);
  });
});

describe('additive rack mix fields', () => {
  it('default to off and keep the schema order of the existing knobs', () => {
    expect(DEFAULT_RACK_MIX.delayWear).toBe(0);
    expect(DEFAULT_RACK_MIX.delayDrive).toBe(0);
    expect(RACK_MIX_SCHEMA.map(({ key }) => key)).toEqual(['delayDivision', 'delayType', 'delayFeedback', 'delayWear', 'delayDrive', 'delayReturn', 'reverbType', 'reverbReturn', 'masterCharacter']);
  });

  it('normalizes a mix saved before the new fields to the earlier clean delay', () => {
    const legacy = { delayDivision: 3, delayFeedback: 55, delayReturn: 40, reverbReturn: 20, masterCharacter: 10 };
    expect(normalizeRackMixState(legacy)).toEqual({ ...legacy, delayWear: 0, delayDrive: 0, delayType: 0, reverbType: 0 });
    for (const key of ['delayWear', 'delayDrive'] as const) expect(normalizeRackMixState({ ...legacy, [key]: 37 })[key]).toBe(37);
    for (const key of ADDITIVE_RACK_MIX_KEYS) expect(normalizeRackMixState({ ...legacy, [key]: 1 })[key]).toBe(1);
    expect(() => normalizeRackMixState({ ...legacy, delayType: 2 })).toThrow();
    expect(() => normalizeRackMixState({ ...legacy, delayWear: 101 })).toThrow();
    expect(() => normalizeRackMixState({ ...legacy, delayDrive: 2.5 })).toThrow();
    const { delayFeedback: _removed, ...missingReleasedKey } = legacy;
    expect(() => normalizeRackMixState(missingReleasedKey)).toThrow();
  });

  it('round-trips wear and drive through links and keeps default links unchanged', async () => {
    const plain = normalizeRack({ ...STARTER_RACK, mix: { ...DEFAULT_RACK_MIX, delayReturn: 30 } });
    const worn = normalizeRack({ ...STARTER_RACK, mix: { ...DEFAULT_RACK_MIX, delayReturn: 30, delayWear: 64, delayDrive: 41 } });
    const plainBytes = await serializeRack(plain);
    const wornBytes = await serializeRack(worn);
    expect(await deserializeRack(plainBytes)).toEqual(plain);
    expect(await deserializeRack(wornBytes)).toEqual(worn);
    expect(wornBytes.byteLength).toBeGreaterThan(plainBytes.byteLength);
    expect(wornBytes.byteLength - plainBytes.byteLength).toBeLessThanOrEqual(8);
  });
});
