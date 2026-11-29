import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { AcidDspKernel, type AcidDspParams } from '../../src/lib/audio/acid-dsp';
import { AcidWasmKernel } from '../../src/lib/audio/acid-wasm';
import { sfc32 } from '../../src/lib/core/rng';

const bytes = readFileSync(new URL('../../src/lib/audio/wasm/acid-kernel.wasm', import.meta.url));
const module = new WebAssembly.Module(bytes);

interface Control { frequency: number; amplitude: number; filterEnvelope: number; accented: boolean; params: AcidDspParams }

/** A deterministic stress phrase: sixteenth notes from 30 Hz to 2 kHz, random accents and gates, and
 * every sound parameter wandering across its full range (resonance and drive reach 100). */
function phrase(sampleRate: number, seconds: number, seed: number): Control[] {
  const random = sfc32(seed);
  const controls: Control[] = [];
  const params: AcidDspParams = { wave: 0, cutoff: 52, resonance: 62, envAmount: 58, decay: 48, accent: 65, slide: 35, drive: 10 };
  const step = Math.round(sampleRate * 0.125);
  let frequency = 110, amplitude = 0, filterEnvelope = 0, accented = false, gate = 0;
  for (let i = 0; i < sampleRate * seconds; i += 1) {
    if (i % step === 0) {
      frequency = 30 * 2 ** (random() * 6);
      accented = random() < 0.35;
      gate = Math.round(step * (0.2 + random() * 0.8));
      filterEnvelope = accented ? 1.2 : 1;
      for (const key of Object.keys(params) as (keyof AcidDspParams)[]) {
        const target = key === 'wave' ? random() : random() < 0.15 ? 100 : random() * 100;
        params[key] = params[key] + (target - params[key]) * 0.6;
      }
    }
    amplitude = i % step < gate ? Math.min(0.45, amplitude + 0.01) : amplitude * 0.999;
    filterEnvelope *= 0.9997;
    controls.push({ frequency, amplitude, filterEnvelope, accented, params: { ...params } });
  }
  return controls;
}

function renderTs(sampleRate: number, controls: readonly Control[], oversampling: 1 | 2): Float32Array {
  const kernel = new AcidDspKernel(sampleRate);
  return Float32Array.from(controls, (c) => kernel.process(c.frequency, c.amplitude, c.filterEnvelope, c.accented, c.params, oversampling));
}

function renderWasm(sampleRate: number, controls: readonly Control[], oversampling: 1 | 2, block = 128): Float32Array {
  const kernel = new AcidWasmKernel(module, sampleRate);
  const out = new Float32Array(controls.length);
  for (let start = 0; start < controls.length; start += block) {
    const length = Math.min(block, controls.length - start);
    for (let i = 0; i < length; i += 1) {
      const c = controls[start + i]!;
      kernel.write(i, c.frequency, c.amplitude, c.filterEnvelope, c.accented, c.params);
    }
    out.set(kernel.process(length, oversampling), start);
  }
  return out;
}

describe('Acid WebAssembly kernel (proof of concept)', () => {
  it('is a small self-contained module with no imports', () => {
    expect(WebAssembly.Module.imports(module)).toEqual([]);
    expect(gzipSync(bytes, { level: 9 }).byteLength).toBeLessThan(40 * 1024);
  });

  for (const sampleRate of [44_100, 48_000]) {
    for (const oversampling of [1, 2] as const) {
      it(`matches the TypeScript kernel at ${sampleRate} Hz, ${oversampling}x`, () => {
        const controls = phrase(sampleRate, 3, 0xac1d + sampleRate + oversampling);
        const reference = renderTs(sampleRate, controls, oversampling);
        const ported = renderWasm(sampleRate, controls, oversampling);
        // Exact equality is not the target: V8's Math.tanh and ** themselves differ between Node and
        // Chrome releases by an ulp, and near self-oscillation the ladder amplifies an ulp for a few
        // hundred milliseconds before saturation erases it again. The port must stay within that noise.
        let peak = 0, identical = 0, signal = 0, difference = 0;
        for (let i = 0; i < reference.length; i += 1) {
          peak = Math.max(peak, Math.abs(reference[i]!));
          signal += reference[i]! ** 2;
          difference += (reference[i]! - ported[i]!) ** 2;
          if (reference[i] === ported[i]) identical += 1;
        }
        const differenceDb = 10 * Math.log10(Math.max(1e-30, difference) / signal);
        const loudnessDeltaDb = Math.abs(10 * Math.log10(ported.reduce((sum, x) => sum + x * x, 0) / signal));
        console.info(`acid-wasm parity ${sampleRate} Hz ${oversampling}x: difference ${differenceDb.toFixed(1)} dB, loudness delta ${loudnessDeltaDb.toFixed(4)} dB, identical ${(100 * identical / reference.length).toFixed(1)}%`);
        expect(peak).toBeGreaterThan(0.1);
        expect(differenceDb).toBeLessThan(-60);
        expect(loudnessDeltaDb).toBeLessThan(0.01);
        expect(identical / reference.length).toBeGreaterThan(0.5);
      });
    }
  }

  it('renders bit-identically twice and independently of block size', () => {
    const controls = phrase(48_000, 2, 0x5eed);
    const first = renderWasm(48_000, controls, 2, 128);
    expect(renderWasm(48_000, controls, 2, 128)).toEqual(first);
    expect(renderWasm(48_000, controls, 2, 1_000)).toEqual(first);
  });

  it('stays finite and bounded under non-finite and extreme controls', () => {
    const kernel = new AcidWasmKernel(module, 48_000);
    const extreme: AcidDspParams = { wave: 1, cutoff: 100, resonance: 100, envAmount: 100, decay: 100, accent: 100, slide: 100, drive: 100 };
    const values = [Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 1e9];
    for (let i = 0; i < 128; i += 1) kernel.write(i, values[i % 5]!, values[(i + 1) % 5]!, values[(i + 2) % 5]!, i % 2 === 0, extreme);
    const out = kernel.process(128, 2);
    expect(out.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= Math.fround(1.2))).toBe(true);
  });
});
