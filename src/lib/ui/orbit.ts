import { drumStepTime } from '../generators/drums';
import type { Pattern } from '../core/pattern';
import type { NumericParams } from '../generators';
import { drumLaneParams, drumLaneSteps, type RackModule } from '../state/rack';

export const DRUM_LABELS = ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Perc'];
export const RING_LABELS = ['Ring 1', 'Ring 2', 'Ring 3'];

export function wrap(value: number, length: number): number {
  return ((value % length) + length) % length;
}

export function rotateLane(module: RackModule, pattern: Pattern, lane: number, amount: number): NumericParams {
  const length = pattern.laneLengths?.[lane] ?? pattern.lengthSteps;
  if (module.type === 'euclid') {
    const key = 'rotation' + (lane + 1);
    return { ...module.params, [key]: wrap((module.params[key] ?? 0) + amount, length) };
  }
  const rotated = Array.from(drumLaneSteps(pattern, lane), step => wrap(step + amount, length));
  return drumLaneParams(module, lane, rotated);
}

export function moveHit(module: RackModule, pattern: Pattern, lane: number, from: number, to: number): NumericParams {
  const steps = drumLaneSteps(pattern, lane);
  if (!steps.has(from) || steps.has(to)) return module.params;
  steps.delete(from);
  steps.add(to);
  return drumLaneParams(module, lane, steps);
}

export function orbitTracks(pattern: Pattern, drums: boolean, swing: number) {
  const names = drums ? DRUM_LABELS : RING_LABELS;
  return names.map((name, lane) => {
    const length = pattern.laneLengths?.[lane] ?? pattern.lengthSteps;
    const hits = pattern.events.filter(note => note.lane === lane).map(note => note.startStep);
    const cells = new Set(hits.map(Math.floor));
    const steps = Array.from({ length }, (_, step) => {
      return { active: cells.has(step), phase: (drums ? drumStepTime(step, swing) : step) / length };
    });
    return { name, length, hits, steps };
  });
}

export type OrbitTrack = ReturnType<typeof orbitTracks>[number];

export function nearestStep(phase: number, track: OrbitTrack): number {
  let nearest = 0;
  let distance = Infinity;
  track.steps.forEach((step, index) => {
    const delta = Math.abs(wrap(step.phase - phase + 0.5, 1) - 0.5);
    if (delta < distance) {
      nearest = index;
      distance = delta;
    }
  });
  return nearest;
}
