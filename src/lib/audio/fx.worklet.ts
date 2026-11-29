import { HallReverbKernel, TapeDelayKernel } from './fx-wasm';

declare const sampleRate: number;
declare function registerProcessor(name: string, processorCtor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor): void;

declare class AudioWorkletProcessor {
  constructor(options?: AudioWorkletNodeOptions);
  readonly port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}

function moduleFrom(options?: AudioWorkletNodeOptions): WebAssembly.Module | null {
  const module = (options?.processorOptions as { wasmModule?: unknown } | undefined)?.wasmModule;
  return module instanceof WebAssembly.Module ? module : null;
}

/** Shared Tape delay (AD-021). The rack graph only creates it with a compiled module; without one it
 * outputs silence. Parameters are k-rate AudioParams so the graph schedules them like native nodes. */
class SequensTapeDelayProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'delayTime', defaultValue: 0.25, minValue: 0, maxValue: 5, automationRate: 'k-rate' },
      { name: 'feedback', defaultValue: 0, minValue: 0, maxValue: 0.9, automationRate: 'k-rate' },
      { name: 'wear', defaultValue: 0, minValue: 0, maxValue: 100, automationRate: 'k-rate' },
      { name: 'drive', defaultValue: 0, minValue: 0, maxValue: 100, automationRate: 'k-rate' },
    ];
  }

  readonly #kernel: TapeDelayKernel | null;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const module = moduleFrom(options);
    this.#kernel = module === null ? null : new TapeDelayKernel(module, sampleRate);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    if (out === undefined || out[0] === undefined) return true;
    const outRight = out[1] ?? out[0];
    if (this.#kernel === null) {
      out[0].fill(0);
      outRight.fill(0);
      return true;
    }
    this.#kernel.setParams(parameters.delayTime![0]!, parameters.feedback![0]!, parameters.wear![0]!, parameters.drive![0]!);
    const input = inputs[0];
    this.#kernel.process(input?.[0], input?.[1], out[0], outRight, out[0].length);
    return true;
  }
}

/** Shared Hall reverb (AD-021): a modulated eight-line FDN. */
class SequensHallReverbProcessor extends AudioWorkletProcessor {
  readonly #kernel: HallReverbKernel | null;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const module = moduleFrom(options);
    this.#kernel = module === null ? null : new HallReverbKernel(module, sampleRate);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (out === undefined || out[0] === undefined) return true;
    const outRight = out[1] ?? out[0];
    if (this.#kernel === null) {
      out[0].fill(0);
      outRight.fill(0);
      return true;
    }
    const input = inputs[0];
    this.#kernel.process(input?.[0], input?.[1], out[0], outRight, out[0].length);
    return true;
  }
}

registerProcessor('sequens-tape-delay', SequensTapeDelayProcessor);
registerProcessor('sequens-hall-reverb', SequensHallReverbProcessor);
