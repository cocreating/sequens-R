import { AcidDspKernel, type AcidDspParams } from '../../src/lib/audio/acid-dsp';
import { AcidWasmKernel } from '../../src/lib/audio/acid-wasm';

/** Throughput of the released TS kernel against the WASM proof of concept, as the worklet would drive
 * them: 128-sample blocks, controls that change every sample (frequency glide, envelopes, smoothed
 * parameters). For WASM the cost includes writing the controls into linear memory. */
export function benchAcid(wasmBytes: Uint8Array, seconds = 20, sampleRate = 48_000) {
  const module = new WebAssembly.Module(wasmBytes);
  const params: AcidDspParams = { wave: 0.3, cutoff: 52, resonance: 78, envAmount: 58, decay: 48, accent: 65, slide: 35, drive: 40 };
  const total = Math.floor(seconds * sampleRate / 128) * 128;
  const control = (i: number) => {
    params.cutoff = 40 + 30 * Math.sin(i * 1e-4);
    return { frequency: 55 * (1 + (i >> 13 & 7) / 4), amplitude: 0.4 * Math.exp(-(i % 6_000) / 3_000), filterEnvelope: Math.exp(-(i % 6_000) / 2_000), accented: (i >> 12 & 1) === 1 };
  };
  const runTs = (oversampling: 1 | 2) => {
    const kernel = new AcidDspKernel(sampleRate);
    const out = new Float32Array(128);
    let sink = 0;
    const start = performance.now();
    for (let block = 0; block < total; block += 128) {
      for (let i = 0; i < 128; i += 1) {
        const c = control(block + i);
        out[i] = kernel.process(c.frequency, c.amplitude, c.filterEnvelope, c.accented, params, oversampling);
      }
      sink += out[17]!;
    }
    return { ms: performance.now() - start, sink };
  };
  const runWasm = (oversampling: 1 | 2) => {
    const kernel = new AcidWasmKernel(module, sampleRate);
    const out = new Float32Array(128);
    let sink = 0;
    const start = performance.now();
    for (let block = 0; block < total; block += 128) {
      for (let i = 0; i < 128; i += 1) {
        const c = control(block + i);
        kernel.write(i, c.frequency, c.amplitude, c.filterEnvelope, c.accented, params);
      }
      out.set(kernel.process(128, oversampling));
      sink += out[17]!;
    }
    return { ms: performance.now() - start, sink };
  };
  // Warm both paths so the JIT and the WASM tier-up settle before timing.
  runTs(1); runWasm(1); runTs(2); runWasm(2);
  const result: Record<string, number> = {};
  for (const oversampling of [1, 2] as const) {
    const ts = Math.min(runTs(oversampling).ms, runTs(oversampling).ms, runTs(oversampling).ms);
    const wasm = Math.min(runWasm(oversampling).ms, runWasm(oversampling).ms, runWasm(oversampling).ms);
    result[`ts${oversampling}x_realtimeX`] = Math.round(seconds * 1000 / ts);
    result[`wasm${oversampling}x_realtimeX`] = Math.round(seconds * 1000 / wasm);
    result[`speedup${oversampling}x`] = Math.round(ts / wasm * 100) / 100;
  }
  return result;
}

/** FNV-1a over the output bits of a fixed 2-second stress phrase, for both kernels. Equal hashes on two
 * runtimes mean bit-identical audio there. */
export function acidFingerprints(wasmBytes: Uint8Array) {
  const sampleRate = 48_000, total = 2 * sampleRate;
  const params: AcidDspParams = { wave: 0.4, cutoff: 50, resonance: 85, envAmount: 70, decay: 48, accent: 80, slide: 35, drive: 70 };
  const hash = (samples: Float32Array) => {
    let h = 0x811c9dc5;
    for (const byte of new Uint8Array(samples.buffer)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
    return h.toString(16);
  };
  const ts = new AcidDspKernel(sampleRate), tsOut = new Float32Array(total);
  const wasm = new AcidWasmKernel(new WebAssembly.Module(wasmBytes), sampleRate), wasmOut = new Float32Array(total);
  for (let block = 0; block < total; block += 128) {
    for (let i = 0; i < 128; i += 1) {
      const n = block + i, frequency = 40 * 2 ** ((n >> 12) % 5), amplitude = 0.4, envelope = Math.exp(-(n % 6_000) / 1_500), accented = (n >> 13 & 1) === 1;
      tsOut[n] = ts.process(frequency, amplitude, envelope, accented, params, 2);
      wasm.write(i, frequency, amplitude, envelope, accented, params);
    }
    wasmOut.set(wasm.process(128, 2), block);
  }
  return { ts: hash(tsOut), wasm: hash(wasmOut) };
}
