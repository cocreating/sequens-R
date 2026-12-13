import type { ModuleType, ParamDefinition, ParamSchema } from '../core/pattern';

export const SOUND_ENGINE_VERSION = 2 as const;

export interface SoundState {
  engineVersion: typeof SOUND_ENGINE_VERSION;
  presetId: string;
  params: Record<string, number>;
  pan: number;
  delaySend: number;
  reverbSend: number;
}

export interface RackMixState {
  delayDivision: number;
  delayFeedback: number;
  delayReturn: number;
  reverbReturn: number;
  masterCharacter: number;
  /** Tape/bucket-brigade wow, flutter and drift on the shared delay taps; 0 is the released clean delay. */
  delayWear: number;
  /** Soft saturation and darker repeats inside the shared delay loop; 0 is the released clean delay. */
  delayDrive: number;
  /** 0 Clean (native nodes, released) or 1 Tape (WebAssembly, AD-021). */
  delayType: number;
  /** 0 Room (procedural convolution, released) or 1 Hall (WebAssembly FDN, AD-021). */
  reverbType: number;
}

export interface SoundPreset {
  id: string;
  engineVersion: typeof SOUND_ENGINE_VERSION;
  moduleType: ModuleType;
  label: string;
  params: Readonly<Record<string, number>>;
  outputTrimDb: number;
  provenance: 'procedural' | { assetId: string; license: string; source: string };
}

export const DEFAULT_RACK_MIX: Readonly<RackMixState> = Object.freeze({
  delayDivision: 2,
  delayFeedback: 35,
  delayReturn: 0,
  reverbReturn: 0,
  masterCharacter: 0,
  delayWear: 0,
  delayDrive: 0,
  delayType: 0,
  reverbType: 0,
});

/** Mix keys added after a released schema. A stored mix without them keeps its earlier sound (0). */
export const ADDITIVE_RACK_MIX_KEYS = Object.freeze(['delayWear', 'delayDrive', 'delayType', 'reverbType'] as const satisfies readonly (keyof RackMixState)[]);

export const RACK_MIX_SCHEMA: ParamSchema = Object.freeze([
  { key: 'delayDivision', label: 'Delay division', min: 0, max: 5, step: 1, defaultValue: 2, options: ['1/4', '1/8', '1/8 dotted', '1/8 triplet', '1/16', '1/16 dotted'], control: 'select' },
  { key: 'delayType', label: 'Delay type', min: 0, max: 1, step: 1, defaultValue: 0, options: ['Clean', 'Tape'], control: 'segmented' },
  { key: 'delayFeedback', label: 'Delay feedback', min: 0, max: 90, step: 1, defaultValue: 35, unit: '%', control: 'knob' },
  { key: 'delayWear', label: 'Delay wear', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  { key: 'delayDrive', label: 'Delay drive', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  { key: 'delayReturn', label: 'Delay return', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  { key: 'reverbType', label: 'Reverb type', min: 0, max: 1, step: 1, defaultValue: 0, options: ['Room', 'Hall'], control: 'segmented' },
  { key: 'reverbReturn', label: 'Reverb return', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  { key: 'masterCharacter', label: 'Master character', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
]);

const COMMON_OUTPUT_SCHEMA = Object.freeze({
  pan: { key: 'pan', label: 'Pan', min: -100, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  delaySend: { key: 'delaySend', label: 'Delay send', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
  reverbSend: { key: 'reverbSend', label: 'Reverb send', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
} satisfies Record<'pan' | 'delaySend' | 'reverbSend', ParamDefinition>);

export const SOUND_OUTPUT_SCHEMA: ParamSchema = Object.freeze(Object.values(COMMON_OUTPUT_SCHEMA));

const silentSchema: ParamSchema = Object.freeze([]);

function defineSchema(definitions: ParamDefinition[]): ParamSchema {
  return Object.freeze(definitions);
}

export const SOUND_PARAM_SCHEMAS: Readonly<Record<ModuleType, ParamSchema>> = Object.freeze({
  drums: defineSchema([
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 50, unit: '%', control: 'knob' },
    { key: 'punch', label: 'Punch', min: 0, max: 100, step: 1, defaultValue: 50, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 50, unit: '%', control: 'knob' },
  ]),
  bass: defineSchema([
    { key: 'wave', label: 'Wave', min: 0, max: 2, step: 1, defaultValue: 1, options: ['Sine', 'Square', 'Saw'], control: 'segmented' },
    { key: 'cutoff', label: 'Cutoff', min: 0, max: 100, step: 1, defaultValue: 58, unit: '%', control: 'knob' },
    { key: 'resonance', label: 'Resonance', min: 0, max: 100, step: 1, defaultValue: 18, unit: '%', control: 'knob' },
    { key: 'envelope', label: 'Envelope', min: 0, max: 100, step: 1, defaultValue: 46, unit: '%', control: 'knob' },
    { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 0, unit: '%', control: 'knob' },
    { key: 'glide', label: 'Glide', min: 0, max: 100, step: 1, defaultValue: 12, unit: '%', control: 'knob' },
    { key: 'sub', label: 'Sub', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%', control: 'knob' },
  ]),
  acid: defineSchema([
    { key: 'wave', label: 'Wave', min: 0, max: 1, step: 1, defaultValue: 0, options: ['Saw', 'Square'], control: 'segmented' },
    { key: 'cutoff', label: 'Cutoff', min: 0, max: 100, step: 1, defaultValue: 52, unit: '%', control: 'knob' },
    { key: 'resonance', label: 'Resonance', min: 0, max: 100, step: 1, defaultValue: 62, unit: '%', control: 'knob' },
    { key: 'envAmount', label: 'Env amount', min: 0, max: 100, step: 1, defaultValue: 58, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 48, unit: '%', control: 'knob' },
    { key: 'accent', label: 'Accent', min: 0, max: 100, step: 1, defaultValue: 65, unit: '%', control: 'knob' },
    { key: 'slide', label: 'Slide', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%', control: 'knob' },
    { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 10, unit: '%', control: 'knob' },
  ]),
  chords: defineSchema([
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 48, unit: '%', control: 'knob' },
    { key: 'attack', label: 'Attack', min: 0, max: 100, step: 1, defaultValue: 28, unit: '%', control: 'knob' },
    { key: 'release', label: 'Release', min: 0, max: 100, step: 1, defaultValue: 62, unit: '%', control: 'knob' },
    { key: 'width', label: 'Width', min: 0, max: 100, step: 1, defaultValue: 55, unit: '%', control: 'knob' },
    { key: 'chorus', label: 'Chorus', min: 0, max: 100, step: 1, defaultValue: 24, unit: '%', control: 'knob' },
  ]),
  arp: defineSchema([
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 52, unit: '%', control: 'knob' },
    { key: 'brightness', label: 'Brightness', min: 0, max: 100, step: 1, defaultValue: 58, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 42, unit: '%', control: 'knob' },
    { key: 'character', label: 'Character', min: 0, max: 100, step: 1, defaultValue: 22, unit: '%', control: 'knob' },
  ]),
  euclid: defineSchema([
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 50, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%', control: 'knob' },
    { key: 'spread', label: 'Spread', min: 0, max: 100, step: 1, defaultValue: 42, unit: '%', control: 'knob' },
  ]),
  piano: defineSchema([
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 52, unit: '%', control: 'knob' },
    { key: 'bell', label: 'Bell', min: 0, max: 100, step: 1, defaultValue: 34, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 58, unit: '%', control: 'knob' },
    { key: 'tremolo', label: 'Tremolo', min: 0, max: 100, step: 1, defaultValue: 12, unit: '%', control: 'knob' },
  ]),
  cc: silentSchema,
  mod: silentSchema,
  synth: defineSchema([
    { key: 'wave', label: 'Wave', min: 0, max: 2, step: 1, defaultValue: 1, options: ['Triangle', 'Saw', 'Square'], control: 'segmented' },
    { key: 'shape', label: 'Shape', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%', control: 'knob' },
    { key: 'cutoff', label: 'Cutoff', min: 0, max: 100, step: 1, defaultValue: 62, unit: '%', control: 'knob' },
    { key: 'resonance', label: 'Resonance', min: 0, max: 100, step: 1, defaultValue: 24, unit: '%', control: 'knob' },
    { key: 'envelope', label: 'Filter env', min: 0, max: 100, step: 1, defaultValue: 52, unit: '%', control: 'knob' },
    { key: 'attack', label: 'Attack', min: 0, max: 100, step: 1, defaultValue: 8, unit: '%', control: 'knob' },
    { key: 'release', label: 'Release', min: 0, max: 100, step: 1, defaultValue: 38, unit: '%', control: 'knob' },
    { key: 'glide', label: 'Glide', min: 0, max: 100, step: 1, defaultValue: 12, unit: '%', control: 'knob' },
  ]),
  drone: defineSchema([
    { key: 'body', label: 'Body', min: 0, max: 3, step: 1, defaultValue: 1, options: ['Pure', 'Warm', 'Reed', 'Glass'], control: 'segmented' },
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 38, unit: '%', control: 'knob' },
    { key: 'motion', label: 'Motion', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%', control: 'knob' },
    { key: 'air', label: 'Air', min: 0, max: 100, step: 1, defaultValue: 12, unit: '%', control: 'knob' },
    { key: 'shimmer', label: 'Shimmer', min: 0, max: 100, step: 1, defaultValue: 28, unit: '%', control: 'knob' },
    { key: 'width', label: 'Width', min: 0, max: 100, step: 1, defaultValue: 70, unit: '%', control: 'knob' },
    { key: 'attack', label: 'Attack', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%', control: 'knob' },
    { key: 'release', label: 'Release', min: 0, max: 100, step: 1, defaultValue: 70, unit: '%', control: 'knob' },
  ]),
  resonator: defineSchema([
    { key: 'material', label: 'Material', min: 0, max: 3, step: 1, defaultValue: 0, options: ['String', 'Bar', 'Bell', 'Glass'], control: 'segmented' },
    { key: 'exciter', label: 'Exciter', min: 0, max: 2, step: 1, defaultValue: 0, options: ['Pluck', 'Strike', 'Bow'], control: 'segmented' },
    { key: 'tone', label: 'Tone', min: 0, max: 100, step: 1, defaultValue: 55, unit: '%', control: 'knob' },
    { key: 'decay', label: 'Decay', min: 0, max: 100, step: 1, defaultValue: 62, unit: '%', control: 'knob' },
    { key: 'damper', label: 'Damper', min: 0, max: 100, step: 1, defaultValue: 20, unit: '%', control: 'knob' },
    { key: 'position', label: 'Position', min: 0, max: 100, step: 1, defaultValue: 28, unit: '%', control: 'knob' },
    { key: 'sympathy', label: 'Sympathy', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%', control: 'knob' },
    { key: 'width', label: 'Width', min: 0, max: 100, step: 1, defaultValue: 70, unit: '%', control: 'knob' },
  ]),
});

function defaultsFor(type: ModuleType): Readonly<Record<string, number>> {
  return Object.freeze(Object.fromEntries(SOUND_PARAM_SCHEMAS[type].map((definition) => [definition.key, definition.defaultValue])));
}

type PresetRow = Omit<SoundPreset, 'engineVersion' | 'outputTrimDb' | 'provenance'> & { outputTrimDb?: number };

const PRESET_ROWS = [
  { id: 'drums-core-v2', moduleType: 'drums', label: 'Foundation', params: { tone: 55, punch: 65, decay: 45 }, outputTrimDb: 6 },
  { id: 'bass-core-v2', moduleType: 'bass', label: 'Roundhouse', params: { wave: 1, cutoff: 55, resonance: 18, envelope: 42, drive: 10, glide: 8, sub: 38 }, outputTrimDb: 9.3 },
  { id: 'acid-core-v2', moduleType: 'acid', label: 'Pulsewire', params: { wave: 0, cutoff: 55, resonance: 64, envAmount: 60, decay: 45, accent: 65, slide: 35, drive: 12 }, outputTrimDb: 14.2 },
  { id: 'chords-core-v2', moduleType: 'chords', label: 'Velvetframe', params: { tone: 48, attack: 28, release: 62, width: 55, chorus: 24 }, outputTrimDb: 13.9 },
  { id: 'arp-core-v2', moduleType: 'arp', label: 'Threadlight', params: { tone: 52, brightness: 58, decay: 42, character: 22 }, outputTrimDb: 20.1 },
  { id: 'euclid-core-v2', moduleType: 'euclid', label: 'Orbit', params: defaultsFor('euclid'), outputTrimDb: 13.74 },
  { id: 'piano-core-v2', moduleType: 'piano', label: 'Amberkey', params: { tone: 52, bell: 34, decay: 58, tremolo: 12 }, outputTrimDb: 16.12 },
  { id: 'silent-cc-v2', moduleType: 'cc', label: 'Silent control', params: defaultsFor('cc') },
  { id: 'silent-mod-v2', moduleType: 'mod', label: 'Silent control', params: defaultsFor('mod') },
  { id: 'drums-broken-v2', moduleType: 'drums', label: 'Fracture', params: { tone: 70, punch: 52, decay: 32 }, outputTrimDb: 9 },
  { id: 'drums-latin-v2', moduleType: 'drums', label: 'Solar', params: { tone: 62, punch: 45, decay: 38 }, outputTrimDb: 8 },
  { id: 'drums-electro-v2', moduleType: 'drums', label: 'Voltage', params: { tone: 78, punch: 72, decay: 50 }, outputTrimDb: 6.5 },
  { id: 'drums-halftime-v2', moduleType: 'drums', label: 'Weight', params: { tone: 38, punch: 78, decay: 70 }, outputTrimDb: 6.5 },
  { id: 'drums-odd-v2', moduleType: 'drums', label: 'Tilt', params: { tone: 65, punch: 58, decay: 42 }, outputTrimDb: 7.5 },
  { id: 'bass-clean-v2', moduleType: 'bass', label: 'Clearline', params: { wave: 0, cutoff: 72, resonance: 10, envelope: 30, drive: 0, glide: 5, sub: 20 }, outputTrimDb: 11.3 },
  { id: 'bass-pluck-v2', moduleType: 'bass', label: 'Shortwood', params: { wave: 2, cutoff: 48, resonance: 28, envelope: 78, drive: 8, glide: 0, sub: 18 }, outputTrimDb: 13.9 },
  { id: 'bass-sub-v2', moduleType: 'bass', label: 'Undertow', params: { wave: 0, cutoff: 32, resonance: 8, envelope: 20, drive: 0, glide: 18, sub: 85 }, outputTrimDb: 10.3 },
  { id: 'bass-driven-v2', moduleType: 'bass', label: 'Ember', params: { wave: 2, cutoff: 58, resonance: 35, envelope: 55, drive: 68, glide: 10, sub: 35 }, outputTrimDb: 8.2 },
  { id: 'bass-animated-v2', moduleType: 'bass', label: 'Orbit', params: { wave: 2, cutoff: 62, resonance: 48, envelope: 70, drive: 25, glide: 55, sub: 25 }, outputTrimDb: 11.7 },
  { id: 'bass-square-v2', moduleType: 'bass', label: 'Block', params: { wave: 1, cutoff: 44, resonance: 22, envelope: 38, drive: 18, glide: 4, sub: 45 }, outputTrimDb: 8.9 },
  { id: 'bass-deep-v2', moduleType: 'bass', label: 'Nightfloor', params: { wave: 0, cutoff: 40, resonance: 42, envelope: 50, drive: 32, glide: 28, sub: 65 }, outputTrimDb: 9.0 },
  { id: 'acid-clean-v2', moduleType: 'acid', label: 'Clearcut', params: { wave: 0, cutoff: 72, resonance: 30, envAmount: 45, decay: 30, accent: 40, slide: 15, drive: 5 }, outputTrimDb: 15.7 },
  { id: 'acid-hollow-v2', moduleType: 'acid', label: 'Hollow', params: { wave: 1, cutoff: 35, resonance: 75, envAmount: 60, decay: 62, accent: 55, slide: 42, drive: 8 }, outputTrimDb: 12.5 },
  { id: 'acid-sharp-v2', moduleType: 'acid', label: 'Razorleaf', params: { wave: 0, cutoff: 68, resonance: 82, envAmount: 75, decay: 28, accent: 80, slide: 25, drive: 20 }, outputTrimDb: 12.9 },
  { id: 'acid-rubber-v2', moduleType: 'acid', label: 'Rubberline', params: { wave: 1, cutoff: 48, resonance: 58, envAmount: 52, decay: 70, accent: 50, slide: 68, drive: 12 }, outputTrimDb: 11 },
  { id: 'acid-animated-v2', moduleType: 'acid', label: 'Neoncoil', params: { wave: 0, cutoff: 62, resonance: 72, envAmount: 88, decay: 52, accent: 85, slide: 55, drive: 30 }, outputTrimDb: 12.4 },
  { id: 'acid-dark-v2', moduleType: 'acid', label: 'Nighttrace', params: { wave: 1, cutoff: 28, resonance: 88, envAmount: 70, decay: 78, accent: 60, slide: 75, drive: 18 }, outputTrimDb: 10 },
  { id: 'acid-driven-v2', moduleType: 'acid', label: 'Scorch', params: { wave: 0, cutoff: 58, resonance: 52, envAmount: 48, decay: 36, accent: 75, slide: 20, drive: 78 }, outputTrimDb: 7.1 },
  { id: 'acid-liquid-v2', moduleType: 'acid', label: 'Liquidstep', params: { wave: 1, cutoff: 45, resonance: 68, envAmount: 82, decay: 65, accent: 70, slide: 90, drive: 22 }, outputTrimDb: 11 },
  { id: 'acid-short-v2', moduleType: 'acid', label: 'Pinpoint', params: { wave: 1, cutoff: 76, resonance: 38, envAmount: 35, decay: 18, accent: 90, slide: 8, drive: 35 }, outputTrimDb: 9.1 },
  { id: 'acid-low-v2', moduleType: 'acid', label: 'Lowcurrent', params: { wave: 0, cutoff: 25, resonance: 60, envAmount: 40, decay: 85, accent: 45, slide: 50, drive: 15 }, outputTrimDb: 12.2 },
  { id: 'acid-bright-v2', moduleType: 'acid', label: 'Glasswire', params: { wave: 0, cutoff: 85, resonance: 92, envAmount: 65, decay: 40, accent: 70, slide: 32, drive: 45 }, outputTrimDb: 13.9 },
  { id: 'chords-pad-v2', moduleType: 'chords', label: 'Slowbloom', params: { tone: 38, attack: 72, release: 82, width: 68, chorus: 46 }, outputTrimDb: 12.5 },
  { id: 'chords-keys-v2', moduleType: 'chords', label: 'Softpress', params: { tone: 58, attack: 8, release: 34, width: 38, chorus: 12 }, outputTrimDb: 11.9 },
  { id: 'chords-organ-v2', moduleType: 'chords', label: 'Drawline', params: { tone: 42, attack: 0, release: 48, width: 18, chorus: 20 }, outputTrimDb: 14.2 },
  { id: 'chords-glass-v2', moduleType: 'chords', label: 'Prismveil', params: { tone: 88, attack: 3, release: 74, width: 72, chorus: 38 }, outputTrimDb: 14.4 },
  { id: 'chords-muted-v2', moduleType: 'chords', label: 'Feltcut', params: { tone: 30, attack: 2, release: 8, width: 32, chorus: 5 }, outputTrimDb: 14.0 },
  { id: 'chords-wide-v2', moduleType: 'chords', label: 'Horizon', params: { tone: 62, attack: 36, release: 70, width: 100, chorus: 72 }, outputTrimDb: 12.0 },
  { id: 'chords-dark-v2', moduleType: 'chords', label: 'Undercanopy', params: { tone: 18, attack: 52, release: 88, width: 64, chorus: 34 }, outputTrimDb: 10.9 },
  { id: 'chords-bright-v2', moduleType: 'chords', label: 'Daybreak', params: { tone: 78, attack: 12, release: 46, width: 58, chorus: 18 }, outputTrimDb: 14.1 },
  { id: 'chords-drift-v2', moduleType: 'chords', label: 'Cloudcurrent', params: { tone: 52, attack: 60, release: 96, width: 86, chorus: 90 }, outputTrimDb: 12.9 },
  { id: 'arp-soft-v2', moduleType: 'arp', label: 'Dewpluck', params: { tone: 34, brightness: 28, decay: 60, character: 8 }, outputTrimDb: 19.7 },
  { id: 'arp-crystal-v2', moduleType: 'arp', label: 'Crystalstep', params: { tone: 82, brightness: 92, decay: 48, character: 18 }, outputTrimDb: 20.1 },
  { id: 'arp-pixel-v2', moduleType: 'arp', label: 'Softpixel', params: { tone: 48, brightness: 52, decay: 24, character: 42 }, outputTrimDb: 20.6 },
  { id: 'arp-needle-v2', moduleType: 'arp', label: 'Needledrop', params: { tone: 92, brightness: 100, decay: 8, character: 72 }, outputTrimDb: 23.5 },
  { id: 'arp-copper-v2', moduleType: 'arp', label: 'Copperkey', params: { tone: 60, brightness: 66, decay: 52, character: 88 }, outputTrimDb: 19.8 },
  { id: 'arp-dark-v2', moduleType: 'arp', label: 'Nightbead', params: { tone: 18, brightness: 36, decay: 72, character: 30 }, outputTrimDb: 19.7 },
  { id: 'arp-quick-v2', moduleType: 'arp', label: 'Quickglass', params: { tone: 76, brightness: 80, decay: 16, character: 54 }, outputTrimDb: 22.2 },
  { id: 'piano-soft-v2', moduleType: 'piano', label: 'Velvet tine', params: { tone: 34, bell: 18, decay: 72, tremolo: 8 }, outputTrimDb: 14.9 },
  { id: 'piano-bell-v2', moduleType: 'piano', label: 'Silver bell', params: { tone: 76, bell: 92, decay: 68, tremolo: 18 }, outputTrimDb: 15.89 },
  { id: 'piano-tine-v2', moduleType: 'piano', label: 'Tinewire', params: { tone: 64, bell: 68, decay: 52, tremolo: 10 }, outputTrimDb: 16.75 },
  { id: 'piano-muted-v2', moduleType: 'piano', label: 'Mufflekey', params: { tone: 28, bell: 30, decay: 16, tremolo: 4 }, outputTrimDb: 19.77 },
  { id: 'piano-dark-v2', moduleType: 'piano', label: 'Night felt', params: { tone: 14, bell: 12, decay: 82, tremolo: 22 }, outputTrimDb: 13.88 },
  { id: 'piano-bright-v2', moduleType: 'piano', label: 'Sun tine', params: { tone: 92, bell: 58, decay: 44, tremolo: 6 }, outputTrimDb: 17.48 },
  { id: 'piano-tremolo-v2', moduleType: 'piano', label: 'Reed shimmer', params: { tone: 48, bell: 42, decay: 76, tremolo: 86 }, outputTrimDb: 14.7 },
  { id: 'euclid-shards-v2', moduleType: 'euclid', label: 'Shards', params: { tone: 82, decay: 24, spread: 76 }, outputTrimDb: 16.17 },
  { id: 'euclid-cairn-v2', moduleType: 'euclid', label: 'Cairn', params: { tone: 34, decay: 68, spread: 32 }, outputTrimDb: 13.19 },
  { id: 'euclid-circuit-v2', moduleType: 'euclid', label: 'Circuit', params: { tone: 68, decay: 42, spread: 92 }, outputTrimDb: 13.99 },
  { id: 'euclid-tide-v2', moduleType: 'euclid', label: 'Tide', params: { tone: 26, decay: 92, spread: 58 }, outputTrimDb: 13.13 },
  { id: 'euclid-skein-v2', moduleType: 'euclid', label: 'Skein', params: { tone: 54, decay: 52, spread: 100 }, outputTrimDb: 13.37 },
  { id: 'synth-core-v2', moduleType: 'synth', label: 'Signal', params: { wave: 1, shape: 35, cutoff: 62, resonance: 24, envelope: 52, attack: 8, release: 38, glide: 12 }, outputTrimDb: 13 },
  { id: 'synth-soft-v2', moduleType: 'synth', label: 'Soft arc', params: { wave: 0, shape: 18, cutoff: 48, resonance: 12, envelope: 38, attack: 22, release: 58, glide: 18 }, outputTrimDb: 12.5 },
  { id: 'synth-bright-v2', moduleType: 'synth', label: 'Dayline', params: { wave: 1, shape: 42, cutoff: 84, resonance: 18, envelope: 64, attack: 3, release: 28, glide: 5 }, outputTrimDb: 13 },
  { id: 'synth-hollow-v2', moduleType: 'synth', label: 'Hollow point', params: { wave: 2, shape: 24, cutoff: 54, resonance: 56, envelope: 45, attack: 5, release: 44, glide: 26 }, outputTrimDb: 8.5 },
  { id: 'synth-pluck-v2', moduleType: 'synth', label: 'Quick pulse', params: { wave: 1, shape: 12, cutoff: 72, resonance: 32, envelope: 88, attack: 0, release: 10, glide: 0 }, outputTrimDb: 13.8 },
  { id: 'synth-wide-v2', moduleType: 'synth', label: 'Twin path', params: { wave: 1, shape: 92, cutoff: 68, resonance: 20, envelope: 58, attack: 7, release: 48, glide: 15 }, outputTrimDb: 11.1 },
  { id: 'synth-dark-v2', moduleType: 'synth', label: 'Night signal', params: { wave: 0, shape: 48, cutoff: 24, resonance: 42, envelope: 72, attack: 16, release: 76, glide: 64 }, outputTrimDb: 10.8 },
  { id: 'synth-glass-v2', moduleType: 'synth', label: 'Glass current', params: { wave: 0, shape: 72, cutoff: 94, resonance: 68, envelope: 36, attack: 2, release: 64, glide: 8 }, outputTrimDb: 11.2 },
  { id: 'drone-core-v1', moduleType: 'drone', label: 'Warm Halo', params: { body: 1, tone: 38, motion: 35, air: 12, shimmer: 28, width: 70, attack: 45, release: 70 }, outputTrimDb: 16.42 },
  { id: 'drone-deep-v1', moduleType: 'drone', label: 'Deep Current', params: { body: 0, tone: 18, motion: 22, air: 5, shimmer: 8, width: 54, attack: 62, release: 88 }, outputTrimDb: 18.33 },
  { id: 'drone-choir-v1', moduleType: 'drone', label: 'Quiet Choir', params: { body: 2, tone: 46, motion: 48, air: 18, shimmer: 32, width: 76, attack: 58, release: 82 }, outputTrimDb: 17.08 },
  { id: 'drone-air-v1', moduleType: 'drone', label: 'Silver Air', params: { body: 0, tone: 72, motion: 58, air: 72, shimmer: 42, width: 88, attack: 72, release: 90 }, outputTrimDb: 17.89 },
  { id: 'drone-glass-v1', moduleType: 'drone', label: 'Tidal Glass', params: { body: 3, tone: 66, motion: 72, air: 20, shimmer: 82, width: 94, attack: 52, release: 84 }, outputTrimDb: 16.49 },
  { id: 'drone-night-v1', moduleType: 'drone', label: 'Night Bloom', params: { body: 1, tone: 24, motion: 66, air: 14, shimmer: 24, width: 82, attack: 76, release: 96 }, outputTrimDb: 17.01 },
  { id: 'drone-frozen-v1', moduleType: 'drone', label: 'Frozen Light', params: { body: 3, tone: 54, motion: 16, air: 8, shimmer: 58, width: 64, attack: 82, release: 92 }, outputTrimDb: 17.29 },
  { id: 'drone-sky-v1', moduleType: 'drone', label: 'Open Sky', params: { body: 1, tone: 58, motion: 44, air: 32, shimmer: 46, width: 100, attack: 66, release: 86 }, outputTrimDb: 17.39 },
  // AD-022 Resonator: appended after every released preset so earlier compact indexes stay stable.
  { id: 'resonator-core-v1', moduleType: 'resonator', label: 'Night Harp', params: { material: 0, exciter: 0, tone: 55, decay: 62, damper: 20, position: 28, sympathy: 45, width: 70 }, outputTrimDb: 11.9 },
  { id: 'resonator-koto-v1', moduleType: 'resonator', label: 'Silk Koto', params: { material: 0, exciter: 0, tone: 72, decay: 48, damper: 35, position: 12, sympathy: 30, width: 55 }, outputTrimDb: 11.4 },
  { id: 'resonator-wood-v1', moduleType: 'resonator', label: 'Wood Bar', params: { material: 1, exciter: 1, tone: 38, decay: 40, damper: 30, position: 22, sympathy: 15, width: 60 }, outputTrimDb: 22.3 },
  { id: 'resonator-bell-v1', moduleType: 'resonator', label: 'Temple Bell', params: { material: 2, exciter: 1, tone: 58, decay: 85, damper: 10, position: 30, sympathy: 35, width: 80 }, outputTrimDb: 11.0 },
  { id: 'resonator-bowl-v1', moduleType: 'resonator', label: 'Glass Bowl', params: { material: 3, exciter: 1, tone: 70, decay: 92, damper: 5, position: 40, sympathy: 50, width: 90 }, outputTrimDb: 6.9 },
  { id: 'resonator-bowed-v1', moduleType: 'resonator', label: 'Bowed String', params: { material: 0, exciter: 2, tone: 46, decay: 55, damper: 60, position: 20, sympathy: 55, width: 75 }, outputTrimDb: 9.4 },
  { id: 'resonator-singing-v1', moduleType: 'resonator', label: 'Singing Glass', params: { material: 3, exciter: 2, tone: 62, decay: 70, damper: 40, position: 35, sympathy: 40, width: 85 }, outputTrimDb: 8.5 },
  { id: 'resonator-wire-v1', moduleType: 'resonator', label: 'Hammered Wire', params: { material: 0, exciter: 1, tone: 80, decay: 66, damper: 15, position: 8, sympathy: 70, width: 65 }, outputTrimDb: 12.7 },
] satisfies readonly PresetRow[];

export const SOUND_PRESETS: readonly SoundPreset[] = Object.freeze(PRESET_ROWS.map((preset) => Object.freeze({
  ...preset,
  engineVersion: SOUND_ENGINE_VERSION,
  outputTrimDb: preset.outputTrimDb ?? 0,
  provenance: 'procedural' as const,
})));
export const SOUND_PRESET_IDS: readonly string[] = Object.freeze(SOUND_PRESETS.map(({ id }) => id));

const DEFAULT_PRESET_IDS: Readonly<Record<ModuleType, string>> = Object.freeze({
  drums: 'drums-core-v2', bass: 'bass-core-v2', acid: 'acid-core-v2', chords: 'chords-core-v2',
  arp: 'arp-core-v2', euclid: 'euclid-core-v2', piano: 'piano-core-v2', cc: 'silent-cc-v2', mod: 'silent-mod-v2',
  synth: 'synth-core-v2',
  drone: 'drone-core-v1',
  resonator: 'resonator-core-v1',
});

function assertQuantized(value: number, definition: ParamDefinition, label: string): void {
  if (!Number.isInteger(value) || value < definition.min || value > definition.max || (value - definition.min) % definition.step !== 0) {
    throw new RangeError(`${label} is outside its sound schema.`);
  }
}

export function presetsFor(type: ModuleType): readonly SoundPreset[] {
  return SOUND_PRESETS.filter((preset) => preset.moduleType === type);
}

export function presetById(id: string): SoundPreset {
  const preset = SOUND_PRESETS.find((candidate) => candidate.id === id);
  if (preset === undefined) throw new RangeError(`Unknown sound preset ${id}.`);
  return preset;
}

export function validatePresetCatalog(catalog: readonly SoundPreset[]): void {
  const ids = new Set<string>();
  for (const preset of catalog) {
    if (ids.has(preset.id)) throw new RangeError(`Duplicate sound preset id ${preset.id}.`);
    ids.add(preset.id);
    if (preset.engineVersion !== SOUND_ENGINE_VERSION) throw new RangeError(`${preset.id} has an unsupported engine version.`);
    if (!Number.isFinite(preset.outputTrimDb)) throw new RangeError(`${preset.id} has a non-finite output trim.`);
    if (preset.provenance !== 'procedural') {
      if (preset.provenance.assetId.trim() === '' || preset.provenance.license.trim() === '' || preset.provenance.source.trim() === '') {
        throw new RangeError(`${preset.id} has incomplete asset provenance.`);
      }
    }
    validateSoundParams(preset.moduleType, preset.params);
  }
}

export function validateSoundParams(type: ModuleType, params: Readonly<Record<string, number>>): void {
  const schema = SOUND_PARAM_SCHEMAS[type];
  const expected = new Set(schema.map(({ key }) => key));
  for (const key of Object.keys(params)) if (!expected.has(key)) throw new RangeError(`${type}.${key} is not a known sound parameter.`);
  for (const definition of schema) {
    if (!(definition.key in params)) throw new RangeError(`${type}.${definition.key} is missing from sound state.`);
    assertQuantized(params[definition.key]!, definition, `${type}.${definition.key}`);
  }
}

export function validateSoundState(type: ModuleType, sound: SoundState): void {
  if (sound.engineVersion !== SOUND_ENGINE_VERSION) throw new RangeError('Unsupported sound engine version.');
  const preset = presetById(sound.presetId);
  if (preset.moduleType !== type) throw new RangeError(`${sound.presetId} cannot be used by ${type}.`);
  validateSoundParams(type, sound.params);
  assertQuantized(sound.pan, COMMON_OUTPUT_SCHEMA.pan, `${type}.pan`);
  assertQuantized(sound.delaySend, COMMON_OUTPUT_SCHEMA.delaySend, `${type}.delaySend`);
  assertQuantized(sound.reverbSend, COMMON_OUTPUT_SCHEMA.reverbSend, `${type}.reverbSend`);
  if ((type === 'cc' || type === 'mod') && (sound.pan !== 0 || sound.delaySend !== 0 || sound.reverbSend !== 0)) {
    throw new RangeError(`${type} is silent and cannot use audio sends or pan.`);
  }
}

export function validateRackMixState(mix: RackMixState): void {
  for (const definition of RACK_MIX_SCHEMA) assertQuantized(mix[definition.key as keyof RackMixState], definition, `mix.${definition.key}`);
}

export function soundForPreset(type: ModuleType, presetId: string, output?: Pick<SoundState, 'pan' | 'delaySend' | 'reverbSend'>): SoundState {
  const preset = presetById(presetId);
  if (preset.moduleType !== type) throw new RangeError(`${presetId} cannot be used by ${type}.`);
  const silent = type === 'cc' || type === 'mod';
  return {
    engineVersion: SOUND_ENGINE_VERSION,
    presetId,
    params: { ...preset.params },
    pan: silent ? 0 : output?.pan ?? 0,
    delaySend: silent ? 0 : output?.delaySend ?? 0,
    reverbSend: silent ? 0 : output?.reverbSend ?? 0,
  };
}

export function createDefaultSound(type: ModuleType): SoundState {
  return soundForPreset(type, DEFAULT_PRESET_IDS[type]);
}


export function normalizeSoundState(type: ModuleType, value: unknown): SoundState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(`${type} sound state must be an object.`);
  const source = value as Record<string, unknown>;
  if (source.engineVersion !== SOUND_ENGINE_VERSION || typeof source.presetId !== 'string' || typeof source.params !== 'object' || source.params === null || Array.isArray(source.params)) {
    throw new TypeError(`${type} sound state is malformed.`);
  }
  const params = Object.fromEntries(Object.entries(source.params as Record<string, unknown>).map(([key, entry]) => {
    if (typeof entry !== 'number') throw new TypeError(`${type}.${key} must be numeric.`);
    return [key, entry];
  }));
  const sound: SoundState = {
    engineVersion: SOUND_ENGINE_VERSION,
    presetId: source.presetId,
    params,
    pan: Number(source.pan),
    delaySend: Number(source.delaySend),
    reverbSend: Number(source.reverbSend),
  };
  validateSoundState(type, sound);
  return sound;
}

export function normalizeRackMixState(value: unknown): RackMixState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Rack mix state must be an object.');
  const source = value as Record<string, unknown>;
  const additive: readonly string[] = ADDITIVE_RACK_MIX_KEYS;
  const mix = Object.fromEntries(RACK_MIX_SCHEMA.map(({ key, defaultValue }) => [
    key,
    source[key] === undefined && additive.includes(key) ? defaultValue : Number(source[key]),
  ])) as unknown as RackMixState;
  validateRackMixState(mix);
  return mix;
}

validatePresetCatalog(SOUND_PRESETS);
