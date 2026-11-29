import { createRoomImpulse } from './reverb';
import { presetById, type RackMixState, type SoundState } from './sound';
import { wasmModule } from './wasm-modules';

export interface MeterReading {
  peakDbfs: number;
  rmsDbfs: number;
}

const MIN_DB = -120;
const PARAM_RAMP_SECONDS = 0.02;
const DELAY_DIVISION_BEATS = [1, 0.5, 0.75, 1 / 3, 0.25, 0.375] as const;
const BASE_HEADROOM_GAIN = 0.5;
const REFERENCE_LEVEL_POWER = 1.1;
const DELAY_LOOP_LOWPASS_HZ = 4_800;
const DELAY_WEAR_RAMP_SECONDS = 0.08;
// Tape/bucket-brigade transport irregularity at Delay wear 100%. Pitch deviation of a repeat is the
// rate of change of its delay time: wow ≈ 15 cents, flutter ≈ 9 cents, seeded drift ≤ 18 cents.
const DELAY_WOW_HZ = 0.55;
const DELAY_FLUTTER_HZ = 6.7;
const DELAY_WOW_SECONDS = 0.0024;
const DELAY_FLUTTER_SECONDS = 0.00011;
const DELAY_DRIFT_SECONDS = 0.0011;
const DELAY_DRIFT_POINT_SECONDS = 0.35;
/** Left and right drift loops: different seeds and non-multiple lengths, so the wobble never repeats audibly. */
export const DELAY_DRIFT_LOOPS = Object.freeze([
  Object.freeze({ seed: 0x5eed_7a9e, seconds: 7.3 }),
  Object.freeze({ seed: 0x0b1d_c4a1, seconds: 8.9 }),
]);

interface HeadroomModule {
  level: number;
  monitor: boolean;
  mute: boolean;
  solo: boolean;
  pattern: { events: readonly unknown[] };
}

function gainForPercent(value: number): number {
  return (Math.max(0, Math.min(100, value)) / 100) ** 2;
}

function gainForDb(value: number): number {
  return 10 ** (value / 20);
}

function toDb(value: number): number {
  return value <= 0 ? MIN_DB : Math.max(MIN_DB, 20 * Math.log10(value));
}

export function audibleLevelPower(modules: readonly HeadroomModule[]): number {
  const anySolo = modules.some((module) => module.solo);
  return modules.reduce((power, module) => {
    const audible = module.monitor && !module.mute && (!anySolo || module.solo) && module.pattern.events.length > 0;
    return audible ? power + Math.max(0, Math.min(1, module.level)) ** 2 : power;
  }, 0);
}

export function headroomGainForLevelPower(levelPower: number): number {
  if (!Number.isFinite(levelPower) || levelPower <= REFERENCE_LEVEL_POWER) return BASE_HEADROOM_GAIN;
  return BASE_HEADROOM_GAIN * Math.sqrt(REFERENCE_LEVEL_POWER / levelPower);
}

function holdAndRamp(param: AudioParam, value: number, time: number, duration = PARAM_RAMP_SECONDS): void {
  if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(time);
  else {
    param.cancelScheduledValues(time);
    param.setValueAtTime(param.value, time);
  }
  param.linearRampToValueAtTime(value, time + duration);
}

export function delaySecondsFor(bpm: number, division: number): number {
  const normalizedBpm = Math.max(20, Math.min(300, bpm));
  const beats = DELAY_DIVISION_BEATS[Math.max(0, Math.min(DELAY_DIVISION_BEATS.length - 1, Math.round(division)))]!;
  return 60 / normalizedBpm * beats;
}

export function createSoftClipCurve(character: number, length = 2_048): Float32Array<ArrayBuffer> {
  const amount = Math.max(0, Math.min(100, character)) / 100;
  const drive = 1 + amount * 5;
  const normalization = Math.tanh(drive);
  const curve = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  for (let index = 0; index < length; index += 1) {
    const input = index / (length - 1) * 2 - 1;
    const saturated = Math.tanh(input * drive) / normalization;
    const blend = amount * 0.65;
    curve[index] = amount === 0 ? input : (input * (1 - blend) + saturated * blend) / (1 + amount * 0.5);
  }
  return curve;
}

export interface DelayWearDepths {
  wow: number;
  flutter: number;
  drift: number;
}

/** Delay-time modulation depths in seconds. Wear 0 is exactly the released clean delay. */
export function delayWearDepths(wear: number): DelayWearDepths {
  const amount = (Math.max(0, Math.min(100, wear)) / 100) ** 1.5;
  return { wow: amount * DELAY_WOW_SECONDS, flutter: amount * DELAY_FLUTTER_SECONDS, drift: amount * DELAY_DRIFT_SECONDS };
}

/** Worst-case pitch deviation of a repeat in cents, from the peak rate of change of each modulator. */
export function delayWearMaxCents(wear: number): number {
  const depths = delayWearDepths(wear);
  // A cosine-interpolated segment between two points of a ±1 curve changes at most π / segment per second.
  const shortestSegment = Math.min(...DELAY_DRIFT_LOOPS.map(({ seconds }) => seconds / Math.max(4, Math.round(seconds / DELAY_DRIFT_POINT_SECONDS))));
  const driftRate = Math.PI / shortestSegment;
  const rate = 2 * Math.PI * DELAY_WOW_HZ * depths.wow + 2 * Math.PI * DELAY_FLUTTER_HZ * depths.flutter + driftRate * depths.drift;
  return 1_200 * Math.log2(1 + rate);
}

/** A deterministic, seamlessly looping ±1 random walk: cosine-smoothed points every ~0.35 s, mean removed.
 * Built once when wear is first used, never in the audio callback. */
export function createDelayDriftCurve(sampleRate: number, seed: number, seconds: number): Float32Array<ArrayBuffer> {
  const length = Math.max(2, Math.round(sampleRate * seconds));
  const points = Math.max(4, Math.round(seconds / DELAY_DRIFT_POINT_SECONDS));
  const values = new Float64Array(points);
  let state = (seed >>> 0) || 1;
  for (let index = 0; index < points; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    values[index] = (state >>> 0) / 0xffff_ffff * 2 - 1;
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / points;
  let peak = 0;
  for (let index = 0; index < points; index += 1) {
    values[index]! -= mean;
    peak = Math.max(peak, Math.abs(values[index]!));
  }
  const scale = peak > 0 ? 1 / peak : 0;
  const curve = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  const segment = length / points;
  for (let index = 0; index < length; index += 1) {
    const position = index / segment;
    const point = Math.floor(position) % points;
    const from = values[point]!;
    const to = values[(point + 1) % points]!;
    const phase = position - Math.floor(position);
    curve[index] = (from + (to - from) * (1 - Math.cos(Math.PI * phase)) / 2) * scale;
  }
  return curve;
}

/** Unity small-signal gain (feedback amount unchanged), progressively softer peaks: repeats thicken and
 * can never grow louder than the clean loop. Drive 0 is the identity. */
export function createDelayDriveCurve(drive: number, length = 2_048): Float32Array<ArrayBuffer> {
  const amount = Math.max(0, Math.min(100, drive)) / 100;
  const k = 1 + amount * 3;
  const curve = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  for (let index = 0; index < length; index += 1) {
    const input = index / (length - 1) * 2 - 1;
    curve[index] = amount === 0 ? input : Math.tanh(input * k) / k;
  }
  return curve;
}

/** The repeat low-pass: the released 4.8 kHz at drive 0, about 2.95 kHz at 100% (tape darkens each pass). */
export function delayLoopLowpassHz(drive: number, sampleRate: number): number {
  const amount = Math.max(0, Math.min(100, drive)) / 100;
  return Math.min(DELAY_LOOP_LOWPASS_HZ * 2 ** (-0.7 * amount), sampleRate * 0.4);
}

function createProceduralImpulse(context: BaseAudioContext): AudioBuffer {
  const channels = createRoomImpulse(context.sampleRate);
  const impulse = context.createBuffer(2, channels[0]!.length, context.sampleRate);
  channels.forEach((channel, index) => impulse.getChannelData(index).set(channel));
  return impulse;
}

class MeterTap {
  readonly node: AnalyserNode;
  readonly #samples: Float32Array<ArrayBuffer>;

  constructor(context: BaseAudioContext) {
    this.node = new AnalyserNode(context, { fftSize: 256, smoothingTimeConstant: 0.65 });
    this.#samples = new Float32Array(this.node.fftSize);
  }

  read(): MeterReading {
    this.node.getFloatTimeDomainData(this.#samples);
    let peak = 0;
    let power = 0;
    for (const sample of this.#samples) {
      peak = Math.max(peak, Math.abs(sample));
      power += sample * sample;
    }
    return { peakDbfs: toDb(peak), rmsDbfs: toDb(Math.sqrt(power / this.#samples.length)) };
  }
}

export class RackModuleStrip {
  readonly input: GainNode;
  readonly #context: BaseAudioContext;
  readonly #meterDestination: AudioNode;
  readonly #level: GainNode;
  readonly #pan: StereoPannerNode;
  readonly #delaySend: GainNode;
  readonly #reverbSend: GainNode;
  #meter: MeterTap | null = null;

  constructor(
    context: BaseAudioContext,
    dryBus: AudioNode,
    delayBus: AudioNode,
    reverbBus: AudioNode,
    meterDestination: AudioNode,
    sound: Readonly<SoundState>,
    level: number,
    meteringEnabled: boolean,
  ) {
    this.#context = context;
    this.#meterDestination = meterDestination;
    this.input = new GainNode(context, { gain: gainForDb(presetById(sound.presetId).outputTrimDb) });
    this.#level = new GainNode(context, { gain: level });
    this.#pan = new StereoPannerNode(context, { pan: sound.pan / 100 });
    this.#delaySend = new GainNode(context, { gain: gainForPercent(sound.delaySend) });
    this.#reverbSend = new GainNode(context, { gain: gainForPercent(sound.reverbSend) });
    this.input.connect(this.#level).connect(this.#pan);
    this.#pan.connect(dryBus);
    this.#pan.connect(this.#delaySend).connect(delayBus);
    this.#pan.connect(this.#reverbSend).connect(reverbBus);
    this.setMeteringEnabled(meteringEnabled);
  }

  applyLevel(level: number, time: number): void {
    holdAndRamp(this.#level.gain, Math.max(0, Math.min(1, level)), time, 0.012);
  }

  applySound(sound: Readonly<SoundState>, time: number): void {
    holdAndRamp(this.input.gain, gainForDb(presetById(sound.presetId).outputTrimDb), time);
    holdAndRamp(this.#pan.pan, sound.pan / 100, time);
    holdAndRamp(this.#delaySend.gain, gainForPercent(sound.delaySend), time);
    holdAndRamp(this.#reverbSend.gain, gainForPercent(sound.reverbSend), time);
  }

  cancelAndFade(value: number, time: number, endTime: number): void {
    if (typeof this.#level.gain.cancelAndHoldAtTime === 'function') this.#level.gain.cancelAndHoldAtTime(time);
    else {
      this.#level.gain.cancelScheduledValues(time);
      this.#level.gain.setValueAtTime(this.#level.gain.value, time);
    }
    this.#level.gain.linearRampToValueAtTime(value, endTime);
  }

  readMeter(): MeterReading {
    return this.#meter?.read() ?? { peakDbfs: MIN_DB, rmsDbfs: MIN_DB };
  }

  setMeteringEnabled(enabled: boolean): void {
    if (enabled && this.#meter === null) {
      const meter = new MeterTap(this.#context);
      this.#pan.connect(meter.node);
      meter.node.connect(this.#meterDestination);
      this.#meter = meter;
    } else if (!enabled && this.#meter !== null) {
      this.#pan.disconnect(this.#meter.node);
      this.#meter.node.disconnect();
      this.#meter = null;
    }
  }

  disconnect(): void {
    this.setMeteringEnabled(false);
    this.input.disconnect();
    this.#level.disconnect();
    this.#pan.disconnect();
    this.#delaySend.disconnect();
    this.#reverbSend.disconnect();
  }
}

interface DelayDriveStage {
  source: AudioNode;
  dry: GainNode;
  sum: GainNode;
  shaper: WaveShaperNode | null;
  wet: GainNode | null;
  drive: number;
}

/** A WebAssembly shared effect (AD-021) and the gain that crossfades it against the native path. */
interface WasmEffect {
  node: AudioWorkletNode;
  gain: GainNode;
}

interface DelayWearModulation {
  sources: AudioScheduledSourceNode[];
  wowDepth: GainNode;
  flutterDepth: GainNode;
  driftDepths: GainNode[];
}

export class RackAudioGraph {
  readonly #context: BaseAudioContext;
  readonly #dryBus: GainNode;
  readonly #delayBus: GainNode;
  readonly #reverbBus: GainNode;
  readonly #meterSink: GainNode;
  #delayLeft: DelayNode | null = null;
  #delayRight: DelayNode | null = null;
  #delayFeedbackLeft: GainNode | null = null;
  #delayFeedbackRight: GainNode | null = null;
  #delayReturn: GainNode | null = null;
  #delayFilters: BiquadFilterNode[] = [];
  #delayLoopLowpasses: BiquadFilterNode[] = [];
  #delayDriveStages: DelayDriveStage[] = [];
  #delayWear: DelayWearModulation | null = null;
  // AD-021: Delay type and Reverb type. The native paths pass through unity gains so switching to the
  // WebAssembly effects is a crossfade; with both types at 0 the signal path is numerically unchanged.
  readonly #fxWorklets: boolean;
  #delayClean: GainNode | null = null;
  #tape: WasmEffect | null = null;
  #roomGain: GainNode | null = null;
  #hall: WasmEffect | null = null;
  #delayPanLeft: StereoPannerNode | null = null;
  #delayPanRight: StereoPannerNode | null = null;
  #reverbReturn: GainNode | null = null;
  #convolver: ConvolverNode | null = null;
  readonly #headroom: GainNode;
  readonly #dcBlocker: BiquadFilterNode;
  readonly #correctiveEq: BiquadFilterNode;
  readonly #characterDry: GainNode;
  readonly #characterWetInput: GainNode;
  readonly #softClip: WaveShaperNode;
  readonly #characterWet: GainNode;
  readonly #limiter: DynamicsCompressorNode;
  readonly #meter: MeterTap;
  readonly #output: GainNode;
  #mix: Readonly<RackMixState>;
  #bpm: number;

  /** fxWorklets: the context has `fx.worklet` registered (live engine and bounce). Without it, or
   * without the compiled modules, Tape and Hall fall back to Clean and Room. */
  constructor(context: BaseAudioContext, destination: AudioNode, bpm: number, mix: Readonly<RackMixState>, levelPower = REFERENCE_LEVEL_POWER, fxWorklets = false) {
    this.#context = context;
    this.#fxWorklets = fxWorklets;
    this.#mix = { ...mix };
    this.#bpm = bpm;
    this.#dryBus = new GainNode(context, { gain: 1 });
    this.#delayBus = new GainNode(context, { gain: 1 });
    this.#reverbBus = new GainNode(context, { gain: 1 });
    this.#meterSink = new GainNode(context, { gain: 0 });
    this.#meterSink.connect(destination);
    this.#headroom = new GainNode(context, { gain: headroomGainForLevelPower(levelPower) });
    this.#dcBlocker = new BiquadFilterNode(context, { type: 'highpass', frequency: 18, Q: 0.707 });
    this.#correctiveEq = new BiquadFilterNode(context, { type: 'peaking', frequency: 280, Q: 0.75, gain: -0.75 });
    const characterEnabled = mix.masterCharacter > 0;
    this.#characterDry = new GainNode(context, { gain: characterEnabled ? 0 : 1 });
    this.#characterWetInput = new GainNode(context, { gain: characterEnabled ? 1 : 0 });
    this.#softClip = new WaveShaperNode(context, { curve: createSoftClipCurve(mix.masterCharacter), oversample: 'none' });
    this.#characterWet = new GainNode(context, { gain: 1 });
    this.#limiter = new DynamicsCompressorNode(context, { threshold: -1, knee: 1, ratio: 20, attack: 0.003, release: 0.09 });
    this.#meter = new MeterTap(context);
    this.#output = new GainNode(context, { gain: gainForDb(-2) });

    if (mix.delayReturn > 0) this.#ensureDelay(mix, bpm, true);
    if (mix.reverbReturn > 0) this.#ensureReverb(mix, true);

    this.#dryBus.connect(this.#headroom);
    this.#headroom
      .connect(this.#dcBlocker)
      .connect(this.#correctiveEq);
    this.#correctiveEq.connect(this.#characterDry).connect(this.#limiter);
    this.#correctiveEq.connect(this.#characterWetInput).connect(this.#softClip).connect(this.#characterWet).connect(this.#limiter);
    this.#limiter
      .connect(this.#meter.node)
      .connect(this.#output)
      .connect(destination);
  }

  createModuleStrip(sound: Readonly<SoundState>, level: number, meteringEnabled = false): RackModuleStrip {
    return new RackModuleStrip(this.#context, this.#dryBus, this.#delayBus, this.#reverbBus, this.#meterSink, sound, level, meteringEnabled);
  }

  applyMix(mix: Readonly<RackMixState>, bpm: number, time: number): void {
    this.#mix = { ...mix };
    this.#bpm = bpm;
    if (mix.delayReturn > 0 || this.#delayReturn !== null) {
      this.#ensureDelay(mix, bpm);
      const delayTime = delaySecondsFor(bpm, mix.delayDivision);
      holdAndRamp(this.#delayLeft!.delayTime, delayTime, time, 0.03);
      holdAndRamp(this.#delayRight!.delayTime, delayTime * 1.5, time, 0.03);
      holdAndRamp(this.#delayFeedbackLeft!.gain, mix.delayFeedback / 100, time);
      holdAndRamp(this.#delayFeedbackRight!.gain, mix.delayFeedback / 100, time);
      holdAndRamp(this.#delayReturn!.gain, mix.delayReturn / 100, time);
      this.#applyDelayWear(mix.delayWear, time, false);
      this.#applyDelayDrive(mix.delayDrive, time, false);
      this.#applyDelayType(mix, bpm, time, false);
    }
    if (mix.reverbReturn > 0 || this.#reverbReturn !== null) {
      this.#ensureReverb(mix);
      holdAndRamp(this.#reverbReturn!.gain, mix.reverbReturn / 100, time);
      this.#applyReverbType(mix, time, false);
    }
    const characterEnabled = mix.masterCharacter > 0;
    holdAndRamp(this.#characterDry.gain, characterEnabled ? 0 : 1, time);
    holdAndRamp(this.#characterWetInput.gain, characterEnabled ? 1 : 0, time);
    this.#softClip.curve = createSoftClipCurve(mix.masterCharacter);
  }

  applyHeadroom(levelPower: number, time: number): void {
    holdAndRamp(this.#headroom.gain, headroomGainForLevelPower(levelPower), time, 0.04);
  }

  #ensureDelay(mix: Readonly<RackMixState>, bpm: number, useInitialReturn = false): void {
    if (this.#delayReturn !== null) return;
    const delayTime = delaySecondsFor(bpm, mix.delayDivision);
    this.#delayLeft = new DelayNode(this.#context, { maxDelayTime: 5, delayTime });
    this.#delayRight = new DelayNode(this.#context, { maxDelayTime: 5, delayTime: delayTime * 1.5 });
    this.#delayFeedbackLeft = new GainNode(this.#context, { gain: mix.delayFeedback / 100 });
    this.#delayFeedbackRight = new GainNode(this.#context, { gain: mix.delayFeedback / 100 });
    this.#delayReturn = new GainNode(this.#context, { gain: useInitialReturn ? mix.delayReturn / 100 : 0 });
    this.#delayPanLeft = new StereoPannerNode(this.#context, { pan: -0.72 });
    this.#delayPanRight = new StereoPannerNode(this.#context, { pan: 0.72 });
    const filteredLeft = this.#createDelayFilter(this.#delayLeft);
    const filteredRight = this.#createDelayFilter(this.#delayRight);
    // The drive stage sits only in the feedback path: the first repeat is clean, later ones thicken.
    const loopLeft = this.#createDelayDriveStage(filteredLeft);
    const loopRight = this.#createDelayDriveStage(filteredRight);
    this.#delayBus.connect(this.#delayLeft);
    this.#delayBus.connect(this.#delayRight);
    this.#delayClean = new GainNode(this.#context, { gain: 1 });
    filteredLeft.connect(this.#delayPanLeft).connect(this.#delayClean);
    filteredRight.connect(this.#delayPanRight).connect(this.#delayClean);
    this.#delayClean.connect(this.#delayReturn);
    loopLeft.connect(this.#delayFeedbackLeft).connect(this.#delayRight);
    loopRight.connect(this.#delayFeedbackRight).connect(this.#delayLeft);
    this.#delayReturn.connect(this.#headroom);
    if (useInitialReturn) {
      this.#applyDelayWear(mix.delayWear, this.#context.currentTime, true);
      this.#applyDelayDrive(mix.delayDrive, this.#context.currentTime, true);
      this.#applyDelayType(mix, bpm, this.#context.currentTime, true);
    }
  }

  #createWasmEffect(name: 'tapeDelay' | 'hallReverb', processor: string, input: AudioNode, output: AudioNode, parameterData?: Record<string, number>): WasmEffect | null {
    const module = this.#fxWorklets ? wasmModule(name) : null;
    if (module === null) return null;
    let node: AudioWorkletNode;
    try {
      node = new AudioWorkletNode(this.#context, processor, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        processorOptions: { wasmModule: module },
        ...(parameterData === undefined ? {} : { parameterData }),
      });
    } catch (error) {
      console.warn(`The ${processor} effect could not start; keeping the built-in effect.`, error);
      return null;
    }
    const gain = new GainNode(this.#context, { gain: 0 });
    input.connect(node);
    node.connect(gain).connect(output);
    return { node, gain };
  }

  #applyDelayType(mix: Readonly<RackMixState>, bpm: number, time: number, immediate: boolean): void {
    const delayTime = delaySecondsFor(bpm, mix.delayDivision);
    const parameters = { delayTime, feedback: mix.delayFeedback / 100, wear: mix.delayWear, drive: mix.delayDrive };
    if (mix.delayType === 1 && this.#tape === null) {
      this.#tape = this.#createWasmEffect('tapeDelay', 'sequens-tape-delay', this.#delayBus, this.#delayReturn!, parameters);
    }
    const tape = this.#tape;
    const useTape = mix.delayType === 1 && tape !== null;
    if (tape !== null) {
      for (const [name, value] of Object.entries(parameters)) {
        const param = tape.node.parameters.get(name);
        if (param === undefined) continue;
        if (immediate) param.value = value;
        else holdAndRamp(param, value, time, 0.03);
      }
    }
    this.#setCrossfade(this.#delayClean!, tape?.gain ?? null, useTape, time, immediate);
  }

  #applyReverbType(mix: Readonly<RackMixState>, time: number, immediate: boolean): void {
    if (mix.reverbType === 1 && this.#hall === null) {
      this.#hall = this.#createWasmEffect('hallReverb', 'sequens-hall-reverb', this.#reverbBus, this.#reverbReturn!);
    }
    this.#setCrossfade(this.#roomGain!, this.#hall?.gain ?? null, mix.reverbType === 1 && this.#hall !== null, time, immediate);
  }

  #setCrossfade(native: GainNode, wasm: GainNode | null, useWasm: boolean, time: number, immediate: boolean): void {
    const pairs: Array<[GainNode, number]> = [[native, useWasm ? 0 : 1]];
    if (wasm !== null) pairs.push([wasm, useWasm ? 1 : 0]);
    for (const [gain, value] of pairs) {
      if (immediate) gain.gain.value = value;
      else holdAndRamp(gain.gain, value, time, 0.05);
    }
  }

  #createDelayDriveStage(source: AudioNode): GainNode {
    const dry = new GainNode(this.#context, { gain: 1 });
    const sum = new GainNode(this.#context, { gain: 1 });
    source.connect(dry).connect(sum);
    this.#delayDriveStages.push({ source, dry, sum, shaper: null, wet: null, drive: 0 });
    return sum;
  }

  #applyDelayDrive(drive: number, time: number, immediate: boolean): void {
    const enabled = drive > 0;
    for (const stage of this.#delayDriveStages) {
      if (enabled && stage.shaper === null) {
        // Built the first time drive is used; until then the loop is the released clean path.
        stage.shaper = new WaveShaperNode(this.#context, { curve: createDelayDriveCurve(drive), oversample: '2x' });
        stage.wet = new GainNode(this.#context, { gain: 0 });
        stage.source.connect(stage.shaper).connect(stage.wet).connect(stage.sum);
        stage.drive = drive;
      } else if (enabled && stage.shaper !== null && stage.drive !== drive) {
        stage.shaper.curve = createDelayDriveCurve(drive);
        stage.drive = drive;
      }
      if (stage.wet === null) continue;
      if (immediate) {
        stage.dry.gain.value = enabled ? 0 : 1;
        stage.wet.gain.value = enabled ? 1 : 0;
      } else {
        holdAndRamp(stage.dry.gain, enabled ? 0 : 1, time);
        holdAndRamp(stage.wet.gain, enabled ? 1 : 0, time);
      }
    }
    const cutoff = delayLoopLowpassHz(drive, this.#context.sampleRate);
    for (const lowpass of this.#delayLoopLowpasses) {
      if (immediate) lowpass.frequency.value = cutoff;
      else holdAndRamp(lowpass.frequency, cutoff, time, 0.05);
    }
  }

  #applyDelayWear(wear: number, time: number, immediate: boolean): void {
    if (wear <= 0 && this.#delayWear === null) return;
    const modulation = this.#delayWear ?? this.#createDelayWear();
    const depths = delayWearDepths(wear);
    const targets: Array<[GainNode, number]> = [
      [modulation.wowDepth, depths.wow],
      [modulation.flutterDepth, depths.flutter],
      ...modulation.driftDepths.map((gain): [GainNode, number] => [gain, depths.drift]),
    ];
    for (const [gain, value] of targets) {
      if (immediate) gain.gain.value = value;
      else holdAndRamp(gain.gain, value, time, DELAY_WEAR_RAMP_SECONDS);
    }
  }

  #createDelayWear(): DelayWearModulation {
    const context = this.#context;
    const taps = [this.#delayLeft!, this.#delayRight!];
    // One transport: wow and flutter move both taps together. Each tap adds its own seeded drift.
    const wow = new OscillatorNode(context, { type: 'sine', frequency: DELAY_WOW_HZ });
    const flutter = new OscillatorNode(context, { type: 'sine', frequency: DELAY_FLUTTER_HZ });
    const wowDepth = new GainNode(context, { gain: 0 });
    const flutterDepth = new GainNode(context, { gain: 0 });
    wow.connect(wowDepth);
    flutter.connect(flutterDepth);
    const sources: AudioScheduledSourceNode[] = [wow, flutter];
    const driftDepths = taps.map((tap, index) => {
      const loop = DELAY_DRIFT_LOOPS[index]!;
      const curve = createDelayDriftCurve(context.sampleRate, loop.seed, loop.seconds);
      const buffer = context.createBuffer(1, curve.length, context.sampleRate);
      buffer.getChannelData(0).set(curve);
      const drift = new AudioBufferSourceNode(context, { buffer, loop: true });
      const depth = new GainNode(context, { gain: 0 });
      drift.connect(depth).connect(tap.delayTime);
      wowDepth.connect(tap.delayTime);
      flutterDepth.connect(tap.delayTime);
      sources.push(drift);
      return depth;
    });
    const start = context.currentTime;
    for (const source of sources) source.start(start);
    this.#delayWear = { sources, wowDepth, flutterDepth, driftDepths };
    return this.#delayWear;
  }

  #createDelayFilter(source: AudioNode): BiquadFilterNode {
    // Low/high-pass Q is expressed in dB by Web Audio: -3.01 dB gives
    // Butterworth damping (linear Q = sqrt(1/2)), with no feedback-loop boost.
    const dampingDb = 20 * Math.log10(Math.SQRT1_2);
    const lowCut = new BiquadFilterNode(this.#context, { type: 'highpass', frequency: 160, Q: dampingDb });
    const highCut = new BiquadFilterNode(this.#context, { type: 'lowpass', frequency: delayLoopLowpassHz(0, this.#context.sampleRate), Q: dampingDb });
    source.connect(lowCut).connect(highCut);
    this.#delayFilters.push(lowCut, highCut);
    this.#delayLoopLowpasses.push(highCut);
    return highCut;
  }

  #ensureReverb(mix: Readonly<RackMixState>, useInitialReturn = false): void {
    if (this.#reverbReturn !== null) return;
    this.#reverbReturn = new GainNode(this.#context, { gain: useInitialReturn ? mix.reverbReturn / 100 : 0 });
    this.#convolver = new ConvolverNode(this.#context, { buffer: createProceduralImpulse(this.#context) });
    this.#convolver.normalize = true;
    this.#roomGain = new GainNode(this.#context, { gain: 1 });
    this.#reverbBus.connect(this.#convolver).connect(this.#roomGain).connect(this.#reverbReturn).connect(this.#headroom);
    if (useInitialReturn) this.#applyReverbType(mix, this.#context.currentTime, true);
  }

  fadeOut(startTime: number, endTime: number): void {
    this.#output.gain.setValueAtTime(gainForDb(-2), startTime);
    this.#output.gain.linearRampToValueAtTime(0, endTime);
  }

  readMasterMeter(): MeterReading {
    return this.#meter.read();
  }

  get delayTailSeconds(): number {
    const delayTime = delaySecondsFor(this.#bpm, this.#mix.delayDivision) * 1.5;
    const feedback = this.#mix.delayFeedback / 100;
    if (this.#mix.delayReturn === 0 || feedback === 0) return Math.min(2, delayTime);
    return Math.min(2, delayTime * Math.max(1, Math.ceil(Math.log(0.001) / Math.log(Math.max(0.001, feedback)))));
  }

  dispose(): void {
    for (const source of this.#delayWear?.sources ?? []) {
      try { source.stop(); } catch { /* already stopped or never started */ }
    }
    const wear = this.#delayWear;
    const driveNodes = this.#delayDriveStages.flatMap(({ dry, sum, shaper, wet }) => [dry, sum, shaper, wet]);
    for (const effect of [this.#tape, this.#hall]) effect?.node.port.close();
    for (const node of [
      this.#delayClean, this.#roomGain, this.#tape?.node, this.#tape?.gain, this.#hall?.node, this.#hall?.gain,
      ...(wear === null ? [] : [...wear.sources, wear.wowDepth, wear.flutterDepth, ...wear.driftDepths]),
      ...driveNodes,
      this.#dryBus, this.#delayBus, this.#reverbBus, this.#delayLeft, this.#delayRight,
      this.#delayFeedbackLeft, this.#delayFeedbackRight, this.#delayPanLeft, this.#delayPanRight,
      this.#delayReturn, ...this.#delayFilters, this.#convolver, this.#reverbReturn,
      this.#headroom, this.#dcBlocker, this.#correctiveEq, this.#characterDry, this.#characterWetInput,
      this.#softClip, this.#characterWet, this.#limiter, this.#meter.node, this.#output, this.#meterSink,
    ]) node?.disconnect();
  }
}
