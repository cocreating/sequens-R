import { describe, expect, it } from 'vitest';
import type { MusicalKey, Pattern } from '../../src/lib/core/pattern';
import { acidParamSchema } from '../../src/lib/generators/acid';
import { arpParamSchema } from '../../src/lib/generators/arp';
import { bassParamSchema } from '../../src/lib/generators/bass';
import { synthParamSchema } from '../../src/lib/generators/synth';
import { acid, arp, bass, synth } from '../../src/lib/orbit/adapters';
import {
  activeMelodyNoteIndex,
  formatDurationSteps,
  formatStepNumber,
  midiOctave,
  midiPitchName,
  projectMelody,
} from '../../src/lib/orbit/melody';
import {
  applyScene,
  createModule,
  createRackState,
  modulePattern,
  setModuleParams,
  setModuleSeed,
  setModuleSlot,
  toEngineSnapshot,
} from '../../src/lib/state/rack';
import { STARTER_RACK } from '../../src/lib/share/starter';
import { createSmfType1 } from '../../src/lib/export/smf';
import { acidKernelPreference, setAcidKernelPreference } from '../../src/lib/audio/engine-flags';

const C_MINOR: MusicalKey = { root: 0, scale: 'minor' };
const FSHARP_PHRYGIAN: MusicalKey = { root: 6, scale: 'phrygian' };

describe('Orbit Melody shared projection', () => {
  it('preserves pitch, octave, fractional start, duration, velocity, rests, accents, slides and cycle wrap', () => {
    const pattern: Pattern = {
      lengthSteps: 16,
      stepsPerBeat: 4,
      events: [
        { startStep: 0.5, durationSteps: 1.5, pitch: 36, velocity: 122, accent: true, slide: true },
        { startStep: 2, durationSteps: 0.75, pitch: 43, velocity: 88 },
        { startStep: 15.25, durationSteps: 1.5, pitch: 54, velocity: 100, slide: true },
      ],
    };

    const projected = projectMelody(pattern);
    expect(projected.length).toBe(16);
    expect(projected.stepsPerBeat).toBe(4);
    expect(projected.minPitch).toBe(36);
    expect(projected.maxPitch).toBe(54);
    expect(projected.minOctave).toBe(2);
    expect(projected.maxOctave).toBe(3);
    expect(projected.accentCount).toBe(1);
    expect(projected.slideCount).toBe(2);
    expect(projected.silentSteps).toBe(13);
    expect(projected.guides.map(g => g.label)).toEqual(['C2', 'C3']);

    const [first, second, third] = projected.notes;
    expect(first).toMatchObject({
      pitch: 36,
      octave: 2,
      label: 'C2',
      pitchNorm: 0,
      startStep: 0.5,
      stepIndex: 0,
      durationSteps: 1.5,
      startPhase: 0.5 / 16,
      wraps: false,
      velocity: 122,
      accent: true,
      slide: true,
      slideTo: 1,
    });
    expect(first!.intensity).toBeCloseTo(122 / 127, 6);
    expect(first!.segments).toEqual([{ start: 0.5 / 16, end: 2 / 16 }]);

    expect(second).toMatchObject({
      pitch: 43,
      octave: 2,
      label: 'G2',
      startStep: 2,
      accent: false,
      slide: false,
      slideTo: null,
    });

    // Crosses end-of-cycle (15.25 + 1.5 = 16.75 -> wraps to 0.75, sliding into note 0 at 0.5).
    expect(third).toMatchObject({
      pitch: 54,
      octave: 3,
      label: 'F♯3',
      pitchNorm: 1,
      startStep: 15.25,
      stepIndex: 15,
      durationSteps: 1.5,
      rawEndStep: 16.75,
      endStep: 0.75,
      wraps: true,
      slide: true,
      slideTo: 0,
    });
    expect(third!.segments).toHaveLength(2);
    expect(third!.segments[0]!.start).toBeCloseTo(15.25 / 16, 6);
    expect(third!.segments[0]!.end).toBe(1);
    expect(third!.segments[1]!.start).toBe(0);
    expect(third!.segments[1]!.end).toBeCloseTo(0.75 / 16, 6);

    // Rest spans cover the silent region between note 1 end (2.75) and note 2 start (15.25).
    expect(projected.rests).toHaveLength(1);
    expect(projected.rests[0]!.startStep).toBeCloseTo(2.75, 6);
    expect(projected.rests[0]!.durationSteps).toBeCloseTo(12.5, 6);

    // Playhead lookup handles fractional start, cycle wrap, slide overlap and rests.
    expect(activeMelodyNoteIndex(projected, null)).toBe(-1);
    expect(activeMelodyNoteIndex(projected, 15.5)).toBe(2);
    expect(activeMelodyNoteIndex(projected, 0.25)).toBe(2);
    expect(activeMelodyNoteIndex(projected, 0.6)).toBe(0);
    expect(activeMelodyNoteIndex(projected, 2.1)).toBe(1);
    expect(activeMelodyNoteIndex(projected, 8)).toBe(-1);

    // Formatting helpers.
    expect(midiOctave(60)).toBe(4);
    expect(midiPitchName(60)).toBe('C4');
    expect(formatStepNumber(0.5)).toBe('1.5');
    expect(formatDurationSteps(1.15)).toBe('1.15');
    expect(formatDurationSteps(1)).toBe('1');
  });

  it('handles complete silence and constant-pitch melodies without NaN or empty track lists', () => {
    const silentAcid = createModule('acid', 99, { fill: 0, steps: 16 });
    const silentPattern = modulePattern(silentAcid, C_MINOR);
    const tracks = acid.tracks(silentPattern, silentAcid.params);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.events).toEqual([]);
    expect(tracks[0]!.detail).toContain('Silent');
    expect(tracks[0]!.melody?.notes).toEqual([]);
    expect(tracks[0]!.melody?.silentSteps).toBe(16);
    expect(tracks[0]!.melody?.rests).toEqual([{ startStep: 0, durationSteps: 16, startPhase: 0, endPhase: 1 }]);
    expect(activeMelodyNoteIndex(tracks[0]!.melody!, 4)).toBe(-1);

    const singlePitchBass = createModule('bass', 7, { style: 0, steps: 4, range: 1, density: 0, octave: 2 });
    const bassTrack = bass.tracks(modulePattern(singlePitchBass, C_MINOR), singlePitchBass.params)[0]!;
    expect(bassTrack.melody?.notes).toHaveLength(1);
    expect(bassTrack.melody?.notes[0]!.pitchNorm).toBe(0.5);
    expect(Number.isFinite(bassTrack.melody!.notes[0]!.pitchNorm)).toBe(true);
  });
});

describe('Orbit Melody adapters · Acid and Bass', () => {
  it('exposes real generator bounds and options directly from acidParamSchema and bassParamSchema', () => {
    const acidMod = createModule('acid', 123);
    const acidTrack = acid.tracks(modulePattern(acidMod, C_MINOR), acidMod.params)[0]!;
    const acidControls = acid.controls(acidMod.params, 0, acidTrack);
    expect(acidControls.map(c => [c.key, c.min, c.max, c.step, c.unit])).toEqual(
      acidParamSchema.map(d => [d.key, d.min, d.max, d.step, d.unit]),
    );

    const bassMod = createModule('bass', 456);
    const bassTrack = bass.tracks(modulePattern(bassMod, C_MINOR), bassMod.params)[0]!;
    const bassControls = bass.controls(bassMod.params, 0, bassTrack);
    expect(bassControls.map(c => [c.key, c.min, c.max, c.step, c.unit, c.options])).toEqual(
      bassParamSchema.map(d => [d.key, d.min, d.max, d.step, d.unit, d.options]),
    );
  });

  it('handles length extremes (4 and 32 steps), key changes, and preserves seed and slot on edits', () => {
    for (const [type, adapter] of [['acid', acid], ['bass', bass]] as const) {
      for (const steps of [4, 7, 16, 32]) {
        const mod = createModule(type, 303, { steps });
        const pat = modulePattern(mod, C_MINOR);
        const track = adapter.tracks(pat, mod.params)[0]!;
        expect(track.length).toBe(steps);
        expect(track.steps).toHaveLength(steps);
        expect(track.melody?.length).toBe(steps);
        for (const note of track.melody!.notes) {
          expect(note.startPhase).toBeGreaterThanOrEqual(0);
          expect(note.startPhase).toBeLessThan(1);
          expect(note.stepIndex).toBeGreaterThanOrEqual(0);
          expect(note.stepIndex).toBeLessThan(steps);
        }
      }

      // Key changes update pitches deterministically without changing seed or params.
      const keyed = createModule(type, 808, { steps: 16 });
      const cTrack = adapter.tracks(modulePattern(keyed, C_MINOR), keyed.params)[0]!;
      const fsTrack = adapter.tracks(modulePattern(keyed, FSHARP_PHRYGIAN), keyed.params)[0]!;
      expect(cTrack.melody!.notes.map(n => n.pitch)).not.toEqual(fsTrack.melody!.notes.map(n => n.pitch));

      // Parameter edits preserve seed, active slot, and sibling slots.
      const slot2 = setModuleSlot(keyed, 2);
      const siblingBefore = structuredClone(slot2.slots[0]!);
      const edited = setModuleParams(slot2, { ...slot2.params, steps: 24, range: 3 });
      expect(edited.seed).toBe(slot2.seed);
      expect(edited.activeSlot).toBe(2);
      expect(edited.slots[2]!.seed).toBe(slot2.seed);
      expect(edited.slots[2]!.params.steps).toBe(24);
      expect(edited.slots[0]).toEqual(siblingBefore);
    }
  });

  it('produces identical Acid patterns, MIDI exports and Orbit projections across TS and WASM kernel preferences', () => {
    const originalPreference = acidKernelPreference();
    const acidMod = createModule('acid', 3030, { fill: 85, steps: 16, range: 3, decay: 60 });
    const baseRack = createRackState(STARTER_RACK);
    const rackWithAcid = { ...baseRack, key: C_MINOR, modules: [acidMod] };

    try {
      setAcidKernelPreference('typescript');
      const tsPattern = modulePattern(acidMod, C_MINOR);
      const tsSnapshot = toEngineSnapshot(rackWithAcid);
      const tsSmf = createSmfType1(rackWithAcid, 2, acidMod.id);
      const tsProjection = acid.tracks(tsPattern, acidMod.params);

      setAcidKernelPreference('webassembly');
      const wasmPattern = modulePattern(acidMod, C_MINOR);
      const wasmSnapshot = toEngineSnapshot(rackWithAcid);
      const wasmSmf = createSmfType1(rackWithAcid, 2, acidMod.id);
      const wasmProjection = acid.tracks(wasmPattern, acidMod.params);

      expect(wasmPattern).toEqual(tsPattern);
      expect(wasmSnapshot.modules[0]!.pattern).toEqual(tsSnapshot.modules[0]!.pattern);
      expect(Array.from(wasmSmf)).toEqual(Array.from(tsSmf));
      expect(wasmProjection).toEqual(tsProjection);
    } finally {
      setAcidKernelPreference(originalPreference);
    }
  });
});

describe('Orbit Melody adapters · Synth and Arp', () => {
  it('exposes real generator bounds and options directly from synthParamSchema and arpParamSchema', () => {
    const synthMod = createModule('synth', 201);
    const synthTrack = synth.tracks(modulePattern(synthMod, C_MINOR), synthMod.params)[0]!;
    const synthControls = synth.controls(synthMod.params, 0, synthTrack);
    expect(synthControls.map(c => [c.key, c.min, c.max, c.step, c.unit, c.options])).toEqual(
      synthParamSchema.map(d => [d.key, d.min, d.max, d.step, d.unit, d.options]),
    );

    const arpMod = createModule('arp', 202);
    const arpTrack = arp.tracks(modulePattern(arpMod, C_MINOR, [arpMod]), arpMod.params, { rackModules: [arpMod] })[0]!;
    const arpControls = arp.controls(arpMod.params, 0, arpTrack);
    expect(arpControls.map(c => [c.key, c.min, c.max, c.step, c.unit, c.options])).toEqual(
      arpParamSchema.map(d => [d.key, d.min, d.max, d.step, d.unit, d.options]),
    );
  });

  it('projects Synth contour, range, duration, 8–64 step extremes, density=0 cadence, key changes and slot isolation', () => {
    for (const steps of [8, 16, 32, 64]) {
      const mod = createModule('synth', 5150, { style: 3, steps, range: 3, gate: 85, density: 70 });
      const pat = modulePattern(mod, C_MINOR);
      const track = synth.tracks(pat, mod.params)[0]!;
      expect(track.length).toBe(steps);
      expect(track.steps).toHaveLength(steps);
      expect(track.detail).toContain('Answer');
      expect(track.detail).toContain('3 oct');
      expect(track.detail).toContain(`${steps} steps`);
      expect(track.detail).toContain('Gate 85%');
      expect(track.melody!.notes.length).toBeGreaterThan(0);
      for (const note of track.melody!.notes) {
        expect(note.durationSteps).toBeCloseTo(1.7, 6);
        expect(note.startPhase).toBeGreaterThanOrEqual(0);
        expect(note.startPhase).toBeLessThan(1);
      }
    }

    // Density = 0 keeps only the tonic cadence note with finite centered pitchNorm.
    const cadenceOnly = createModule('synth', 77, { density: 0, steps: 16, style: 0, range: 1, octave: 4 });
    const cadenceTrack = synth.tracks(modulePattern(cadenceOnly, C_MINOR), cadenceOnly.params)[0]!;
    expect(cadenceTrack.melody!.notes).toHaveLength(1);
    expect(cadenceTrack.melody!.notes[0]!.pitchNorm).toBe(0.5);
    expect(cadenceTrack.melody!.notes[0]!.accent).toBe(true);

    // Key change transposes Synth deterministically; slot edits preserve seed and sibling slots.
    const base = createModule('synth', 909, { style: 1, steps: 16 });
    const cPitches = synth.tracks(modulePattern(base, C_MINOR), base.params)[0]!.melody!.notes.map(n => n.pitch);
    const fsPitches = synth.tracks(modulePattern(base, FSHARP_PHRYGIAN), base.params)[0]!.melody!.notes.map(n => n.pitch);
    expect(fsPitches).not.toEqual(cPitches);

    const slot3 = setModuleSlot(base, 3);
    const slot0Before = structuredClone(slot3.slots[0]!);
    const edited = setModuleParams(slot3, { ...slot3.params, style: 4, steps: 32, gate: 50 });
    expect(edited.seed).toBe(slot3.seed);
    expect(edited.activeSlot).toBe(3);
    expect(edited.slots[0]).toEqual(slot0Before);
  });

  it('projects Arp direction, rate resolution (1/4 through 1/32), span and gate accurately', () => {
    const expectedCounts = [
      { rate: 0, label: '1/4', stepSize: 4, count: 4 },
      { rate: 1, label: '1/8', stepSize: 2, count: 8 },
      { rate: 2, label: '1/16', stepSize: 1, count: 16 },
      { rate: 3, label: '1/32', stepSize: 0.5, count: 32 },
    ] as const;

    for (const entry of expectedCounts) {
      const mod = createModule('arp', 404, { direction: 2, rate: entry.rate, span: 3, gate: 50, followChords: 0, octave: 3 });
      const pat = modulePattern(mod, C_MINOR, [mod]);
      const track = arp.tracks(pat, mod.params, { rackModules: [mod] })[0]!;
      expect(track.length).toBe(16);
      expect(track.context).toBe('Key chord');
      expect(track.detail).toContain(`Up / down · ${entry.label} · 3 oct · Gate 50%`);
      expect(track.melody!.notes).toHaveLength(entry.count);
      expect(track.melody!.notes[0]!.durationSteps).toBeCloseTo(entry.stepSize * 0.5, 6);
      if (entry.rate === 3) {
        // 1/32 preserves fractional half-step starts and active playhead resolution.
        expect(track.melody!.notes[1]!.startStep).toBe(0.5);
        expect(activeMelodyNoteIndex(track.melody!, 0.1)).toBe(0);
        expect(activeMelodyNoteIndex(track.melody!, 0.6)).toBe(1);
        expect(activeMelodyNoteIndex(track.melody!, 0.9)).toBe(-1);
      }
    }
  });

  it('follows real Chords context in modulePattern, reacts to origin change/removal and scenes, and never writes derived notes to the Arp slot', () => {
    const arpFollow = createModule('arp', 1001, { direction: 0, rate: 2, span: 2, gate: 65, followChords: 1, octave: 3 });
    const arpFixed = createModule('arp', 1002, { direction: 0, rate: 2, span: 2, gate: 65, followChords: 0, octave: 3 });
    const chordsA = { ...createModule('chords', 2001, { length: 4, quality: 0, duration: 8, strum: 0 }), name: 'Pad Chords' };
    const chordsB = { ...createModule('chords', 2002, { length: 4, quality: 4, duration: 4, strum: 0 }), name: 'Lead Chords' };

    const slotSnapshotBefore = structuredClone(arpFollow.slots);

    // 1. With no Chords in rack: fallback to key chord and report No Chords context.
    const noChordsRack = [arpFollow, arpFixed];
    const fallbackPattern = modulePattern(arpFollow, C_MINOR, noChordsRack);
    const fallbackTrack = arp.tracks(fallbackPattern, arpFollow.params, { rackModules: noChordsRack })[0]!;
    expect(fallbackTrack.context).toBe('No Chords · Key fallback');

    // 2. With chordsA present: Follow Chords uses chordsA pitches and reports its name.
    const withChordsA = [chordsA, arpFollow, arpFixed];
    const followAPattern = modulePattern(arpFollow, C_MINOR, withChordsA);
    const followATrack = arp.tracks(followAPattern, arpFollow.params, { rackModules: withChordsA })[0]!;
    expect(followATrack.context).toBe('Following Pad Chords');
    expect(followAPattern.events.map(e => e.pitch)).not.toEqual(fallbackPattern.events.map(e => e.pitch));

    // Fixed Arp (followChords=0) is unaffected by chordsA.
    const fixedWithout = modulePattern(arpFixed, C_MINOR, noChordsRack);
    const fixedWith = modulePattern(arpFixed, C_MINOR, withChordsA);
    expect(fixedWith).toEqual(fixedWithout);

    // 3. Changing chordsA (quality/duration) updates Arp Orbit without mutating Arp's slot.
    const mutatedChordsA = setModuleSeed(setModuleParams(chordsA, { ...chordsA.params, quality: 2, duration: 4 }), 9999);
    const withMutatedA = [mutatedChordsA, arpFollow, arpFixed];
    const mutatedPattern = modulePattern(arpFollow, C_MINOR, withMutatedA);
    expect(mutatedPattern.events.map(e => e.pitch)).not.toEqual(followAPattern.events.map(e => e.pitch));

    // Scene switching Chords to a slot with a different chord quality updates Arp dynamically.
    const chordsWithSlot3 = setModuleSlot(
      setModuleParams(setModuleSlot(chordsA, 3), { ...chordsA.params, quality: 3, duration: 4 }),
      0,
    );
    const baseRack = createRackState(STARTER_RACK);
    const sceneRack = { ...baseRack, key: C_MINOR, modules: [chordsWithSlot3, arpFollow] };
    const afterScene = applyScene(sceneRack, { id: 'scene-1', name: 'Bridge', assignments: { [chordsWithSlot3.id]: 3 } });
    const afterSceneArp = afterScene.modules.find(m => m.id === arpFollow.id)!;
    const afterScenePattern = modulePattern(afterSceneArp, C_MINOR, afterScene.modules);
    expect(afterScenePattern.events.map(e => e.pitch)).not.toEqual(followAPattern.events.map(e => e.pitch));

    // 4. Origin change: deleting chordsA promotes chordsB as the Chords source.
    const withChordsB = [chordsB, arpFollow, arpFixed];
    const followBPattern = modulePattern(arpFollow, C_MINOR, withChordsB);
    const followBTrack = arp.tracks(followBPattern, arpFollow.params, { rackModules: withChordsB })[0]!;
    expect(followBTrack.context).toBe('Following Lead Chords');
    expect(followBPattern.events.map(e => e.pitch)).not.toEqual(followAPattern.events.map(e => e.pitch));

    // 5. Origin disappearance: deleting all Chords returns to exact fallback.
    const backToFallback = modulePattern(arpFollow, C_MINOR, [arpFollow, arpFixed]);
    expect(backToFallback).toEqual(fallbackPattern);

    // 6. Arp slot was never modified and holds no derived notes.
    expect(arpFollow.slots).toEqual(slotSnapshotBefore);
    expect(arpFollow.slots[arpFollow.activeSlot]!.pattern).toBeNull();
    expect(arpFollow.slots[arpFollow.activeSlot]!.handEdited).toBe(false);
    expect(afterSceneArp.slots).toEqual(slotSnapshotBefore);
  });
});
