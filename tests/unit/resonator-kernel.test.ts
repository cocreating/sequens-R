import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ResonatorKernel, type ResonatorParams } from '../../src/lib/audio/resonator-wasm';

const bytes = readFileSync(new URL('../../src/lib/audio/wasm/resonator.wasm', import.meta.url));
const module = new WebAssembly.Module(bytes);
const SR = 48_000;
const base: ResonatorParams = { material: 0, exciter: 0, tone: 60, decay: 60, damper: 0, position: 30, sympathy: 0, width: 70 };

interface Note { at: number; frequency: number; velocity?: number; gate: number }

function render(params: Partial<ResonatorParams>, notes: readonly Note[], seconds: number, sampleRate = SR) {
  const kernel = new ResonatorKernel(module, sampleRate);
  kernel.setParams({ ...base, ...params });
  const total = Math.round(seconds * sampleRate);
  const left = new Float32Array(total), right = new Float32Array(total);
  const pending = notes.map((note) => ({ ...note, sample: Math.round(note.at * sampleRate) })).sort((a, b) => a.sample - b.sample);
  let cursor = 0;
  for (const note of pending) {
    if (note.sample > cursor) { kernel.process(left, right, cursor, note.sample - cursor); cursor = note.sample; }
    kernel.noteOn(note.frequency, note.velocity ?? 0.8, note.gate * sampleRate);
  }
  kernel.process(left, right, cursor, total - cursor);
  return { left, right, kernel };
}

const mono = (r: { left: Float32Array; right: Float32Array }) => Float32Array.from(r.left, (x, i) => x + r.right[i]!);
const rms = (x: Float32Array, from: number, to: number, sampleRate = SR) => {
  let sum = 0, n = 0;
  for (let i = Math.floor(from * sampleRate); i < Math.floor(to * sampleRate); i += 1) { sum += x[i]! ** 2; n += 1; }
  return Math.sqrt(sum / Math.max(1, n));
};

/** Fundamental by normalized autocorrelation over a window, refined by parabolic interpolation. */
function pitch(x: Float32Array, from: number, to: number, sampleRate = SR, minHz = 40, maxHz = 2_000): number {
  const a = Math.floor(from * sampleRate), b = Math.floor(to * sampleRate);
  const minLag = Math.floor(sampleRate / maxHz), maxLag = Math.ceil(sampleRate / minHz);
  const corr = (lag: number) => {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = a; i < b - lag; i += 1) { s += x[i]! * x[i + lag]!; e1 += x[i]! ** 2; e2 += x[i + lag]! ** 2; }
    return s / Math.sqrt(e1 * e2 + 1e-30);
  };
  const values: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) values.push(corr(lag));
  // First lag whose correlation clears 90% of the best: the period, not a multiple of it.
  const best = Math.max(...values);
  let index = values.findIndex((v, i) => v >= best * 0.9 && (i === 0 || v >= values[i - 1]!) && (i === values.length - 1 || v >= values[i + 1]!));
  if (index <= 0 || index >= values.length - 1) index = values.indexOf(best);
  const [y0, y1, y2] = [values[index - 1] ?? values[index]!, values[index]!, values[index + 1] ?? values[index]!];
  const shift = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
  return sampleRate / (minLag + index + shift);
}

const cents = (measured: number, expected: number) => 1_200 * Math.log2(measured / expected);

/** Frequency of the strongest spectral peak between lo and hi (Goertzel scan, Hann window). For
 * inharmonic modal sounds, where autocorrelation is biased by the upper partials. */
function spectralPeak(x: Float32Array, from: number, to: number, lo: number, hi: number, sampleRate = SR): number {
  const a = Math.floor(from * sampleRate), b = Math.floor(to * sampleRate), n = b - a;
  let bestHz = lo, best = -1;
  for (let hz = lo; hz <= hi; hz += 0.05) {
    const w = 2 * Math.PI * hz / sampleRate;
    let re = 0, im = 0;
    for (let i = 0; i < n; i += 1) {
      const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
      re += x[a + i]! * window * Math.cos(w * i);
      im -= x[a + i]! * window * Math.sin(w * i);
    }
    const power = re * re + im * im;
    if (power > best) { best = power; bestHz = hz; }
  }
  return bestHz;
}

describe('Resonator WebAssembly kernel', () => {
  it('is small and self-contained', () => {
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    expect(gzipSync(bytes, { level: 9 }).byteLength).toBeLessThan(20 * 1024);
  });

  for (const sampleRate of [44_100, 48_000]) {
    it(`tunes plucked strings within 3 cents from 55 Hz to 880 Hz at ${sampleRate} Hz`, () => {
      for (const frequency of [55, 110, 196, 261.63, 440, 880]) {
        const out = mono(render({}, [{ at: 0.01, frequency, gate: 2 }], 0.8, sampleRate));
        expect(Math.abs(cents(pitch(out, 0.25, 0.75, sampleRate), frequency)), `${frequency} Hz`).toBeLessThan(3);
      }
    });
  }

  it('sounds the struck bar at its fundamental and keeps every material finite and bounded', () => {
    const bar = mono(render({ material: 1, exciter: 1, tone: 30 }, [{ at: 0.01, frequency: 220, gate: 1 }], 0.6));
    expect(Math.abs(cents(spectralPeak(bar, 0.05, 0.55, 200, 240), 220))).toBeLessThan(3);
    const bell = mono(render({ material: 2, exciter: 1, tone: 30, decay: 80 }, [{ at: 0.01, frequency: 220, gate: 1 }], 1.2));
    expect(Math.abs(cents(spectralPeak(bell, 0.05, 1.05, 200, 240), 220))).toBeLessThan(3);
    for (let material = 0; material <= 3; material += 1) {
      for (let exciter = 0; exciter <= 2; exciter += 1) {
        const out = render({ material, exciter, tone: 100, decay: 100, position: 0, sympathy: 100 }, [
          { at: 0, frequency: 30, velocity: 1, gate: 3 }, { at: 0.2, frequency: 3_000, velocity: 1, gate: 3 }, { at: 0.4, frequency: 440, velocity: 1, gate: 3 },
        ], 1.5);
        let finite = true, peak = 0;
        for (let i = 0; i < out.left.length; i += 1) { finite &&= Number.isFinite(out.left[i]!) && Number.isFinite(out.right[i]!); peak = Math.max(peak, Math.abs(out.left[i]!), Math.abs(out.right[i]!)); }
        expect(finite, `material ${material} exciter ${exciter}`).toBe(true);
        expect(peak, `material ${material} exciter ${exciter}`).toBeLessThanOrEqual(1);
        expect(peak, `material ${material} exciter ${exciter}`).toBeGreaterThan(1e-3);
      }
    }
  });

  it('rings longer with more Decay and is choked by the Damper at note end', () => {
    const tail = (params: Partial<ResonatorParams>) => {
      const out = mono(render(params, [{ at: 0.01, frequency: 220, gate: 0.2 }], 2.5));
      return rms(out, 1.5, 2.5) / rms(out, 0.02, 0.15);
    };
    expect(tail({ decay: 90 })).toBeGreaterThan(tail({ decay: 40 }) * 10);
    expect(tail({ decay: 90, damper: 100 })).toBeLessThan(tail({ decay: 90, damper: 0 }) * 1e-3);
  });

  it('bows a sustained tone for the gate and lets it go after', () => {
    const out = mono(render({ exciter: 2, decay: 30 }, [{ at: 0.01, frequency: 196, gate: 1.5 }], 3));
    const during = rms(out, 1.0, 1.4), after = rms(out, 2.5, 3);
    expect(during).toBeGreaterThan(rms(out, 0.3, 0.5) * 0.5); // sustained, not decaying away
    expect(after).toBeLessThan(during * 0.05);
    expect(Math.abs(cents(pitch(out, 0.8, 1.4), 196))).toBeLessThan(10);
  });

  it('sympathetic strings keep ringing after the played notes stop, only when asked', () => {
    const ring = (sympathy: number) => {
      const out = mono(render({ sympathy, damper: 100, decay: 50 }, [{ at: 0.01, frequency: 220, gate: 0.3 }, { at: 0.35, frequency: 330, gate: 0.3 }], 2.5));
      return rms(out, 1.6, 2.4);
    };
    expect(ring(100)).toBeGreaterThan(ring(0) * 100);
  });

  it('plays six voices at once, steals the oldest for a seventh, and frees quiet voices', () => {
    const notes = [0, 1, 2, 3, 4, 5, 6].map((index) => ({ at: 0.01 + index * 0.05, frequency: 110 * 2 ** (index / 12), gate: 1 }));
    const played = render({ decay: 100 }, notes, 0.5);
    expect(played.kernel.activeVoices).toBe(6);
    const quiet = render({ decay: 0, damper: 100 }, [{ at: 0.01, frequency: 220, gate: 0.05 }], 2);
    expect(quiet.kernel.activeVoices).toBe(0);
  });

  it('renders bit-identically twice', () => {
    const notes = [{ at: 0.01, frequency: 146.8, gate: 0.4 }, { at: 0.3, frequency: 220, gate: 0.4 }, { at: 0.6, frequency: 293.7, velocity: 0.4, gate: 1 }];
    for (let material = 0; material <= 3; material += 1) {
      const first = render({ material, exciter: material % 3, sympathy: 60 }, notes, 1.2).left;
      expect(render({ material, exciter: material % 3, sympathy: 60 }, notes, 1.2).left).toEqual(first);
    }
  });
});
