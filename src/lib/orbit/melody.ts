import type { NoteEvent, Pattern } from '../core/pattern';
import { wrap } from './core';

export const PITCH_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

export interface OrbitArcSegment {
  /** Normalized clockwise start phase in [0, 1). */
  start: number;
  /** Normalized clockwise end phase in (0, 1]. */
  end: number;
}

export interface OrbitSynthesisTail {
  /** Declarative summary of the synthesis tail (distinct from musical gate duration). */
  label: string;
  /** Estimated decay/ring duration in seconds after gate end. */
  seconds: number;
  /** Equivalent duration in pattern steps at the current BPM. */
  steps: number;
  /** Normalized clockwise arc span in [0, 1] after each note's gate end. */
  spanPhase: number;
  /** True when the synthesis tail extends past one full loop cycle. */
  exceedsCycle: boolean;
}

export interface OrbitMelodyNote {
  index: number;
  event: NoteEvent;
  pitch: number;
  pitchClass: number;
  octave: number;
  label: string;
  pitchNorm: number;
  startStep: number;
  wrappedStartStep: number;
  stepIndex: number;
  durationSteps: number;
  rawEndStep: number;
  endStep: number;
  startPhase: number;
  spanPhase: number;
  endPhase: number;
  wraps: boolean;
  segments: readonly OrbitArcSegment[];
  tailSegments: readonly OrbitArcSegment[];
  tailWraps: boolean;
  overlapCount: number;
  velocity: number;
  intensity: number;
  accent: boolean;
  slide: boolean;
  slideTo: number | null;
}

export interface OrbitMelodyRest {
  startStep: number;
  durationSteps: number;
  startPhase: number;
  endPhase: number;
}

export interface OrbitOctaveGuide {
  octave: number;
  pitch: number;
  label: string;
  norm: number;
}

export interface OrbitMelodyProjection {
  length: number;
  stepsPerBeat: number;
  notes: readonly OrbitMelodyNote[];
  rests: readonly OrbitMelodyRest[];
  silentSteps: number;
  minPitch: number;
  maxPitch: number;
  minOctave: number;
  maxOctave: number;
  accentCount: number;
  slideCount: number;
  maxOverlap: number;
  synthesisTail: OrbitSynthesisTail | null;
  guides: readonly OrbitOctaveGuide[];
}

export interface ProjectMelodyOptions {
  synthesisTail?: {
    label: string;
    seconds: number;
    bpm: number;
  } | null;
}

const EPSILON = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function midiOctave(pitch: number): number {
  const clamped = clamp(Math.round(pitch), 0, 127);
  return Math.floor(clamped / 12) - 1;
}

export function midiPitchName(pitch: number): string {
  const clamped = clamp(Math.round(pitch), 0, 127);
  return `${PITCH_NAMES[clamped % 12]!}${Math.floor(clamped / 12) - 1}`;
}

export function formatStepNumber(step: number): string {
  const oneBased = step + 1;
  const rounded = Math.round(oneBased * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatDurationSteps(durationSteps: number): string {
  const rounded = Math.round(durationSteps * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/u, '');
}

export function arcSegments(startPhase: number, spanPhase: number): OrbitArcSegment[] {
  if (spanPhase <= EPSILON) return [];
  if (spanPhase >= 1 - EPSILON) {
    return startPhase > EPSILON
      ? [{ start: startPhase, end: 1 }, { start: 0, end: startPhase }]
      : [{ start: 0, end: 1 }];
  }
  const end = startPhase + spanPhase;
  if (end > 1 + EPSILON) {
    return [
      { start: startPhase, end: 1 },
      { start: 0, end: Math.min(startPhase, end - 1) },
    ];
  }
  return [{ start: startPhase, end: Math.min(1, end) }];
}

function computeRests(length: number, notes: readonly OrbitMelodyNote[]): OrbitMelodyRest[] {
  if (notes.length === 0) {
    return [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }];
  }
  const covered: Array<[number, number]> = [];
  for (const note of notes) {
    if (note.durationSteps <= EPSILON) continue;
    if (note.durationSteps >= length - EPSILON) {
      return [];
    }
    if (note.wraps) {
      covered.push([note.wrappedStartStep, length]);
      if (note.endStep > EPSILON) covered.push([0, note.endStep]);
    } else {
      covered.push([note.wrappedStartStep, Math.min(length, note.rawEndStep)]);
    }
  }
  if (covered.length === 0) {
    return [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }];
  }
  covered.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const interval of covered) {
    const previous = merged.at(-1);
    if (!previous || interval[0] > previous[1] + EPSILON) {
      merged.push([interval[0], interval[1]]);
    } else if (interval[1] > previous[1]) {
      previous[1] = interval[1];
    }
  }
  const rests: OrbitMelodyRest[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor + EPSILON) {
      rests.push({
        startStep: cursor,
        durationSteps: start - cursor,
        startPhase: cursor / length,
        endPhase: start / length,
      });
    }
    cursor = Math.max(cursor, end);
  }
  if (length > cursor + EPSILON) {
    rests.push({
      startStep: cursor,
      durationSteps: length - cursor,
      startPhase: cursor / length,
      endPhase: 1,
    });
  }
  return rests;
}

function noteSoundsAt(note: OrbitMelodyNote, phase: number, length: number): boolean {
  if (note.durationSteps <= EPSILON) return false;
  if (note.durationSteps >= length - EPSILON) return true;
  return note.wraps
    ? phase >= note.wrappedStartStep - EPSILON || phase < note.endStep - EPSILON
    : phase >= note.wrappedStartStep - EPSILON && phase < note.rawEndStep - EPSILON;
}

export function projectMelody(pattern: Pattern, options?: ProjectMelodyOptions): OrbitMelodyProjection {
  const length = Math.max(1, pattern.lengthSteps);
  const stepsPerBeat = Math.max(1, pattern.stepsPerBeat);
  const noteEvents = pattern.events
    .filter((event) => event.cc === undefined)
    .sort((left, right) => left.startStep - right.startStep || left.pitch - right.pitch);

  const tailInput = options?.synthesisTail;
  let synthesisTail: OrbitSynthesisTail | null = null;
  if (tailInput && Number.isFinite(tailInput.seconds) && tailInput.seconds > EPSILON && Number.isFinite(tailInput.bpm) && tailInput.bpm > 0) {
    const tailSteps = tailInput.seconds * (tailInput.bpm / 60) * stepsPerBeat;
    synthesisTail = {
      label: tailInput.label,
      seconds: tailInput.seconds,
      steps: tailSteps,
      spanPhase: clamp(tailSteps / length, 0, 1),
      exceedsCycle: tailSteps > length + EPSILON,
    };
  }

  if (noteEvents.length === 0) {
    return {
      length,
      stepsPerBeat,
      notes: [],
      rests: [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }],
      silentSteps: length,
      minPitch: 36,
      maxPitch: 60,
      minOctave: 2,
      maxOctave: 4,
      accentCount: 0,
      slideCount: 0,
      maxOverlap: 0,
      synthesisTail,
      guides: [],
    };
  }

  let minPitch = 127;
  let maxPitch = 0;
  for (const event of noteEvents) {
    const pitch = clamp(Math.round(event.pitch), 0, 127);
    if (pitch < minPitch) minPitch = pitch;
    if (pitch > maxPitch) maxPitch = pitch;
  }
  const span = maxPitch - minPitch;
  const minOctave = midiOctave(minPitch);
  const maxOctave = midiOctave(maxPitch);

  const notes: OrbitMelodyNote[] = noteEvents.map((event, index) => {
    const pitch = clamp(Math.round(event.pitch), 0, 127);
    const wrappedStartStep = wrap(event.startStep, length);
    const stepIndex = Math.min(length - 1, Math.floor(wrappedStartStep));
    const durationSteps = Math.max(0, event.durationSteps);
    const rawEndStep = wrappedStartStep + durationSteps;
    const wraps = durationSteps > EPSILON && rawEndStep > length + EPSILON;
    const endStep = wrap(rawEndStep, length);
    const startPhase = wrappedStartStep / length;
    const spanPhase = clamp(durationSteps / length, 0, 1);
    const endPhase = endStep / length;
    const velocity = clamp(Math.round(event.velocity), 0, 127);
    const tailSegments = synthesisTail ? arcSegments(endPhase, synthesisTail.spanPhase) : [];
    const tailWraps = synthesisTail !== null
      && synthesisTail.spanPhase > EPSILON
      && (wraps || rawEndStep + synthesisTail.steps > length + EPSILON);
    return {
      index,
      event,
      pitch,
      pitchClass: pitch % 12,
      octave: midiOctave(pitch),
      label: midiPitchName(pitch),
      pitchNorm: span === 0 ? 0.5 : (pitch - minPitch) / span,
      startStep: event.startStep,
      wrappedStartStep,
      stepIndex,
      durationSteps,
      rawEndStep,
      endStep,
      startPhase,
      spanPhase,
      endPhase,
      wraps,
      segments: arcSegments(startPhase, spanPhase),
      tailSegments,
      tailWraps,
      overlapCount: 1,
      velocity,
      intensity: velocity / 127,
      accent: event.accent === true,
      slide: event.slide === true,
      slideTo: null,
    };
  });

  let maxOverlap = 0;
  for (const note of notes) {
    let overlap = 0;
    for (const candidate of notes) {
      if (noteSoundsAt(candidate, note.wrappedStartStep, length)) overlap += 1;
    }
    note.overlapCount = Math.max(1, overlap);
    if (note.overlapCount > maxOverlap) maxOverlap = note.overlapCount;
  }

  if (notes.length > 1) {
    for (let i = 0; i < notes.length; i++) {
      const current = notes[i]!;
      if (!current.slide) continue;
      const nextIndex = (i + 1) % notes.length;
      const next = notes[nextIndex]!;
      const gap = nextIndex > i
        ? next.wrappedStartStep - current.wrappedStartStep
        : (length - current.wrappedStartStep) + next.wrappedStartStep;
      if (gap > EPSILON && current.durationSteps >= gap - 1e-6) {
        current.slideTo = nextIndex;
      }
    }
  }

  const occupiedSteps = new Set(notes.map((note) => note.stepIndex));
  const guides: OrbitOctaveGuide[] = [];
  for (let octave = minOctave; octave <= maxOctave + 1; octave++) {
    const pitch = (octave + 1) * 12;
    if (pitch < minPitch || pitch > maxPitch) continue;
    guides.push({
      octave,
      pitch,
      label: `C${octave}`,
      norm: span === 0 ? 0.5 : (pitch - minPitch) / span,
    });
  }

  return {
    length,
    stepsPerBeat,
    notes,
    rests: computeRests(length, notes),
    silentSteps: Math.max(0, length - occupiedSteps.size),
    minPitch,
    maxPitch,
    minOctave,
    maxOctave,
    accentCount: notes.filter((note) => note.accent).length,
    slideCount: notes.filter((note) => note.slide).length,
    maxOverlap,
    synthesisTail,
    guides,
  };
}

export function activeMelodyNoteIndices(melody: OrbitMelodyProjection, position: number | null): number[] {
  if (position === null || melody.notes.length === 0) return [];
  const phase = wrap(position, melody.length);
  const active: number[] = [];
  for (const note of melody.notes) {
    if (noteSoundsAt(note, phase, melody.length)) active.push(note.index);
  }
  return active;
}

export function activeMelodyNoteIndex(melody: OrbitMelodyProjection, position: number | null): number {
  if (position === null || melody.notes.length === 0) return -1;
  const phase = wrap(position, melody.length);
  let bestIndex = -1;
  let bestElapsed = Infinity;
  for (const note of melody.notes) {
    if (!noteSoundsAt(note, phase, melody.length)) continue;
    const elapsed = wrap(phase - note.wrappedStartStep, melody.length);
    if (elapsed < bestElapsed) {
      bestElapsed = elapsed;
      bestIndex = note.index;
    }
  }
  return bestIndex;
}
