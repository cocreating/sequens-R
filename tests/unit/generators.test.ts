import { describe, expect, it } from 'vitest';
import { GENERATORS } from '../../src/lib/generators';
import { mutationSeed } from '../../src/lib/generators/shared';
import { STARTER_RACK } from '../../src/lib/share/starter';

const context = Object.freeze({ key: Object.freeze({ root: 0, scale: 'minor' as const }), bars: 1 });

function hashPattern(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function activeCells(pattern: ReturnType<typeof GENERATORS.drums.generate>): Set<string> {
  return new Set(pattern.events.map((event) => `${event.lane ?? 0}:${Math.floor(event.startStep)}`));
}

function changedCellCount(left: Set<string>, right: Set<string>): number {
  let changes = 0;
  for (const key of left) if (!right.has(key)) changes += 1;
  for (const key of right) if (!left.has(key)) changes += 1;
  return changes;
}

describe('core generator goldens', () => {
  it.each([
    ['drums', '553e84ff'],
    ['bass', 'fbd0385f'],
    ['acid', '1e19c17f'],
    ['chords', '8873a364'],
    ['synth', 'a821cf0c'],
    ['drone', '19e3933d'],
  ] as const)('%s keeps seed 42 stable', (type, golden) => {
    const generator = GENERATORS[type];
    const params = Object.freeze({ ...generator.defaults });
    const first = generator.generate(42, params, context);
    const second = generator.generate(42, params, context);
    expect(second).toEqual(first);
    expect(hashPattern(first)).toBe(golden);
  });
});

describe('audited starter content', () => {
  it('keeps all six original drum styles distinct', () => {
    const hashes = Array.from({ length: 6 }, (_, groove) => hashPattern(
      GENERATORS.drums.generate(42, { ...GENERATORS.drums.defaults, groove }, context),
    ));
    expect(new Set(hashes).size).toBe(6);
  });

  it('keeps the versioned starter rack patterns stable', () => {
    const hashes = STARTER_RACK.modules.map((module) => hashPattern(
      GENERATORS[module.type].generate(module.seed, { ...GENERATORS[module.type].defaults, ...module.params }, context),
    ));
    expect(hashes).toEqual(['553e84ff', '005f6b4a', 'f6d36481']);
  });
});

describe('drum mutation', () => {
  it.each([
    [1, 1],
    [2, 3],
    [3, 6],
    [4, 10],
  ] as const)('makes level %i visible within a 16-step pattern', (intensity, expectedChanges) => {
    const generator = GENERATORS.drums;
    const params = { ...generator.defaults, steps: 16 };
    const base = generator.generate(42, params, context);
    const mutated = generator.mutate(base, 42, intensity, params, context);
    const repeated = generator.mutate(base, 42, intensity, params, context);

    expect(mutated).toEqual(repeated);
    expect(changedCellCount(activeCells(base), activeCells(mutated))).toBe(expectedChanges);
    for (const anchor of ['0:0', '0:4', '0:8', '0:12', '1:4', '1:12']) {
      expect(activeCells(mutated).has(anchor)).toBe(true);
    }
  });

  it.each([
    [1, 2],
    [2, 6],
    [3, 12],
    [4, 20],
  ] as const)('scales level %i across a 32-step pattern', (intensity, expectedChanges) => {
    const generator = GENERATORS.drums;
    const params = { ...generator.defaults, steps: 32 };
    const seed = mutationSeed(42, intensity);
    const unmutatedReseed = generator.generate(seed, params, context);
    const mutated = generator.mutate(generator.generate(42, params, context), 42, intensity, params, context);

    expect(changedCellCount(activeCells(unmutatedReseed), activeCells(mutated))).toBe(expectedChanges);
  });

  it('never changes the steps in a manually overridden lane', () => {
    const generator = GENERATORS.drums;
    const params = {
      ...generator.defaults,
      steps: 16,
      overrideLanes: 1 << 2,
      lane2: 0b0101_0101_0101_0101,
    };
    const base = generator.generate(42, params, context);
    const baseLane = [...activeCells(base)].filter((cell) => cell.startsWith('2:'));

    for (const intensity of [1, 2, 3, 4] as const) {
      const mutated = generator.mutate(base, 42, intensity, params, context);
      expect([...activeCells(mutated)].filter((cell) => cell.startsWith('2:'))).toEqual(baseLane);
      expect(activeCells(mutated)).not.toEqual(activeCells(base));
    }
  });

  it('fully reshuffles generated drum lanes while keeping manual lanes intact', () => {
    const generator = GENERATORS.drums;
    const params = {
      ...generator.defaults,
      steps: 32,
      overrideLanes: 1 << 2,
      lane2: 0b0101_0101_0101_0101,
    };
    const base = generator.generate(42, params, context);
    const randomized = generator.generate(0x12345678, { ...params, mutationDepth: 5 }, context);
    const baseManualLane = [...activeCells(base)].filter((cell) => cell.startsWith('2:'));
    const randomizedManualLane = [...activeCells(randomized)].filter((cell) => cell.startsWith('2:'));

    expect(changedCellCount(activeCells(base), activeCells(randomized))).toBeGreaterThan(20);
    expect(randomizedManualLane).toEqual(baseManualLane);
  });
});
