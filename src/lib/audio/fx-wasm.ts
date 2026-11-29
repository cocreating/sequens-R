/** Shared-effect WebAssembly kernels (AD-021): the Tape delay and the Hall reverb. Both take a stereo
 * block and return the stereo wet signal. No imports and no allocation after instantiation, so they
 * can be instantiated synchronously inside an AudioWorkletGlobalScope. */

interface StereoExports {
  memory: WebAssembly.Memory;
  init(sampleRate: number): void;
  input_ptr(): number;
  output_ptr(): number;
  max_block(): number;
  process_block(length: number): number;
}

interface TapeExports extends StereoExports {
  set_params(delaySeconds: number, feedback: number, wear: number, drive: number): void;
}

class StereoKernel<T extends StereoExports> {
  readonly maxBlock: number;
  protected readonly exports: T;
  readonly #input: Float32Array;
  readonly #output: Float32Array;

  constructor(module: WebAssembly.Module, sampleRate: number) {
    this.exports = new WebAssembly.Instance(module, {}).exports as unknown as T;
    this.maxBlock = this.exports.max_block();
    this.#input = new Float32Array(this.exports.memory.buffer, this.exports.input_ptr(), 2 * this.maxBlock);
    this.#output = new Float32Array(this.exports.memory.buffer, this.exports.output_ptr(), 2 * this.maxBlock);
    this.exports.init(sampleRate);
  }

  /** Processes `length` samples of `left`/`right` (missing channels are silence; one channel is
   * duplicated) into `outLeft`/`outRight`. */
  process(left: Float32Array | undefined, right: Float32Array | undefined, outLeft: Float32Array, outRight: Float32Array, length: number): void {
    for (let start = 0; start < length; start += this.maxBlock) {
      const n = Math.min(this.maxBlock, length - start);
      const inL = this.#input.subarray(0, n);
      const inR = this.#input.subarray(this.maxBlock, this.maxBlock + n);
      if (left === undefined) inL.fill(0);
      else inL.set(left.subarray(start, start + n));
      if (right === undefined) inR.set(inL);
      else inR.set(right.subarray(start, start + n));
      this.exports.process_block(n);
      outLeft.set(this.#output.subarray(0, n), start);
      outRight.set(this.#output.subarray(this.maxBlock, this.maxBlock + n), start);
    }
  }
}

export class TapeDelayKernel extends StereoKernel<TapeExports> {
  /** delaySeconds is the first tap; the second is 1.5×. Wear and drive are 0–100 like the mixer. */
  setParams(delaySeconds: number, feedback: number, wear: number, drive: number): void {
    this.exports.set_params(delaySeconds, feedback, wear, drive);
  }
}

export class HallReverbKernel extends StereoKernel<StereoExports> {}
