import type { Generator, MusicalContext, NoteEvent, ParamSchema, Pattern } from '../core/pattern';
import { sfc32 } from '../core/rng';
import { SCALE_INTERVALS } from '../core/theory/scales';
import { melodicPitch, mutationSeed, sortedPattern } from './shared';

/** Resonator (AD-022): sparse, key-aware note fields for physically modelled strings, bars, bells and
 * glass. Every event is an ordinary NoteEvent, so Web MIDI, SMF and links treat it like any melody. */
export interface ResonatorParams {
  style: number;
  steps: number;
  density: number;
  octave: number;
  range: number;
  length: number;
  dynamics: number;
}

export const RESONATOR_STYLES = ['Rain', 'Pulse', 'Chime', 'Strum'] as const;

export const resonatorParamSchema: ParamSchema = [
  { key: 'style', defaultValue: 0, min: 0, max: 3, step: 1, label: 'Style', options: RESONATOR_STYLES },
  { key: 'steps', defaultValue: 32, min: 8, max: 64, step: 8, label: 'Steps', control: 'stepper' },
  { key: 'density', defaultValue: 40, min: 0, max: 100, step: 1, label: 'Density', unit: '%', control: 'knob' },
  { key: 'octave', defaultValue: 4, min: 2, max: 6, step: 1, label: 'Octave', control: 'stepper' },
  { key: 'range', defaultValue: 2, min: 1, max: 3, step: 1, label: 'Range', unit: 'oct', control: 'stepper' },
  { key: 'length', defaultValue: 70, min: 10, max: 100, step: 1, label: 'Gate', unit: '%', control: 'knob' },
  { key: 'dynamics', defaultValue: 45, min: 0, max: 100, step: 1, label: 'Dynamics', unit: '%', control: 'knob' },
];

/** Degrees of the scale's I, IV, V and vi chords (0-based), used by Chime and Strum. */
const CHORD_ROOTS = [0, 3, 4, 5] as const;

function noteAt(context: MusicalContext, degree: number, params: ResonatorParams, scaleLength: number): number {
  const lift = Math.floor(degree / scaleLength);
  return melodicPitch(context, degree - lift * scaleLength, params.octave + lift);
}

function velocity(random: () => number, params: ResonatorParams, emphasis: number): number {
  const spread = params.dynamics / 100;
  return Math.max(1, Math.min(127, Math.round(84 + emphasis - spread * 46 + random() * spread * 60)));
}

function duration(params: ResonatorParams, start: number, lengthSteps: number, scale = 1): number {
  const steps = (1 + params.length / 100 * 7) * scale;
  return Math.max(0.25, Math.min(lengthSteps - start, Math.round(steps * 4) / 4));
}

function generateResonatorPattern(seed: number, params: ResonatorParams, context: MusicalContext): Pattern {
  const random = sfc32(seed);
  const scaleLength = SCALE_INTERVALS[context.key.scale].length;
  const top = Math.max(1, scaleLength * params.range - 1);
  const chance = params.density / 100;
  const events: NoteEvent[] = [];
  const push = (step: number, degree: number, emphasis: number, scale = 1) => {
    if (step >= params.steps) return;
    const clamped = Math.max(0, Math.min(top, degree));
    events.push({ startStep: step, durationSteps: duration(params, step, params.steps, scale), pitch: noteAt(context, clamped, params, scaleLength), velocity: velocity(random, params, emphasis) });
  };

  if (params.style === 0) {
    // Rain: scattered single notes anywhere in range, an anchor on the first step.
    push(0, 0, 10);
    for (let step = 1; step < params.steps; step += 1) {
      if (random() < chance * 0.45) push(step, Math.floor(random() * (top + 1)), 0);
    }
  } else if (params.style === 1) {
    // Pulse: a steady beat whose pitch wanders by step; denser settings halve the spacing.
    const spacing = chance > 0.6 ? 2 : 4;
    let degree = 0;
    for (let step = 0; step < params.steps; step += spacing) {
      if (step > 0 && random() > 0.35 + chance * 0.65) continue;
      push(step, degree, step % 16 === 0 ? 12 : 0, spacing / 4);
      degree = Math.max(0, Math.min(top, degree + (random() < 0.5 ? -1 : 1) * (random() < 0.3 ? 2 : 1)));
    }
  } else if (params.style === 2) {
    // Chime: cascades of chord tones falling or rising from each bar or half bar.
    for (let start = 0; start < params.steps; start += 8) {
      if (start > 0 && random() > 0.3 + chance * 0.7) continue;
      const root = CHORD_ROOTS[Math.floor(random() * CHORD_ROOTS.length)]!;
      const tones = [0, 2, 4, 7].map((offset) => root + offset);
      const falling = random() < 0.6;
      const count = 2 + Math.round(chance * 3);
      for (let index = 0; index < count; index += 1) {
        const tone = tones[falling ? tones.length - 1 - (index % tones.length) : index % tones.length]!;
        push(start + index, tone + scaleLength * Math.floor(index / tones.length), index === 0 ? 10 : -index * 3);
      }
    }
  } else {
    // Strum: three or four chord tones rolled over consecutive steps.
    const spacing = chance > 0.55 ? 4 : 8;
    for (let start = 0; start < params.steps; start += spacing) {
      if (start > 0 && random() > 0.4 + chance * 0.6) continue;
      const root = start === 0 ? 0 : CHORD_ROOTS[Math.floor(random() * CHORD_ROOTS.length)]!;
      const voices = random() < 0.5 ? 3 : 4;
      for (let index = 0; index < voices; index += 1) push(start + index, root + index * 2, index === 0 ? 8 : 0, 1.5);
    }
  }
  return sortedPattern(params.steps, events);
}

function mutateResonatorPattern(base: Pattern, seed: number, intensity: 1 | 2 | 3 | 4, params: ResonatorParams, context: MusicalContext): Pattern {
  const candidate = generateResonatorPattern(mutationSeed(seed, intensity), params, context);
  if (intensity === 4 || base.lengthSteps !== candidate.lengthSteps || base.events.length < 2 || candidate.events.length === 0) return candidate;
  // Lower intensities keep the anchor (first event) and re-pitch or replace a few others.
  const events = base.events.map((event) => ({ ...event }));
  const random = sfc32((seed ^ 0x2e50_4a70 ^ intensity) >>> 0);
  const changes = Math.min(events.length - 1, intensity === 3 ? events.length - 1 : intensity * 2);
  const used = new Set<number>();
  for (let count = 0; count < changes; count += 1) {
    let index = 1 + Math.floor(random() * (events.length - 1));
    while (used.has(index) && used.size < events.length - 1) index = 1 + (index % (events.length - 1));
    used.add(index);
    const source = candidate.events[Math.floor(random() * candidate.events.length)]!;
    events[index] = intensity === 1 ? { ...events[index]!, pitch: source.pitch } : { ...events[index]!, pitch: source.pitch, velocity: source.velocity };
  }
  return sortedPattern(base.lengthSteps, events);
}

export const resonatorGenerator: Generator<ResonatorParams> = {
  id: 'resonator',
  defaults: { style: 0, steps: 32, density: 40, octave: 4, range: 2, length: 70, dynamics: 45 },
  paramSchema: resonatorParamSchema,
  generate: generateResonatorPattern,
  mutate: mutateResonatorPattern,
};
