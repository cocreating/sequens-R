import type { ChordEvent, MusicalKey, NoteEvent, Pattern } from '../core/pattern';
import { SCALE_INTERVALS } from '../core/theory/scales';
import { wrap } from './core';
import {
  arcSegments,
  midiOctave,
  midiPitchName,
  PITCH_NAMES,
  type OrbitArcSegment,
  type OrbitOctaveGuide,
} from './melody';

export interface OrbitHarmonyVoice {
  index: number;
  event: NoteEvent;
  pitch: number;
  pitchClass: number;
  octave: number;
  label: string;
  pitchNorm: number;
  startStep: number;
  wrappedStartStep: number;
  strumOffsetSteps: number;
  durationSteps: number;
  rawEndStep: number;
  endStep: number;
  startPhase: number;
  spanPhase: number;
  endPhase: number;
  wraps: boolean;
  segments: readonly OrbitArcSegment[];
  velocity: number;
  intensity: number;
  diatonic: boolean;
}

export interface OrbitHarmonyChord {
  index: number;
  startStep: number;
  wrappedStartStep: number;
  durationSteps: number;
  rawEndStep: number;
  endStep: number;
  startPhase: number;
  spanPhase: number;
  endPhase: number;
  wraps: boolean;
  segments: readonly OrbitArcSegment[];
  voices: readonly OrbitHarmonyVoice[];
  rootPitchClass: number;
  bassPitchClass: number;
  symbol: string;
  qualityLabel: string;
  roman: string | null;
  inversion: number;
  inversionLabel: string | null;
  strumSpanSteps: number;
  isStrummed: boolean;
  diatonic: boolean;
  minPitch: number;
  maxPitch: number;
  midPitchNorm: number;
}

export interface OrbitHarmonyRest {
  startStep: number;
  durationSteps: number;
  startPhase: number;
  endPhase: number;
}

export interface OrbitHarmonyProjection {
  length: number;
  stepsPerBeat: number;
  bars: number;
  chords: readonly OrbitHarmonyChord[];
  rests: readonly OrbitHarmonyRest[];
  totalVoices: number;
  minVoiceCount: number;
  maxVoiceCount: number;
  maxStrumSpanSteps: number;
  hasStrum: boolean;
  hasInversions: boolean;
  minPitch: number;
  maxPitch: number;
  minOctave: number;
  maxOctave: number;
  guides: readonly OrbitOctaveGuide[];
  progressionSummary: string;
}

export interface ProjectHarmonyOptions {
  /** Authoritative chord windows from the existing harmonic context (e.g. chordEventsForModule). */
  chordEvents?: readonly ChordEvent[];
  /** Active project key for tonal degree / Roman numeral analysis. */
  musicalKey?: MusicalKey;
  /** Optional fallback window in steps for grouping strummed voices when chordEvents is omitted. */
  groupWindowSteps?: number;
}

interface ChordTemplate {
  intervals: readonly number[];
  suffix: string;
  label: string;
  caseStyle: 'upper' | 'lower';
  romanSuffix?: string;
}

const CHORD_TEMPLATES: readonly ChordTemplate[] = [
  // Triads & suspended
  { intervals: [0, 4, 7], suffix: '', label: 'Major', caseStyle: 'upper' },
  { intervals: [0, 3, 7], suffix: 'm', label: 'Minor', caseStyle: 'lower' },
  { intervals: [0, 3, 6], suffix: '°', label: 'Dim', caseStyle: 'lower', romanSuffix: '°' },
  { intervals: [0, 4, 8], suffix: '+', label: 'Aug', caseStyle: 'upper', romanSuffix: '+' },
  { intervals: [0, 2, 7], suffix: 'sus2', label: 'Sus 2', caseStyle: 'upper' },
  { intervals: [0, 5, 7], suffix: 'sus4', label: 'Sus 4', caseStyle: 'upper' },
  // Sevenths
  { intervals: [0, 4, 7, 11], suffix: 'maj7', label: 'Maj 7', caseStyle: 'upper' },
  { intervals: [0, 4, 7, 10], suffix: '7', label: 'Dom 7', caseStyle: 'upper' },
  { intervals: [0, 3, 7, 10], suffix: 'm7', label: 'Min 7', caseStyle: 'lower' },
  { intervals: [0, 3, 6, 10], suffix: 'ø7', label: 'Half-dim 7', caseStyle: 'lower', romanSuffix: 'ø' },
  { intervals: [0, 3, 6, 9], suffix: '°7', label: 'Dim 7', caseStyle: 'lower', romanSuffix: '°' },
  { intervals: [0, 3, 7, 11], suffix: 'mMaj7', label: 'Min-maj 7', caseStyle: 'lower' },
  { intervals: [0, 4, 8, 11], suffix: 'maj7♯5', label: 'Aug maj 7', caseStyle: 'upper', romanSuffix: '+' },
  { intervals: [0, 2, 4, 7], suffix: 'add9', label: 'Add 9', caseStyle: 'upper' },
  { intervals: [0, 2, 3, 7], suffix: 'm(add9)', label: 'Min add 9', caseStyle: 'lower' },
  // Ninths
  { intervals: [0, 2, 4, 7, 11], suffix: 'maj9', label: 'Maj 9', caseStyle: 'upper' },
  { intervals: [0, 2, 4, 7, 10], suffix: '9', label: 'Dom 9', caseStyle: 'upper' },
  { intervals: [0, 2, 3, 7, 10], suffix: 'm9', label: 'Min 9', caseStyle: 'lower' },
  { intervals: [0, 1, 3, 7, 10], suffix: 'm7♭9', label: 'Min 7♭9', caseStyle: 'lower' },
  { intervals: [0, 2, 3, 6, 10], suffix: 'ø9', label: 'Half-dim 9', caseStyle: 'lower', romanSuffix: 'ø' },
  { intervals: [0, 1, 3, 6, 10], suffix: 'ø♭9', label: 'Half-dim ♭9', caseStyle: 'lower', romanSuffix: 'ø' },
  { intervals: [0, 2, 3, 7, 11], suffix: 'mMaj9', label: 'Min-maj 9', caseStyle: 'lower' },
  { intervals: [0, 1, 4, 7, 10], suffix: '7♭9', label: 'Dom 7♭9', caseStyle: 'upper' },
  { intervals: [0, 2, 4, 8, 11], suffix: 'maj9♯5', label: 'Aug maj 9', caseStyle: 'upper', romanSuffix: '+' },
];

const ROMAN_UPPER = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'] as const;
const ROMAN_LOWER = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'] as const;
const INVERSION_LABELS = ['', '1st inv', '2nd inv', '3rd inv', '4th inv'] as const;
const EPSILON = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function intervalsMatch(actual: readonly number[], template: readonly number[]): boolean {
  if (actual.length !== template.length) return false;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== template[i]) return false;
  }
  return true;
}

function romanNumeralFor(
  rootPitchClass: number,
  caseStyle: 'upper' | 'lower',
  romanSuffix: string,
  musicalKey?: MusicalKey,
): string | null {
  if (!musicalKey) return null;
  const intervals = SCALE_INTERVALS[musicalKey.scale];
  const rel = ((rootPitchClass - musicalKey.root) % 12 + 12) % 12;
  const degreeIndex = intervals.indexOf(rel);
  if (degreeIndex < 0) return null;
  const numerals = caseStyle === 'lower' ? ROMAN_LOWER : ROMAN_UPPER;
  const base = numerals[degreeIndex] ?? String(degreeIndex + 1);
  return `${base}${romanSuffix}`;
}

function analyzeVoicing(
  sortedPitches: readonly number[],
  musicalKey?: MusicalKey,
): {
  rootPitchClass: number;
  bassPitchClass: number;
  symbol: string;
  qualityLabel: string;
  roman: string | null;
  inversion: number;
  inversionLabel: string | null;
} {
  const bassPitchClass = ((sortedPitches[0] ?? 0) % 12 + 12) % 12;
  const uniquePcs: number[] = [];
  for (const pitch of sortedPitches) {
    const pc = ((pitch % 12) + 12) % 12;
    if (!uniquePcs.includes(pc)) uniquePcs.push(pc);
  }

  // Test root position first (candidate === bassPitchClass), then inverted rotations.
  const candidates = [bassPitchClass, ...uniquePcs.filter((pc) => pc !== bassPitchClass)];
  for (const candidate of candidates) {
    const rel = uniquePcs
      .map((pc) => ((pc - candidate) % 12 + 12) % 12)
      .sort((a, b) => a - b);
    const match = CHORD_TEMPLATES.find((template) => intervalsMatch(rel, template.intervals));
    if (!match) continue;
    const bassInterval = ((bassPitchClass - candidate) % 12 + 12) % 12;
    const inversion = Math.max(0, rel.indexOf(bassInterval));
    const rootName = PITCH_NAMES[candidate]!;
    const bassName = PITCH_NAMES[bassPitchClass]!;
    const symbol = inversion > 0
      ? `${rootName}${match.suffix}/${bassName}`
      : `${rootName}${match.suffix}`;
    const roman = romanNumeralFor(candidate, match.caseStyle, match.romanSuffix ?? '', musicalKey);
    const inversionLabel = inversion > 0 ? (INVERSION_LABELS[inversion] ?? `${inversion}th inv`) : null;
    return {
      rootPitchClass: candidate,
      bassPitchClass,
      symbol,
      qualityLabel: match.label,
      roman,
      inversion,
      inversionLabel,
    };
  }

  // Fallback for non-tertian / pentatonic / blues voicings or single notes.
  const rootName = PITCH_NAMES[bassPitchClass]!;
  const label = uniquePcs.length === 1 ? 'Single' : `${uniquePcs.length}-note`;
  const roman = romanNumeralFor(bassPitchClass, 'upper', '', musicalKey);
  return {
    rootPitchClass: bassPitchClass,
    bassPitchClass,
    symbol: uniquePcs.length === 1 ? rootName : `${rootName} (${uniquePcs.length}v)`,
    qualityLabel: label,
    roman,
    inversion: 0,
    inversionLabel: null,
  };
}

interface RawChordGroup {
  startStep: number;
  durationSteps: number;
  events: NoteEvent[];
}

function groupChordEvents(
  noteEvents: readonly NoteEvent[],
  chordEvents: readonly ChordEvent[] | undefined,
  groupWindowSteps: number,
): RawChordGroup[] {
  if (noteEvents.length === 0) return [];
  const groups: RawChordGroup[] = [];
  const used = new Set<number>();

  if (chordEvents && chordEvents.length > 0) {
    for (const chord of chordEvents) {
      const windowEnd = chord.startStep + Math.min(2, Math.max(0.25, chord.durationSteps));
      const matched: NoteEvent[] = [];
      for (let i = 0; i < noteEvents.length; i++) {
        if (used.has(i)) continue;
        const event = noteEvents[i]!;
        if (event.startStep >= chord.startStep - EPSILON && event.startStep < windowEnd - EPSILON) {
          matched.push(event);
          used.add(i);
        }
      }
      if (matched.length > 0) {
        groups.push({
          startStep: chord.startStep,
          durationSteps: Math.max(0.25, chord.durationSteps),
          events: matched,
        });
      }
    }
  }

  // Group any remaining (or all, when chordEvents is omitted) events by strum-window proximity.
  const remaining = noteEvents.filter((_, index) => !used.has(index));
  let current: RawChordGroup | null = null;
  for (const event of remaining) {
    if (
      current === null
      || event.startStep - current.startStep >= groupWindowSteps - EPSILON
      || event.startStep >= current.startStep + current.durationSteps - EPSILON
    ) {
      current = {
        startStep: event.startStep,
        durationSteps: Math.max(0.25, event.durationSteps),
        events: [event],
      };
      groups.push(current);
    } else {
      current.events.push(event);
      const end = event.startStep + event.durationSteps;
      current.durationSteps = Math.max(current.durationSteps, end - current.startStep);
    }
  }

  return groups.sort((left, right) => left.startStep - right.startStep);
}

function computeHarmonyRests(length: number, chords: readonly OrbitHarmonyChord[]): OrbitHarmonyRest[] {
  if (chords.length === 0) {
    return [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }];
  }
  const covered: Array<[number, number]> = [];
  for (const chord of chords) {
    if (chord.durationSteps <= EPSILON) continue;
    if (chord.durationSteps >= length - EPSILON) return [];
    if (chord.wraps) {
      covered.push([chord.wrappedStartStep, length]);
      if (chord.endStep > EPSILON) covered.push([0, chord.endStep]);
    } else {
      covered.push([chord.wrappedStartStep, Math.min(length, chord.rawEndStep)]);
    }
  }
  if (covered.length === 0) {
    return [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }];
  }
  covered.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of covered) {
    const prev = merged.at(-1);
    if (!prev || start > prev[1] + EPSILON) {
      merged.push([start, end]);
    } else if (end > prev[1]) {
      prev[1] = end;
    }
  }
  const rests: OrbitHarmonyRest[] = [];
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

function isDiatonicPitch(pitch: number, musicalKey?: MusicalKey): boolean {
  if (!musicalKey) return true;
  const rel = ((Math.round(pitch) - musicalKey.root) % 12 + 12) % 12;
  return SCALE_INTERVALS[musicalKey.scale].includes(rel);
}

function spanSoundsAt(
  wrappedStartStep: number,
  durationSteps: number,
  rawEndStep: number,
  endStep: number,
  wraps: boolean,
  phase: number,
  length: number,
): boolean {
  if (durationSteps <= EPSILON) return false;
  if (durationSteps >= length - EPSILON) return true;
  return wraps
    ? phase >= wrappedStartStep - EPSILON || phase < endStep - EPSILON
    : phase >= wrappedStartStep - EPSILON && phase < rawEndStep - EPSILON;
}

export function projectHarmony(pattern: Pattern, options?: ProjectHarmonyOptions): OrbitHarmonyProjection {
  const length = Math.max(1, pattern.lengthSteps);
  const stepsPerBeat = Math.max(1, pattern.stepsPerBeat);
  const stepsPerBar = stepsPerBeat * 4;
  const bars = Math.round((length / stepsPerBar) * 100) / 100;
  const musicalKey = options?.musicalKey;
  const groupWindowSteps = options?.groupWindowSteps ?? 1.5;

  const noteEvents = pattern.events
    .filter((event) => event.cc === undefined)
    .sort((left, right) => left.startStep - right.startStep || left.pitch - right.pitch);

  if (noteEvents.length === 0) {
    return {
      length,
      stepsPerBeat,
      bars,
      chords: [],
      rests: [{ startStep: 0, durationSteps: length, startPhase: 0, endPhase: 1 }],
      totalVoices: 0,
      minVoiceCount: 0,
      maxVoiceCount: 0,
      maxStrumSpanSteps: 0,
      hasStrum: false,
      hasInversions: false,
      minPitch: 48,
      maxPitch: 72,
      minOctave: 3,
      maxOctave: 5,
      guides: [],
      progressionSummary: 'Silent',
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

  const rawGroups = groupChordEvents(noteEvents, options?.chordEvents, groupWindowSteps);

  let totalVoices = 0;
  let minVoiceCount = Infinity;
  let maxVoiceCount = 0;
  let maxStrumSpanSteps = 0;

  const chords: OrbitHarmonyChord[] = rawGroups.map((group, chordIndex) => {
    const sortedEvents = [...group.events].sort(
      (left, right) => left.pitch - right.pitch || left.startStep - right.startStep,
    );
    const wrappedStartStep = wrap(group.startStep, length);
    const durationSteps = Math.max(0.25, group.durationSteps);
    const rawEndStep = wrappedStartStep + durationSteps;
    const wraps = durationSteps > EPSILON && rawEndStep > length + EPSILON;
    const endStep = wraps ? wrap(rawEndStep, length) : Math.min(length, rawEndStep);
    const startPhase = wrappedStartStep / length;
    const spanPhase = clamp(durationSteps / length, 0, 1);
    const endPhase = wraps ? endStep / length : clamp(rawEndStep / length, 0, 1);

    let earliestStart = Infinity;
    let latestStart = -Infinity;
    let chordMinPitch = 127;
    let chordMaxPitch = 0;

    const voices: OrbitHarmonyVoice[] = sortedEvents.map((event, voiceIndex) => {
      const pitch = clamp(Math.round(event.pitch), 0, 127);
      if (pitch < chordMinPitch) chordMinPitch = pitch;
      if (pitch > chordMaxPitch) chordMaxPitch = pitch;
      if (event.startStep < earliestStart) earliestStart = event.startStep;
      if (event.startStep > latestStart) latestStart = event.startStep;

      const vWrappedStart = wrap(event.startStep, length);
      const vDuration = Math.max(0, event.durationSteps);
      const vRawEnd = vWrappedStart + vDuration;
      const vWraps = vDuration > EPSILON && vRawEnd > length + EPSILON;
      const vEndStep = vWraps ? wrap(vRawEnd, length) : Math.min(length, vRawEnd);
      const vStartPhase = vWrappedStart / length;
      const vSpanPhase = clamp(vDuration / length, 0, 1);
      const vEndPhase = vWraps ? vEndStep / length : clamp(vRawEnd / length, 0, 1);
      const velocity = clamp(Math.round(event.velocity), 0, 127);

      return {
        index: voiceIndex,
        event,
        pitch,
        pitchClass: pitch % 12,
        octave: midiOctave(pitch),
        label: midiPitchName(pitch),
        pitchNorm: span === 0 ? 0.5 : (pitch - minPitch) / span,
        startStep: event.startStep,
        wrappedStartStep: vWrappedStart,
        strumOffsetSteps: Math.max(0, Math.round((event.startStep - group.startStep) * 1000) / 1000),
        durationSteps: vDuration,
        rawEndStep: vRawEnd,
        endStep: vEndStep,
        startPhase: vStartPhase,
        spanPhase: vSpanPhase,
        endPhase: vEndPhase,
        wraps: vWraps,
        segments: arcSegments(vStartPhase, vSpanPhase),
        velocity,
        intensity: velocity / 127,
        diatonic: isDiatonicPitch(pitch, musicalKey),
      };
    });

    const strumSpanSteps = Math.max(0, Math.round((latestStart - earliestStart) * 1000) / 1000);
    const analysis = analyzeVoicing(voices.map((voice) => voice.pitch), musicalKey);
    const midPitchNorm = voices.reduce((sum, voice) => sum + voice.pitchNorm, 0) / voices.length;

    totalVoices += voices.length;
    if (voices.length < minVoiceCount) minVoiceCount = voices.length;
    if (voices.length > maxVoiceCount) maxVoiceCount = voices.length;
    if (strumSpanSteps > maxStrumSpanSteps) maxStrumSpanSteps = strumSpanSteps;

    return {
      index: chordIndex,
      startStep: group.startStep,
      wrappedStartStep,
      durationSteps,
      rawEndStep,
      endStep,
      startPhase,
      spanPhase,
      endPhase,
      wraps: wraps || voices.some((voice) => voice.wraps),
      segments: arcSegments(startPhase, spanPhase),
      voices,
      rootPitchClass: analysis.rootPitchClass,
      bassPitchClass: analysis.bassPitchClass,
      symbol: analysis.symbol,
      qualityLabel: analysis.qualityLabel,
      roman: analysis.roman,
      inversion: analysis.inversion,
      inversionLabel: analysis.inversionLabel,
      strumSpanSteps,
      isStrummed: strumSpanSteps > 1e-6,
      diatonic: voices.every((voice) => voice.diatonic),
      minPitch: chordMinPitch,
      maxPitch: chordMaxPitch,
      midPitchNorm,
    };
  });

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

  const progressionParts = chords.map((chord) => chord.roman ?? chord.symbol);
  const progressionSummary = progressionParts.join(' – ');

  return {
    length,
    stepsPerBeat,
    bars,
    chords,
    rests: computeHarmonyRests(length, chords),
    totalVoices,
    minVoiceCount: minVoiceCount === Infinity ? 0 : minVoiceCount,
    maxVoiceCount,
    maxStrumSpanSteps,
    hasStrum: maxStrumSpanSteps > 1e-6,
    hasInversions: chords.some((chord) => chord.inversion > 0),
    minPitch,
    maxPitch,
    minOctave,
    maxOctave,
    guides,
    progressionSummary,
  };
}

export function activeHarmonyChordIndex(harmony: OrbitHarmonyProjection, position: number | null): number {
  if (position === null || harmony.chords.length === 0) return -1;
  const phase = wrap(position, harmony.length);
  for (let i = harmony.chords.length - 1; i >= 0; i--) {
    const chord = harmony.chords[i]!;
    if (spanSoundsAt(chord.wrappedStartStep, chord.durationSteps, chord.rawEndStep, chord.endStep, chord.wraps, phase, harmony.length)) {
      return i;
    }
  }
  return -1;
}

export function activeHarmonyVoiceIndices(
  chord: OrbitHarmonyChord,
  position: number | null,
  length: number,
): number[] {
  if (position === null || chord.voices.length === 0) return [];
  const phase = wrap(position, length);
  const active: number[] = [];
  for (const voice of chord.voices) {
    if (spanSoundsAt(voice.wrappedStartStep, voice.durationSteps, voice.rawEndStep, voice.endStep, voice.wraps, phase, length)) {
      active.push(voice.index);
    }
  }
  return active;
}

export function formatChordBars(length: number, stepsPerBeat: number): string {
  const stepsPerBar = Math.max(1, stepsPerBeat) * 4;
  const bars = length / stepsPerBar;
  if (Number.isInteger(bars)) return `${bars} ${bars === 1 ? 'bar' : 'bars'}`;
  const beats = length / Math.max(1, stepsPerBeat);
  if (Number.isInteger(beats)) return `${beats} ${beats === 1 ? 'beat' : 'beats'}`;
  return `${length} steps`;
}
