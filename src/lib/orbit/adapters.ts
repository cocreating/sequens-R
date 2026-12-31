import { acidParamSchema } from '../generators/acid';
import { arpParamSchema } from '../generators/arp';
import { bassParamSchema } from '../generators/bass';
import { chordsParamSchema } from '../generators/chords';
import { droneParamSchema } from '../generators/drone';
import { drumStepTime } from '../generators/drums';
import { resonatorParamSchema } from '../generators/resonator';
import { synthParamSchema } from '../generators/synth';
import type { NumericParams } from '../generators';
import type { ModuleType, ParamSchema, Pattern } from '../core/pattern';
import { chordEventsForModule, drumLaneParams, drumLaneSteps, toggleDrumParams, type RackModule } from '../state/rack';
import { previewMidi } from '../midi/orbit';
import { createOrbitMidi } from '../export/smf';
import { wrap, type OrbitAdapter, type OrbitControl, type OrbitTrack, type OrbitTrackContext } from './core';
import { projectFieldLane, type OrbitFieldSynthesis } from './field';
import { formatChordBars, projectHarmony } from './harmony';
import { midiPitchName, projectMelody, type ProjectMelodyOptions } from './melody';

export const DRUM_LABELS = ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Perc'];

function lanes(pattern: Pattern, names: string[], time: (step: number) => number): OrbitTrack[] {
  return names.map((name, lane) => {
    const length = pattern.laneLengths?.[lane] ?? pattern.lengthSteps;
    const events = pattern.events.filter(note => note.lane === lane);
    const cells = new Set(events.map(note => Math.floor(note.startStep)));
    const steps = Array.from({ length }, (_, step) => ({
      active: cells.has(step), phase: time(step) / length,
    }));
    return { name, length, events, steps };
  });
}

export function controlsFromSchema(schema: ParamSchema, params: NumericParams): OrbitControl[] {
  return schema
    .filter(definition => definition.control !== 'hidden')
    .map(definition => ({
      key: definition.key,
      label: definition.label,
      min: definition.min,
      max: definition.max,
      step: definition.step,
      value: params[definition.key] ?? definition.defaultValue,
      ...(definition.unit ? { unit: definition.unit } : {}),
      ...(definition.options ? { options: definition.options } : {}),
    }));
}

function optionLabel(schema: ParamSchema, key: string, value: number | undefined): string {
  const def = schema.find(entry => entry.key === key);
  const resolved = value ?? def?.defaultValue ?? 0;
  return def?.options?.[resolved] ?? String(resolved);
}

function melodyRangeText(melody: ReturnType<typeof projectMelody>): string {
  return melody.notes.length === 0
    ? 'Silent'
    : melody.minPitch === melody.maxPitch
      ? midiPitchName(melody.minPitch)
      : `${midiPitchName(melody.minPitch)}–${midiPitchName(melody.maxPitch)}`;
}

export function melodyTrack(
  name: string,
  pattern: Pattern,
  options?: { detail?: string; context?: string; projection?: ProjectMelodyOptions },
): OrbitTrack {
  const melody = projectMelody(pattern, options?.projection);
  const rangeText = melodyRangeText(melody);
  const steps = Array.from({ length: melody.length }, (_, step) => {
    const note = melody.notes.find(entry => entry.stepIndex === step);
    return {
      phase: step / melody.length,
      active: note !== undefined,
      ...(note !== undefined ? { value: note.pitchNorm } : {}),
    };
  });
  return {
    name,
    detail: options?.detail ?? `${rangeText} · ${melody.length} steps`,
    ...(options?.context ? { context: options.context } : {}),
    length: melody.length,
    events: melody.notes.map(note => note.event),
    steps,
    melody,
  };
}

const RESONATOR_MATERIALS = ['String', 'Bar', 'Bell', 'Glass'] as const;
const RESONATOR_EXCITERS = ['Pluck', 'Strike', 'Bow'] as const;
const DRONE_BODIES = ['Pure', 'Warm', 'Reed', 'Glass'] as const;

function formatSeconds(seconds: number): string {
  return seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1).replace(/\.0$/u, '');
}

/** Declarative Resonator ring-tail estimate (AD-022): mirrors decay/damper mapping without querying audio nodes. */
function resonatorRingEstimate(sound?: Readonly<RackModule['sound']>): {
  seconds: number;
  material: string;
  exciter: string;
  label: string;
} {
  const p = sound?.params ?? {};
  const decay = Math.max(0, Math.min(100, p.decay ?? 62));
  const damper = Math.max(0, Math.min(100, p.damper ?? 20));
  const t60 = 0.25 * 48 ** (decay / 100);
  const seconds = t60 + (0.08 - t60) * (damper / 100);
  const material = RESONATOR_MATERIALS[Math.max(0, Math.min(RESONATOR_MATERIALS.length - 1, Math.round(p.material ?? 0)))]!;
  const exciter = RESONATOR_EXCITERS[Math.max(0, Math.min(RESONATOR_EXCITERS.length - 1, Math.round(p.exciter ?? 0)))]!;
  return {
    seconds,
    material,
    exciter,
    label: `Ring ~${formatSeconds(seconds)} s · ${exciter} / ${material}`,
  };
}

/** Declarative Drone envelope/glide estimate (AD-016): mirrors SoundState bounds without sampling PCM. */
function droneSynthesisEstimate(sound?: Readonly<RackModule['sound']>): OrbitFieldSynthesis {
  const p = sound?.params ?? {};
  const bodyIdx = Math.max(0, Math.min(DRONE_BODIES.length - 1, Math.round(p.body ?? 1)));
  const body = DRONE_BODIES[bodyIdx]!;
  const attack = Math.max(0, Math.min(100, p.attack ?? 45));
  const release = Math.max(0, Math.min(100, p.release ?? 70));
  const motion = Math.max(0, Math.min(100, p.motion ?? 35));
  const air = Math.max(0, Math.min(100, p.air ?? 12));
  const shimmer = Math.max(0, Math.min(100, p.shimmer ?? 28));
  const attackSeconds = 0.08 + (attack / 100) ** 2 * 5.92;
  const releaseSeconds = 0.4 + (release / 100) ** 2 * 9.6;
  const glideSeconds = 0.06 + (motion / 100) ** 2 * 3.94;
  return {
    body,
    attackSeconds,
    releaseSeconds,
    glideSeconds,
    motion,
    air,
    shimmer,
    summary: `${body} · Attack ~${formatSeconds(attackSeconds)} s · Release tail ~${formatSeconds(releaseSeconds)} s · Glide ~${formatSeconds(glideSeconds)} s`,
  };
}

export const drums: OrbitAdapter = {
  kind: 'rhythm', title: 'Drums', summary: '8 lanes', unit: ['hit', 'hits'],
  hint: 'Tap the outer ring to edit · Drag a hit to move it or the inside to rotate',
  selection: 'outer', playhead: 'shared', solo: true, lengths: [16, 32],
  tracks: (pattern, params) => lanes(pattern, DRUM_LABELS, step => drumStepTime(step, params.swing ?? 0)),
  controls: params => [
    { key: 'swing', label: 'Global swing', min: 0, max: 75, value: params.swing ?? 0, unit: '%' },
  ],
  toggle: toggleDrumParams,
  rotate(module, pattern, lane, amount) {
    const rotated = Array.from(drumLaneSteps(pattern, lane), step => wrap(step + amount, pattern.lengthSteps));
    return drumLaneParams(module, lane, rotated);
  },
  move(module, pattern, lane, from, to) {
    const steps = drumLaneSteps(pattern, lane);
    if (!steps.has(from) || steps.has(to)) return module.params;
    steps.delete(from);
    steps.add(to);
    return drumLaneParams(module, lane, steps);
  },
  midi: {
    import: {
      bars: 2, drumMap: true, preview: previewMidi, grid: '16th grid · Kit dynamics',
      empty: 'Try another drum map or bar range.',
      describe: result => result.count + ' hits · ' + result.ignored + ' skipped',
    },
    export: createOrbitMidi,
  },
};

export const euclid: OrbitAdapter = {
  kind: 'polyrhythm', title: 'Euclid', summary: '3 cycles', unit: ['hit', 'hits'],
  hint: 'Drag a ring to rotate it · Each ring loops independently',
  selection: 'nearest', playhead: 'per-ring', solo: true,
  tracks(pattern, params) {
    return lanes(pattern, ['Ring 1', 'Ring 2', 'Ring 3'], step => step).map((row, i) => ({
      ...row, detail: row.events.length + ' / ' + row.length + ' · Rot ' + (params['rotation' + (i + 1)] ?? 0) % row.length,
    }));
  },
  controls(params, lane, { length }) {
    const steps = 'steps' + (lane + 1);
    const hits = 'hits' + (lane + 1);
    const rotation = 'rotation' + (lane + 1);
    return [
      { key: steps, label: 'Steps', min: 2, max: 16, value: length,
        change: value => ({
          ...params, [steps]: value, [hits]: Math.min(params[hits]!, value), [rotation]: params[rotation]! % value,
        }) },
      { key: hits, label: 'Hits', min: 0, max: length, value: Math.min(params[hits]!, length) },
      { key: rotation, label: 'Rotation', min: 0, max: length - 1, value: params[rotation]! % length },
    ];
  },
  rotate(module, pattern, lane, amount) {
    const key = 'rotation' + (lane + 1);
    const length = pattern.laneLengths?.[lane] ?? pattern.lengthSteps;
    return { ...module.params, [key]: wrap((module.params[key] ?? 0) + amount, length) };
  },
  midi: {
    import: {
      bars: 1, drumMap: false, preview: previewMidi, grid: 'Up to three voices · 16th grid',
      empty: 'Choose a bar with notes.',
      describe: result => result.count + ' hits · ' + result.ignored + ' skipped · ' + result.moved + ' moved by Euclid',
    },
    export: createOrbitMidi,
  },
};

export const acid: OrbitAdapter = {
  kind: 'melody', title: 'Acid', summary: 'Monophonic line', unit: ['note', 'notes'],
  hint: 'Select a note on the ring or strip to inspect pitch, accent and slide',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks: pattern => [melodyTrack('Acid line', pattern)],
  controls: params => controlsFromSchema(acidParamSchema, params),
};

export const bass: OrbitAdapter = {
  kind: 'melody', title: 'Bass', summary: 'Monophonic line', unit: ['note', 'notes'],
  hint: 'Select a note on the ring or strip to inspect pitch, velocity and gate',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks: pattern => [melodyTrack('Bass line', pattern)],
  controls: params => controlsFromSchema(bassParamSchema, params),
};

export const synth: OrbitAdapter = {
  kind: 'melody', title: 'Synth', summary: 'Lead phrase', unit: ['note', 'notes'],
  hint: 'Select a note on the ring or strip to inspect phrase contour, range and duration',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks(pattern, params) {
    const melody = projectMelody(pattern);
    const phrase = optionLabel(synthParamSchema, 'style', params.style);
    const rangeOct = params.range ?? 2;
    const gate = params.gate ?? 70;
    const rangeText = melodyRangeText(melody);
    return [melodyTrack('Synth lead', pattern, {
      detail: `${phrase} · ${rangeText} (${rangeOct} oct) · ${melody.length} steps · Gate ${gate}%`,
    })];
  },
  controls: params => controlsFromSchema(synthParamSchema, params),
};

export const arp: OrbitAdapter = {
  kind: 'melody', title: 'Arp', summary: 'Arpeggio', unit: ['note', 'notes'],
  hint: 'Select a note on the ring or strip to inspect direction, rate, span and gate',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks(pattern, params, context?: OrbitTrackContext) {
    const melody = projectMelody(pattern);
    const direction = optionLabel(arpParamSchema, 'direction', params.direction);
    const rate = optionLabel(arpParamSchema, 'rate', params.rate);
    const span = params.span ?? 2;
    const gate = params.gate ?? 68;
    const followChords = (params.followChords ?? 1) === 1;
    const chordsSource = context?.rackModules?.find(candidate => candidate.type === 'chords');
    const sourceLabel = followChords
      ? chordsSource ? `Following ${chordsSource.name}` : 'No Chords · Key fallback'
      : 'Key chord';
    const rangeText = melodyRangeText(melody);
    return [melodyTrack('Arp pattern', pattern, {
      detail: `${direction} · ${rate} · ${span} oct · Gate ${gate}% · ${rangeText}`,
      context: sourceLabel,
    })];
  },
  controls: params => controlsFromSchema(arpParamSchema, params),
};

export const resonator: OrbitAdapter = {
  kind: 'melody', title: 'Resonator', summary: 'Excitation events', unit: ['excitation', 'excitations'],
  hint: 'Solid arcs show musical gate · Dashed halos show estimated synthesis ring tail',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks(pattern, params, context?: OrbitTrackContext) {
    const ring = resonatorRingEstimate(context?.sound);
    const bpm = context?.bpm ?? 120;
    const projection: ProjectMelodyOptions = {
      synthesisTail: { label: ring.label, seconds: ring.seconds, bpm },
    };
    const melody = projectMelody(pattern, projection);
    const style = optionLabel(resonatorParamSchema, 'style', params.style);
    const gate = params.length ?? 70;
    const rangeText = melodyRangeText(melody);
    const overlapText = melody.maxOverlap > 1 ? ` · Up to ${melody.maxOverlap} voices` : '';
    const detail = `${style} · ${rangeText} · ${melody.length} steps · Gate ${gate}%${overlapText} · Tail ~${formatSeconds(ring.seconds)} s`;
    const contextLabel = context?.engineNotice
      ? 'WASM audio unavailable · Musical & MIDI active'
      : `${ring.exciter} / ${ring.material}`;
    return [melodyTrack('Resonator excitations', pattern, {
      detail,
      context: contextLabel,
      projection,
    })];
  },
  controls: params => controlsFromSchema(resonatorParamSchema, params),
};

export const drone: OrbitAdapter = {
  kind: 'continuous-field', title: 'Drone', summary: 'Continuous field', unit: ['segment', 'segments'],
  hint: 'Concentric rings show sustained voices · Select a ring or span to inspect harmonic evolution',
  selection: 'nearest', playhead: 'shared', solo: true,
  tracks(pattern, params, context?: OrbitTrackContext) {
    const length = Math.max(1, pattern.lengthSteps);
    const stepsPerBar = Math.max(1, pattern.stepsPerBeat) * 4;
    const bars = Math.max(1, Math.round(length / stepsPerBar));
    const maxEventLane = pattern.events.reduce((max, event) => Math.max(max, event.lane ?? 0), -1);
    const voiceCount = Math.max(1, Math.min(4, maxEventLane >= 0 ? maxEventLane + 1 : Math.round(params.voices ?? 3)));
    let minPitch = 127;
    let maxPitch = 0;
    for (const event of pattern.events) {
      if (event.cc !== undefined) continue;
      const pitch = Math.max(0, Math.min(127, Math.round(event.pitch)));
      if (pitch < minPitch) minPitch = pitch;
      if (pitch > maxPitch) maxPitch = pitch;
    }
    if (minPitch > maxPitch) {
      minPitch = 36;
      maxPitch = 60;
    }
    const synthesis = droneSynthesisEstimate(context?.sound);
    const fieldName = optionLabel(droneParamSchema, 'field', params.field);
    const fieldContext = `${fieldName} · ${bars} ${bars === 1 ? 'bar' : 'bars'} (${length} steps) · ${voiceCount} ${voiceCount === 1 ? 'voice' : 'voices'}`;

    return Array.from({ length: voiceCount }, (_, lane): OrbitTrack => {
      const field = projectFieldLane(pattern, lane, { minPitch, maxPitch, synthesis });
      const name = lane === 0 ? 'Anchor' : `Voice ${lane + 1}`;
      const pitches = Array.from(new Set(field.segments.map((segment) => segment.label)));
      const pitchSummary = pitches.length === 0 ? 'Silent' : pitches.join(' → ');
      const motionSummary = field.segments.length === 0
        ? 'Silent'
        : lane === 0 && field.transitionCount === 0
          ? `Uninterrupted · ${bars} ${bars === 1 ? 'bar' : 'bars'}`
          : field.transitionCount === 0
            ? `Steady · ${bars} ${bars === 1 ? 'bar' : 'bars'}`
            : `${field.transitionCount} ${field.transitionCount === 1 ? 'glide' : 'glides'}${field.wrapsPitch ? ' (wraps)' : ''}`;
      const steps = Array.from({ length: bars }, (_, bar) => {
        const barStep = bar * stepsPerBar;
        const segment = field.segments.find((entry) => barStep >= entry.wrappedStartStep - 1e-6 && barStep < entry.rawEndStep - 1e-6);
        return {
          phase: bar / bars,
          active: segment !== undefined,
          ...(segment !== undefined ? { value: segment.pitchNorm } : {}),
        };
      });
      return {
        name,
        detail: `${pitchSummary} · ${motionSummary}`,
        context: fieldContext,
        length,
        events: field.segments.map((segment) => segment.event),
        steps,
        field,
      };
    });
  },
  controls: params => controlsFromSchema(droneParamSchema, params),
};

export const chords: OrbitAdapter = {
  kind: 'harmony', title: 'Chords', summary: 'Harmonic progression', unit: ['chord', 'chords'],
  hint: 'Select a chord on the ring or strip to inspect voices, strum and tonal role',
  selection: 'outer', playhead: 'shared', solo: false,
  tracks(pattern, params, context?: OrbitTrackContext) {
    const chordEvents = context?.module?.type === 'chords' && context.musicalKey
      ? chordEventsForModule(context.module, context.musicalKey)
      : undefined;
    const harmony = projectHarmony(pattern, {
      ...(chordEvents ? { chordEvents } : {}),
      ...(context?.musicalKey ? { musicalKey: context.musicalKey } : {}),
    });
    const qualityName = optionLabel(chordsParamSchema, 'quality', params.quality);
    const strum = Math.round(params.strum ?? 0);
    const rangeText = harmony.chords.length === 0
      ? 'Silent'
      : harmony.minPitch === harmony.maxPitch
        ? midiPitchName(harmony.minPitch)
        : `${midiPitchName(harmony.minPitch)}–${midiPitchName(harmony.maxPitch)}`;
    const spanText = formatChordBars(harmony.length, harmony.stepsPerBeat);

    const rackModules = context?.rackModules ?? [];
    const firstChords = rackModules.find((candidate) => candidate.type === 'chords');
    const isPrimaryChords = !context?.module || !firstChords || firstChords.id === context.module.id;
    const consumers: string[] = [];
    if (isPrimaryChords && rackModules.some((candidate) => candidate.type === 'arp' && (candidate.params.followChords ?? 1) === 1)) {
      consumers.push('Arp');
    }
    if (rackModules.some((candidate) => candidate.type === 'piano')) {
      consumers.push('Piano');
    }
    const contextLabel = consumers.length > 0
      ? `Feeds ${consumers.join(' & ')}`
      : `${qualityName} · ${strum > 0 ? `Strum ${strum}%` : 'Simultaneous'}`;

    const steps = harmony.chords.length > 0
      ? harmony.chords.map((chord) => ({
          phase: chord.startPhase,
          active: true,
          value: chord.midPitchNorm,
        }))
      : [{ phase: 0, active: false }];

    return [{
      name: 'Progression',
      detail: `${harmony.progressionSummary} · ${rangeText} · ${spanText} (${harmony.length} st)`,
      context: contextLabel,
      length: harmony.length,
      events: pattern.events,
      steps,
      harmony,
    }];
  },
  controls: params => controlsFromSchema(chordsParamSchema, params),
};

const registry: Partial<Record<ModuleType, OrbitAdapter>> = { drums, euclid, acid, bass, chords, synth, arp, resonator, drone };
export const orbitAdapter = (type: ModuleType) => registry[type];
