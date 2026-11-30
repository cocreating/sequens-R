import { describe, expect, it } from 'vitest';
import { createProject, migrateProject, nonShareableModuleNames, projectFromJson, projectToJson } from '../../src/lib/project/model';
import { GENERATORS } from '../../src/lib/generators';
import { STARTER_RACK } from '../../src/lib/share/starter';
import { RackHistory } from '../../src/lib/state/history';
import {
  createModule,
  createRackState,
  modulePattern,
  mutateModule,
  revertModule,
  setModuleSeed,
  setModuleSlot,
  setMutationIntensity,
} from '../../src/lib/state/rack';

const key = Object.freeze({ root: 0, scale: 'minor' as const });

describe('pattern slots and mutation', () => {
  it('keeps eight independent slots and editable active seeds', () => {
    const module = createModule('bass', 42);
    expect(module.slots).toHaveLength(8);
    const second = setModuleSlot(module, 1);
    const changed = setModuleSeed(second, 123456);
    expect(changed.activeSlot).toBe(1);
    expect(changed.seed).toBe(123456);
    expect(changed.slots[0]!.seed).toBe(42);
    expect(changed.slots[1]!.seed).toBe(123456);
  });

  it('revert restores the pre-mutation pattern by deep equality', () => {
    const original = createModule('acid', 0x12345678);
    const originalPattern = modulePattern(original, key);
    const mutated = mutateModule(original);
    expect(modulePattern(mutated, key)).toEqual(GENERATORS.acid.mutate(
      originalPattern,
      original.seed,
      original.mutation.intensity,
      original.params,
      { key, bars: 1 },
    ));
    expect(modulePattern(mutated, key)).not.toEqual(originalPattern);
    expect(modulePattern(revertModule(mutated), key)).toEqual(originalPattern);
  });

  it('mutates 16-step drums at the selected depth and reverts exactly', () => {
    const original = createModule('drums', 0x12345678);
    const originalPattern = modulePattern(original, key);
    const mutated = mutateModule(original);

    expect(mutated.params.mutationDepth).toBe(original.mutation.intensity);
    expect(modulePattern(mutated, key)).toEqual(GENERATORS.drums.mutate(
      originalPattern,
      original.seed,
      original.mutation.intensity,
      original.params,
      { key, bars: 1 },
    ));
    expect(modulePattern(mutated, key)).not.toEqual(originalPattern);
    const reverted = revertModule(mutated);
    expect(reverted.params).toEqual(original.params);
    expect(modulePattern(reverted, key)).toEqual(originalPattern);
  });

  it('keeps every repeated level-1 drum mutation visibly distinct', () => {
    let current = setMutationIntensity(createModule('drums', 42), 1);
    for (let count = 0; count < 100; count += 1) {
      const before = new Set(modulePattern(current, key).events.map((event) => `${event.lane}:${Math.floor(event.startStep)}`));
      const mutated = mutateModule(current);
      const after = new Set(modulePattern(mutated, key).events.map((event) => `${event.lane}:${Math.floor(event.startStep)}`));
      expect(after, `mutation ${count + 1}: ${current.seed} -> ${mutated.seed}`).not.toEqual(before);
      current = mutated;
    }
  });

  it.each(['drums', 'bass', 'acid', 'chords', 'arp', 'euclid', 'synth', 'drone'] as const)(
    'fully randomizes and exactly reverts the %s module',
    (type) => {
      const original = setMutationIntensity(createModule(type, 0x12345678), 5);
      const originalPattern = modulePattern(original, key);
      const randomized = mutateModule(original);

      expect(randomized.seed).not.toBe(original.seed);
      expect(randomized.mutation.intensity).toBe(5);
      expect(modulePattern(randomized, key)).not.toEqual(originalPattern);
      expect(modulePattern(revertModule(randomized), key)).toEqual(originalPattern);
    },
  );

  it('remembers the last clicked mutation choice for automatic mutation', () => {
    const module = setMutationIntensity(createModule('bass', 42), 5);
    const randomized = mutateModule(module);
    expect(randomized.mutation.intensity).toBe(5);
    expect(mutateModule(randomized).mutation.intensity).toBe(5);
  });

  it.each([1, 2, 3, 4] as const)('makes Euclid level %i visibly change in one action', (intensity) => {
    const original = setMutationIntensity(createModule('euclid', 42), intensity);
    const mutated = mutateModule(original);
    expect(modulePattern(mutated, key)).not.toEqual(modulePattern(original, key));
    expect(modulePattern(revertModule(mutated), key)).toEqual(modulePattern(original, key));
  });
});

describe('rack history', () => {
  it('coalesces continuous edits into one undo step and supports redo', () => {
    const initial = createRackState(STARTER_RACK);
    const history = new RackHistory(initial);
    history.record({ ...initial, bpm: 121 }, 'tempo');
    history.record({ ...initial, bpm: 122 }, 'tempo');
    history.record({ ...initial, bpm: 123 }, 'tempo');
    history.endCoalescing();
    expect(history.undo()?.bpm).toBe(initial.bpm);
    expect(history.redo()?.bpm).toBe(123);
  });

  it('retains at least fifty independent undo steps', () => {
    const initial = createRackState(STARTER_RACK);
    const history = new RackHistory(initial);
    for (let index = 0; index < 60; index += 1) history.record({ ...history.current, bpm: 120 + index / 10 });
    let undoCount = 0;
    while (history.undo() !== null) undoCount += 1;
    expect(undoCount).toBe(60);
  });
});

describe('project documents', () => {
  it('uses a clear default name for a new project', () => {
    expect(createProject(createRackState(STARTER_RACK)).name).toBe('New Project');
  });

  it('renames the legacy default when loading a saved project', () => {
    const legacyDefault = { ...createProject(createRackState(STARTER_RACK)), name: 'Untitled Project' };
    expect(migrateProject(legacyDefault).name).toBe('New Project');
  });

  it('exports and imports an identical versioned project', () => {
    const project = createProject(createRackState(STARTER_RACK), 'Round trip');
    expect(projectFromJson(projectToJson(project))).toEqual(project);
  });

  it('persists an active drum mutation without changing its pattern', () => {
    const rack = createRackState(STARTER_RACK);
    rack.modules[0] = mutateModule(rack.modules[0]!);
    const before = modulePattern(rack.modules[0]!, rack.key);
    const restored = projectFromJson(projectToJson(createProject(rack, 'Mutated drums')));
    const drums = restored.racks[0]!.state.modules[0]!;

    expect(restored.schemaVersion).toBe(9);
    expect(drums.params.mutationDepth).toBe(2);
    expect(modulePattern(drums, restored.racks[0]!.state.key)).toEqual(before);
  });

  it('persists Random as the automatic mutation choice', () => {
    const rack = createRackState(STARTER_RACK);
    rack.modules[1] = setMutationIntensity(rack.modules[1]!, 5);
    const restored = projectFromJson(projectToJson(createProject(rack, 'Random mutation')));
    expect(restored.racks[0]!.state.modules[1]!.mutation.intensity).toBe(5);
  });

  it('migrates the legacy single-rack schema', () => {
    const migrated = migrateProject({ schemaVersion: 0, name: 'Legacy', rack: STARTER_RACK });
    expect(migrated.schemaVersion).toBe(9);
    expect(migrated.name).toBe('Legacy');
    expect(migrated.racks[0]?.state.modules).toHaveLength(3);
    expect(migrated.racks[0]?.state.modules[0]?.slots).toHaveLength(8);
  });

  it('lists exactly the modules that cannot be shared by link', () => {
    const rack = createRackState(STARTER_RACK);
    rack.modules[1]!.shareable = false;
    expect(nonShareableModuleNames(rack)).toEqual(['Bass']);
  });
});
