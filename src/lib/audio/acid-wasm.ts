import type { AcidDspParams } from './acid-dsp';

/** Proof of concept (wasm-engine-poc.md): the Acid kernel compiled from wasm/acid-kernel to
 * WebAssembly. Not used by the released voice. The module has no imports and allocates nothing
 * after instantiation, so it can be instantiated synchronously inside an AudioWorkletGlobalScope
 * from a `WebAssembly.Module` compiled on the main thread. */

export const ACID_WASM_CHANNELS = 12;
const PARAM_ORDER = ['wave', 'cutoff', 'resonance', 'envAmount', 'decay', 'accent', 'slide', 'drive'] as const satisfies readonly (keyof AcidDspParams)[];

interface AcidWasmExports {
  memory: WebAssembly.Memory;
  init(sampleRate: number): void;
  reset(): void;
  controls_ptr(): number;
  output_ptr(): number;
  max_block(): number;
  process_block(length: number, oversampling: number): number;
}

export class AcidWasmKernel {
  readonly maxBlock: number;
  readonly #exports: AcidWasmExports;
  readonly #controls: Float64Array;
  readonly #output: Float32Array;

  constructor(module: WebAssembly.Module, sampleRate: number) {
    this.#exports = new WebAssembly.Instance(module, {}).exports as unknown as AcidWasmExports;
    this.maxBlock = this.#exports.max_block();
    // The module never grows memory, so these views stay valid for the instance's lifetime.
    this.#controls = new Float64Array(this.#exports.memory.buffer, this.#exports.controls_ptr(), ACID_WASM_CHANNELS * this.maxBlock);
    this.#output = new Float32Array(this.#exports.memory.buffer, this.#exports.output_ptr(), this.maxBlock);
    this.#exports.init(sampleRate);
  }

  /** Writes the controls for sample `index` of the next block. */
  write(index: number, frequency: number, amplitude: number, filterEnvelope: number, accented: boolean, params: Readonly<AcidDspParams>): void {
    const controls = this.#controls;
    const stride = this.maxBlock;
    controls[index] = frequency;
    controls[stride + index] = amplitude;
    controls[2 * stride + index] = filterEnvelope;
    controls[3 * stride + index] = accented ? 1 : 0;
    for (let p = 0; p < PARAM_ORDER.length; p += 1) controls[(4 + p) * stride + index] = params[PARAM_ORDER[p]!];
  }

  /** Processes the first `length` written samples; the returned view is overwritten by the next call. */
  process(length: number, oversampling: 1 | 2 = 1): Float32Array {
    const written = this.#exports.process_block(length, oversampling);
    return this.#output.subarray(0, written);
  }

  reset(): void {
    this.#exports.reset();
  }
}
