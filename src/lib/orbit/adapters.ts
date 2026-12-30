import { acidParamSchema } from '../generators/acid';
import { arpParamSchema } from '../generators/arp';
import { bassParamSchema } from '../generators/bass';
import { drumStepTime } from '../generators/drums';
import { synthParamSchema } from '../generators/synth';
import type { NumericParams } from '../generators';
import type { ModuleType, ParamSchema, Pattern } from '../core/pattern';
import { drumLaneParams, drumLaneSteps, toggleDrumParams } from '../state/rack';
import { previewMidi } from '../midi/orbit';
import { createOrbitMidi } from '../export/smf';
import { wrap, type OrbitAdapter, type OrbitControl, type OrbitTrack, type OrbitTrackContext } from './core';
import { midiPitchName, projectMelody } from './melody';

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
  options?: { detail?: string; context?: string },
): OrbitTrack {
  const melody = projectMelody(pattern);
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

const registry: Partial<Record<ModuleType, OrbitAdapter>> = { drums, euclid, acid, bass, synth, arp };
export const orbitAdapter = (type: ModuleType) => registry[type];
