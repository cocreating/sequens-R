import { describe, expect, it } from 'vitest';
import { createRoomImpulse, REVERB_DURATION_SECONDS } from '../../src/lib/audio/reverb';
import { trackedCutoffHz } from '../../src/lib/audio/tone';

describe('keyboard tracking', () => {
  it('anchors the reference register and moves more slowly than pitch', () => {
    expect(trackedCutoffHz(1200, 60, 60, 0.3, 44100)).toBe(1200);
    const low = trackedCutoffHz(1200, 48, 60, 0.3, 44100);
    const high = trackedCutoffHz(1200, 72, 60, 0.3, 44100);
    expect(low).toBeGreaterThan(600); expect(low).toBeLessThan(1200);
    expect(high).toBeGreaterThan(1200); expect(high).toBeLessThan(2400);
    expect(trackedCutoffHz(1200, 127, 60, 0, 44100)).toBe(1200);
  });
  it('keeps extreme registers inside the usable sample-rate range', () => {
    for (const rate of [22050, 44100, 48000, 96000]) {
      for (const pitch of [-10, 0, 60, 127, 150]) {
        const cutoff = trackedCutoffHz(18000, pitch, 60, 0.3, rate);
        expect(cutoff).toBeGreaterThanOrEqual(20);
        expect(cutoff).toBeLessThanOrEqual(Math.min(18000, rate * 0.45));
      }
    }
  });
});

describe('procedural room impulse', () => {
  it('is repeatable, stereo, predelayed and tapers to silence at each sample rate', () => {
    for (const rate of [22050, 44100, 48000, 96000]) {
      const channels = createRoomImpulse(rate);
      const repeat = createRoomImpulse(rate);
      expect(channels[0]).toEqual(repeat[0]);
      expect(channels[0]).not.toEqual(channels[1]);
      for (const channel of channels) {
        expect(channel.length).toBe(Math.ceil(rate * REVERB_DURATION_SECONDS));
        expect(channel.every(Number.isFinite)).toBe(true);
        expect(channel.subarray(0, Math.floor(rate * 0.018)).every(x => x === 0)).toBe(true);
        expect(Math.abs(channel.at(-1)!)).toBe(0);
        expect(Math.abs(channel.reduce((sum, x) => sum + x, 0) / channel.length)).toBeLessThan(1e-5);
      }
    }
  });
});
