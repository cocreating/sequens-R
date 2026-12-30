import { describe, expect, it } from 'vitest';
import type { MusicalKey, Pattern } from '../../src/lib/core/pattern';
import { droneParamSchema } from '../../src/lib/generators/drone';
import { resonatorParamSchema } from '../../src/lib/generators/resonator';
import { drone, resonator } from '../../src/lib/orbit/adapters';
import {
  activeFieldSegmentIndex,
  formatBarSpan,
  harmonicStackAt,
  projectFieldLane,
} from '../../src/lib/orbit/field';
import { activeMelodyNoteIndices, projectMelody } from '../../src/lib/orbit/melody';
import { createSmfType1 } from '../../src/lib/export/smf';
import { RESONATOR_UNAVAILABLE_MESSAGE } from '../../src/lib/audio/wasm-modules';
import { STARTER_RACK } from '../../src/lib/share/starter';
import {
  createModule,
  createRackState,
  modulePattern,
  selectModulePreset,
  setModuleParams,
  setModuleSlot,
  toEngineSnapshot,
} from '../../src/lib/state/rack';

const C_MINOR: MusicalKey = { root: 0, scale: 'minor' };
const E_LYDIAN: MusicalKey = { root: 4, scale: 'lydian' };

describe('Orbit Resonator · excitation events, overlapping voices and synthesis tail', () => {
  it('exposes real generator bounds and options directly from resonatorParamSchema', () => {
    const mod = createModule('resonator', 701);
    const track = resonator.tracks(modulePattern(mod, C_MINOR), mod.params, { sound: mod.sound, bpm: 110 })[0]!;
    const controls = resonator.controls(mod.params, 0, track);
    expect(controls.map((c) => [c.key, c.min, c.max, c.step, c.unit, c.options])).toEqual(
      resonatorParamSchema.map((d) => [d.key, d.min, d.max, d.step, d.unit, d.options]),
    );
  });

  it('distinguishes musical gate duration from declarative synthesis ring tail and tracks overlapping voices', () => {
    const base = createModule('resonator', 420, { style: 3, steps: 32, density: 80, length: 75, octave: 4, range: 2, dynamics: 50 });
    const wood = selectModulePreset(base, 'resonator-wood-v1');
    const bowl = selectModulePreset(base, 'resonator-bowl-v1');
    const pat = modulePattern(base, C_MINOR);

    const woodTrack = resonator.tracks(pat, wood.params, { sound: wood.sound, bpm: 120 })[0]!;
    const bowlTrack = resonator.tracks(pat, bowl.params, { sound: bowl.sound, bpm: 120 })[0]!;

    // Same musical pattern and gate arcs regardless of sound preset.
    expect(woodTrack.events).toEqual(bowlTrack.events);
    expect(woodTrack.melody!.notes.map((n) => n.durationSteps)).toEqual(
      bowlTrack.melody!.notes.map((n) => n.durationSteps),
    );
    expect(woodTrack.melody!.notes.map((n) => n.segments)).toEqual(
      bowlTrack.melody!.notes.map((n) => n.segments),
    );

    // Synthesis ring tails differ declaratively from SoundState (Glass Bowl rings far longer than Wood Bar).
    expect(bowlTrack.melody!.synthesisTail!.seconds).toBeGreaterThan(woodTrack.melody!.synthesisTail!.seconds * 4);
    expect(bowlTrack.melody!.synthesisTail!.label).toContain('Strike / Glass');
    expect(woodTrack.melody!.synthesisTail!.label).toContain('Strike / Bar');
    expect(bowlTrack.context).toBe('Strike / Glass');
    expect(woodTrack.context).toBe('Strike / Bar');

    // Strum rolls 3–4 chord tones over consecutive steps with long musical gates -> overlapping voices.
    expect(woodTrack.melody!.maxOverlap).toBeGreaterThanOrEqual(3);
    const activeAtStep3 = activeMelodyNoteIndices(woodTrack.melody!, 3.1);
    expect(activeAtStep3.length).toBeGreaterThanOrEqual(3);
    expect(activeMelodyNoteIndices(woodTrack.melody!, null)).toEqual([]);
  });

  it('handles length extremes (8 and 64 steps), cycle wrap for both musical gates and synthesis tails, and density=0 anchor', () => {
    for (const steps of [8, 16, 32, 64]) {
      const mod = createModule('resonator', 808, { style: 0, steps, density: 45, length: 65 });
      const pat = modulePattern(mod, C_MINOR);
      const track = resonator.tracks(pat, mod.params, { sound: mod.sound, bpm: 120 })[0]!;
      expect(track.length).toBe(steps);
      expect(track.steps).toHaveLength(steps);
      expect(track.melody!.notes.length).toBeGreaterThan(0);
    }

    // Density = 0 keeps the step-0 anchor excitation.
    const sparse = createModule('resonator', 55, { style: 0, steps: 16, density: 0, length: 50 });
    const sparseTrack = resonator.tracks(modulePattern(sparse, C_MINOR), sparse.params, { sound: sparse.sound, bpm: 120 })[0]!;
    expect(sparseTrack.melody!.notes).toHaveLength(1);
    expect(sparseTrack.melody!.notes[0]!.startStep).toBe(0);

    // Wrapped musical gate and wrapped synthesis tail across the 1 -> 0 cycle boundary.
    const wrappedPattern: Pattern = {
      lengthSteps: 16,
      stepsPerBeat: 4,
      events: [
        { startStep: 13, durationSteps: 2, pitch: 60, velocity: 96 }, // ends at 15, synthesis tail wraps across 16 -> 0
        { startStep: 15, durationSteps: 3, pitch: 67, velocity: 108 }, // musical gate itself wraps 15 -> 2
      ],
    };
    const projected = projectMelody(wrappedPattern, {
      synthesisTail: { label: 'Ring ~2 s · Pluck / String', seconds: 2, bpm: 120 },
    });
    const [first, second] = projected.notes;
    expect(first!.wraps).toBe(false);
    expect(first!.tailWraps).toBe(true);
    expect(first!.tailSegments).toHaveLength(2);
    expect(first!.tailSegments[0]!.start).toBeCloseTo(15 / 16, 6);
    expect(first!.tailSegments[0]!.end).toBe(1);
    expect(first!.tailSegments[1]!.start).toBe(0);
    expect(first!.tailSegments[1]!.end).toBeGreaterThan(0);

    expect(second!.wraps).toBe(true);
    expect(second!.segments).toHaveLength(2);
    expect(second!.tailWraps).toBe(true);
    expect(activeMelodyNoteIndices(projected, 15.5)).toEqual([1]);
    expect(activeMelodyNoteIndices(projected, 0.5)).toEqual([1]);
  });

  it('keeps Resonator Orbit projection, edits, slot isolation and MIDI export available when WASM audio is unavailable', () => {
    const resA = createModule('resonator', 301, { style: 2, steps: 32, density: 60 });
    const resB = createModule('resonator', 302, { style: 1, steps: 16, density: 35 });
    const patA = modulePattern(resA, C_MINOR);
    const patB = modulePattern(resB, C_MINOR);

    const normalTrack = resonator.tracks(patA, resA.params, { sound: resA.sound, bpm: 100 })[0]!;
    const unavailableTrack = resonator.tracks(patA, resA.params, {
      sound: resA.sound,
      bpm: 100,
      engineNotice: RESONATOR_UNAVAILABLE_MESSAGE,
    })[0]!;

    expect(unavailableTrack.events).toEqual(normalTrack.events);
    expect(unavailableTrack.melody).toEqual(normalTrack.melody);
    expect(unavailableTrack.context).toBe('WASM audio unavailable · Musical & MIDI active');

    // Independent instances produce distinct projections.
    const trackB = resonator.tracks(patB, resB.params, { sound: resB.sound, bpm: 100 })[0]!;
    expect(trackB.length).toBe(16);
    expect(normalTrack.length).toBe(32);
    expect(trackB.events).not.toEqual(normalTrack.events);

    // Slot & seed preservation and valid SMF output.
    const slot2 = setModuleSlot(resA, 2);
    const slot0Before = structuredClone(slot2.slots[0]!);
    const edited = setModuleParams(slot2, { ...slot2.params, style: 3, steps: 64 });
    expect(edited.seed).toBe(slot2.seed);
    expect(edited.activeSlot).toBe(2);
    expect(edited.slots[0]).toEqual(slot0Before);

    const rack = { ...createRackState(STARTER_RACK), key: C_MINOR, modules: [edited] };
    const smf = createSmfType1(rack, 2, edited.id);
    expect(smf.byteLength).toBeGreaterThan(40);
  });
});

describe('Orbit Drone · continuous harmonic field, evolution, long cycles and lane solo', () => {
  it('exposes real generator bounds and options directly from droneParamSchema', () => {
    const mod = createModule('drone', 901);
    const tracks = drone.tracks(modulePattern(mod, C_MINOR), mod.params, { sound: mod.sound });
    const controls = drone.controls(mod.params, 0, tracks[0]!);
    expect(controls.map((c) => [c.key, c.min, c.max, c.step, c.unit, c.options])).toEqual(
      droneParamSchema.map((d) => [d.key, d.min, d.max, d.step, d.unit, d.options]),
    );
  });

  it('projects long 8-bar (128-step) 4-voice continuous fields with uninterrupted anchor, glides, wrap and harmonic stacks', () => {
    const longDrone = createModule('drone', 4242, {
      field: 5, // Wandering
      bars: 3, // 8 bars = 128 steps
      voices: 4,
      octave: 2,
      spread: 80,
      change: 95,
      tension: 65,
    });
    const pat = modulePattern(longDrone, C_MINOR);
    expect(pat.lengthSteps).toBe(128);

    const tracks = drone.tracks(pat, longDrone.params, { sound: longDrone.sound });
    expect(tracks).toHaveLength(4);
    expect(tracks.map((t) => t.name)).toEqual(['Anchor', 'Voice 2', 'Voice 3', 'Voice 4']);

    // Anchor (lane 0) covers the entire 128-step / 8-bar cycle without interruption or invented attacks.
    const anchor = tracks[0]!.field!;
    expect(anchor.isAnchor).toBe(true);
    expect(anchor.bars).toBe(8);
    expect(anchor.length).toBe(128);
    expect(anchor.segments).toHaveLength(1);
    expect(anchor.segments[0]!.durationSteps).toBe(128);
    expect(anchor.segments[0]!.durationBars).toBe(8);
    expect(anchor.segments[0]!.durationBeats).toBe(32);
    expect(anchor.transitionCount).toBe(0);
    expect(tracks[0]!.detail).toContain('Uninterrupted');

    // Every voice has complete continuous coverage across all 128 steps with zero gaps.
    for (const track of tracks) {
      const field = track.field!;
      const totalSteps = field.segments.reduce((sum, seg) => sum + seg.durationSteps, 0);
      expect(totalSteps).toBe(128);
      for (let i = 1; i < field.segments.length; i++) {
        expect(field.segments[i]!.wrappedStartStep).toBe(field.segments[i - 1]!.rawEndStep);
      }
    }

    // At least one upper voice evolves across bars and tracks glides cleanly.
    const evolving = tracks.slice(1).filter((t) => t.field!.transitionCount > 0);
    expect(evolving.length).toBeGreaterThan(0);

    // Stopped playback returns -1; active playback wraps cleanly across 128 steps.
    expect(activeFieldSegmentIndex(anchor, null)).toBe(-1);
    expect(activeFieldSegmentIndex(anchor, 0)).toBe(0);
    expect(activeFieldSegmentIndex(anchor, 127.75)).toBe(0);
    expect(activeFieldSegmentIndex(anchor, 128)).toBe(0);
    expect(activeFieldSegmentIndex(anchor, 255.5)).toBe(0);

    // Overlapping harmonic stack always contains all 4 voices at any bar in the 8-bar cycle.
    for (let bar = 0; bar < 8; bar++) {
      const stack = harmonicStackAt(tracks, bar * 16 + 0.5);
      expect(stack).toHaveLength(4);
      expect(stack.map((entry) => entry.lane)).toEqual([0, 1, 2, 3]);
    }
  });

  it('detects loop-boundary pitch wrap transitions and synthetic wrapped segments', () => {
    const wrapFieldPattern: Pattern = {
      lengthSteps: 64,
      stepsPerBeat: 4,
      events: [
        { startStep: 0, durationSteps: 64, pitch: 48, velocity: 84, lane: 0, accent: true },
        { startStep: 0, durationSteps: 32, pitch: 55, velocity: 78, lane: 1 },
        { startStep: 32, durationSteps: 32, pitch: 60, velocity: 80, lane: 1 },
      ],
    };
    const lane1 = projectFieldLane(wrapFieldPattern, 1, { minPitch: 48, maxPitch: 60 });
    expect(lane1.bars).toBe(4);
    expect(lane1.wrapsPitch).toBe(true);
    expect(lane1.transitionCount).toBe(2);
    expect(lane1.segments[0]!.glidesFrom).toBe('C4');
    expect(lane1.segments[0]!.glidesTo).toBe('C4');
    expect(lane1.segments[1]!.glidesFrom).toBe('G3');
    expect(lane1.segments[1]!.glidesTo).toBe('G3');
    expect(lane1.segments[1]!.wrapsToDifferentPitch).toBe(true);
    expect(formatBarSpan(lane1.segments[0]!)).toBe('Bars 1–2');
    expect(formatBarSpan(lane1.segments[1]!)).toBe('Bars 3–4');
    expect(activeFieldSegmentIndex(lane1, 31.5)).toBe(0);
    expect(activeFieldSegmentIndex(lane1, 32)).toBe(1);
    expect(activeFieldSegmentIndex(lane1, 64)).toBe(0);

    // Synthetic segment whose duration crosses the cycle end.
    const crossed: Pattern = {
      lengthSteps: 32,
      stepsPerBeat: 4,
      events: [{ startStep: 24, durationSteps: 16, pitch: 55, velocity: 80, lane: 0 }],
    };
    const wrapped = projectFieldLane(crossed, 0);
    expect(wrapped.segments[0]!.wraps).toBe(true);
    expect(wrapped.segments[0]!.segments).toHaveLength(2);
    expect(formatBarSpan(wrapped.segments[0]!)).toContain('wraps');
    expect(activeFieldSegmentIndex(wrapped, 26)).toBe(0);
    expect(activeFieldSegmentIndex(wrapped, 4)).toBe(0);
    expect(activeFieldSegmentIndex(wrapped, 16)).toBe(-1);
  });

  it('distinguishes musical span from declarative synthesis envelope, supports lane solo and independent instances', () => {
    const deep = selectModulePreset(createModule('drone', 101, { bars: 1, voices: 3 }), 'drone-deep-v1');
    const glass = selectModulePreset(createModule('drone', 102, { bars: 3, voices: 4 }), 'drone-glass-v1');

    const deepTracks = drone.tracks(modulePattern(deep, C_MINOR), deep.params, { sound: deep.sound });
    const glassTracks = drone.tracks(modulePattern(glass, E_LYDIAN), glass.params, { sound: glass.sound });

    expect(deepTracks[0]!.field!.synthesis!.body).toBe('Pure');
    expect(glassTracks[0]!.field!.synthesis!.body).toBe('Glass');
    expect(deepTracks[0]!.field!.synthesis!.releaseSeconds).toBeGreaterThan(7);
    expect(glassTracks[0]!.field!.synthesis!.glideSeconds).toBeGreaterThan(deepTracks[0]!.field!.synthesis!.glideSeconds);
    expect(deepTracks).toHaveLength(3);
    expect(glassTracks).toHaveLength(4);

    // Key change transposes Drone deterministically without mutating seed/slot.
    const cPitch = drone.tracks(modulePattern(deep, C_MINOR), deep.params)[0]!.field!.segments[0]!.pitch;
    const ePitch = drone.tracks(modulePattern(deep, E_LYDIAN), deep.params)[0]!.field!.segments[0]!.pitch;
    expect(ePitch).not.toBe(cPitch);

    // Transient lane solo isolates a single Drone voice in the engine snapshot without mutating the rack.
    const rack = { ...createRackState(STARTER_RACK), key: C_MINOR, modules: [deep, glass] };
    const full = toEngineSnapshot(rack);
    const soloed = toEngineSnapshot(rack, { id: deep.id, lane: 1 });
    expect(soloed.modules.map((m) => m.solo)).toEqual([true, false]);
    expect(soloed.modules[0]!.pattern.events.every((event) => event.lane === 1)).toBe(true);
    expect(soloed.modules[0]!.pattern.events.length).toBeGreaterThan(0);
    expect(toEngineSnapshot(rack)).toEqual(full);
  });
});
