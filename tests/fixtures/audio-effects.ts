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
