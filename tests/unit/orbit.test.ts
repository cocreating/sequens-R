import { describe, expect, it } from 'vitest';
import { STARTER_RACK } from '../../src/lib/share/starter';
import {
  createModule, createRackState, modulePattern, setModuleParams, toggleDrumStep, toEngineSnapshot,
} from '../../src/lib/state/rack';
import { moveHit, nearestStep, orbitTracks, rotateLane } from '../../src/lib/ui/orbit';

const rack = createRackState(STARTER_RACK);
const drums = createModule('drums', 42, { steps: 32, swing: 75, overrideLanes: 1, lane0: 0x80000001 });
const pattern = modulePattern(drums, rack.key);

describe('Orbit', () => {
  it('moves an offbeat hit using the swung event time and preserves unsigned step 32', () => {
    const track = orbitTracks(pattern, true, 75)[0]!;
    expect(track.hits).toEqual([0, 31.375]);
    expect(nearestStep(track.steps[31]!.phase, track)).toBe(31);
    expect(nearestStep(.999, track)).toBe(0);
    const moved = moveHit(drums, pattern, 0, 31, 1);
    expect(moved.lane0).toBe(3);
    expect(moveHit(drums, pattern, 0, 31, 0)).toBe(drums.params);
    const rotated = rotateLane(drums, pattern, 0, -1);
    expect(rotated.lane0).toBe(0xc0000000);
    expect(rotated.overrideLanes).toBe(1);
    const short = setModuleParams(drums, { ...drums.params, steps: 16 });
    const updated = toggleDrumStep(short, rack.key, 0, 2);
    expect(updated.params.lane0).toBe(0x80000005);
    expect(updated.slots[0]!.params).toEqual(updated.params);
    expect(updated.slots[1]!.params).toEqual(drums.slots[1]!.params);
  });

  it('wraps against each independent cycle and keeps the Euclidean generator editable', () => {
    const euclid = createModule('euclid', 7);
    const original = modulePattern(euclid, rack.key);
    const rings = orbitTracks(original, false, 0);
    expect(rings.map(row => row.length)).toEqual([16, 12, 9]);
    const next = rotateLane(euclid, original, 2, -1);
    expect(next).toEqual({ ...euclid.params, rotation3: 8 });
    const rotated = modulePattern(setModuleParams(euclid, next), rack.key);
    expect(rotated.laneLengths).toEqual(original.laneLengths);
    expect(rotated.events.filter(note => note.lane === 2).map(note => note.startStep)).toEqual([2, 5, 8]);
  });

  it('previews one lane without recording mute, solo or note changes in the rack', () => {
    const other = { ...createModule('euclid', 1), solo: true };
    const source = { ...rack, modules: [drums, other] };
    const full = toEngineSnapshot(source);
    const preview = toEngineSnapshot(source, { id: drums.id, lane: 0 });
    expect(preview.modules.map(m => m.solo)).toEqual([true, false]);
    expect(preview.modules[0]!.pattern.events.map(e => e.lane)).toEqual([0, 0]);
    expect(toEngineSnapshot(source)).toEqual(full);
  });
});
