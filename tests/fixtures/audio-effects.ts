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
