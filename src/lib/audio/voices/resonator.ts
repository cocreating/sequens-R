import type { NoteEvent } from '../../core/pattern';
import type { SoundState } from '../sound';
import { RESONATOR_PARAM_KEYS, type ResonatorParams } from '../resonator-wasm';
import { wasmModule } from '../wasm-modules';

export function frequencyForResonatorMidi(pitch: number): number {
  return 440 * 2 ** ((Math.max(0, Math.min(127, pitch)) - 69) / 12);
}

/** Seconds a note can still be heard after its gate: the kernel's decay mapping (0.25–12 s), shortened by
 * the damper towards 80 ms. Used only to estimate active voices for diagnostics and the voice budget. */
export function resonatorRingSeconds(decay: number, damper: number): number {
  const t60 = 0.25 * 48 ** (Math.max(0, Math.min(100, decay)) / 100);
  const d = Math.max(0, Math.min(100, damper)) / 100;
  return t60 + (0.08 - t60) * d;
}

function paramsFor(sound: Readonly<SoundState>): ResonatorParams {
  return Object.fromEntries(RESONATOR_PARAM_KEYS.map((key) => [key, sound.params[key] ?? 0])) as unknown as ResonatorParams;
}

/** Resonator voice (AD-022): one `sequens-resonator` AudioWorklet node running the WebAssembly kernel,
 * six voices of polyphony inside it, stereo out. */
export class ResonatorVoice {
  readonly maxVoiceCount = 6;
  readonly ready: Promise<void>;
  readonly #context: BaseAudioContext;
  readonly #node: AudioWorkletNode;
  readonly #syncWaiters = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  #nextSyncId = 1;
  #failure: Error | null = null;
  #endings: number[] = [];
  #sound: Readonly<SoundState>;
  #available = true;

  constructor(context: BaseAudioContext, destination: AudioNode, sound: Readonly<SoundState>) {
    this.#context = context;
    this.#sound = sound;
    const module = wasmModule('resonator');
    this.#node = new AudioWorkletNode(context, 'sequens-resonator', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      ...(module === null ? {} : { processorOptions: { wasmModule: module } }),
    });
    let readySettled = false;
    let rejectReady: (error: Error) => void = () => undefined;
    this.ready = new Promise<void>((resolve, reject) => {
      rejectReady = reject;
      this.#node.port.onmessage = (message: MessageEvent<{ type?: string; id?: unknown; kernel?: unknown }>) => {
        if (message.data.type === 'ready' && !readySettled) {
          readySettled = true;
          if (message.data.kernel !== 'webassembly') {
            this.#available = false;
            console.warn('The Resonator WebAssembly module is unavailable; Resonator modules are silent.');
          }
          resolve();
          return;
        }
        if (message.data.type !== 'synced' || typeof message.data.id !== 'number') return;
        this.#syncWaiters.get(message.data.id)?.resolve();
        this.#syncWaiters.delete(message.data.id);
      };
      this.#node.onprocessorerror = () => {
        const error = new Error('The Resonator AudioWorklet processor stopped unexpectedly.');
        console.error(error.message);
        this.#failure = error;
        if (!readySettled) {
          readySettled = true;
          rejectReady(error);
        }
        for (const waiter of this.#syncWaiters.values()) waiter.reject(error);
        this.#syncWaiters.clear();
      };
    });
    void this.ready.catch(() => undefined);
    this.#node.connect(destination);
    this.#postSound(sound, context.currentTime);
  }

  /** False when the module could not load and the voice is silent. */
  get available(): boolean {
    return this.#available;
  }

  #postSound(sound: Readonly<SoundState>, time: number): void {
    this.#node.port.postMessage({ type: 'sound', time, params: paramsFor(sound) });
  }

  applySound(sound: Readonly<SoundState>, time: number): void {
    this.#sound = sound;
    this.#postSound(sound, time);
  }

  sync(): Promise<void> {
    if (this.#failure !== null) return Promise.reject(this.#failure);
    const id = this.#nextSyncId;
    this.#nextSyncId += 1;
    const synced = new Promise<void>((resolve, reject) => this.#syncWaiters.set(id, { resolve, reject }));
    this.#node.port.postMessage({ type: 'sync', id });
    return synced;
  }

  trigger(event: NoteEvent, time: number, duration: number): void {
    const ring = resonatorRingSeconds(this.#sound.params.decay ?? 62, this.#sound.params.damper ?? 20);
    const now = this.#context.currentTime;
    this.#endings = this.#endings.filter((end) => end > now);
    this.#endings.push(time + duration + ring);
    this.#node.port.postMessage({
      type: 'trigger',
      startTime: time,
      duration,
      frequency: frequencyForResonatorMidi(event.pitch),
      velocity: Math.max(1, Math.min(127, event.velocity)) / 127,
    });
  }

  panic(time: number): void {
    this.#endings = [];
    this.#node.port.postMessage({ type: 'panic', time });
  }

  dispose(time: number): void {
    this.panic(time);
    const error = new Error('The Resonator voice was disposed before synchronization completed.');
    for (const waiter of this.#syncWaiters.values()) waiter.reject(error);
    this.#syncWaiters.clear();
    this.#node.disconnect();
    this.#node.port.close();
  }

  get activeVoiceCount(): number {
    const now = this.#context.currentTime;
    return Math.min(this.maxVoiceCount, this.#endings.filter((end) => end > now).length);
  }
}
