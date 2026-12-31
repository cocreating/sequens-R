import { describe, expect, it } from 'vitest';
import { STARTER_RACK } from '../../src/lib/share/starter';
import {
  createModule, createRackState, modulePattern, setModuleParams, toggleDrumStep, toEngineSnapshot,
} from '../../src/lib/state/rack';
import { currentStep, formatEventCount, nearestStep } from '../../src/lib/orbit/core';
import { acid, arp, bass, chords, drone, drums as rhythm, euclid as poly, orbitAdapter, resonator, synth } from '../../src/lib/orbit/adapters';
import { CORE_MODULE_TYPES, DESKTOP_MODULE_TYPES } from '../../src/lib/core/pattern';
import { readMidi } from '../../src/lib/midi/orbit';

const rack = createRackState(STARTER_RACK);
const drums = createModule('drums', 42, { steps: 32, swing: 75, overrideLanes: 1, lane0: 0x80000001 });
const pattern = modulePattern(drums, rack.key);

describe('Orbit', () => {
  it('registers only supported modules and exposes only legal gestures', () => {
    expect([...CORE_MODULE_TYPES, ...DESKTOP_MODULE_TYPES].filter(orbitAdapter)).toEqual([
      'drums', 'bass', 'acid', 'chords', 'synth', 'drone', 'resonator', 'arp', 'euclid',
    ]);
    expect(orbitAdapter('drums')).toMatchObject({ kind: 'rhythm', selection: 'outer', playhead: 'shared', solo: true });
    expect(orbitAdapter('euclid')).toMatchObject({ kind: 'polyrhythm', selection: 'nearest', playhead: 'per-ring', solo: true });
    expect(orbitAdapter('acid')).toMatchObject({ kind: 'melody', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('bass')).toMatchObject({ kind: 'melody', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('chords')).toMatchObject({ kind: 'harmony', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('synth')).toMatchObject({ kind: 'melody', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('arp')).toMatchObject({ kind: 'melody', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('resonator')).toMatchObject({ kind: 'melody', selection: 'outer', playhead: 'shared', solo: false });
    expect(orbitAdapter('drone')).toMatchObject({ kind: 'continuous-field', selection: 'nearest', playhead: 'shared', solo: true });
    expect(poly.toggle).toBeUndefined();
    expect(poly.move).toBeUndefined();
    for (const adapter of [acid, bass, chords, synth, arp, resonator, drone]) {
      expect(adapter.toggle).toBeUndefined();
      expect(adapter.move).toBeUndefined();
      expect(adapter.rotate).toBeUndefined();
      expect(adapter.midi).toBeUndefined();
      expect(adapter.lengths).toBeUndefined();
    }
    expect(formatEventCount(rhythm, 1)).toBe('1 hit');
    expect(formatEventCount(rhythm, 4)).toBe('4 hits');
    expect(formatEventCount(acid, 0)).toBe('0 notes');
    expect(formatEventCount(acid, 1)).toBe('1 note');
    expect(formatEventCount(bass, 8)).toBe('8 notes');
    expect(formatEventCount(chords, 1)).toBe('1 chord');
    expect(formatEventCount(chords, 4)).toBe('4 chords');
    expect(formatEventCount(synth, 5)).toBe('5 notes');
    expect(formatEventCount(arp, 32)).toBe('32 notes');
    expect(formatEventCount(resonator, 1)).toBe('1 excitation');
    expect(formatEventCount(resonator, 6)).toBe('6 excitations');
    expect(formatEventCount(drone, 1)).toBe('1 segment');
    expect(formatEventCount(drone, 3)).toBe('3 segments');
    expect(rhythm.toggle!(drums, pattern, 0, 31)).toEqual(toggleDrumStep(drums, rack.key, 0, 31).params);
  });

  it('follows swung sectors and wraps each playhead on its own cycle', () => {
    const kick = rhythm.tracks(pattern, drums.params)[0]!;
    expect([null, 31, 31.375, 32].map(step => currentStep(kick, step))).toEqual([-1, 30, 31, 0]);
    const module = createModule('euclid', 7);
    const tracks = poly.tracks(modulePattern(module, rack.key), module.params);
    expect(tracks.map(track => currentStep(track, 17.25))).toEqual([1, 5, 8]);
  });

  it('resizes one cycle atomically without mutating the source or its siblings', () => {
    const module = createModule('euclid', 7, { rotation3: 7 });
    const tracks = poly.tracks(modulePattern(module, rack.key), module.params);
    const controls = poly.controls(module.params, 2, tracks[2]!);
    expect(controls.map(c => c.max)).toEqual([16, 9, 8]);
    expect(controls[0]!.change!(2)).toEqual({ ...module.params, steps3: 2, hits3: 2, rotation3: 1 });
    expect(module.params).toMatchObject({ steps3: 9, rotation3: 7 });
  });

  it.each([drums, createModule('euclid', 7)])('round-trips $type via its MIDI capabilities', module => {
    const midi = orbitAdapter(module.type)!.midi!;
    const clip = readMidi(midi.export!(module, rack.key, rack.bpm));
    const input = midi.import!;
    expect(input.bars).toBe(clip.bars);
    const preview = input.preview(clip, module, 0, input.drumMap ? 'rack' : 'gm');
    expect(modulePattern(setModuleParams(module, preview.params), rack.key)).toEqual(modulePattern(module, rack.key));
  });

  it('moves an offbeat hit using the swung event time and preserves unsigned step 32', () => {
    const track = rhythm.tracks(pattern, drums.params)[0]!;
    expect(track.events.map(event => event.startStep)).toEqual([0, 31.375]);
    expect(nearestStep(track.steps[31]!.phase, track)).toBe(31);
    expect(nearestStep(.999, track)).toBe(0);
    const moved = rhythm.move!(drums, pattern, 0, 31, 1);
    expect(moved.lane0).toBe(3);
    expect(rhythm.move!(drums, pattern, 0, 31, 0)).toBe(drums.params);
    const rotated = rhythm.rotate!(drums, pattern, 0, -1);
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
    const rings = poly.tracks(original, euclid.params);
    expect(rings.map(row => row.length)).toEqual([16, 12, 9]);
    const next = poly.rotate!(euclid, original, 2, -1);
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
