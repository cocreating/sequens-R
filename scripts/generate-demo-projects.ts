import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MusicalKey, NoteEvent, ScaleName } from '../src/lib/core/pattern';
import { soundForPreset, type RackMixState, type SoundState } from '../src/lib/audio/sound';
import { createProject, projectToJson, type ProjectDocument } from '../src/lib/project/model';
import { createModule, type PatternSlot, type RackModule, type RackState } from '../src/lib/state/rack';

const DEMO_GENRES = ['Beatless Ambient', 'Dub Ambient', 'Ambient Techno'] as const;
type DemoGenre = (typeof DEMO_GENRES)[number];
type MelodicType = 'acid' | 'arp' | 'bass' | 'chords' | 'drone' | 'euclid' | 'resonator' | 'synth';
type Params = Record<string, number>;
type Output = Partial<Pick<SoundState, 'pan' | 'delaySend' | 'reverbSend'>>;

interface InstrumentSpec extends Output {
  name: string;
  presetId: string;
  level: number;
  tone?: Params;
}

interface VoiceSpec extends InstrumentSpec {
  type: MelodicType;
  params: Params;
}

interface PianoSpec extends InstrumentSpec {
  type: 'piano';
  notes: readonly NoteEvent[];
}

interface DrumSpec extends Omit<InstrumentSpec, 'presetId'> {
  lanes: Readonly<Record<number, readonly number[]>>;
  swing?: number;
  humanize?: number;
}

interface DemoSpec {
  slug: string;
  name: string;
  genre: DemoGenre;
  description: string;
  bpm: number;
  key: MusicalKey;
  mix: RackMixState;
  drums?: DrumSpec;
  modules: readonly (VoiceSpec | PianoSpec)[];
}

const OUTPUT_DIR = resolve(process.cwd(), 'public/projects');
const CREATED_AT = Date.UTC(2026, 7, 31, 10, 0, 0);
const UPDATED_AT = Date.UTC(2026, 11, 13, 10, 0, 0);
const DRUM_STEPS = 32;

function hashSeed(label: string): number {
  let hash = 0x811c9dc5;
  for (const character of label) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Every voice leaves room for the effects. Scene slots change articulation and register
// more than density, including slot 3, which the Peak scene uses.
function voiceVariants(type: MelodicType, params: Params): readonly Params[] {
  switch (type) {
    case 'resonator':
      return [
        {},
        { length: 92 },
        { density: Math.floor(params.density / 2), length: 82 },
        { density: params.density + 8, dynamics: 58 },
        { octave: Math.max(2, params.octave - 1) },
        { dynamics: 64 },
        { length: 32, dynamics: 38 },
        { range: 2, density: params.density + 4 },
      ];
    case 'drone':
      return [
        {},
        { spread: Math.max(0, params.spread - 25) },
        { voices: 2, change: 0 },
        { change: params.change + 12, tension: params.tension + 7 },
        { field: 1 },
        { field: params.field === 2 ? 4 : 2 },
        { spread: 88 },
        { field: 0, bars: 3 },
      ];
    case 'chords':
      return [
        {},
        { strum: 0 },
        { length: 1, duration: 32 },
        { quality: params.quality === 2 ? 1 : 2, strum: 24 },
        { quality: 3 },
        { quality: params.quality === 4 ? 1 : 4 },
        { strum: 55 },
        { length: 3, duration: 24 },
      ];
    case 'acid':
      return [
        {},
        { decay: 90 },
        { fill: Math.round(params.fill * 0.65) },
        { fill: params.fill + 6 },
        { decay: 35 },
        { decay: 65 },
        { range: 2, fill: Math.round(params.fill * 0.75) },
        { fill: params.fill + 3, decay: 82 },
      ];
    case 'bass':
      return [
        {},
        { gate: 94 },
        { density: 0, gate: 88 },
        { density: params.density + 6 },
        { style: 4 },
        { style: 0, gate: 55 },
        { style: 2, density: 0 },
        { drive: 12, gate: 96 },
      ];
    case 'synth':
      return [
        {},
        { repeat: 90 },
        { density: 0, gate: 88 },
        { density: params.density + 7, gate: 90 },
        { style: 0 },
        { style: 2 },
        { octave: Math.max(2, params.octave - 1) },
        { style: 5, repeat: 42, gate: 90 },
      ];
    case 'arp':
      return [
        {},
        { gate: 22 },
        { rate: 0, span: 1, gate: 28 },
        { rate: 1, gate: 38 },
        { direction: 1 },
        { direction: 3 },
        { octave: params.octave - 1 },
        { direction: 2, gate: 45 },
      ];
    case 'euclid':
      return [
        {},
        { rotation1: (params.rotation1 + 1) % params.steps1 },
        { hits2: 0, hits3: 0 },
        { hits2: params.hits2 + 1 },
        { hits1: 0 },
        { rotation2: (params.rotation2 + 3) % params.steps2 },
        { hits3: 1 },
        { hits1: 1, hits2: 1, hits3: 1 },
      ];
  }
}

function drumVariants(spec: DrumSpec): readonly Params[] {
  const layouts = [
    (hits: readonly number[]) => hits,
    (hits: readonly number[]) => hits.filter((step) => step < 16),
    (hits: readonly number[]) => hits.slice(0, 1),
    (hits: readonly number[], lane: number) => lane === 0 || hits.length === 0
      ? hits
      : [...hits, (hits[hits.length - 1]! + 3) % DRUM_STEPS],
    (hits: readonly number[], lane: number) => lane === 0 ? [] : hits,
    (hits: readonly number[], lane: number) => hits.map((step) => (step + (lane === 0 ? 0 : 1)) % DRUM_STEPS),
    (hits: readonly number[]) => hits.slice(-1),
    (hits: readonly number[], lane: number) => lane === 0 ? hits : hits.map((step) => (step + 3) % DRUM_STEPS),
  ];

  return layouts.map((arrange) => {
    const lanes = Array.from({ length: 8 }, (_, lane) => {
      const arranged = arrange(spec.lanes[lane] ?? [], lane);
      const mask = arranged.reduce((bits, step) => bits | (1 << step), 0);
      return [`lane${lane}`, mask >>> 0];
    });
    return {
      steps: DRUM_STEPS, groove: 3, swing: spec.swing ?? 8, humanize: spec.humanize ?? 6,
      overrideLanes: 255, mutationDepth: 0, ...Object.fromEntries(lanes),
    };
  });
}

function pianoVariants(notes: readonly NoteEvent[]): readonly (readonly NoteEvent[])[] {
  return [
    notes,
    notes.slice(1),
    notes.filter((_, index) => index % 2 === 0),
    notes.map((note) => ({ ...note, velocity: note.velocity + 9 })),
    notes.map((note) => ({ ...note, pitch: note.pitch - 12 })),
    notes.map((note) => ({ ...note, startStep: note.startStep + 2 })),
    notes.map((note) => ({ ...note, durationSteps: note.durationSteps * 0.5 })),
    notes.map((note) => ({ ...note, velocity: note.velocity - 14 })),
  ];
}

function makeModule(slug: string, spec: VoiceSpec | PianoSpec | DrumSpec, index: number): RackModule {
  const type = 'type' in spec ? spec.type : 'drums';
  const sound = soundForPreset(type, 'presetId' in spec ? spec.presetId : 'drums-core-v2', {
    pan: spec.pan ?? 0,
    delaySend: spec.delaySend ?? 0,
    reverbSend: spec.reverbSend ?? 0,
  });
  const seed = hashSeed(`${slug}:${spec.name}`);
  const drumSlots = 'lanes' in spec ? drumVariants(spec) : [];
  const params = 'params' in spec ? spec.params : 'notes' in spec ? { length: 2 } : drumSlots[0];
  const module = createModule(type, seed, params, {
    ...sound,
    params: { ...sound.params, ...spec.tone },
  });
  const slotSeed = (slotIndex: number) => slotIndex === 0 ? seed : hashSeed(`${slug}:${spec.name}:${slotIndex}`);
  const slots = 'notes' in spec
    ? pianoVariants(spec.notes).map((events, slotIndex): PatternSlot => ({
      seed: slotSeed(slotIndex), params: { ...module.params }, handEdited: true,
      pattern: { lengthSteps: 64, stepsPerBeat: 4, events },
    }))
    : ('type' in spec ? voiceVariants(spec.type, module.params) : drumSlots).map((variant, slotIndex): PatternSlot => ({
      seed: slotSeed(slotIndex), params: { ...module.params, ...variant }, handEdited: false, pattern: null,
    }));
  return {
    ...module,
    id: `${type}-${slug}-${index + 1}`,
    name: spec.name,
    level: spec.level,
    slots,
    mutation: { ...module.mutation, everyNLoops: 4 },
  };
}

function buildProject(spec: DemoSpec): ProjectDocument {
  const instruments = spec.drums === undefined ? spec.modules : [spec.drums, ...spec.modules];
  const modules = instruments.map((instrument, index) => makeModule(spec.slug, instrument, index));
  if (modules.length < 2 || modules.length > 3) throw new RangeError(`${spec.name} needs two or three modules.`);
  const rackId = `rack-${spec.slug}`;
  const rack: RackState = { bpm: spec.bpm, key: spec.key, modules, mix: spec.mix };
  const project = createProject(rack, spec.name);
  return {
    ...project,
    id: `demo-project-${spec.slug}`,
    racks: [{ id: rackId, name: `${spec.name} Rack`, state: rack }],
    activeRackId: rackId,
    scenes: ([['Intro', 2], ['Groove', 0], ['Variation', 5], ['Peak', 3]] as const).map(([name, slot]) => ({
      id: `scene-${spec.slug}-${name.toLowerCase()}`,
      name,
      assignments: Object.fromEntries(modules.map(({ id }) => [id, slot])),
    })),
    settings: { genre: spec.genre, demo: true },
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  };
}

const key = (root: number, scale: ScaleName): MusicalKey => ({ root, scale });

function space(mix: Partial<RackMixState> = {}): RackMixState {
  return {
    delayType: 1,
    delayDivision: 2,
    delayFeedback: 42,
    delayWear: 26,
    delayDrive: 16,
    delayReturn: 32,
    reverbType: 1,
    reverbReturn: 54,
    masterCharacter: 4,
    ...mix,
  };
}

const retiredDemoFiles = [
  'detroit-minimal-techno.sequens-r.json',
  'deep-tech-house.sequens-r.json',
  'euphoric-trance.sequens-r.json',
  'neon-synthwave.sequens-r.json',
  'halftime-dubstep-trap.sequens-r.json',
  'ambient-idm-polymeter.sequens-r.json',
  'electro-funk-machine.sequens-r.json',
  'hardstyle-overdrive.sequens-r.json',
  'jungle-drum-and-bass.sequens-r.json',
  'nu-disco-night-drive.sequens-r.json',
  'ambient-pulse-canon.sequens-r.json',
  'classical-allegretto.sequens-r.json',
  'clockwork-minuet.sequens-r.json',
  'dreaming-etude.sequens-r.json',
  'gentle-fugue-pulse.sequens-r.json',
  'glass-invention.sequens-r.json',
  'luminous-rondo.sequens-r.json',
  'moonlit-nocturne.sequens-r.json',
  'pastoral-morning.sequens-r.json',
  'quiet-canon.sequens-r.json',
  'romantic-waltz-glow.sequens-r.json',
  'sweet-electro-invention.sequens-r.json',
  'velvet-sarabande.sequens-r.json',
  'water-garden.sequens-r.json',
  'winter-largo.sequens-r.json',
] as const;

const demos: readonly DemoSpec[] = [
  {
    slug: 'selected-drift', name: 'Selected Drift', genre: 'Beatless Ambient',
    description: '68 BPM · A Lydian. A two-voice drone and isolated drops of struck glass hang in a wide Hall.',
    bpm: 68, key: key(9, 'lydian'),
    mix: space({ delayDivision: 0, delayFeedback: 45, delayWear: 18, reverbReturn: 66 }),
    modules: [
      { type: 'drone', name: 'Cold Horizon', presetId: 'drone-frozen-v1', level: 0.33, reverbSend: 62,
        params: { field: 2, bars: 3, voices: 2, octave: 2, spread: 72, change: 12, tension: 10 } },
      { type: 'resonator', name: 'Glass Drops', presetId: 'resonator-bowl-v1', level: 0.28,
        pan: 14, delaySend: 52, reverbSend: 77, tone: { tone: 51, damper: 19, sympathy: 61 },
        params: { style: 0, steps: 64, density: 9, octave: 4, range: 1, length: 68, dynamics: 62 } },
    ],
  },
  {
    slug: 'sequencer-field', name: 'Sequencer Field', genre: 'Beatless Ambient',
    description: '79 BPM · D minor. The pulse comes from a soft quarter-note arpeggio against a slowly moving drone.',
    bpm: 79, key: key(2, 'minor'),
    mix: space({ delayDivision: 2, delayFeedback: 36, delayReturn: 27, reverbReturn: 50 }),
    modules: [
      { type: 'drone', name: 'Open Field', presetId: 'drone-deep-v1', level: 0.31, reverbSend: 55,
        params: { field: 1, bars: 2, voices: 2, octave: 2, spread: 54, change: 15, tension: 0 } },
      { type: 'arp', name: 'Distant Sequence', presetId: 'arp-dark-v2', level: 0.25,
        pan: -14, delaySend: 63, reverbSend: 53, tone: { brightness: 29, decay: 62 },
        params: { direction: 2, rate: 0, span: 1, gate: 36, followChords: 0, octave: 4 } },
    ],
  },
  {
    slug: 'amen-chapel', name: 'Amen Chapel', genre: 'Beatless Ambient',
    description: '72 BPM · F minor. A distant bell rings over a quiet reed choir. The Hall carries its decay.',
    bpm: 72, key: key(5, 'minor'),
    mix: space({ delayDivision: 0, delayFeedback: 31, delayReturn: 17, reverbReturn: 74 }),
    modules: [
      { type: 'drone', name: 'Reed Choir', presetId: 'drone-choir-v1', level: 0.29, reverbSend: 71,
        params: { field: 2, bars: 3, voices: 3, octave: 2, spread: 70, change: 11, tension: 5 } },
      { type: 'resonator', name: 'Chapel Bell', presetId: 'resonator-bell-v1', level: 0.29,
        pan: 9, delaySend: 23, reverbSend: 86, tone: { tone: 41, position: 37, decay: 91 },
        params: { style: 0, steps: 64, density: 6, octave: 3, range: 1, length: 80, dynamics: 58 } },
    ],
  },
  {
    slug: 'sunday-organ', name: 'Sunday Organ', genre: 'Beatless Ambient',
    description: '66 BPM · B♭ minor. Soft organ voicings change every two bars while a bowed string traces the gaps.',
    bpm: 66, key: key(10, 'minor'),
    mix: space({ delayFeedback: 33, delayReturn: 20, reverbReturn: 61, masterCharacter: 2 }),
    modules: [
      { type: 'chords', name: 'Empty Nave', presetId: 'chords-organ-v2', level: 0.24,
        reverbSend: 62, tone: { tone: 20, attack: 54, release: 81, width: 43 },
        params: { length: 2, quality: 4, duration: 32, strum: 19 } },
      { type: 'resonator', name: 'Bowed Air', presetId: 'resonator-bowed-v1', level: 0.34,
        pan: -11, delaySend: 45, reverbSend: 72, tone: { tone: 36, damper: 38, width: 78 },
        params: { style: 0, steps: 64, density: 8, octave: 4, range: 1, length: 90, dynamics: 33 } },
    ],
  },
  {
    slug: 'filter-sunrise', name: 'Filter Sunrise', genre: 'Beatless Ambient',
    description: '76 BPM · C Dorian. A dark sustained chord opens onto four felt-piano notes with soft, bell-like attacks.',
    bpm: 76, key: key(0, 'dorian'),
    mix: space({ delayDivision: 1, delayFeedback: 40, delayWear: 21, reverbReturn: 53 }),
    modules: [
      { type: 'chords', name: 'Low Light', presetId: 'chords-dark-v2', level: 0.27,
        pan: -9, delaySend: 25, reverbSend: 56, tone: { attack: 74, width: 70 },
        params: { length: 2, quality: 1, duration: 32, strum: 24 } },
      { type: 'piano', name: 'Soft Grain', presetId: 'piano-dark-v2', level: 0.31,
        pan: 18, delaySend: 64, reverbSend: 71, tone: { bell: 30, decay: 88 },
        notes: [
          { startStep: 5, pitch: 67, durationSteps: 7, velocity: 62 },
          { startStep: 22, pitch: 69, durationSteps: 8, velocity: 52 },
          { startStep: 39, pitch: 63, durationSteps: 8, velocity: 59 },
          { startStep: 53, pitch: 62, durationSteps: 7, velocity: 49 },
        ] },
    ],
  },
  {
    slug: 'tape-haze', name: 'Tape Haze', genre: 'Beatless Ambient',
    description: '64 BPM · D Phrygian. A low drone holds while glass tones dissolve into slow, wavering Tape repeats.',
    bpm: 64, key: key(2, 'phrygian'),
    mix: space({ delayDivision: 0, delayFeedback: 61, delayWear: 57, delayDrive: 29, delayReturn: 45, reverbReturn: 48 }),
    modules: [
      { type: 'drone', name: 'Night Bloom', presetId: 'drone-night-v1', level: 0.31,
        delaySend: 24, reverbSend: 51, tone: { motion: 53, attack: 65 },
        params: { field: 4, bars: 3, voices: 2, octave: 2, spread: 62, change: 10, tension: 14 } },
      { type: 'resonator', name: 'Warp Line', presetId: 'resonator-singing-v1', level: 0.31,
        pan: 11, delaySend: 84, reverbSend: 53, tone: { tone: 48, decay: 76, damper: 34 },
        params: { style: 0, steps: 64, density: 8, octave: 4, range: 1, length: 88, dynamics: 48 } },
    ],
  },
  {
    slug: 'dial-tone-loop', name: 'Dial Tone Loop', genre: 'Dub Ambient',
    description: '86 BPM · B minor. Two low kick hits leave a filtered Acid line to answer through Tape.',
    bpm: 86, key: key(11, 'minor'),
    mix: space({ delayFeedback: 61, delayDrive: 31, delayReturn: 45, reverbReturn: 49 }),
    drums: { name: 'Low Marker', lanes: { 0: [0, 20], 6: [27] }, level: 0.28,
      reverbSend: 17, tone: { tone: 29, punch: 43, decay: 48 } },
    modules: [
      { type: 'acid', name: 'Busy Signal', presetId: 'acid-low-v2', level: 0.28,
        pan: -11, delaySend: 74, reverbSend: 56, tone: { cutoff: 31, resonance: 54, envAmount: 34, accent: 28 },
        params: { fill: 12, steps: 32, range: 1, decay: 76 } },
      { type: 'drone', name: 'Line Noise', presetId: 'drone-night-v1', level: 0.23, reverbSend: 52,
        params: { field: 1, bars: 2, voices: 2, octave: 2, spread: 49, change: 8, tension: 6 } },
    ],
  },
  {
    slug: 'deep-pocket', name: 'Deep Pocket', genre: 'Dub Ambient',
    description: '84 BPM · A minor. A soft ninth chord and muted Resonator plucks sit above a kick and rim.',
    bpm: 84, key: key(9, 'minor'),
    mix: space({ delayDivision: 0, delayFeedback: 44, delayReturn: 29, reverbReturn: 57 }),
    drums: { name: 'Pocket Pulse', lanes: { 0: [0, 16], 6: [11, 27] }, level: 0.25,
      reverbSend: 24, tone: { tone: 31, punch: 39, decay: 39 } },
    modules: [
      { type: 'chords', name: 'Low Voicing', presetId: 'chords-pad-v2', level: 0.22, reverbSend: 55,
        tone: { tone: 30, width: 70 }, params: { length: 2, quality: 2, duration: 32, strum: 15 } },
      { type: 'resonator', name: 'Silk Echo', presetId: 'resonator-koto-v1', level: 0.26,
        pan: 16, delaySend: 69, reverbSend: 62, tone: { tone: 45, damper: 48 },
        params: { style: 0, steps: 64, density: 11, octave: 4, range: 1, length: 52, dynamics: 52 } },
    ],
  },
  {
    slug: 'schaffel-grain', name: 'Schaffel Grain', genre: 'Dub Ambient',
    description: '91 BPM · D Phrygian. A swung kick and low tom sit under wood strikes reflected by triplet Tape.',
    bpm: 91, key: key(2, 'phrygian'),
    mix: space({ delayDivision: 3, delayFeedback: 53, delayWear: 39, delayReturn: 41, reverbReturn: 46 }),
    drums: { name: 'Uneven Step', lanes: { 0: [0, 7, 16, 23], 5: [13, 29] }, level: 0.31,
      swing: 45, humanize: 9, delaySend: 13, reverbSend: 22, tone: { tone: 32, punch: 40, decay: 33 } },
    modules: [
      { type: 'resonator', name: 'Grain', presetId: 'resonator-wood-v1', level: 0.26,
        pan: -14, delaySend: 80, reverbSend: 56, tone: { decay: 53, sympathy: 42, tone: 37 },
        params: { style: 0, steps: 64, density: 15, octave: 3, range: 1, length: 50, dynamics: 64 } },
    ],
  },
  {
    slug: 'bucharest-tick', name: 'Bucharest Tick', genre: 'Dub Ambient',
    description: '93 BPM · D minor. A small off-grid rim and two widely spaced Euclidean rings drift through Hall.',
    bpm: 93, key: key(2, 'minor'),
    mix: space({ delayDivision: 5, delayFeedback: 44, delayReturn: 35, reverbReturn: 56 }),
    drums: { name: 'Room Tick', lanes: { 0: [0, 16], 6: [13, 29] }, level: 0.26,
      swing: 26, humanize: 16, reverbSend: 24, tone: { tone: 33, punch: 37, decay: 38 } },
    modules: [
      { type: 'euclid', name: 'Faint Markers', presetId: 'euclid-core-v2', level: 0.22,
        pan: 12, delaySend: 54, reverbSend: 68, tone: { tone: 34, decay: 54, spread: 72 },
        params: { steps1: 13, hits1: 1, rotation1: 4, note1: 50, steps2: 15, hits2: 1, rotation2: 9, note2: 57,
          steps3: 16, hits3: 0, rotation3: 7, note3: 65, separateChannels: 0 } },
      { type: 'drone', name: 'Dust Floor', presetId: 'drone-deep-v1', level: 0.24, reverbSend: 44,
        params: { field: 0, bars: 2, voices: 2, octave: 2, spread: 38, change: 10, tension: 8 } },
    ],
  },
  {
    slug: 'jack-ledger', name: 'Jack Ledger', genre: 'Dub Ambient',
    description: '97 BPM · F minor. A muffled kick and occasional clap frame a quiet string pluck.',
    bpm: 97, key: key(5, 'minor'),
    mix: space({ delayFeedback: 48, delayReturn: 35, reverbReturn: 49 }),
    drums: { name: 'Damped Kit', lanes: { 0: [0, 8, 16, 22], 4: [12, 28] }, level: 0.47,
      swing: 22, reverbSend: 23, tone: { tone: 24, punch: 42, decay: 35 } },
    modules: [
      { type: 'resonator', name: 'Muted Harp', presetId: 'resonator-core-v1', level: 0.53,
        pan: -17, delaySend: 75, reverbSend: 65, tone: { tone: 40, damper: 51, sympathy: 37 },
        params: { style: 0, steps: 64, density: 12, octave: 3, range: 2, length: 59, dynamics: 67 } },
    ],
  },
  {
    slug: 'tech-pocket', name: 'Tech Pocket', genre: 'Dub Ambient',
    description: '96 BPM · E minor. A low, short bass pulse under longer glass notes, with the rim as the only percussion.',
    bpm: 96, key: key(4, 'minor'),
    mix: space({ delayDivision: 1, delayFeedback: 51, delayWear: 23, reverbReturn: 52 }),
    drums: { name: 'Sidewall', lanes: { 6: [7, 20, 29] }, level: 0.22,
      delaySend: 24, reverbSend: 36, tone: { tone: 29, punch: 32, decay: 43 } },
    modules: [
      { type: 'bass', name: 'Sub Pocket', presetId: 'bass-sub-v2', level: 0.30,
        params: { style: 0, steps: 32, range: 1, density: 2, drive: 0, octave: 2, gate: 74 } },
      { type: 'resonator', name: 'Low Glass', presetId: 'resonator-bowl-v1', level: 0.29,
        pan: 13, delaySend: 64, reverbSend: 74, tone: { tone: 48, damper: 25 },
        params: { style: 0, steps: 64, density: 8, octave: 4, range: 1, length: 70, dynamics: 48 } },
    ],
  },
  {
    slug: 'garage-slant', name: 'Garage Slant', genre: 'Dub Ambient',
    description: '100 BPM · G minor. A displaced kick under a veiled two-bar chord, with Tape answering the rim.',
    bpm: 100, key: key(7, 'minor'),
    mix: space({ delayDivision: 3, delayFeedback: 48, delayWear: 33, delayReturn: 37, reverbReturn: 53 }),
    drums: { name: 'Slanted Steps', lanes: { 0: [0, 10, 16, 27], 6: [6, 23] }, level: 0.32,
      swing: 41, humanize: 13, delaySend: 19, reverbSend: 28, tone: { tone: 28, punch: 48, decay: 37 } },
    modules: [
      { type: 'chords', name: 'Tinted Window', presetId: 'chords-core-v2', level: 0.26,
        delaySend: 58, reverbSend: 69, tone: { tone: 27, attack: 37, release: 84 },
        params: { length: 2, quality: 3, duration: 32, strum: 22 } },
    ],
  },
  {
    slug: 'basement-ledger', name: 'Basement Ledger', genre: 'Ambient Techno',
    description: '104 BPM · A minor. A soft kick marks time while a low drone and thin wire tones fill the space between hits.',
    bpm: 104, key: key(9, 'minor'),
    mix: space({ delayDivision: 1, delayFeedback: 43, reverbReturn: 52, masterCharacter: 7 }),
    drums: { name: 'Ledger Grid', lanes: { 0: [0, 8, 16, 24], 6: [13, 30] }, level: 0.32,
      reverbSend: 14, tone: { tone: 27, punch: 51, decay: 41 } },
    modules: [
      { type: 'drone', name: 'Sub Anchor', presetId: 'drone-deep-v1', level: 0.28, reverbSend: 47,
        params: { field: 1, bars: 2, voices: 2, octave: 2, spread: 35, change: 7, tension: 6 } },
      { type: 'resonator', name: 'Hollow Cell', presetId: 'resonator-wire-v1', level: 0.25,
        pan: 13, delaySend: 63, reverbSend: 76, tone: { tone: 47, damper: 33, sympathy: 49 },
        params: { style: 0, steps: 64, density: 11, octave: 4, range: 1, length: 62, dynamics: 57 } },
    ],
  },
  {
    slug: 'rotary-hood', name: 'Rotary Hood', genre: 'Ambient Techno',
    description: '108 BPM · C Phrygian. A hollow Acid pulse throws restrained echoes across a low kick and rim.',
    bpm: 108, key: key(0, 'phrygian'),
    mix: space({ delayDivision: 2, delayFeedback: 54, delayWear: 36, delayDrive: 25, delayReturn: 40, reverbReturn: 47 }),
    drums: { name: 'Rotary Grid', lanes: { 0: [0, 8, 16, 24], 6: [14, 30] }, level: 0.33,
      swing: 14, reverbSend: 19, tone: { tone: 34, punch: 45, decay: 42 } },
    modules: [
      { type: 'acid', name: 'Hollow Current', presetId: 'acid-hollow-v2', level: 0.31,
        pan: -9, delaySend: 69, reverbSend: 50, tone: { cutoff: 29, resonance: 57, envAmount: 38, accent: 31 },
        params: { fill: 17, steps: 32, range: 1, decay: 59 } },
    ],
  },
  {
    slug: 'motorik-mile', name: 'Motorik Mile', genre: 'Ambient Techno',
    description: '110 BPM · D minor. The straight kick anchors soft hats and a low triangle synth whose tail hangs behind the beat.',
    bpm: 110, key: key(2, 'minor'),
    mix: space({ delayDivision: 1, delayFeedback: 35, delayReturn: 26, reverbReturn: 55 }),
    drums: { name: 'Even Step', lanes: { 0: [0, 4, 8, 12, 16, 20, 24, 28], 2: [6, 14, 22, 30] },
      level: 0.32, swing: 0, humanize: 0, reverbSend: 16, tone: { tone: 32, punch: 41, decay: 35 } },
    modules: [
      { type: 'synth', name: 'Passing Lights', presetId: 'synth-dark-v2', level: 0.31,
        pan: 10, delaySend: 59, reverbSend: 73, tone: { attack: 29, release: 83, cutoff: 22, envelope: 46 },
        params: { style: 5, steps: 64, density: 6, range: 1, octave: 3, gate: 84, repeat: 72 } },
    ],
  },
  {
    slug: 'purpose-signal', name: 'Purpose Signal', genre: 'Ambient Techno',
    description: '99 BPM · F♯ minor. High string plucks trail through dotted-eighth echoes over a spare kick.',
    bpm: 99, key: key(6, 'minor'),
    mix: space({ delayFeedback: 48, delayWear: 29, delayReturn: 36, reverbReturn: 62 }),
    drums: { name: 'Beacon Pulse', lanes: { 0: [0, 8, 16, 26] }, level: 0.50,
      reverbSend: 14, tone: { tone: 28, punch: 43, decay: 44 } },
    modules: [
      { type: 'resonator', name: 'Beacon', presetId: 'resonator-koto-v1', level: 0.52,
        pan: 11, delaySend: 77, reverbSend: 74, tone: { tone: 57, damper: 31, sympathy: 52 },
        params: { style: 0, steps: 64, density: 14, octave: 5, range: 1, length: 61, dynamics: 52 } },
    ],
  },
  {
    slug: 'chrome-cell', name: 'Chrome Cell', genre: 'Ambient Techno',
    description: '102 BPM · G Locrian. A slack kick and rim leave room for dark metallic notes that decay across the loop.',
    bpm: 102, key: key(7, 'locrian'),
    mix: space({ delayDivision: 5, delayFeedback: 45, delayWear: 17, reverbReturn: 64 }),
    drums: { name: 'Chrome Marks', lanes: { 0: [0, 16, 24], 6: [7, 21, 28] }, level: 0.46,
      swing: 18, humanize: 9, reverbSend: 23, tone: { tone: 43, punch: 42, decay: 38 } },
    modules: [
      { type: 'resonator', name: 'Damped Metal', presetId: 'resonator-bell-v1', level: 0.50,
        pan: -15, delaySend: 54, reverbSend: 83, tone: { tone: 42, decay: 76, damper: 27, position: 39 },
        params: { style: 0, steps: 64, density: 10, octave: 4, range: 1, length: 78, dynamics: 63 } },
    ],
  },
  {
    slug: 'autobahn-coast', name: 'Autobahn Coast', genre: 'Ambient Techno',
    description: '94 BPM · C minor. A displaced kick moves beneath a repeating dark synth and a narrow, sustained drone.',
    bpm: 94, key: key(0, 'minor'),
    mix: space({ delayDivision: 0, delayFeedback: 45, delayWear: 36, delayDrive: 21, reverbReturn: 49 }),
    drums: { name: 'Road Markers', lanes: { 0: [0, 7, 16, 25], 6: [12, 29] }, level: 0.30,
      reverbSend: 18, tone: { tone: 29, punch: 50, decay: 32 } },
    modules: [
      { type: 'drone', name: 'Low Verge', presetId: 'drone-night-v1', level: 0.24, reverbSend: 57,
        params: { field: 4, bars: 2, voices: 2, octave: 2, spread: 44, change: 10, tension: 4 } },
      { type: 'synth', name: 'Side Reflections', presetId: 'synth-dark-v2', level: 0.25,
        pan: -13, delaySend: 72, reverbSend: 53, tone: { cutoff: 29, attack: 26, glide: 48 },
        params: { style: 0, steps: 64, density: 5, range: 1, octave: 4, gate: 71, repeat: 85 } },
    ],
  },
  {
    slug: 'tilt-machine', name: 'Tilt Machine', genre: 'Ambient Techno',
    description: '98 BPM · F♯ Phrygian. Off-grid kick and rim hits circle a low drone and dark glass tones.',
    bpm: 98, key: key(6, 'phrygian'),
    mix: space({ delayDivision: 3, delayFeedback: 52, delayWear: 46, delayDrive: 24, delayReturn: 39, reverbReturn: 59 }),
    drums: { name: 'Tilted Kit', lanes: { 0: [0, 7, 19, 26], 6: [11, 30] }, level: 0.29,
      swing: 27, humanize: 18, delaySend: 16, reverbSend: 27, tone: { tone: 34, punch: 43, decay: 34 } },
    modules: [
      { type: 'drone', name: 'Undertone', presetId: 'drone-deep-v1', level: 0.24, reverbSend: 49,
        params: { field: 3, bars: 2, voices: 2, octave: 2, spread: 55, change: 8, tension: 9 } },
      { type: 'resonator', name: 'Glass Tilt', presetId: 'resonator-singing-v1', level: 0.28,
        pan: 17, delaySend: 67, reverbSend: 78, tone: { tone: 45, decay: 77, damper: 38 },
        params: { style: 0, steps: 64, density: 12, octave: 4, range: 1, length: 89, dynamics: 62 } },
    ],
  },
];

const catalog = DEMO_GENRES.flatMap((genre) => demos.filter((demo) => demo.genre === genre));
const projectFiles = catalog.map((demo) => ({
  file: `${demo.slug}.sequens-r.json`,
  json: projectToJson(buildProject(demo)),
}));

for (const file of retiredDemoFiles) rmSync(resolve(OUTPUT_DIR, file), { force: true });
for (const { file, json } of projectFiles) {
  writeFileSync(resolve(OUTPUT_DIR, file), json, 'utf8');
}

writeFileSync(resolve(OUTPUT_DIR, 'index.json'), `${JSON.stringify({
  projects: catalog.map(({ name, slug, genre, description }) => ({ name, file: `${slug}.sequens-r.json`, genre, description })),
}, null, 2)}\n`, 'utf8');

console.log(`Generated ${demos.length} demo projects in ${OUTPUT_DIR}.`);
