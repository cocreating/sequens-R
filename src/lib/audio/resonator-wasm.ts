/** Resonator voice kernel (AD-022): physically modelled strings, bars, bells and glass with
 * sympathetic strings, compiled from wasm/resonator. No imports, no allocation after instantiation,
 * so it can be instantiated synchronously inside an AudioWorkletGlobalScope. */

export interface ResonatorParams {
  material: number;
  exciter: number;
  tone: number;
  decay: number;
  damper: number;
  position: number;
  sympathy: number;
  width: number;
}

export const RESONATOR_PARAM_KEYS = ['material', 'exciter', 'tone', 'decay', 'damper', 'position', 'sympathy', 'width'] as const satisfies readonly (keyof ResonatorParams)[];

interface ResonatorExports {
  memory: WebAssembly.Memory;
  init(sampleRate: number): void;
  set_params(material: number, exciter: number, tone: number, decay: number, damper: number, position: number, sympathy: number, width: number): void;
  note_on(frequency: number, velocity: number, gateSamples: number): void;
  panic_all(): void;
  active_voices(): number;
  output_ptr(): number;
  max_block(): number;
  process_block(length: number): number;
}

export class ResonatorKernel {
  readonly maxBlock: number;
  readonly #exports: ResonatorExports;
  readonly #output: Float32Array;

  constructor(module: WebAssembly.Module, sampleRate: number) {
    this.#exports = new WebAssembly.Instance(module, {}).exports as unknown as ResonatorExports;
    this.maxBlock = this.#exports.max_block();
    this.#output = new Float32Array(this.#exports.memory.buffer, this.#exports.output_ptr(), 2 * this.maxBlock);
    this.#exports.init(sampleRate);
  }

  setParams(params: Readonly<ResonatorParams>): void {
    this.#exports.set_params(params.material, params.exciter, params.tone, params.decay, params.damper, params.position, params.sympathy, params.width);
  }

  /** Starts a note at the next processed sample. velocity 0–1; gate in samples. */
  noteOn(frequency: number, velocity: number, gateSamples: number): void {
    this.#exports.note_on(frequency, velocity, gateSamples);
  }

  panic(): void {
    this.#exports.panic_all();
  }

  get activeVoices(): number {
    return this.#exports.active_voices();
  }

  /** Renders `length` samples into `left`/`right` from `offset`. */
  process(left: Float32Array, right: Float32Array, offset: number, length: number): void {
    for (let start = 0; start < length; start += this.maxBlock) {
      const n = Math.min(this.maxBlock, length - start);
      this.#exports.process_block(n);
      left.set(this.#output.subarray(0, n), offset + start);
      right.set(this.#output.subarray(this.maxBlock, this.maxBlock + n), offset + start);
    }
  }
}
