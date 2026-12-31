import type { MusicalKey, NoteEvent, Pattern } from '../core/pattern';
import type { NumericParams } from '../generators';
import type { RackModule } from '../state/rack';
import type { previewMidi } from '../midi/orbit';
import type { createOrbitMidi } from '../export/smf';
import type { OrbitMelodyProjection } from './melody';
import type { OrbitFieldProjection } from './field';
import type { OrbitHarmonyProjection } from './harmony';

export type OrbitKind = 'rhythm' | 'polyrhythm' | 'melody' | 'harmony'
  | 'continuous-field' | 'modulation' | 'automation';

export interface OrbitTrackContext {
  rackModules?: readonly RackModule[];
  musicalKey?: MusicalKey;
  module?: RackModule;
  sound?: Readonly<RackModule['sound']>;
  bpm?: number;
  engineNotice?: string | null;
}

export interface OrbitTrack {
  name: string;
  detail?: string;
  context?: string;
  length: number;
  events: readonly NoteEvent[];
  steps: readonly { phase: number; active: boolean; value?: number }[];
  melody?: OrbitMelodyProjection;
  field?: OrbitFieldProjection;
  harmony?: OrbitHarmonyProjection;
}

export interface OrbitControl {
  key: string;
  label: string;
  min: number;
  max: number;
  value: number;
  step?: number;
  unit?: string;
  options?: readonly string[];
  // Compound changes must enter history as a single parameter edit.
  change?: (value: number) => NumericParams;
}

export interface OrbitMidiCapabilities {
  import?: {
    bars: number;
    drumMap: boolean;
    grid: string;
    empty: string;
    preview: typeof previewMidi;
    describe: (result: ReturnType<typeof previewMidi>) => string;
  };
  export?: typeof createOrbitMidi;
}

type Edit = (module: RackModule, pattern: Pattern, lane: number, step: number) => NumericParams;

export interface OrbitAdapter {
  kind: OrbitKind;
  title: string;
  summary: string;
  hint: string;
  unit?: readonly [singular: string, plural: string];
  selection: 'outer' | 'nearest';
  playhead: 'shared' | 'per-ring';
  solo: boolean;
  lengths?: readonly number[];
  midi?: OrbitMidiCapabilities;
  tracks: (pattern: Pattern, params: NumericParams, context?: OrbitTrackContext) => OrbitTrack[];
  controls: (params: NumericParams, lane: number, track: OrbitTrack) => OrbitControl[];
  toggle?: Edit;
  rotate?: Edit;
  move?: (module: RackModule, pattern: Pattern, lane: number, from: number, to: number) => NumericParams;
}

export function formatEventCount(adapter: Pick<OrbitAdapter, 'kind' | 'unit'>, count: number): string {
  const [singular, plural] = adapter.unit ?? (
    adapter.kind === 'melody'
      ? ['note', 'notes']
      : adapter.kind === 'harmony'
        ? ['chord', 'chords']
        : adapter.kind === 'continuous-field'
          ? ['segment', 'segments']
          : ['hit', 'hits']
  );
  return `${count} ${count === 1 ? singular : plural}`;
}

export function wrap(value: number, length: number): number {
  return ((value % length) + length) % length;
}

export function currentStep(track: OrbitTrack, position: number | null) {
  if (position === null) return -1;
  const phase = wrap(position, track.length) / track.length;
  // Sectors can start late (swing) or be unevenly spaced.
  for (let i = track.steps.length - 1; i >= 0; i--) {
    if (track.steps[i]!.phase <= phase) return i;
  }
  return track.steps.length - 1;
}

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
