import { RackAudioGraph } from '../../src/lib/audio/rack-graph';
import { createDefaultSound, DEFAULT_RACK_MIX } from '../../src/lib/audio/sound';

export async function renderEffect(effect: 'delay' | 'reverb', sampleRate: number, lazy: boolean) {
  const context = new OfflineAudioContext(2, sampleRate * 4, sampleRate);
  const mix = { ...DEFAULT_RACK_MIX, delayDivision: 4, delayFeedback: 90, delayReturn: effect === 'delay' ? 100 : 0, reverbReturn: effect === 'reverb' ? 100 : 0, masterCharacter: 0 };
  const rack = new RackAudioGraph(context, context.destination, 120, lazy ? { ...mix, delayReturn: 0, reverbReturn: 0 } : mix);
  const sound = { ...createDefaultSound('synth'), delaySend: effect === 'delay' ? 100 : 0, reverbSend: effect === 'reverb' ? 100 : 0 };
  const strip = rack.createModuleStrip(sound, 0.1);
  if (lazy) rack.applyMix(mix, 120, 0.01);
  const impulse = context.createBuffer(1, 1, sampleRate);
  impulse.getChannelData(0)[0] = 0.1;
  const source = new AudioBufferSourceNode(context, { buffer: impulse });
  source.connect(strip.input);
  source.start(0.1);
  const rendered = await context.startRendering();
  const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
  const window = (from: number, to: number) => {
    let power = 0, difference = 0, cross = 0, left = 0, right = 0;
    const begin = Math.ceil(from * sampleRate), end = Math.floor(to * sampleRate);
    for (let i = begin; i < end; i++) {
      for (const x of channels) { power += x[i]! ** 2; difference += (x[i]! - x[i - 1]!) ** 2; }
      cross += channels[0]![i]! * channels[1]![i]!;
      left += channels[0]![i]! ** 2; right += channels[1]![i]! ** 2;
    }
    return { power: power / (end - begin), brightness: difference / Math.max(1e-30, power), correlation: cross / Math.sqrt(Math.max(1e-30, left * right)) };
  };
  const result = {
    finite: channels.every(x => x.every(Number.isFinite)),
    peak: channels.reduce((p, x) => x.reduce((v, sample) => Math.max(v, Math.abs(sample)), p), 0),
    firstRepeat: window(0.225, 0.27), nextRepeat: window(0.4125, 0.4575),
    earlyDelay: window(0.2, 0.825), lateDelay: window(2.7, 3.325),
    earlyTail: window(0.25, 0.45), lateTail: window(1.35, 1.55), silence: window(2, 2.2),
  };
  strip.disconnect(); rack.dispose(); source.disconnect();
  return result;
}

/** Renders the shared delay clean and with the given wear/drive. An impulse checks bounds, decay and
 * darkening; a steady 1 kHz sine checks pitch: the clean delay only sums copies of one frequency, so its
 * zero crossings stay evenly spaced, while wear bends each repeat's pitch and spreads them. lazy: the
 * delay starts disabled and is enabled (with its character) by applyMix. */
export async function renderDelayCharacter(sampleRate: number, wear: number, drive: number, lazy: boolean) {
  const render = async (delayWear: number, delayDrive: number, input: 'impulse' | 'sine') => {
    const context = new OfflineAudioContext(2, sampleRate * 4, sampleRate);
    // 90% feedback stresses decay and bounds. The pitch test uses 50%: at 90% the sine's onset rings the
    // loop's comb modes for seconds, which spreads zero crossings even in the clean delay.
    const delayFeedback = input === 'impulse' ? 90 : 50;
    const mix = { ...DEFAULT_RACK_MIX, delayDivision: 4, delayFeedback, delayReturn: 100, reverbReturn: 0, masterCharacter: 0, delayWear, delayDrive };
    const rack = new RackAudioGraph(context, context.destination, 120, lazy ? { ...mix, delayReturn: 0, delayWear: 0, delayDrive: 0 } : mix);
    const strip = rack.createModuleStrip({ ...createDefaultSound('synth'), delaySend: 100, reverbSend: 0 }, 0.1);
    if (lazy) rack.applyMix(mix, 120, 0.01);
    let source: AudioScheduledSourceNode;
    if (input === 'impulse') {
      const impulse = context.createBuffer(1, 1, sampleRate);
      impulse.getChannelData(0)[0] = 0.1;
      source = new AudioBufferSourceNode(context, { buffer: impulse });
    } else {
      source = new OscillatorNode(context, { type: 'sine', frequency: 1_000 });
    }
    // Quiet enough that the loop never reaches the master limiter, which would modulate the pitch test.
    const level = new GainNode(context, { gain: input === 'sine' ? 0.01 : 1 });
    source.connect(level).connect(strip.input);
    source.start(0.1);
    const rendered = await context.startRendering();
    strip.disconnect(); rack.dispose(); source.disconnect(); level.disconnect();
    return [rendered.getChannelData(0), rendered.getChannelData(1)];
  };
  const window = (channels: Float32Array[], from: number, to: number) => {
    let power = 0, difference = 0;
    const begin = Math.ceil(from * sampleRate), end = Math.floor(to * sampleRate);
    for (let i = begin; i < end; i++) for (const x of channels) { power += x[i]! ** 2; difference += (x[i]! - x[i - 1]!) ** 2; }
    return { power: power / (end - begin), brightness: difference / Math.max(1e-30, power) };
  };
  // Standard deviation of the interval between rising zero crossings, in samples (interpolated).
  const crossingJitter = (channel: Float32Array) => {
    const crossings: number[] = [];
    for (let i = Math.ceil(1.5 * sampleRate); i < Math.floor(3.5 * sampleRate); i++) {
      const a = channel[i - 1]!, b = channel[i]!;
      if (a < 0 && b >= 0) crossings.push(i - 1 + a / (a - b));
    }
    const intervals = crossings.slice(1).map((value, index) => value - crossings[index]!);
    const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    return Math.sqrt(intervals.reduce((sum, value) => sum + (value - mean) ** 2, 0) / intervals.length);
  };
  const clean = await render(0, 0, 'impulse');
  const shaped = await render(wear, drive, 'impulse');
  const cleanSine = await render(0, 0, 'sine');
  const shapedSine = await render(wear, drive, 'sine');
  return {
    finite: [...shaped, ...shapedSine].every(x => x.every(Number.isFinite)),
    peak: shaped.reduce((p, x) => x.reduce((v, sample) => Math.max(v, Math.abs(sample)), p), 0),
    sinePeak: shapedSine.reduce((p, x) => x.reduce((v, sample) => Math.max(v, Math.abs(sample)), p), 0),
    jitter: { clean: crossingJitter(cleanSine[0]!), shaped: crossingJitter(shapedSine[0]!) },
    clean: { early: window(clean, 0.2, 0.825), late: window(clean, 2.7, 3.325), repeats: window(clean, 0.4, 1.2) },
    shaped: { early: window(shaped, 0.2, 0.825), late: window(shaped, 2.7, 3.325), repeats: window(shaped, 0.4, 1.2) },
  };
}

/* ---------- AD-021: WebAssembly shared effects and the Acid kernel, inside real AudioWorklets ---------- */
import { provideWasmModule } from '../../src/lib/audio/wasm-modules';
import { setAcidKernelPreference } from '../../src/lib/audio/engine-flags';
import { VOICE_FACTORY } from '../../src/lib/audio/voice-factory';

export interface WasmBench {
  fxWorklet: string;
  acidWorklet: string;
  tapeDelay: number[];
  hallReverb: number[];
  acid: number[];
}

async function addWorklet(context: BaseAudioContext, code: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}

function provideModules(bench: WasmBench): void {
  provideWasmModule('tapeDelay', new WebAssembly.Module(new Uint8Array(bench.tapeDelay)));
  provideWasmModule('hallReverb', new WebAssembly.Module(new Uint8Array(bench.hallReverb)));
  provideWasmModule('acid', new WebAssembly.Module(new Uint8Array(bench.acid)));
}

/** Renders an impulse through the rack graph with Delay type Tape or Reverb type Hall (eager, or lazily
 * switched from Clean/Room by applyMix), and the same with the native type for comparison. */
export async function renderWasmEffect(effect: 'tape' | 'hall', sampleRate: number, lazy: boolean, bench: WasmBench) {
  provideModules(bench);
  const render = async (wasm: boolean) => {
    const context = new OfflineAudioContext(2, sampleRate * 4, sampleRate);
    await addWorklet(context, bench.fxWorklet);
    const mix = {
      ...DEFAULT_RACK_MIX, delayDivision: 4, delayFeedback: 90, masterCharacter: 0,
      delayReturn: effect === 'tape' ? 100 : 0, reverbReturn: effect === 'hall' ? 100 : 0,
      delayType: effect === 'tape' && wasm ? 1 : 0, reverbType: effect === 'hall' && wasm ? 1 : 0,
    };
    const initial = lazy ? { ...mix, delayType: 0, reverbType: 0 } : mix;
    const rack = new RackAudioGraph(context, context.destination, 120, initial, undefined, true);
    const sound = { ...createDefaultSound('synth'), delaySend: effect === 'tape' ? 100 : 0, reverbSend: effect === 'hall' ? 100 : 0 };
    const strip = rack.createModuleStrip(sound, 0.1);
    if (lazy) rack.applyMix(mix, 120, 0.01);
    const impulse = context.createBuffer(1, 1, sampleRate);
    impulse.getChannelData(0)[0] = 0.1;
    const source = new AudioBufferSourceNode(context, { buffer: impulse });
    source.connect(strip.input);
    source.start(0.1);
    const rendered = await context.startRendering();
    strip.disconnect(); rack.dispose(); source.disconnect();
    return [rendered.getChannelData(0).slice(), rendered.getChannelData(1).slice()];
  };
  const native = await render(false);
  const wasm = await render(true);
  const window = (channels: Float32Array[], from: number, to: number) => {
    let power = 0, difference = 0, cross = 0, left = 0, right = 0;
    const begin = Math.ceil(from * sampleRate), end = Math.floor(to * sampleRate);
    for (let i = begin; i < end; i++) {
      for (const x of channels) { power += x[i]! ** 2; difference += (x[i]! - x[i - 1]!) ** 2; }
      cross += channels[0]![i]! * channels[1]![i]!;
      left += channels[0]![i]! ** 2; right += channels[1]![i]! ** 2;
    }
    return { power: power / (end - begin), brightness: difference / Math.max(1e-30, power), correlation: cross / Math.sqrt(Math.max(1e-30, left * right)) };
  };
  let change = 0, reference = 0;
  for (let c = 0; c < 2; c++) for (let i = Math.ceil(0.15 * sampleRate); i < native[c]!.length; i++) { change += (wasm[c]![i]! - native[c]![i]!) ** 2; reference += native[c]![i]! ** 2; }
  const windows = (channels: Float32Array[]) => ({ early: window(channels, 0.15, 0.65), mid: window(channels, 1.1, 1.6), late: window(channels, 3.3, 3.9) });
  return {
    finite: wasm.every((x) => x.every(Number.isFinite)),
    peak: wasm.reduce((p, x) => x.reduce((v, sample) => Math.max(v, Math.abs(sample)), p), 0),
    changeDb: 10 * Math.log10(Math.max(1e-30, change) / Math.max(1e-30, reference)),
    native: windows(native),
    wasm: windows(wasm),
  };
}

/** Renders a short Acid phrase through the real `sequens-acid` worklet with the TypeScript and the
 * WebAssembly kernel, and compares them. */
export async function renderAcidKernels(sampleRate: number, bench: WasmBench) {
  provideModules(bench);
  const render = async (kernel: 'typescript' | 'webassembly') => {
    setAcidKernelPreference(kernel);
    const context = new OfflineAudioContext(1, sampleRate * 3, sampleRate);
    await addWorklet(context, bench.acidWorklet);
    const voice = VOICE_FACTORY.create(context, { type: 'acid', sound: createDefaultSound('acid') }, context.destination)!;
    await voice.ready;
    const notes = [36, 48, 39, 51, 43, 36, 46, 41];
    notes.forEach((pitch, index) => voice.trigger({ pitch, velocity: 100, start: index / 4, duration: 0.2, accent: index % 3 === 0, slide: index % 4 === 1 } as never, 0.1 + index * 0.25, index % 4 === 1 ? 0.3 : 0.18));
    // No panic here: a panic message clears every pending note as soon as it arrives, and offline all
    // messages arrive before rendering starts. The phrase simply ends and releases.
    await voice.sync?.();
    const rendered = await context.startRendering();
    const reported = voice.kernel;
    voice.dispose(3);
    return { samples: rendered.getChannelData(0).slice(), reported };
  };
  const ts = await render('typescript');
  const wasm = await render('webassembly');
  setAcidKernelPreference('typescript');
  let signal = 0, difference = 0, identical = 0, finite = true;
  for (let i = 0; i < ts.samples.length; i++) {
    signal += ts.samples[i]! ** 2;
    difference += (ts.samples[i]! - wasm.samples[i]!) ** 2;
    if (ts.samples[i] === wasm.samples[i]) identical += 1;
    finite &&= Number.isFinite(wasm.samples[i]!);
  }
  let tail = 0;
  for (let i = Math.ceil(2.9 * sampleRate); i < wasm.samples.length; i++) tail = Math.max(tail, Math.abs(wasm.samples[i]!));
  let wasmEnergy = 0;
  for (const sample of wasm.samples) wasmEnergy += sample ** 2;
  return {
    kernels: [ts.reported, wasm.reported],
    energyDeltaDb: 10 * Math.log10(Math.max(1e-30, wasmEnergy) / Math.max(1e-30, signal)),
    finite,
    signal,
    differenceDb: 10 * Math.log10(Math.max(1e-30, difference) / Math.max(1e-30, signal)),
    identicalShare: identical / ts.samples.length,
    tail,
  };
}
