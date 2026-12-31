import { describe, expect, it } from 'vitest';
import type { MusicalKey, Pattern } from '../../src/lib/core/pattern';
import { chordsParamSchema } from '../../src/lib/generators/chords';
import { createSmfType1 } from '../../src/lib/export/smf';
import { readMidi } from '../../src/lib/midi/orbit';
import { chords as chordsAdapter } from '../../src/lib/orbit/adapters';
import {
  activeHarmonyChordIndex,
  activeHarmonyVoiceIndices,
  formatChordBars,
  projectHarmony,
} from '../../src/lib/orbit/harmony';
import { STARTER_RACK } from '../../src/lib/share/starter';
import {
  chordEventsForModule,
  createModule,
  createRackState,
  modulePattern,
  setModuleParams,
  setModuleSlot,
} from '../../src/lib/state/rack';
import { chordAtStep, stampChord } from '../../src/lib/ui/piano-roll-model';

const C_MAJOR: MusicalKey = { root: 0, scale: 'major' };
const A_MINOR: MusicalKey = { root: 9, scale: 'minor' };
const D_DORIAN: MusicalKey = { root: 2, scale: 'dorian' };

describe('Orbit Harmony projection and Chords adapter', () => {
  it('groups simultaneous and strummed chords via chordEventsForModule without losing real voice offsets', () => {
    const mod = createModule('chords', 42, { length: 4, quality: 2, duration: 16, strum: 100 });
    const pattern = modulePattern(mod, C_MAJOR);
    const contextChords = chordEventsForModule(mod, C_MAJOR);
    const track = chordsAdapter.tracks(pattern, mod.params, {
      module: mod,
      musicalKey: C_MAJOR,
      rackModules: [mod],
    })[0]!;
    const harmony = track.harmony!;

    expect(harmony.chords).toHaveLength(contextChords.length);
    expect(harmony.chords).toHaveLength(4);
    expect(harmony.minVoiceCount).toBe(5);
    expect(harmony.maxVoiceCount).toBe(5);
    expect(harmony.totalVoices).toBe(20);
    expect(harmony.hasStrum).toBe(true);
    expect(harmony.maxStrumSpanSteps).toBeCloseTo(1, 6);

    // Every voice preserves its exact real NoteEvent startStep, strumOffsetSteps, durationSteps, and velocity.
    const first = harmony.chords[0]!;
    expect(first.voices.map((voice) => voice.strumOffsetSteps)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(first.voices.map((voice) => voice.durationSteps)).toEqual([16, 15.75, 15.5, 15.25, 15]);
    expect(first.voices.map((voice) => voice.event)).toEqual(pattern.events.slice(0, 5));

    // Playback voice activation respects staggered strum onsets.
    expect(activeHarmonyChordIndex(harmony, 0.1)).toBe(0);
    expect(activeHarmonyVoiceIndices(first, 0.1, harmony.length)).toEqual([0]);
    expect(activeHarmonyVoiceIndices(first, 0.6, harmony.length)).toEqual([0, 1, 2]);
    expect(activeHarmonyVoiceIndices(first, 1.5, harmony.length)).toEqual([0, 1, 2, 3, 4]);
  });

  it('does not assume one chord per bar and handles cycle extremes from 4 to 256 steps', () => {
    const oneBeat = createModule('chords', 7, { length: 1, quality: 0, duration: 4, strum: 0 });
    const shortTrack = chordsAdapter.tracks(modulePattern(oneBeat, C_MAJOR), oneBeat.params, {
      module: oneBeat,
      musicalKey: C_MAJOR,
    })[0]!;
    expect(shortTrack.length).toBe(4);
    expect(shortTrack.harmony!.chords).toHaveLength(1);
    expect(shortTrack.harmony!.hasStrum).toBe(false);
    expect(formatChordBars(4, 4)).toBe('1 beat');

    const oddDuration = createModule('chords', 7, { length: 3, quality: 1, duration: 12, strum: 40 });
    const oddTrack = chordsAdapter.tracks(modulePattern(oddDuration, C_MAJOR), oddDuration.params, {
      module: oddDuration,
      musicalKey: C_MAJOR,
    })[0]!;
    expect(oddTrack.length).toBe(36);
    expect(oddTrack.harmony!.chords.map((chord) => chord.startStep)).toEqual([0, 12, 24]);
    expect(oddTrack.harmony!.chords.every((chord) => chord.durationSteps === 12)).toBe(true);

    const sixteenBars = createModule('chords', 7, { length: 8, quality: 2, duration: 32, strum: 25 });
    const longTrack = chordsAdapter.tracks(modulePattern(sixteenBars, C_MAJOR), sixteenBars.params, {
      module: sixteenBars,
      musicalKey: C_MAJOR,
    })[0]!;
    expect(longTrack.length).toBe(256);
    expect(longTrack.harmony!.bars).toBe(16);
    expect(longTrack.harmony!.chords).toHaveLength(8);
    expect(longTrack.harmony!.totalVoices).toBe(40);
    expect(formatChordBars(256, 4)).toBe('16 bars');
  });

  it('recognizes inversions, silences, inter-chord rests, and cycle-wrapping voices', () => {
    // Silent pattern retains one valid track and full-cycle rest.
    const silent: Pattern = { lengthSteps: 32, stepsPerBeat: 4, events: [] };
    const silentTrack = chordsAdapter.tracks(silent, { length: 4, quality: 0, duration: 8, strum: 0 }, {
      musicalKey: C_MAJOR,
    })[0]!;
    expect(silentTrack.harmony!.chords).toHaveLength(0);
    expect(silentTrack.harmony!.rests).toEqual([{ startStep: 0, durationSteps: 32, startPhase: 0, endPhase: 1 }]);
    expect(silentTrack.harmony!.progressionSummary).toBe('Silent');

    // Pattern with 1st inversion C/E, inter-chord rest, and cycle-wrapping 2nd inversion G/D.
    const custom: Pattern = {
      lengthSteps: 16,
      stepsPerBeat: 4,
      events: [
        // C major 1st inversion (E3, G3, C4) at step 0, dur 4
        { startStep: 0, durationSteps: 4, pitch: 52, velocity: 84 },
        { startStep: 0, durationSteps: 4, pitch: 55, velocity: 84 },
        { startStep: 0, durationSteps: 4, pitch: 60, velocity: 84 },
        // Rest from step 4 to 12
        // G major 2nd inversion (D3, G3, B3) at step 12, dur 6 (wraps across 16 -> 2)
        { startStep: 12, durationSteps: 6, pitch: 50, velocity: 80 },
        { startStep: 12.25, durationSteps: 5.75, pitch: 55, velocity: 82 },
        { startStep: 12.5, durationSteps: 5.5, pitch: 59, velocity: 85 },
      ],
    };
    const harmony = projectHarmony(custom, { musicalKey: C_MAJOR });
    expect(harmony.hasInversions).toBe(true);
    expect(harmony.chords).toHaveLength(2);
    expect(harmony.chords[0]).toMatchObject({
      symbol: 'C/E',
      roman: 'I',
      inversion: 1,
      inversionLabel: '1st inv',
      wraps: false,
    });
    expect(harmony.chords[1]).toMatchObject({
      symbol: 'G/D',
      roman: 'V',
      inversion: 2,
      inversionLabel: '2nd inv',
      wraps: true,
      isStrummed: true,
    });
    expect(harmony.chords[1]!.voices[0]!.segments).toHaveLength(2);
    expect(harmony.rests).toEqual([{ startStep: 4, durationSteps: 8, startPhase: 0.25, endPhase: 0.75 }]);
    expect(activeHarmonyChordIndex(harmony, 1)).toBe(1); // Wrapped tail active at step 1
    expect(activeHarmonyChordIndex(harmony, 6)).toBe(-1); // Rest at step 6
  });

  it('updates tonal labels across scale changes and handles pentatonic/blues scales cleanly', () => {
    const mod = createModule('chords', 19, { length: 4, quality: 1, duration: 16, strum: 0 });
    const cMaj = chordsAdapter.tracks(modulePattern(mod, C_MAJOR), mod.params, { module: mod, musicalKey: C_MAJOR })[0]!.harmony!;
    const aMin = chordsAdapter.tracks(modulePattern(mod, A_MINOR), mod.params, { module: mod, musicalKey: A_MINOR })[0]!.harmony!;
    const dDor = chordsAdapter.tracks(modulePattern(mod, D_DORIAN), mod.params, { module: mod, musicalKey: D_DORIAN })[0]!.harmony!;

    expect(cMaj.chords[0]!.symbol).toBe('Cmaj7');
    expect(cMaj.chords[0]!.roman).toBe('I');
    expect(aMin.chords[0]!.symbol).toBe('Am7');
    expect(aMin.chords[0]!.roman).toBe('i');
    expect(dDor.chords[0]!.symbol).toBe('Dm7');
    expect(dDor.chords[0]!.roman).toBe('i');

    for (const scale of ['pentMinor', 'blues', 'locrian', 'harmonicMinor'] as const) {
      const key: MusicalKey = { root: 5, scale };
      const track = chordsAdapter.tracks(modulePattern(mod, key), mod.params, { module: mod, musicalKey: key })[0]!;
      expect(track.harmony!.chords).toHaveLength(4);
      expect(track.harmony!.chords.every((chord) => chord.symbol.length > 0)).toBe(true);
    }
  });

  it('exposes real schema controls, preserves slot and seed, and propagates edits to Arp and Piano', () => {
    const chordsMod = setModuleSlot(createModule('chords', 123, { length: 4, quality: 0, duration: 16, strum: 0 }), 2);
    const arpMod = createModule('arp', 456, { direction: 0, rate: 2, span: 1, gate: 68, followChords: 1, octave: 3 });
    const pianoMod = createModule('piano', 789);
    const rackModules = [chordsMod, arpMod, pianoMod];

    const track = chordsAdapter.tracks(modulePattern(chordsMod, C_MAJOR, rackModules), chordsMod.params, {
      module: chordsMod,
      musicalKey: C_MAJOR,
      rackModules,
    })[0]!;
    expect(track.context).toBe('Feeds Arp & Piano');

    const controls = chordsAdapter.controls(chordsMod.params, 0, track);
    expect(controls.map((control) => control.key)).toEqual(chordsParamSchema.map((def) => def.key));
    expect(controls.find((c) => c.key === 'length')).toMatchObject({ min: 1, max: 8, step: 1 });
    expect(controls.find((c) => c.key === 'quality')?.options).toEqual(['Triad', '7th', '9th', 'Sus 2', 'Sus 4']);
    expect(controls.find((c) => c.key === 'duration')).toMatchObject({ min: 4, max: 32, step: 4 });
    expect(controls.find((c) => c.key === 'strum')).toMatchObject({ min: 0, max: 100, step: 1 });

    // Edit Chords quality Triad -> 9th and duration 16 -> 8: seed & activeSlot stay intact.
    const editedChords = setModuleParams(chordsMod, { ...chordsMod.params, quality: 2, duration: 8 });
    expect(editedChords.activeSlot).toBe(2);
    expect(editedChords.seed).toBe(chordsMod.seed);

    // Downstream Arp with Follow Chords reflects the updated 5-note 9th chord pitches without mutating Arp's slot.
    const arpBefore = modulePattern(arpMod, C_MAJOR, [chordsMod, arpMod]);
    const arpAfter = modulePattern(arpMod, C_MAJOR, [editedChords, arpMod]);
    expect(arpAfter.events.map((e) => e.pitch)).not.toEqual(arpBefore.events.map((e) => e.pitch));
    expect(arpMod.slots[arpMod.activeSlot]!.pattern).toBeNull();

    // Downstream Piano chord context & stamping reflect the updated 5-note 9th chord.
    const pianoChordsBefore = chordEventsForModule(chordsMod, C_MAJOR);
    const pianoChordsAfter = chordEventsForModule(editedChords, C_MAJOR);
    expect(chordAtStep(pianoChordsBefore, 0)!.pitches).toHaveLength(3);
    expect(chordAtStep(pianoChordsAfter, 0)!.pitches).toHaveLength(5);
    const stamped = stampChord({ lengthSteps: 16, stepsPerBeat: 4, events: [] }, chordAtStep(pianoChordsAfter, 0)!, 0);
    expect(stamped.events).toHaveLength(5);
  });

  it('exports polyphonic SMF Type 1 MIDI preserving simultaneous and strummed voices', () => {
    const baseRack = createRackState(STARTER_RACK);
    const simultaneous = createModule('chords', 42, { length: 2, quality: 1, duration: 8, strum: 0 });
    const strummed = createModule('chords', 42, { length: 2, quality: 1, duration: 8, strum: 100 });
    const smfSim = createSmfType1({ ...baseRack, key: C_MAJOR, modules: [simultaneous] }, 1, simultaneous.id);
    const smfStrum = createSmfType1({ ...baseRack, key: C_MAJOR, modules: [strummed] }, 1, strummed.id);
    const parsedSim = readMidi(smfSim);
    const parsedStrum = readMidi(smfStrum);

    // 2 chords × 4 voices (7th) = 8 polyphonic note events in 1 bar (16 steps).
    expect(parsedSim.hits).toHaveLength(8);
    expect(parsedStrum.hits).toHaveLength(8);
    // Simultaneous chord puts all 4 distinct pitches at step 0.
    const firstSim = parsedSim.hits.slice(0, 4);
    expect(firstSim.every((hit) => hit.step === 0)).toBe(true);
    expect(new Set(firstSim.map((hit) => hit.pitch)).size).toBe(4);
    // Strummed SMF bytes preserve staggered sub-step onset ticks distinct from simultaneous export.
    expect(smfStrum).not.toEqual(smfSim);
    expect(new Set(parsedStrum.hits.slice(0, 4).map((hit) => hit.pitch)).size).toBe(4);
  });
});
