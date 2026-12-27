import type { Generator, MusicalContext, ParamSchema, Pattern } from '../core/pattern';
import { sfc32 } from '../core/rng';
import { mutationSeed, sortedPattern } from './shared';

export interface DrumsParams {
  steps: number;
  groove: number;
  swing: number;
  humanize: number;
  overrideLanes: number;
  lane0: number;
  lane1: number;
  lane2: number;
  lane3: number;
  lane4: number;
  lane5: number;
  lane6: number;
  lane7: number;
  mutationDepth: number;
}

const LANE_KEYS = ['lane0', 'lane1', 'lane2', 'lane3', 'lane4', 'lane5', 'lane6', 'lane7'] as const;

const GROOVES: readonly (readonly string[])[] = [
  ['x...x...x...x...', '....x.......x...', 'x.x.x.x.x.x.x.x.', '..x...x...x...x.', '............x...', '....x...........', '..............x.', '...x.......x....'],
  ['x.......x.......', '....x.......x...', 'x.x.x.x.x.x.x.x.', '...x...x...x...x.', '............x...', '..x.......x.....', '......x.......x.', '...........x....'],
  ['x.....x...x.....', '....x.......x...', 'x.x.x.x.x.x.x.x.', '..x...x...x...x.', '..............x.', '.....x..........', '.........x......', '...x.........x..'],
  ['x...x...x...x...', '....x.......x...', 'x.x.x.x.x.x.x.x.', '...x.......x....', '..........x.....', '..x.........x...', '......x.........', '..............x.'],
  ['x.......x.......', '....x.......x...', 'x.x.x.x.x.x.x.x.', '..x...x...x...x.', '......x.........', '..........x.....', '...x.........x..', '..............x.'],
  ['x.....x.....x...', '....x.......x...', 'x.x.x.x.x.x.x.x.', '...x...x...x...x.', '........x.......', '..x.........x...', '......x.......x.', '..........x.....'],
] as const;

const MUTATION_CHANGES_PER_BAR = [0, 1, 3, 6, 10] as const;

function mutationCellKey(lane: number, step: number): string {
  return `${lane}:${step}`;
}

function isFoundationCell(lane: number, step: number): boolean {
  const stepInBar = step % 16;
  return (lane === 0 && stepInBar % 4 === 0) || (lane === 1 && stepInBar % 8 === 4);
}

function shuffle<T>(values: T[], random: () => number): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [values[index], values[target]] = [values[target]!, values[index]!];
  }
}

function mutationToggleCells(seed: number, params: DrumsParams): ReadonlySet<string> {
  const depth = Math.max(0, Math.min(5, Math.round(params.mutationDepth ?? 0)));
  if (depth === 0 || depth === 5) return new Set();

  const groove = GROOVES[params.groove] ?? GROOVES[0]!;
  const additions: string[] = [];
  const removals: string[] = [];
  for (let step = 0; step < params.steps; step += 1) {
    for (let lane = 0; lane < groove.length; lane += 1) {
      if ((params.overrideLanes & (1 << lane)) !== 0) continue;
      if (depth === 1 && lane < 2) continue;
      if (isFoundationCell(lane, step)) continue;
      const key = mutationCellKey(lane, step);
      const active = groove[lane]![step % 16] === 'x';
      (active ? removals : additions).push(key);
    }
  }

  const random = sfc32((seed ^ Math.imul(depth, 0xd1b54a35)) >>> 0);
  shuffle(additions, random);
  shuffle(removals, random);
  const target = MUTATION_CHANGES_PER_BAR[depth]! * Math.max(1, Math.round(params.steps / 16));
  const selected = new Set<string>();
  const pools = random() < 0.5 ? [additions, removals] : [removals, additions];
  while (selected.size < target && (pools[0]!.length > 0 || pools[1]!.length > 0)) {
    for (const pool of pools) {
      const key = pool.pop();
      if (key !== undefined) selected.add(key);
      if (selected.size === target) break;
    }
  }
  return selected;
}

function totalRandomCells(seed: number, params: DrumsParams): ReadonlySet<string> {
  const groove = GROOVES[params.groove] ?? GROOVES[0]!;
  const random = sfc32((seed ^ 0xa24baed5) >>> 0);
  const selected = new Set<string>();
  const bars = Math.max(1, Math.round(params.steps / 16));
  for (let lane = 0; lane < groove.length; lane += 1) {
    if ((params.overrideLanes & (1 << lane)) !== 0) continue;
    const hitCount = [...groove[lane]!].filter((cell) => cell === 'x').length * bars;
    const steps = Array.from({ length: params.steps }, (_, step) => step);
    shuffle(steps, random);
    for (const step of steps.slice(0, Math.min(params.steps, hitCount))) selected.add(mutationCellKey(lane, step));
  }
  return selected;
}

function hasSameActiveCells(left: Pattern, right: Pattern): boolean {
  if (left.events.length !== right.events.length) return false;
  const leftCells = new Set(left.events.map((event) => mutationCellKey(event.lane ?? 0, Math.floor(event.startStep))));
  return right.events.every((event) => leftCells.has(mutationCellKey(event.lane ?? 0, Math.floor(event.startStep))));
}

export function drumStepTime(step: number, swing: number): number {
  return step + (step % 2 === 1 ? swing / 200 : 0);
}

export const drumsParamSchema: ParamSchema = [
  { key: 'steps', defaultValue: 16, min: 16, max: 32, step: 16, label: 'Steps', options: ['16', '32'], control: 'segmented' },
  { key: 'groove', defaultValue: 0, min: 0, max: 5, step: 1, label: 'Style', options: ['Four', 'Broken', 'Latin', 'Electro', 'Half-time', 'Odd'] },
  { key: 'swing', defaultValue: 0, min: 0, max: 75, step: 1, label: 'Swing', unit: '%', control: 'knob' },
  { key: 'humanize', defaultValue: 0, min: 0, max: 40, step: 1, label: 'Humanize', unit: '%', control: 'knob' },
  { key: 'overrideLanes', defaultValue: 0, min: 0, max: 255, step: 1, label: 'Override lanes', control: 'hidden' },
  ...LANE_KEYS.map((key, lane) => ({ key, defaultValue: 0, min: 0, max: 0xffffffff, step: 1, label: `Lane ${lane + 1}`, control: 'hidden' as const })),
  { key: 'mutationDepth', defaultValue: 0, min: 0, max: 5, step: 1, label: 'Mutation depth', control: 'hidden' },
];

export const drumsGenerator: Generator<DrumsParams> = {
  id: 'drums',
  defaults: { steps: 16, groove: 0, swing: 0, humanize: 0, overrideLanes: 0, lane0: 0, lane1: 0, lane2: 0, lane3: 0, lane4: 0, lane5: 0, lane6: 0, lane7: 0, mutationDepth: 0 },
  paramSchema: drumsParamSchema,
  generate(seed, params) {
    const random = sfc32(seed);
    const groove = GROOVES[params.groove] ?? GROOVES[0]!;
    const mutationDepth = Math.max(0, Math.min(5, Math.round(params.mutationDepth ?? 0)));
    const mutationToggles = mutationToggleCells(seed, params);
    const randomizedCells = mutationDepth === 5 ? totalRandomCells(seed, params) : new Set<string>();
    const generatedCells = new Map<string, number>();
    for (let step = 0; step < params.steps; step += 1) {
      for (let lane = 0; lane < groove.length; lane += 1) {
        const laneOverridden = (params.overrideLanes & (1 << lane)) !== 0;
        const laneMask = params[LANE_KEYS[lane]!] >>> 0;
        const grooveActive = laneOverridden ? (laneMask >>> step & 1) === 1 : groove[lane]![step % 16] === 'x';
        const variation = !laneOverridden && step >= 16 && random() < 0.08 + params.humanize / 1000;
        if (!grooveActive && !variation) continue;
        generatedCells.set(mutationCellKey(lane, step), Math.round((random() - 0.5) * params.humanize));
      }
    }

    const mutationVelocity = sfc32((seed ^ 0x94d049bb) >>> 0);
    const events = [];
    for (let step = 0; step < params.steps; step += 1) {
      for (let lane = 0; lane < groove.length; lane += 1) {
        const laneOverridden = (params.overrideLanes & (1 << lane)) !== 0;
        const key = mutationCellKey(lane, step);
        const baselineVelocity = generatedCells.get(key);
        const generatedActive = baselineVelocity !== undefined;
        const active = laneOverridden
          ? generatedActive
          : mutationDepth === 5
            ? randomizedCells.has(key)
            : mutationToggles.has(key) ? !generatedActive : generatedActive;
        if (!active) continue;
        const velocityOffset = baselineVelocity ?? Math.round((mutationVelocity() - 0.5) * params.humanize);
        events.push({
          startStep: drumStepTime(step, params.swing),
          durationSteps: 0.5,
          pitch: 36 + lane,
          velocity: Math.max(1, Math.min(127, 104 - lane * 3 + velocityOffset)),
          lane,
        });
      }
    }
    return sortedPattern(params.steps, events);
  },
  mutate(_base, seed, intensity, params, context) {
    return createDrumMutation(_base, seed, intensity, params, context).pattern;
  },
};

export function createDrumMutation(
  base: Pattern,
  seed: number,
  intensity: 1 | 2 | 3 | 4,
  params: DrumsParams | Readonly<Record<string, number>>,
  context: MusicalContext,
): { seed: number; pattern: Pattern } {
  const mutationParams: DrumsParams = { ...drumsGenerator.defaults, ...params, mutationDepth: intensity };
  let candidateSeed = mutationSeed(seed, intensity);
  let candidate = drumsGenerator.generate(candidateSeed, mutationParams, context);
  for (let attempt = 0; attempt < 32 && hasSameActiveCells(base, candidate); attempt += 1) {
    candidateSeed = mutationSeed((candidateSeed + attempt + 1) >>> 0, intensity);
    candidate = drumsGenerator.generate(candidateSeed, mutationParams, context);
  }
  return { seed: candidateSeed, pattern: candidate };
}
