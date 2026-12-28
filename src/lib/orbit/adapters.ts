import { drumStepTime } from '../generators/drums';
import type { ModuleType, Pattern } from '../core/pattern';
import { drumLaneParams, drumLaneSteps, toggleDrumParams } from '../state/rack';
import { previewMidi } from '../midi/orbit';
import { createOrbitMidi } from '../export/smf';
import { wrap, type OrbitAdapter, type OrbitTrack } from './core';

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

export const drums: OrbitAdapter = {
  kind: 'rhythm', title: 'Drums', summary: '8 lanes',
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
  kind: 'polyrhythm', title: 'Euclid', summary: '3 cycles',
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

const registry: Partial<Record<ModuleType, OrbitAdapter>> = { drums, euclid };
export const orbitAdapter = (type: ModuleType) => registry[type];
