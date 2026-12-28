import { readFileSync } from 'node:fs';
import { midiLibrary } from '../../src/lib/midi/library';
import { describe, expect, it } from 'vitest';
import { createOrbitMidi, createSmfType1 } from '../../src/lib/export/smf';
import { readMidi, previewMidi } from '../../src/lib/midi/orbit';
import { STARTER_RACK } from '../../src/lib/share/starter';
import { createModule, createRackState, modulePattern, setModuleParams } from '../../src/lib/state/rack';

const rack = createRackState(STARTER_RACK);
const drums = createModule('drums', 42);
const euclid = createModule('euclid', 7);

function typeZero(events: number[]) {
  return Uint8Array.from([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    77, 84, 114, 107, 0, 0, 0, events.length + 4, ...events, 0, 255, 47, 0]);
}

describe('Orbit MIDI', () => {
  it('round-trips an unsigned last step, swing and silent lanes without changing the source', () => {
    const source = setModuleParams(drums, { ...drums.params, steps: 32, swing: 75, overrideLanes: 255, lane0: 0x80000001 });
    const clip = readMidi(createOrbitMidi(source, rack.key, rack.bpm));
    expect(clip.bars).toBe(2);
    expect(clip.hits.map(hit => hit.step)).toEqual([0, 31.375]);
    const preview = previewMidi(clip, drums, 0, 'rack');
    expect(preview.params).toMatchObject({ lane0: 0x80000001, lane1: 0, steps: 32, swing: 75 });
    expect(drums.params.overrideLanes).toBe(0);
    expect(modulePattern(setModuleParams(drums, preview.params), rack.key)).toEqual(modulePattern(source, rack.key));
  });

  it('recovers independent rings even with unison and an inactive ring, but honors edited notes', () => {
    const source = setModuleParams(euclid, { ...euclid.params, note1: 0, note2: 0, hits3: 0, rotation3: 8 });
    const clip = readMidi(createOrbitMidi(source, rack.key, 100));
    expect(previewMidi(clip, euclid, 0, 'gm').params).toEqual(source.params);
    clip.hits[0]!.pitch = 60;
    expect(previewMidi(clip, euclid, 0, 'gm').params).not.toEqual(source.params);
  });

  it('uses running status, skips zero velocity and maps GM percussion on channel 10', () => {
    const clip = readMidi(typeZero([0, 0x90, 38, 90, 0, 0x99, 42, 70, 0, 46, 0, 24, 39, 70]));
    const result = previewMidi(clip, drums, 0, 'gm');
    expect(result.params).toMatchObject({ lane2: 1, lane3: 0, lane4: 2 });
    expect(result.ignored).toBe(1);
  });

  it('selects later bars and keeps only the three busiest Euclidean voices', () => {
    const source = createSmfType1({ ...rack, modules: [drums] }, 4);
    const clip = readMidi(source);
    expect(clip.bars).toBe(4);
    expect(previewMidi(clip, drums, 2, 'rack').params.lane0).toBe(0x11111111);
    const result = previewMidi(clip, euclid, 3, 'gm');
    expect(result.bars).toBe(1);
    expect(result.ignored).toBeGreaterThan(0);
    expect(result.count + result.ignored).toBe(clip.hits.filter(hit => hit.step >= 48).length);
  });

  it('rejects invalid tracks, time signatures and empty clips', () => {
    for (const events of [[], [0, 36, 90], [0, 255, 88, 4, 3, 2, 24, 8], [128, 128, 128, 128]]) {
      expect(() => readMidi(typeZero(events))).toThrow();
    }
    const bytes = createOrbitMidi(drums, rack.key, 128);
    for (let end = 0; end < bytes.length; end++) expect(() => readMidi(bytes.slice(0, end))).toThrow();
  });
});

describe('Built-in MIDI library', () => {
  it('previews every range of every bundled clip in both modules', () => {
    expect(new Set(midiLibrary.map(item => item.file)).size).toBe(12);
    for (const entry of midiLibrary) {
      const clip = readMidi(readFileSync('public/midi/' + entry.file));
      for (const module of [drums, euclid]) {
        const width = module.type === 'drums' ? 2 : 1;
        for (let start = 0; start < clip.bars; start += width) {
          const preview = previewMidi(clip, module, start, entry.drums ? 'gm' : 'rhythm');
          expect(preview.count, entry.title + ' / ' + module.type).toBeGreaterThan(0);
          if (!entry.drums && module === drums) {
            expect(preview.params.lane0).toBeGreaterThan(0);
            expect(preview.params.lane1).toBe(0);
          }
        }
      }
    }
  });
});
