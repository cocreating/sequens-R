import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupDemoProjects, parseDemoProjectIndex } from '../../src/lib/project/demos';
import { projectFromJson } from '../../src/lib/project/model';
import { applyScene, modulePattern } from '../../src/lib/state/rack';

describe('legacy project fixtures', () => {
  it('imports Basic Electro through the production project boundary', () => {
    const source = readFileSync(new URL('../../public/projects/basic-electro.sequens-r.json', import.meta.url), 'utf8');
    const project = projectFromJson(source);
    const modules = project.racks[0]?.state.modules;

    expect(project.name).toBe('Basic Electro');
    expect(project.schemaVersion).toBe(9);
    expect(project.racks[0]?.state.bpm).toBe(110);
    expect(modules?.map(({ type }) => type)).toEqual(['drums', 'arp']);
  });

  it('rejects projects containing the retired Mixer module type', () => {
    const source = JSON.parse(readFileSync(new URL('../../public/projects/basic-electro.sequens-r.json', import.meta.url), 'utf8')) as {
      racks: Array<{ state: { modules: Array<{ type: string }> } }>;
    };
    source.racks[0]!.state.modules[0]!.type = 'mixer';

    expect(() => projectFromJson(JSON.stringify(source))).toThrow(/Unknown module type/u);
  });

});

describe('bundled electronic demo projects', () => {
  it('imports all twenty ambient demos with sparse arrangements and active Tape and Hall sends', () => {
    const expectedFiles = [
      'selected-drift.sequens-r.json',
      'sequencer-field.sequens-r.json',
      'amen-chapel.sequens-r.json',
      'sunday-organ.sequens-r.json',
      'filter-sunrise.sequens-r.json',
      'tape-haze.sequens-r.json',
      'dial-tone-loop.sequens-r.json',
      'deep-pocket.sequens-r.json',
      'schaffel-grain.sequens-r.json',
      'bucharest-tick.sequens-r.json',
      'jack-ledger.sequens-r.json',
      'tech-pocket.sequens-r.json',
      'garage-slant.sequens-r.json',
      'basement-ledger.sequens-r.json',
      'rotary-hood.sequens-r.json',
      'motorik-mile.sequens-r.json',
      'purpose-signal.sequens-r.json',
      'chrome-cell.sequens-r.json',
      'autobahn-coast.sequens-r.json',
      'tilt-machine.sequens-r.json',
    ];
    const index = parseDemoProjectIndex(JSON.parse(readFileSync(new URL('../../public/projects/index.json', import.meta.url), 'utf8')));
    const groups = groupDemoProjects(index);

    expect(index.map(({ file }) => file)).toEqual(expectedFiles);
    expect(groups.map(({ genre, projects }) => [genre, projects.length])).toEqual([
      ['Beatless Ambient', 6],
      ['Dub Ambient', 7],
      ['Ambient Techno', 7],
    ]);
    let resonatorProjects = 0;
    for (const entry of index) {
      const source = readFileSync(new URL(`../../public/projects/${entry.file}`, import.meta.url), 'utf8');
      const project = projectFromJson(source);
      const rack = project.racks[0]!.state;
      const moduleIds = new Set(rack.modules.map(({ id }) => id));
      const drums = rack.modules.find(({ type }) => type === 'drums');
      if (rack.modules.some(({ type }) => type === 'resonator')) resonatorProjects += 1;

      expect(project.schemaVersion).toBe(9);
      expect(project.settings.genre).toBe(entry.genre);
      expect(project.scenes.map(({ name }) => name)).toEqual(['Intro', 'Groove', 'Variation', 'Peak']);
      expect(rack.bpm).toBeGreaterThanOrEqual(64);
      expect(rack.bpm).toBeLessThanOrEqual(110);
      expect(rack.modules.length).toBeGreaterThanOrEqual(2);
      expect(rack.modules.length).toBeLessThanOrEqual(3);
      expect(rack.mix).toMatchObject({ delayType: 1, reverbType: 1 });
      expect(rack.mix.delayReturn).toBeGreaterThan(0);
      expect(rack.mix.reverbReturn).toBeGreaterThan(0);
      expect(rack.modules.some(({ sound }) => sound.delaySend > 0)).toBe(true);
      expect(rack.modules.some(({ sound }) => sound.reverbSend > 0)).toBe(true);
      expect(drums === undefined).toBe(entry.genre === 'Beatless Ambient');
      for (const module of rack.modules) {
        expect(module.sound.engineVersion).toBe(2);
        expect(module.slots).toHaveLength(8);
        expect(new Set(module.slots.map(({ seed }) => seed))).toHaveLength(8);
        const piano = module.type === 'piano';
        expect(module.slots.every(({ handEdited, pattern }) => piano
          ? handEdited && pattern !== null && pattern.events.length > 0
          : !handEdited && pattern === null)).toBe(true);
        expect(modulePattern(module, rack.key, rack.modules).events.length, `${entry.name} / ${module.name}`).toBeGreaterThan(0);
      }
      for (const { params } of drums?.slots ?? []) {
        const voiced = Array.from({ length: 8 }, (_, lane) => params[`lane${lane}`] ?? 0).filter((mask) => mask > 0);
        expect(voiced.length).toBeLessThanOrEqual(2);
      }
      for (const scene of project.scenes) {
        expect(new Set(Object.keys(scene.assignments))).toEqual(moduleIds);
        const sceneRack = applyScene(rack, scene);
        expect(sceneRack.modules.some((module) => modulePattern(module, rack.key, sceneRack.modules).events.length > 0)).toBe(true);
      }
    }
    expect(resonatorProjects).toBeGreaterThanOrEqual(10);
  });
});
