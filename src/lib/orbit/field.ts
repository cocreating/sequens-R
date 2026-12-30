import type { NoteEvent, Pattern } from '../core/pattern';
import { wrap } from './core';
import { arcSegments, midiOctave, midiPitchName, type OrbitArcSegment } from './melody';

export interface OrbitFieldSynthesis {
  summary: string;
  body: string;
  attackSeconds: number;
  releaseSeconds: number;
  glideSeconds: number;
  motion: number;
  air: number;
  shimmer: number;
}

export interface OrbitFieldSegment {
  index: number;
  lane: number;
  event: NoteEvent;
  pitch: number;
  octave: number;
  label: string;
  pitchNorm: number;
  startStep: number;
  wrappedStartStep: number;
  durationSteps: number;
  rawEndStep: number;
  endStep: number;
  startBar: number;
  endBar: number;
  durationBars: number;
  durationBeats: number;
  startPhase: number;
  spanPhase: number;
  endPhase: number;
  wraps: boolean;
  segments: readonly OrbitArcSegment[];
  velocity: number;
  intensity: number;
  isAnchor: boolean;
  glidesFrom: string | null;
  glidesTo: string | null;
  wrapsToDifferentPitch: boolean;
}

export interface OrbitFieldProjection {
  lane: number;
  isAnchor: boolean;
  length: number;
  stepsPerBeat: number;
  bars: number;
  segments: readonly OrbitFieldSegment[];
  transitionCount: number;
  wrapsPitch: boolean;
  minPitch: number;
  maxPitch: number;
  synthesis: OrbitFieldSynthesis | null;
}

export interface OrbitFieldStackEntry {
  lane: number;
  name: string;
  segment: OrbitFieldSegment;
}

const EPSILON = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function segmentSoundsAt(segment: OrbitFieldSegment, phase: number, length: number): boolean {
  if (segment.durationSteps <= EPSILON) return false;
  if (segment.durationSteps >= length - EPSILON) return true;
  return segment.wraps
    ? phase >= segment.wrappedStartStep - EPSILON || phase < segment.endStep - EPSILON
    : phase >= segment.wrappedStartStep - EPSILON && phase < segment.rawEndStep - EPSILON;
}

export function projectFieldLane(
  pattern: Pattern,
  lane: number,
  options?: {
    minPitch?: number;
    maxPitch?: number;
    synthesis?: OrbitFieldSynthesis | null;
  },
): OrbitFieldProjection {
  const length = Math.max(1, pattern.lengthSteps);
  const stepsPerBeat = Math.max(1, pattern.stepsPerBeat);
  const stepsPerBar = stepsPerBeat * 4;
  const bars = Math.max(1, Math.round(length / stepsPerBar));
  const laneEvents = pattern.events
    .filter((event) => event.cc === undefined && (event.lane ?? 0) === lane)
    .sort((left, right) => left.startStep - right.startStep || left.pitch - right.pitch);

  const synthesis = options?.synthesis ?? null;

  if (laneEvents.length === 0) {
    return {
      lane,
      isAnchor: lane === 0,
      length,
      stepsPerBeat,
      bars,
      segments: [],
      transitionCount: 0,
      wrapsPitch: false,
      minPitch: options?.minPitch ?? 36,
      maxPitch: options?.maxPitch ?? 60,
      synthesis,
    };
  }

  let localMin = 127;
  let localMax = 0;
  for (const event of laneEvents) {
    const pitch = clamp(Math.round(event.pitch), 0, 127);
    if (pitch < localMin) localMin = pitch;
    if (pitch > localMax) localMax = pitch;
  }
  const minPitch = options?.minPitch ?? localMin;
  const maxPitch = options?.maxPitch ?? localMax;
  const span = maxPitch - minPitch;

  const segments: OrbitFieldSegment[] = laneEvents.map((event, index) => {
    const pitch = clamp(Math.round(event.pitch), 0, 127);
    const wrappedStartStep = wrap(event.startStep, length);
    const durationSteps = Math.max(0, event.durationSteps);
    const rawEndStep = wrappedStartStep + durationSteps;
    const wraps = durationSteps > EPSILON && rawEndStep > length + EPSILON;
    const endStep = wraps ? wrap(rawEndStep, length) : Math.min(length, rawEndStep);
    const startPhase = wrappedStartStep / length;
    const spanPhase = clamp(durationSteps / length, 0, 1);
    const endPhase = wraps ? endStep / length : clamp(rawEndStep / length, 0, 1);
    const startBar = Math.floor(wrappedStartStep / stepsPerBar) + 1;
    const durationBars = Math.round((durationSteps / stepsPerBar) * 100) / 100;
    const endBar = wraps
      ? Math.max(1, Math.ceil(endStep / stepsPerBar))
      : Math.max(startBar, Math.ceil((Math.min(length, rawEndStep) - EPSILON) / stepsPerBar));
    const velocity = clamp(Math.round(event.velocity), 0, 127);
    return {
      index,
      lane,
      event,
      pitch,
      octave: midiOctave(pitch),
      label: midiPitchName(pitch),
      pitchNorm: span === 0 ? 0.5 : clamp((pitch - minPitch) / span, 0, 1),
      startStep: event.startStep,
      wrappedStartStep,
      durationSteps,
      rawEndStep,
      endStep,
      startBar,
      endBar,
      durationBars,
      durationBeats: Math.round((durationSteps / stepsPerBeat) * 100) / 100,
      startPhase,
      spanPhase,
      endPhase,
      wraps,
      segments: arcSegments(startPhase, spanPhase),
      velocity,
      intensity: velocity / 127,
      isAnchor: lane === 0,
      glidesFrom: null,
      glidesTo: null,
      wrapsToDifferentPitch: false,
    };
  });

  let transitionCount = 0;
  let wrapsPitch = false;

  if (segments.length > 1) {
    for (let i = 1; i < segments.length; i++) {
      const prev = segments[i - 1]!;
      const curr = segments[i]!;
      if (curr.pitch !== prev.pitch) {
        curr.glidesFrom = prev.label;
        prev.glidesTo = curr.label;
        transitionCount += 1;
      }
    }
    const first = segments[0]!;
    const last = segments[segments.length - 1]!;
    if (last.pitch !== first.pitch) {
      wrapsPitch = true;
      last.wrapsToDifferentPitch = true;
      last.glidesTo = first.label;
      first.glidesFrom = last.label;
      transitionCount += 1;
    }
  }

  return {
    lane,
    isAnchor: lane === 0,
    length,
    stepsPerBeat,
    bars,
    segments,
    transitionCount,
    wrapsPitch,
    minPitch: localMin,
    maxPitch: localMax,
    synthesis,
  };
}

export function activeFieldSegmentIndex(field: OrbitFieldProjection, position: number | null): number {
  if (position === null || field.segments.length === 0) return -1;
  const phase = wrap(position, field.length);
  for (let i = field.segments.length - 1; i >= 0; i--) {
    if (segmentSoundsAt(field.segments[i]!, phase, field.length)) return i;
  }
  return -1;
}

export function harmonicStackAt(
  tracks: readonly { name: string; field?: OrbitFieldProjection }[],
  step: number,
): OrbitFieldStackEntry[] {
  const stack: OrbitFieldStackEntry[] = [];
  for (const track of tracks) {
    if (!track.field) continue;
    const index = activeFieldSegmentIndex(track.field, step);
    const segment = index >= 0 ? track.field.segments[index] : undefined;
    if (segment) {
      stack.push({ lane: track.field.lane, name: track.name, segment });
    }
  }
  return stack;
}

export function formatBarSpan(segment: Pick<OrbitFieldSegment, 'startBar' | 'endBar' | 'wraps'>): string {
  if (segment.wraps) return `Bar ${segment.startBar} → ${segment.endBar} (wraps)`;
  return segment.startBar === segment.endBar
    ? `Bar ${segment.startBar}`
    : `Bars ${segment.startBar}–${segment.endBar}`;
}
