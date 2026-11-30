import { ResonatorKernel, type ResonatorParams } from './resonator-wasm';

declare const currentTime: number;
declare const sampleRate: number;
declare function registerProcessor(name: string, processorCtor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor): void;

declare class AudioWorkletProcessor {
  constructor(options?: AudioWorkletNodeOptions);
  readonly port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}

interface ResonatorTrigger { type: 'trigger'; startTime: number; duration: number; frequency: number; velocity: number }
interface ResonatorSoundChange { type: 'sound'; time: number; params: ResonatorParams }
interface ResonatorPanic { type: 'panic'; time: number }
interface ResonatorSync { type: 'sync'; id: number }
type ResonatorMessage = ResonatorTrigger | ResonatorSoundChange | ResonatorPanic | ResonatorSync;

/** Resonator voice (AD-022). Notes, sound changes and panics land on their exact sample: the kernel
 * renders up to each one, applies it, and continues. Same message protocol and offline readiness /
 * sync barrier as the Acid worklet. Without a compiled module it reports `unavailable` and is silent. */
class SequensResonatorProcessor extends AudioWorkletProcessor {
  readonly #kernel: ResonatorKernel | null;
  readonly #events: ResonatorTrigger[] = [];
  readonly #soundChanges: ResonatorSoundChange[] = [];
  #panicTime: number | null = null;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const module = (options?.processorOptions as { wasmModule?: unknown } | undefined)?.wasmModule;
    let kernel: ResonatorKernel | null = null;
    if (module instanceof WebAssembly.Module) {
      try {
        kernel = new ResonatorKernel(module, sampleRate);
      } catch {
        kernel = null;
      }
    }
    this.#kernel = kernel;
    this.port.onmessage = (message: MessageEvent<ResonatorMessage>) => {
      const data = message.data;
      if (data.type === 'sync') this.port.postMessage({ type: 'synced', id: data.id });
      else if (data.type === 'panic') {
        this.#events.length = 0;
        this.#panicTime = data.time;
      } else if (data.type === 'sound') {
        this.#soundChanges.push(data);
        this.#soundChanges.sort((left, right) => left.time - right.time);
      } else {
        this.#events.push(data);
        this.#events.sort((left, right) => left.startTime - right.startTime);
      }
    };
    this.port.postMessage({ type: 'ready', kernel: kernel === null ? 'unavailable' : 'webassembly' });
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const left = out?.[0];
    if (out === undefined || left === undefined) return true;
    const right = out[1] ?? left;
    const kernel = this.#kernel;
    if (kernel === null) {
      left.fill(0);
      right.fill(0);
      return true;
    }
    const length = left.length;
    let rendered = 0;
    const renderTo = (index: number) => {
      if (index <= rendered) return;
      kernel.process(left, right, rendered, index - rendered);
      rendered = index;
    };
    // Visit only the samples where something is due.
    for (;;) {
      const panicAt = this.#panicTime ?? Number.POSITIVE_INFINITY;
      const next = Math.min(panicAt, this.#soundChanges[0]?.time ?? Number.POSITIVE_INFINITY, this.#events[0]?.startTime ?? Number.POSITIVE_INFINITY);
      const index = Math.max(rendered, Math.ceil((next - currentTime) * sampleRate - 1e-9));
      if (!(index < length)) break;
      renderTo(index);
      // Everything due before the next sample starts here (the first sample at or after its time), so
      // each pass consumes at least the item that set `index` and the loop always advances.
      const edge = currentTime + (index + 1) / sampleRate;
      if (panicAt < edge) {
        this.#panicTime = null;
        kernel.panic();
      }
      while (this.#soundChanges[0] !== undefined && this.#soundChanges[0]!.time < edge) kernel.setParams(this.#soundChanges.shift()!.params);
      while (this.#events[0] !== undefined && this.#events[0]!.startTime < edge) {
        const event = this.#events.shift()!;
        kernel.noteOn(event.frequency, event.velocity, Math.max(1, event.duration * sampleRate));
      }
    }
    renderTo(length);
    return true;
  }
}

registerProcessor('sequens-resonator', SequensResonatorProcessor);
