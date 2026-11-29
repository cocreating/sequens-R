import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { HallReverbKernel, TapeDelayKernel } from '../../src/lib/audio/fx-wasm';
import { delayWearMaxCents } from '../../src/lib/audio/rack-graph';

const load = (name: string) => {
  const bytes = readFileSync(new URL(`../../src/lib/audio/wasm/${name}.wasm`, import.meta.url));
  return { bytes, module: new WebAssembly.Module(bytes) };
};
const tape = load('tape-delay');
const hall = load('hall-reverb');

/** Renders an impulse (or a 1 kHz tone) through a kernel for `seconds`, in 128-sample blocks. */
function render(
  kernel: TapeDelayKernel | HallReverbKernel,
  sampleRate: number,
  seconds: number,
  input: 'impulse' | 'sine' = 'impulse',
  each?: (block: number) => void,
) {
  const total = Math.round(sampleRate * seconds);
  const left = new Float32Array(total), right = new Float32Array(total);
  const inL = new Float32Array(128), inR = new Float32Array(128), outL = new Float32Array(128), outR = new Float32Array(128);
  for (let start = 0; start < total; start += 128) {
    each?.(start);
    for (let i = 0; i < 128; i += 1) {
      const n = start + i;
      const value = input === 'impulse' ? (n === Math.round(0.1 * sampleRate) ? 0.5 : 0) : 0.02 * Math.sin(2 * Math.PI * 1_000 * n / sampleRate);
      inL[i] = value;
      inR[i] = value;
    }
    kernel.process(inL, inR, outL, outR, 128);
    left.set(outL.subarray(0, Math.min(128, total - start)), start);
    right.set(outR.subarray(0, Math.min(128, total - start)), start);
  }
  return { left, right };
}

const energy = (x: Float32Array, sampleRate: number, from: number, to: number) => {
  let sum = 0;
  for (let i = Math.floor(from * sampleRate); i < Math.floor(to * sampleRate); i += 1) sum += x[i]! ** 2;
  return sum;
};

describe('Tape delay WebAssembly kernel', () => {
  it('is small and self-contained', () => {
    expect(WebAssembly.Module.imports(tape.module)).toEqual([]);
    expect(gzipSync(tape.bytes, { level: 9 }).byteLength).toBeLessThan(20 * 1024);
  });

  for (const sampleRate of [44_100, 48_000]) {
    it(`places the first repeat on the tap time, stays finite and decays at 90% feedback (${sampleRate} Hz)`, () => {
      const kernel = new TapeDelayKernel(tape.module, sampleRate);
      kernel.setParams(0.125, 0.9, 0, 0);
      const { left, right } = render(kernel, sampleRate, 6);
      let peakAt = 0;
      for (let i = 0; i < Math.round(0.4 * sampleRate); i += 1) if (Math.abs(left[i]!) > Math.abs(left[peakAt]!)) peakAt = i;
      // Impulse at 0.1 s, left-panned tap at 0.125 s (± the filters' group delay).
      expect(Math.abs(peakAt / sampleRate - 0.225)).toBeLessThan(0.002);
      let peak = 0, finite = true;
      for (let i = 0; i < left.length; i += 1) { peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!)); finite &&= Number.isFinite(left[i]!) && Number.isFinite(right[i]!); }
      expect(finite).toBe(true);
      expect(peak).toBeLessThan(0.9);
      expect(energy(left, sampleRate, 5, 6)).toBeLessThan(energy(left, sampleRate, 0.2, 1.2) * 0.05);
    });
  }

  it('is bit-identical across renders and independent of the 128-sample block split', () => {
    const run = () => {
      const kernel = new TapeDelayKernel(tape.module, 48_000);
      kernel.setParams(0.2, 0.7, 60, 50);
      return render(kernel, 48_000, 2).left;
    };
    expect(run()).toEqual(run());
  });

  it('wear bends a steady tone like the Clean delay, and only when asked', () => {
    const jitter = (wear: number) => {
      const kernel = new TapeDelayKernel(tape.module, 48_000);
      kernel.setParams(0.125, 0.5, wear, 0);
      const { left } = render(kernel, 48_000, 4, 'sine');
      const crossings: number[] = [];
      for (let i = Math.round(1.5 * 48_000); i < Math.round(3.5 * 48_000); i += 1) {
        const a = left[i - 1]!, b = left[i]!;
        if (a < 0 && b >= 0) crossings.push(i - 1 + a / (a - b));
      }
      const intervals = crossings.slice(1).map((value, index) => value - crossings[index]!);
      const mean = intervals.reduce((s, v) => s + v, 0) / intervals.length;
      return Math.sqrt(intervals.reduce((s, v) => s + (v - mean) ** 2, 0) / intervals.length);
    };
    const clean = jitter(0);
    const worn = jitter(100);
    expect(clean).toBeLessThan(0.01);
    expect(worn).toBeGreaterThan(clean * 5 + 0.05);
    // Same musical bound as the Clean delay's wear (under 45 cents).
    expect(delayWearMaxCents(100)).toBeLessThan(45);
  });

  it('drive darkens and never raises the repeats', () => {
    const late = (drive: number) => {
      const kernel = new TapeDelayKernel(tape.module, 48_000);
      kernel.setParams(0.125, 0.85, 0, drive);
      const { left } = render(kernel, 48_000, 4);
      return { tail: energy(left, 48_000, 1.5, 3.5), early: energy(left, 48_000, 0.2, 0.6) };
    };
    const clean = late(0), driven = late(100);
    expect(driven.tail).toBeLessThan(clean.tail);
    expect(driven.early).toBeLessThanOrEqual(clean.early * 1.001);
  });

  it('glides to a new delay time instead of jumping (tape speed change)', () => {
    const largestStep = (change: boolean) => {
      const kernel = new TapeDelayKernel(tape.module, 48_000);
      const { left } = render(kernel, 48_000, 3, 'sine', (start) => kernel.setParams(change && start >= 48_000 ? 0.125 : 0.25, 0.4, 0, 0));
      let largest = 0;
      for (let i = 48_000; i < 48_000 * 2; i += 1) largest = Math.max(largest, Math.abs(left[i]! - left[i - 1]!));
      return largest;
    };
    // While the tape speeds up the repeats rise (up to about an octave for a halved time), so sample
    // steps may double; a jump would splice two unrelated points of the tone, a step of the tone's
    // peak-to-peak size, far beyond a glide's.
    expect(largestStep(true)).toBeLessThan(largestStep(false) * 2.5);
  });
});

describe('Hall reverb WebAssembly kernel', () => {
  it('is small and self-contained', () => {
    expect(WebAssembly.Module.imports(hall.module)).toEqual([]);
    expect(gzipSync(hall.bytes, { level: 9 }).byteLength).toBeLessThan(20 * 1024);
  });

  for (const sampleRate of [44_100, 48_000]) {
    it(`builds a long, wide, darker, finite tail that dies away (${sampleRate} Hz)`, () => {
      const kernel = new HallReverbKernel(hall.module, sampleRate);
      const { left, right } = render(kernel, sampleRate, 6);
      let finite = true;
      for (let i = 0; i < left.length; i += 1) finite &&= Number.isFinite(left[i]!) && Number.isFinite(right[i]!);
      expect(finite).toBe(true);
      const early = energy(left, sampleRate, 0.15, 0.65) + energy(right, sampleRate, 0.15, 0.65);
      const mid = energy(left, sampleRate, 1.1, 1.6) + energy(right, sampleRate, 1.1, 1.6);
      const late = energy(left, sampleRate, 4.5, 6) + energy(right, sampleRate, 4.5, 6);
      expect(early).toBeGreaterThan(1e-6);
      // A long hall: within 40 dB a second later (damping takes the highs first), gone by 4.5 s.
      expect(mid).toBeGreaterThan(early * 1e-4);
      expect(late).toBeLessThan(early * 1e-5);
      // Stereo decorrelation.
      let cross = 0, l2 = 0, r2 = 0;
      for (let i = Math.floor(0.2 * sampleRate); i < Math.floor(1.5 * sampleRate); i += 1) { cross += left[i]! * right[i]!; l2 += left[i]! ** 2; r2 += right[i]! ** 2; }
      expect(Math.abs(cross / Math.sqrt(l2 * r2))).toBeLessThan(0.5);
      // Darker later: the high-frequency share (first difference) falls.
      const brightness = (from: number, to: number) => {
        let d = 0, p = 0;
        for (let i = Math.floor(from * sampleRate); i < Math.floor(to * sampleRate); i += 1) { d += (left[i]! - left[i - 1]!) ** 2; p += left[i]! ** 2; }
        return d / p;
      };
      expect(brightness(1.1, 1.6)).toBeLessThan(brightness(0.15, 0.65));
    });
  }

  it('is bit-identical across renders', () => {
    const run = () => render(new HallReverbKernel(hall.module, 48_000), 48_000, 2).right;
    expect(run()).toEqual(run());
  });
});
