import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  analyzeAudio,
  analysisReport,
  assertAnalysisGate,
  integratedLoudness,
  loudnessMatch,
  type AudioPcm,
} from '../../src/lib/audio/analysis';
import {
  createDefaultSound,
  DEFAULT_RACK_MIX,
  RACK_MIX_SCHEMA,
  SOUND_PARAM_SCHEMAS,
  SOUND_OUTPUT_SCHEMA,
  SOUND_PRESETS,
  presetsFor,
  soundForPreset,
  validatePresetCatalog,
} from '../../src/lib/audio/sound';
import { VOICE_FACTORY } from '../../src/lib/audio/voice-factory';
import { audibleLevelPower, createSoftClipCurve, delaySecondsFor, headroomGainForLevelPower } from '../../src/lib/audio/rack-graph';
import { DRUM_KITS, drumVariationIndex, drumVelocityGain, renderProceduralDrumLane } from '../../src/lib/audio/voices/procedural-drums';
import { bassCutoffHz, bassVelocityGain, createBassDriveCurve, frequencyForBassMidi, planBassTrigger } from '../../src/lib/audio/voices/bass';
import { AcidDspKernel, acidAccentDepth, acidAmplitudePeak, acidCutoffHz, acidDcBlockCoefficient, acidDecaySeconds, acidFilterEnvelopePeak, acidSlideSeconds, polyBlep, type AcidDspParams } from '../../src/lib/audio/acid-dsp';
import { frequencyForAcidMidi, planAcidTransition } from '../../src/lib/audio/voices/acid';
import { chordAttackSeconds, chordCutoffHz, chordEnvelopeLevelAt, chordReleaseSeconds, chordVelocityGain, frequencyForChordMidi, selectChordVoiceSlot, type ChordVoiceAllocationState } from '../../src/lib/audio/voices/chords';
import { arpCutoffHz, arpDecaySeconds, arpReleaseEndOffset, arpVelocityGain, frequencyForArpMidi, selectArpVoiceSlot, type ArpVoiceSlotState } from '../../src/lib/audio/voices/arp';
import { frequencyForPianoMidi, pianoDecaySeconds, pianoModulationDepthHz, pianoToneCutoffHz, pianoVelocityGain, selectPianoVoiceSlot, type PianoVoiceSlotState } from '../../src/lib/audio/voices/piano';
import { euclidDecaySeconds, euclidRingPan, euclidToneCutoffHz, euclidVelocityGain, frequencyForEuclidMidi } from '../../src/lib/audio/voices/euclid';
import { SCALE_NAMES, type ModuleType } from '../../src/lib/core/pattern';
import { randomInt, sfc32 } from '../../src/lib/core/rng';
import { createSmfType1 } from '../../src/lib/export/smf';
import { GENERATORS } from '../../src/lib/generators';
import { createProject, migrateProject, projectFromJson, projectToJson } from '../../src/lib/project/model';
import { deserializeRack, normalizeRack, PATCH_SCHEMA_VERSION, serializeRack } from '../../src/lib/share/codec';
import { MODULE_TYPES, PARAM_SCHEMAS } from '../../src/lib/share/schema';
import { STARTER_RACK } from '../../src/lib/share/starter';
import type { ShareableRack } from '../../src/lib/share/types';
import {
  createRackState,
  createModule,
  modulePattern,
  setManualPattern,
  setModuleParams,
  setModuleSoundParam,
  toEngineSnapshot,
  toShareableRack,
  toSoundSnapshot,
} from '../../src/lib/state/rack';
import { moduleHelpFor } from '../../src/lib/ui/module-help';

const LINK_TYPES = MODULE_TYPES.filter((type) => type !== 'piano');
// The ten linkable types released before AD-022: the original 400-byte budget is asserted on these.
const RELEASED_LINK_TYPES = LINK_TYPES.filter((type) => type !== 'resonator');

function calibrationTone(rmsDbfs: number, seconds = 3): AudioPcm {
  const sampleRate = 48_000;
  const peak = 10 ** (rmsDbfs / 20) * Math.SQRT2;
  return {
    sampleRate,
    channels: [Float32Array.from({ length: sampleRate * seconds }, (_, index) => Math.sin(2 * Math.PI * 1_000 * index / sampleRate) * peak)],
  };
}

function randomRack(random: () => number, types: readonly ModuleType[] = RELEASED_LINK_TYPES): ShareableRack {
  return {
    bpm: randomInt(random, 200, 3000) / 10,
    key: { root: randomInt(random, 0, 11), scale: SCALE_NAMES[randomInt(random, 0, SCALE_NAMES.length - 1)]! },
    modules: types.map((type) => {
      const params = Object.fromEntries(PARAM_SCHEMAS[type].map((definition) => {
        const steps = Math.floor((definition.max - definition.min) / definition.step);
        return [definition.key, definition.min + randomInt(random, 0, steps) * definition.step];
      }));
      const presets = SOUND_PRESETS.filter((candidate) => candidate.moduleType === type);
      const preset = presets[randomInt(random, 0, presets.length - 1)]!;
      const sound = soundForPreset(type, preset.id);
      sound.params = Object.fromEntries(SOUND_PARAM_SCHEMAS[type].map((definition) => {
        const steps = Math.floor((definition.max - definition.min) / definition.step);
        return [definition.key, definition.min + randomInt(random, 0, steps) * definition.step];
      }));
      if (type !== 'cc' && type !== 'mod') {
        sound.pan = randomInt(random, -100, 100);
        sound.delaySend = randomInt(random, 0, 100);
        sound.reverbSend = randomInt(random, 0, 100);
      }
      return { type, seed: Math.floor(random() * 0x1_0000_0000) >>> 0, params, sound };
    }),
    mix: {
      delayDivision: randomInt(random, 0, 5),
      delayFeedback: randomInt(random, 0, 90),
      delayReturn: randomInt(random, 0, 100),
      reverbReturn: randomInt(random, 0, 100),
      masterCharacter: randomInt(random, 0, 100),
      delayWear: randomInt(random, 0, 100),
      delayDrive: randomInt(random, 0, 100),
      delayType: randomInt(random, 0, 1),
      reverbType: randomInt(random, 0, 1),
    },
  };
}

describe('Phase 7.0 sound domain and migrations', () => {
  it('validates the append-only preset catalog and rejects malformed records', () => {
    expect(() => validatePresetCatalog(SOUND_PRESETS)).not.toThrow();
    expect(new Set(SOUND_PRESETS.map(({ id }) => id)).size).toBe(SOUND_PRESETS.length);
    expect(() => validatePresetCatalog([...SOUND_PRESETS, SOUND_PRESETS[0]!])).toThrow(/Duplicate/);
    expect(() => validatePresetCatalog([{ ...SOUND_PRESETS[0]!, params: {} }])).toThrow(/missing/);
    expect(() => validatePresetCatalog([{ ...SOUND_PRESETS[0]!, moduleType: 'bass' }])).toThrow();
  });

  it('migrates project schemas 1 through 8 to released sounds and round-trips v9 deeply', () => {
    const current = createProject(createRackState(STARTER_RACK), 'Phase 7');
    expect(projectFromJson(projectToJson(current))).toEqual(current);
    for (const schemaVersion of [1, 2, 3]) {
      const retired = structuredClone(current) as unknown as Record<string, unknown>;
      retired.schemaVersion = schemaVersion;
      for (const rack of (retired.racks as Array<{ state: { modules: Array<Record<string, unknown>>; mix?: unknown } }>)) {
        delete rack.state.mix;
        for (const module of rack.state.modules) delete module.sound;
      }
      const migrated = migrateProject(retired);
      expect(migrated.schemaVersion).toBe(9);
      expect(migrated.racks[0]?.state.mix).toEqual(DEFAULT_RACK_MIX);
      expect(migrated.racks[0]?.state.modules.every(({ sound }) => sound.presetId.endsWith('-v2'))).toBe(true);
    }
    for (const schemaVersion of [4, 5, 6, 7, 8]) {
      const previous = structuredClone(current) as unknown as Record<string, unknown>;
      previous.schemaVersion = schemaVersion;
      expect(migrateProject(previous).schemaVersion).toBe(9);
    }
    const version4 = structuredClone(current) as unknown as Record<string, unknown>;
    version4.schemaVersion = 4;
    const module = ((version4.racks as Array<{ state: { modules: Array<Record<string, unknown>> } }>)[0]!.state.modules[0])!;
    module.sound = { engineVersion: 2, presetId: 'legacy-drums-v1', params: {}, pan: 0, delaySend: 0, reverbSend: 0 };
    expect(migrateProject(version4).racks[0]?.state.modules[0]?.sound.presetId).toBe('drums-core-v2');
  });

  it('reads additive v4/v5/v6/v7 links, invalidates retired links, and deeply round-trips v8 state', async () => {
    const rack = toShareableRack(createRackState(STARTER_RACK));
    const encoded = await serializeRack(rack);
    expect(PATCH_SCHEMA_VERSION).toBe(8);
    expect(await deserializeRack(encoded)).toEqual(normalizeRack(rack));
    const decompressed = new Uint8Array(await new Response(new Blob([encoded]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    decompressed[0] = 4;
    const compatible = new Uint8Array(await new Response(new Blob([decompressed]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await deserializeRack(compatible)).toEqual(normalizeRack(rack));
    decompressed[0] = 5;
    const previous = new Uint8Array(await new Response(new Blob([decompressed]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await deserializeRack(previous)).toEqual(normalizeRack(rack));
    decompressed[0] = 6;
    const previousDrone = new Uint8Array(await new Response(new Blob([decompressed]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await deserializeRack(previousDrone)).toEqual(normalizeRack(rack));
    decompressed[0] = 7;
    const previousResonator = new Uint8Array(await new Response(new Blob([decompressed]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await deserializeRack(previousResonator)).toEqual(normalizeRack(rack));
    decompressed[0] = 3;
    const retired = new Uint8Array(await new Response(new Blob([decompressed]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    await expect(deserializeRack(retired)).rejects.toThrow(/Unsupported patch schema version 3/u);
  });

  it('keeps 200 randomized links of the ten released linkable types at or below 400 bytes', async () => {
    const random = sfc32(0x70070070);
    let largest = 0;
    for (let index = 0; index < 200; index += 1) {
      const rack = randomRack(random);
      const encoded = await serializeRack(rack);
      largest = Math.max(largest, encoded.byteLength);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(rack));
    }
    expect(largest).toBeLessThanOrEqual(400);
  });

  it('keeps 200 randomized five-module links drawn from every linkable type at or below 400 bytes', async () => {
    // AD-023: this is the SDD §link contract itself (≤ 400 bytes for a five-module rack), now drawn
    // from all linkable types including Resonator, with repeats allowed.
    const random = sfc32(0x5f1_7e40);
    let largest = 0;
    for (let index = 0; index < 200; index += 1) {
      const types = Array.from({ length: 5 }, () => LINK_TYPES[randomInt(random, 0, LINK_TYPES.length - 1)]!);
      const rack = randomRack(random, types);
      const encoded = await serializeRack(rack);
      largest = Math.max(largest, encoded.byteLength);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(rack));
    }
    expect(largest).toBeLessThanOrEqual(400); // 290 bytes when AD-023 was written
  });

  it('round-trips 200 randomized every-type links and keeps them at or below 440 bytes', async () => {
    // AD-023: this rack holds one of every linkable type (eleven modules), more than twice the SDD's
    // five-module contract. It is a growth monitor, not the SDD gate: 440 bytes is the accepted
    // ceiling, and a new type that pushes past it must shorten the encoding first.
    const random = sfc32(0x7e5_0a70);
    let largest = 0;
    for (let index = 0; index < 200; index += 1) {
      const rack = randomRack(random, LINK_TYPES);
      const encoded = await serializeRack(rack);
      largest = Math.max(largest, encoded.byteLength);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(rack));
    }
    expect(largest).toBeLessThanOrEqual(440);
  });

  it('publishes immutable sound separately without changing patterns, MIDI events, or SMF bytes', () => {
    const rack = createRackState(STARTER_RACK);
    const beforeEngine = toEngineSnapshot(rack);
    const beforePatterns = rack.modules.map((module) => modulePattern(module, rack.key, rack.modules));
    const beforeSmf = createSmfType1(rack, 4);
    const changed = {
      ...rack,
      modules: rack.modules.map((module, index) => index === 1 ? setModuleSoundParam(module, 'cutoff', 73) : module),
    };
    expect(toEngineSnapshot(changed)).toEqual(beforeEngine);
    expect(changed.modules.map((module) => modulePattern(module, changed.key, changed.modules))).toEqual(beforePatterns);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);
    expect(toSoundSnapshot(changed)).not.toEqual(toSoundSnapshot(rack));
    expect(Object.isFrozen(toSoundSnapshot(changed))).toBe(true);
  });

  it('gives live and bounce one stable factory identity for every module and preset', () => {
    for (const type of MODULE_TYPES) {
      const sound = createDefaultSound(type);
      const live = VOICE_FACTORY.identify({ type, sound });
      const bounce = VOICE_FACTORY.identify({ type, sound: structuredClone(sound) });
      expect(live).toEqual(bounce);
      expect(live.presetId).toBe(sound.presetId);
    }
  });
});

describe('Phase 7.0 analysis and reference bench', () => {
  it('calibrates 1 kHz programme loudness and produces stable reports', () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/phase7/calibration.json', import.meta.url), 'utf8')) as {
      fixtures: { oneKhzMinus23DbfsRms: { rmsDbfs: number; expectedLufs: number; toleranceLu: number } };
    };
    const expected = fixture.fixtures.oneKhzMinus23DbfsRms;
    const tone = calibrationTone(expected.rmsDbfs);
    const analysis = analyzeAudio(tone);
    expect(Math.abs(analysis.integratedLufs! - expected.expectedLufs)).toBeLessThanOrEqual(expected.toleranceLu);
    expect(analysis.truePeakDbtp).toBeCloseTo(-19.99, 1);
    expect(analysis.dcDbfs).toBeLessThan(-100);
    expect(JSON.parse(analysisReport({ calibration: analysis })).standard).toBe('ITU-R BS.1770-5');
  });

  it('loudness-matches audition copies within 0.2 LU', () => {
    const matched = loudnessMatch(calibrationTone(-23), -18);
    expect(matched.gainDb).toBeCloseTo(5, 1);
    expect(integratedLoudness(matched.pcm)).toBeCloseTo(-18, 1);
  });

  it('rejects non-finite samples, excessive DC, peak, and loudness failures', () => {
    expect(() => analyzeAudio({ sampleRate: 48_000, channels: [new Float32Array([0, Number.NaN])] })).toThrow(/NaN/);
    const quiet = analyzeAudio(calibrationTone(-23));
    expect(() => assertAnalysisGate(quiet, { loudnessTarget: -18, loudnessTolerance: 1, maxTruePeakDbtp: -1, maxDcDbfs: -60 })).toThrow(/loudness/);

    const clippedPcm = calibrationTone(-3);
    const clipped = analyzeAudio(clippedPcm);
    expect(() => assertAnalysisGate(clipped, { loudnessTarget: clipped.integratedLufs!, loudnessTolerance: 0.1, maxTruePeakDbtp: -1, maxDcDbfs: -60 })).toThrow(/True peak/);

    const dcPcm = calibrationTone(-18);
    dcPcm.channels = [Float32Array.from(dcPcm.channels[0]!, (sample) => sample + 0.01)];
    const dc = analyzeAudio(dcPcm);
    expect(() => assertAnalysisGate(dc, { loudnessTarget: dc.integratedLufs!, loudnessTolerance: 0.1, maxTruePeakDbtp: 0, maxDcDbfs: -60 })).toThrow(/DC/);
  });

  it('commits seven eight-bar family racks plus the 16-module/140 BPM stress rack', () => {
    const fixtures = JSON.parse(readFileSync(new URL('../fixtures/phase7/reference-racks.json', import.meta.url), 'utf8')) as {
      bars: number;
      racks: Array<{ family: string; bpm: number; modules: Array<{ type: ModuleType; params: Record<string, number> }> }>;
    };
    expect(fixtures.bars).toBe(8);
    expect(fixtures.racks.filter(({ family }) => family !== 'stress')).toHaveLength(7);
    const stress = fixtures.racks.find(({ family }) => family === 'stress')!;
    expect(stress.bpm).toBe(140);
    expect(stress.modules).toHaveLength(16);
    for (const rack of fixtures.racks) {
      for (const module of rack.modules) expect(() => ({ ...GENERATORS[module.type].defaults, ...module.params })).not.toThrow();
    }
  });
});

describe('Phase 7.1 shared rack graph', () => {
  it('maps musical delay divisions deterministically and clamps tempo', () => {
    expect(delaySecondsFor(120, 0)).toBeCloseTo(0.5, 6);
    expect(delaySecondsFor(120, 2)).toBeCloseTo(0.375, 6);
    expect(delaySecondsFor(120, 3)).toBeCloseTo(1 / 6, 6);
    expect(delaySecondsFor(1, 0)).toBeCloseTo(3, 6);
    expect(delaySecondsFor(999, 0)).toBeCloseTo(0.2, 6);
  });

  it('keeps neutral soft clipping linear and character curves finite, bounded, and monotonic', () => {
    const neutral = createSoftClipCurve(0, 257);
    const character = createSoftClipCurve(100, 257);
    expect(neutral[0]).toBeCloseTo(-1, 6);
    expect(neutral[128]).toBeCloseTo(0, 6);
    expect(neutral[256]).toBeCloseTo(1, 6);
    for (let index = 1; index < character.length; index += 1) {
      expect(Number.isFinite(character[index])).toBe(true);
      expect(character[index]).toBeGreaterThanOrEqual(character[index - 1]!);
      expect(Math.abs(character[index]!)).toBeLessThanOrEqual(1);
    }
    expect(character[192]!).toBeGreaterThan(neutral[192]!);
  });

  it('preserves starter headroom and scales dense monitored racks by level power', () => {
    const modules = Array.from({ length: 14 }, (_, index) => ({
      level: index % 3 === 0 ? 0.82 : 0.68,
      monitor: true,
      mute: false,
      solo: false,
      pattern: { events: [{}] },
    }));
    const densePower = audibleLevelPower(modules);
    expect(densePower).toBeGreaterThan(6);
    expect(headroomGainForLevelPower(1.1)).toBe(0.5);
    expect(headroomGainForLevelPower(1.35)).toBeLessThan(0.5);
    expect(headroomGainForLevelPower(densePower)).toBeLessThan(0.26);
    expect(audibleLevelPower(modules.map((module, index) => index === 0 ? { ...module, solo: true } : module))).toBeCloseTo(0.82 ** 2, 6);
    expect(audibleLevelPower(modules.map((module) => ({ ...module, monitor: false })))).toBe(0);
  });
});

describe('Phase 7.2 procedural drums', () => {
  it('exposes only six original procedural kits', () => {
    const presets = presetsFor('drums');
    expect(presets.map(({ id }) => id)).toEqual(DRUM_KITS.map(({ id }) => id));
    expect(new Set(presets.map(({ label }) => label)).size).toBe(6);
    expect(VOICE_FACTORY.identify({ type: 'drums', sound: soundForPreset('drums', 'drums-core-v2') }).implementationId).toBe('procedural-drums-v2');
  });

  it('round-trips every released drum kit', async () => {
    for (const kit of DRUM_KITS) {
      const rack = createRackState(STARTER_RACK);
      rack.modules[0] = { ...rack.modules[0]!, sound: soundForPreset('drums', kit.id) };
      const shareable = toShareableRack(rack);
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('renders every kit/lane deterministically with finite bounded PCM, negligible DC, and distinct lane signatures', () => {
    const kitSignatures = new Set<string>();
    for (const kit of DRUM_KITS) {
      const signatures = new Set<string>();
      for (let lane = 0; lane < 8; lane += 1) {
        for (let variant = 0; variant < 2; variant += 1) {
          const first = renderProceduralDrumLane(kit.id, lane, 44_100, variant);
          const repeated = renderProceduralDrumLane(kit.id, lane, 44_100, variant);
          expect(first).toEqual(repeated);
          let finite = true;
          let peak = 0;
          let sum = 0;
          let crossings = 0;
          for (let index = 0; index < first.length; index += 1) {
            const sample = first[index]!;
            finite &&= Number.isFinite(sample);
            peak = Math.max(peak, Math.abs(sample));
            sum += sample;
            if (index > 0 && Math.sign(sample) !== Math.sign(first[index - 1]!)) crossings += 1;
          }
          expect(finite).toBe(true);
          expect(peak).toBeLessThanOrEqual(0.981);
          expect(Math.abs(sum / first.length)).toBeLessThan(0.000_001);
          if (variant === 0) signatures.add(`${first.length}:${Math.round(peak * 1_000)}:${Math.round(crossings / first.length * 10_000)}`);
        }
      }
      expect(signatures.size).toBe(8);
      const kick = renderProceduralDrumLane(kit.id, 0, 44_100, 0);
      kitSignatures.add(Array.from(kick.subarray(0, 2_048)).reduce((sum, sample, index) => sum + sample * (index + 1), 0).toFixed(5));
    }
    expect(kitSignatures.size).toBe(6);
  });

  it('chooses deterministic micro-variations and allocates no reusable lane nodes in trigger()', () => {
    const event = { startStep: 0, durationSteps: 0.5, pitch: 42, velocity: 96, lane: 6 };
    const sequence = Array.from({ length: 16 }, (_, index) => drumVariationIndex('drums-core-v2', 6, event, index));
    expect(sequence).toEqual(Array.from({ length: 16 }, (_, index) => drumVariationIndex('drums-core-v2', 6, event, index)));
    expect(new Set(sequence)).toEqual(new Set([0, 1]));
    expect(drumVelocityGain(1)).toBeLessThan(drumVelocityGain(64));
    expect(drumVelocityGain(64)).toBeLessThan(drumVelocityGain(127));
    expect(drumVelocityGain(127)).toBeLessThanOrEqual(1);
    const source = readFileSync(new URL('../../src/lib/audio/voices/procedural-drums.ts', import.meta.url), 'utf8');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).toContain('new AudioBufferSourceNode');
    expect(triggerBody).not.toMatch(/new (GainNode|BiquadFilterNode|StereoPannerNode)/u);
  });
});

describe('Phase 7.3 monophonic Bass', () => {
  const presetIds = [
    'bass-core-v2', 'bass-clean-v2', 'bass-pluck-v2', 'bass-sub-v2',
    'bass-driven-v2', 'bass-animated-v2', 'bass-square-v2', 'bass-deep-v2',
  ] as const;

  it('exposes eight original Bass presets through one factory identity', () => {
    const presets = presetsFor('bass');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(8);
    expect(VOICE_FACTORY.identify({ type: 'bass', sound: soundForPreset('bass', 'bass-core-v2') }).implementationId).toBe('procedural-bass-v2');
  });

  it('round-trips every released Bass preset', async () => {
    for (const presetId of presetIds) {
      const rack = createRackState(STARTER_RACK);
      rack.modules[1] = { ...rack.modules[1]!, sound: soundForPreset('bass', presetId) };
      const shareable = toShareableRack(rack);
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('adds measurable waveshaper harmonics while Sound Drive leaves pattern and MIDI bytes unchanged', () => {
    const curve = createBassDriveCurve(4_096);
    const sampleCount = 4_096;
    const shaped = Float32Array.from({ length: sampleCount }, (_, index) => {
      const input = Math.sin(2 * Math.PI * 8 * index / sampleCount) * 0.32;
      const position = (input + 1) / 2 * (curve.length - 1);
      const lower = Math.floor(position);
      const fraction = position - lower;
      return curve[lower]! * (1 - fraction) + curve[Math.min(curve.length - 1, lower + 1)]! * fraction;
    });
    const magnitude = (harmonic: number): number => {
      let real = 0;
      let imaginary = 0;
      for (let index = 0; index < sampleCount; index += 1) {
        const angle = 2 * Math.PI * 8 * harmonic * index / sampleCount;
        real += shaped[index]! * Math.cos(angle);
        imaginary -= shaped[index]! * Math.sin(angle);
      }
      return Math.hypot(real, imaginary) / sampleCount;
    };
    const upperHarmonics = Array.from({ length: 7 }, (_, index) => magnitude(index + 2)).reduce((sum, value) => sum + value, 0);
    expect(upperHarmonics / magnitude(1)).toBeGreaterThan(0.08);

    const rack = createRackState(STARTER_RACK);
    const beforePattern = modulePattern(rack.modules[1]!, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    const changedBass = setModuleSoundParam(rack.modules[1]!, 'drive', 100);
    const changed = { ...rack, modules: rack.modules.map((module, index) => index === 1 ? changedBass : module) };
    expect(modulePattern(changed.modules[1]!, changed.key, changed.modules)).toEqual(beforePattern);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);
  });

  it('glides only overlapping gates, retriggers separate notes, and keeps pitch/velocity/filter mappings bounded', () => {
    expect(planBassTrigger(1, 1, 100)).toEqual({ legato: false, retrigger: true, glideSeconds: 0 });
    const legato = planBassTrigger(1.2, 1, 100);
    expect(legato.legato).toBe(true);
    expect(legato.retrigger).toBe(false);
    expect(legato.glideSeconds).toBeCloseTo(0.182, 6);
    expect(planBassTrigger(1.2, 1, 0).glideSeconds).toBeCloseTo(0.002, 6);
    expect(frequencyForBassMidi(0)).toBeGreaterThan(8);
    expect(frequencyForBassMidi(127)).toBeLessThan(13_000);
    expect(bassVelocityGain(1)).toBeLessThan(bassVelocityGain(64));
    expect(bassVelocityGain(64)).toBeLessThan(bassVelocityGain(127));
    expect(bassVelocityGain(127)).toBeLessThan(1);
    expect(bassCutoffHz(-1)).toBe(bassCutoffHz(0));
    expect(bassCutoffHz(101)).toBe(bassCutoffHz(100));
  });

  it('preallocates one persistent monophonic slot and describes actual Bass DSP in contextual help', () => {
    const source = readFileSync(new URL('../../src/lib/audio/voices/bass.ts', import.meta.url), 'utf8');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).not.toMatch(/new (OscillatorNode|GainNode|BiquadFilterNode|WaveShaperNode)/u);
    expect(source).not.toMatch(/slots|voiceIndex|stealVoice/u);
    expect(moduleHelpFor('sound:bass:drive', 'bass', 'Bass').body).toMatch(/waveshaper/u);
    expect(moduleHelpFor('sound:bass:drive', 'bass', 'Bass').body).toMatch(/MIDI velocity unchanged/u);
    expect(moduleHelpFor('param:drive', 'bass', 'Bass', GENERATORS.bass.paramSchema.find(({ key }) => key === 'drive')).body).not.toMatch(/waveshaper/u);
  });
});

describe('Phase 7.4 AudioWorklet Acid', () => {
  const presetIds = [
    'acid-core-v2', 'acid-clean-v2', 'acid-hollow-v2', 'acid-sharp-v2',
    'acid-rubber-v2', 'acid-animated-v2', 'acid-dark-v2', 'acid-driven-v2',
    'acid-liquid-v2', 'acid-short-v2', 'acid-low-v2', 'acid-bright-v2',
  ] as const;

  it('exposes 12 original presets through the shared factory', () => {
    const presets = presetsFor('acid');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(12);
    expect(VOICE_FACTORY.identify({ type: 'acid', sound: soundForPreset('acid', 'acid-core-v2') }).implementationId).toBe('procedural-acid-v2');
  });

  it('round-trips every released Acid preset', async () => {
    for (const presetId of presetIds) {
      const rack = createRackState(STARTER_RACK);
      const acid = rack.modules.find(({ type }) => type === 'acid') ?? createRackState({ ...STARTER_RACK, modules: [{ type: 'acid', seed: 0x7400_0001, params: {} }] }).modules[0]!;
      const acidWithPreset = { ...acid, sound: soundForPreset('acid', presetId) };
      const shareable = toShareableRack({ ...rack, modules: [...rack.modules, acidWithPreset] });
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('uses PolyBLEP correction and keeps extreme DSP finite, bounded, and DC-blocked at supported rates', () => {
    expect(polyBlep(0, 0.01)).toBeCloseTo(-1, 6);
    expect(polyBlep(0.5, 0.01)).toBe(0);
    expect(polyBlep(0.999, 0.01)).toBeGreaterThan(0);
    const extremes: AcidDspParams[] = [
      { wave: 0, cutoff: 0, resonance: 0, envAmount: 0, decay: 0, accent: 0, slide: 0, drive: 0 },
      { wave: 1, cutoff: 100, resonance: 100, envAmount: 100, decay: 100, accent: 100, slide: 100, drive: 100 },
    ];
    for (const rate of [8_000, 44_100, 48_000, 96_000, 192_000]) {
      expect(-Math.log(acidDcBlockCoefficient(rate)) * rate / (2 * Math.PI)).toBeCloseTo(18, 10);
      for (const params of extremes) {
        const kernel = new AcidDspKernel(rate);
        let peak = 0;
        let tailSum = 0;
        const length = Math.round(rate * 0.12);
        for (let index = 0; index < length; index += 1) {
          const sample = kernel.process(110, 1, 1, true, params);
          expect(Number.isFinite(sample)).toBe(true);
          peak = Math.max(peak, Math.abs(sample));
          if (index >= length / 2) tailSum += sample;
        }
        expect(peak).toBeLessThanOrEqual(1.2);
        expect(Math.abs(tailSum / (length / 2))).toBeLessThan(0.02);
      }
    }
  });

  it('makes accent deeper, slides only from an overlapping outgoing slide, and bounds macro mappings', () => {
    expect(acidAmplitudePeak(true, 100)).toBeGreaterThan(acidAmplitudePeak(false, 100));
    expect(acidFilterEnvelopePeak(true)).toBeGreaterThan(acidFilterEnvelopePeak(false));
    expect(acidAccentDepth(true, 100)).toBe(1);
    expect(planAcidTransition(1.2, true, 1, 100)).toEqual({ overlaps: true, glides: true, retriggers: false, glideSeconds: 0.22 });
    expect(planAcidTransition(1.2, false, 1, 100)).toEqual({ overlaps: true, glides: false, retriggers: true, glideSeconds: 0 });
    expect(planAcidTransition(1, true, 1, 100).glides).toBe(false);
    expect(acidCutoffHz(-1)).toBe(acidCutoffHz(0));
    expect(acidDecaySeconds(101)).toBe(acidDecaySeconds(100));
    expect(acidSlideSeconds(101)).toBe(acidSlideSeconds(100));
    expect(frequencyForAcidMidi(0)).toBeGreaterThan(8);
    expect(frequencyForAcidMidi(127)).toBeLessThan(13_000);
  });

  it('benchmarks 1x below 2x nonlinear processing and keeps 1x as the worklet default', () => {
    const params = soundForPreset('acid', 'acid-driven-v2').params as unknown as AcidDspParams;
    const benchmark = (oversampling: 1 | 2): number => {
      const durations = Array.from({ length: 3 }, () => {
        const kernel = new AcidDspKernel(48_000);
        const started = performance.now();
        for (let index = 0; index < 80_000; index += 1) kernel.process(55 + index % 330, 0.8, 0.7, index % 7 === 0, params, oversampling);
        return performance.now() - started;
      });
      return durations.sort((left, right) => left - right)[1]!;
    };
    benchmark(1);
    benchmark(2);
    const oneX = benchmark(1);
    const twoX = benchmark(2);
    expect(oneX).toBeLessThan(twoX);
    const source = readFileSync(new URL('../../src/lib/audio/acid.worklet.ts', import.meta.url), 'utf8');
    expect(source).toContain('this.#currentParams, 1)');
    // AD-021: readiness also reports which kernel runs (TypeScript or the WebAssembly proof of concept).
    expect(source).toContain("this.port.postMessage({ type: 'ready', kernel:");
    expect(source).toContain('wasm.process(upTo - flushed, 1)');
    expect(source).toContain('this.#soundChanges.sort');
    expect(source).not.toContain('this.#soundChanges.length = 0');
    expect(source).toContain('Math.exp(-1 / (sampleRate * 0.012))');
    expect(source).not.toContain("if (key === 'wave')");
    const dspSource = readFileSync(new URL('../../src/lib/audio/acid-dsp.ts', import.meta.url), 'utf8');
    expect(dspSource).toContain('const oscillator = saw + (square - saw) * waveMix');
    expect(dspSource).toContain('if (!Number.isFinite(blocked))');
    const bounceSource = readFileSync(new URL('../../src/lib/export/bounce.ts', import.meta.url), 'utf8');
    expect(bounceSource).toContain('await Promise.all(Array.from(voices.values(), (voice) => voice.ready))');
    expect(bounceSource).toContain('await Promise.all(Array.from(voices.values(), (voice) => voice.sync?.()))');
    expect(bounceSource).toContain('} finally {');
    expect(moduleHelpFor('sound:acid:drive', 'acid', 'Acid').body).toMatch(/before and after/u);
    expect(moduleHelpFor('param:decay', 'acid', 'Acid', GENERATORS.acid.paramSchema.find(({ key }) => key === 'decay')).body).toMatch(/MIDI note length/u);
  });
});

describe('Phase 7.5 polyphonic Chords', () => {
  const presetIds = [
    'chords-core-v2', 'chords-pad-v2', 'chords-keys-v2', 'chords-organ-v2', 'chords-glass-v2',
    'chords-muted-v2', 'chords-wide-v2', 'chords-dark-v2', 'chords-bright-v2', 'chords-drift-v2',
  ] as const;

  it('exposes ten original Chords presets through one factory identity', () => {
    const presets = presetsFor('chords');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(10);
    expect(VOICE_FACTORY.identify({ type: 'chords', sound: soundForPreset('chords', 'chords-core-v2') }).implementationId).toBe('procedural-chords-v2');
  });

  it('round-trips every released Chords preset', async () => {
    for (const presetId of presetIds) {
      const rack = createRackState(STARTER_RACK);
      rack.modules[2] = { ...rack.modules[2]!, sound: soundForPreset('chords', presetId) };
      const shareable = toShareableRack(rack);
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('uses deterministic quietest/oldest stealing and bounded musical mappings', () => {
    const slots: ChordVoiceAllocationState[] = Array.from({ length: 8 }, (_, index) => ({
      startedAt: index,
      attackEnd: index + 0.01,
      gateEnd: 20,
      releaseEnd: 21,
      peak: index === 5 ? 0.08 : 0.2,
    }));
    expect(selectChordVoiceSlot(slots, 10)).toBe(5);
    slots[5] = { ...slots[5]!, peak: 0.2 };
    expect(selectChordVoiceSlot(slots, 10)).toBe(0);
    const overlap: ChordVoiceAllocationState[] = Array.from({ length: 8 }, (_, index) => ({
      startedAt: index < 5 ? 0 : Number.NEGATIVE_INFINITY,
      attackEnd: index < 5 ? 0.1 : 0,
      gateEnd: index < 5 ? 9.5 : 0,
      releaseEnd: index < 5 ? 11 : 0,
      peak: index < 5 ? 0.18 : 0,
    }));
    const allocated: number[] = [];
    for (let note = 0; note < 5; note += 1) {
      const selected = selectChordVoiceSlot(overlap, 10);
      allocated.push(selected);
      overlap[selected] = { startedAt: 10, attackEnd: 10.2, gateEnd: 11, releaseEnd: 12, peak: 0.25 };
    }
    expect(new Set(allocated).size).toBe(5);
    expect(chordEnvelopeLevelAt({ startedAt: 0, attackEnd: 1, gateEnd: 2, releaseEnd: 3, peak: 1 }, 0.5)).toBeCloseTo(0.5, 6);
    expect(chordAttackSeconds(-1)).toBe(chordAttackSeconds(0));
    expect(chordReleaseSeconds(101)).toBe(chordReleaseSeconds(100));
    expect(chordCutoffHz(-1)).toBe(chordCutoffHz(0));
    expect(chordCutoffHz(101)).toBe(chordCutoffHz(100));
    expect(frequencyForChordMidi(0)).toBeGreaterThan(8);
    expect(frequencyForChordMidi(127)).toBeLessThan(13_000);
    expect(chordVelocityGain(1)).toBeLessThan(chordVelocityGain(64));
    expect(chordVelocityGain(64)).toBeLessThan(chordVelocityGain(127));
  });

  it('keeps chord allocation levels continuous across attack, decay and gate boundaries', () => {
    const slot = { startedAt: 0, attackEnd: 0.05, gateEnd: 0.5, releaseEnd: 1, peak: 0.3 };
    for (const boundary of [slot.attackEnd, slot.attackEnd + 0.12, slot.gateEnd]) {
      expect(Math.abs(chordEnvelopeLevelAt(slot, boundary - 1e-7) - chordEnvelopeLevelAt(slot, boundary + 1e-7))).toBeLessThan(1e-5);
    }
    expect(chordEnvelopeLevelAt(slot, 0.1)).toBeLessThan(slot.peak);
    expect(chordEnvelopeLevelAt(slot, 0.1)).toBeGreaterThan(slot.peak * 0.72);
    expect(chordEnvelopeLevelAt(slot, 0.75)).toBeLessThan(slot.peak * 0.1);
    expect(chordEnvelopeLevelAt(slot, slot.releaseEnd)).toBe(0);
  });

  it('preallocates a bounded full/mobile slot count and leaves generator patterns and MIDI bytes unchanged', () => {
    const source = readFileSync(new URL('../../src/lib/audio/voices/chords.ts', import.meta.url), 'utf8');
    expect(source).toContain('voiceCount = 8');
    expect(source).toContain('Math.min(SLOT_PAN.length');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).not.toMatch(/new (OscillatorNode|GainNode|BiquadFilterNode|StereoPannerNode|DelayNode)/u);
    expect(source.match(/new DelayNode/g)).toHaveLength(2);
    expect(moduleHelpFor('sound:chords:chorus', 'chords', 'Chords').body).toMatch(/available voices/u);

    const rack = createRackState(STARTER_RACK);
    const beforePattern = modulePattern(rack.modules[2]!, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    const changedChords = setModuleSoundParam(rack.modules[2]!, 'width', 100);
    const changed = { ...rack, modules: rack.modules.map((module, index) => index === 2 ? changedChords : module) };
    expect(modulePattern(changed.modules[2]!, changed.key, changed.modules)).toEqual(beforePattern);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);
  });
});

describe('Phase 7.6 four-slot Arp', () => {
  const presetIds = [
    'arp-core-v2', 'arp-soft-v2', 'arp-crystal-v2', 'arp-pixel-v2',
    'arp-needle-v2', 'arp-copper-v2', 'arp-dark-v2', 'arp-quick-v2',
  ] as const;

  it('exposes eight original presets through one factory identity', () => {
    const presets = presetsFor('arp');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(8);
    expect(VOICE_FACTORY.identify({ type: 'arp', sound: soundForPreset('arp', 'arp-core-v2') }).implementationId).toBe('procedural-arp-v2');
  });

  it('round-trips every released Arp preset', async () => {
    for (const presetId of presetIds) {
      const rack = createRackState({ ...STARTER_RACK, modules: [{ type: 'arp', seed: 0x7600_0001, params: { followChords: 0 }, sound: soundForPreset('arp', presetId) }] });
      const shareable = toShareableRack(rack);
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('cycles four slots deterministically at 300 BPM and keeps velocity/gate mappings bounded', () => {
    const slots: ArpVoiceSlotState[] = Array.from({ length: 4 }, () => ({ startedAt: Number.NEGATIVE_INFINITY, releaseEnd: 0 }));
    const allocations: number[] = [];
    const thirtySecondSeconds = 60 / 300 / 8;
    for (let note = 0; note < 32; note += 1) {
      const time = note * thirtySecondSeconds;
      const selected = selectArpVoiceSlot(slots, time);
      allocations.push(selected);
      slots[selected] = { startedAt: time, releaseEnd: time + 0.18 };
    }
    expect(allocations.slice(0, 8)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(Math.max(...allocations)).toBe(3);
    expect(arpReleaseEndOffset(0.4, 50)).toBeGreaterThan(arpReleaseEndOffset(0.1, 50));
    expect(arpDecaySeconds(-1)).toBe(arpDecaySeconds(0));
    expect(arpCutoffHz(101)).toBe(arpCutoffHz(100));
    expect(frequencyForArpMidi(0)).toBeGreaterThan(8);
    expect(frequencyForArpMidi(127)).toBeLessThan(13_000);
    expect(arpVelocityGain(1)).toBeLessThan(arpVelocityGain(64));
    expect(arpVelocityGain(64)).toBeLessThan(arpVelocityGain(127));
  });

  it('preallocates a bounded full/mobile slot count, uses only the shared rack delay, and preserves generator/MIDI bytes', () => {
    const source = readFileSync(new URL('../../src/lib/audio/voices/arp.ts', import.meta.url), 'utf8');
    expect(source).toContain('voiceCount = 4');
    expect(source).toContain('Math.min(SLOT_PAN.length');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).not.toMatch(/new (OscillatorNode|GainNode|BiquadFilterNode|StereoPannerNode|DelayNode)/u);
    expect(source).not.toContain('new DelayNode');
    expect(moduleHelpFor('sound:arp:decay', 'arp', 'Arp').body).toMatch(/Generator Gate/u);
    expect(moduleHelpFor('sound:output:delaySend', 'arp', 'Arp').body).toMatch(/shared/u);

    const rack = createRackState({ ...STARTER_RACK, modules: [{ type: 'arp', seed: 0x7600_0002, params: { followChords: 0 } }] });
    const beforePattern = modulePattern(rack.modules[0]!, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    const withSound = setModuleSoundParam(rack.modules[0]!, 'decay', 100);
    const changedArp = { ...withSound, sound: { ...withSound.sound, delaySend: 75 } };
    const changed = { ...rack, modules: [changedArp] };
    expect(modulePattern(changed.modules[0]!, changed.key, changed.modules)).toEqual(beforePattern);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);

    const shortGate = { ...rack.modules[0]!, params: { ...rack.modules[0]!.params, gate: 5 } };
    const longGate = { ...rack.modules[0]!, params: { ...rack.modules[0]!.params, gate: 100 } };
    const shortPattern = modulePattern(shortGate, rack.key, [shortGate]);
    const longPattern = modulePattern(longGate, rack.key, [longGate]);
    expect(shortPattern.events.map(({ startStep, pitch, velocity }) => ({ startStep, pitch, velocity })))
      .toEqual(longPattern.events.map(({ startStep, pitch, velocity }) => ({ startStep, pitch, velocity })));
    expect(shortPattern.events.every((event, index) => event.durationSteps < longPattern.events[index]!.durationSteps)).toBe(true);
  });
});

describe('Phase 7.7 eight-voice electric Piano', () => {
  const presetIds = [
    'piano-core-v2', 'piano-soft-v2', 'piano-bell-v2', 'piano-tine-v2',
    'piano-muted-v2', 'piano-dark-v2', 'piano-bright-v2', 'piano-tremolo-v2',
  ] as const;
  const phrase = {
    lengthSteps: 16,
    stepsPerBeat: 4,
    events: Array.from({ length: 8 }, (_, index) => ({
      startStep: index,
      durationSteps: 2,
      pitch: 60 + [0, 4, 7, 11, 14, 11, 7, 4][index]!,
      velocity: 54 + index * 9,
    })),
  } as const;

  it('exposes eight original presets through one factory identity', () => {
    const presets = presetsFor('piano');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(8);
    expect(VOICE_FACTORY.identify({ type: 'piano', sound: soundForPreset('piano', 'piano-core-v2') }).implementationId).toBe('procedural-piano-v2');
  });

  it('round-trips every released preset and hand-authored phrase through project JSON', () => {
    for (const presetId of presetIds) {
      const piano = setManualPattern(createModule('piano', 0x7700_0001, undefined, soundForPreset('piano', presetId)), phrase);
      const rack = createRackState(STARTER_RACK);
      rack.modules.push(piano);
      const restored = projectFromJson(projectToJson(createProject(rack, 'Piano reference')));
      const restoredPiano = restored.racks[0]!.state.modules.at(-1)!;
      expect(restoredPiano.sound).toEqual(piano.sound);
      expect(modulePattern(restoredPiano, restored.racks[0]!.state.key, restored.racks[0]!.state.modules)).toEqual(phrase);
    }
  });

  it('allocates all eight simultaneous strikes before deterministic stealing and bounds velocity brightness', () => {
    const slots: PianoVoiceSlotState[] = Array.from({ length: 8 }, () => ({ startedAt: Number.NEGATIVE_INFINITY, releaseEnd: 0 }));
    const allocations: number[] = [];
    for (let note = 0; note < 8; note += 1) {
      const selected = selectPianoVoiceSlot(slots, 1);
      allocations.push(selected);
      slots[selected] = { startedAt: 1, releaseEnd: 2.5 };
    }
    expect(allocations).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(selectPianoVoiceSlot(slots, 1.5)).toBe(0);
    expect(pianoDecaySeconds(-1)).toBe(pianoDecaySeconds(0));
    expect(pianoDecaySeconds(101)).toBe(pianoDecaySeconds(100));
    expect(pianoToneCutoffHz(-1)).toBe(pianoToneCutoffHz(0));
    expect(pianoToneCutoffHz(101)).toBe(pianoToneCutoffHz(100));
    expect(frequencyForPianoMidi(0)).toBeGreaterThan(8);
    expect(frequencyForPianoMidi(127)).toBeLessThan(13_000);
    expect(pianoVelocityGain(20)).toBeLessThan(pianoVelocityGain(110));
    expect(pianoModulationDepthHz(440, 70, 20)).toBeLessThan(pianoModulationDepthHz(440, 70, 110));
    expect(pianoModulationDepthHz(440, 20, 110)).toBeLessThan(pianoModulationDepthHz(440, 90, 110));
  });

  it('preallocates a bounded full/mobile FM pool, shares tremolo, clears panic, and preserves Piano MIDI bytes', () => {
    const source = readFileSync(new URL('../../src/lib/audio/voices/piano.ts', import.meta.url), 'utf8');
    expect(source).toContain('voiceCount = 8');
    expect(source).toContain('Math.min(SLOT_PAN.length');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).not.toMatch(/new (OscillatorNode|GainNode|BiquadFilterNode|StereoPannerNode|DelayNode)/u);
    expect(source.match(/this\.#tremoloLfo = new OscillatorNode/gu)).toHaveLength(1);
    expect(source).toContain('slot.releaseEnd = time');
    expect(moduleHelpFor('sound:piano:bell', 'piano', 'Piano roll').body).toMatch(/bounded FM/u);
    expect(moduleHelpFor('sound:piano:tremolo', 'piano', 'Piano roll').body).toMatch(/available Piano voices/u);

    const piano = setManualPattern(createModule('piano', 0x7700_0002), phrase);
    const rack = createRackState(STARTER_RACK);
    rack.modules.push(piano);
    const beforePattern = modulePattern(piano, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    const changedPiano = setModuleSoundParam(piano, 'bell', 100);
    const changed = { ...rack, modules: rack.modules.map((module) => module.id === piano.id ? changedPiano : module) };
    expect(modulePattern(changedPiano, changed.key, changed.modules)).toEqual(beforePattern);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);
  });
});

describe('Phase 7.8 three-ring Euclid percussion', () => {
  const presetIds = [
    'euclid-core-v2', 'euclid-shards-v2', 'euclid-cairn-v2',
    'euclid-circuit-v2', 'euclid-tide-v2', 'euclid-skein-v2',
  ] as const;

  it('exposes six palettes through one factory identity', () => {
    const presets = presetsFor('euclid');
    expect(presets.map(({ id }) => id)).toEqual(presetIds);
    expect(new Set(presets.map(({ label }) => label)).size).toBe(6);
    expect(VOICE_FACTORY.identify({ type: 'euclid', sound: soundForPreset('euclid', 'euclid-core-v2') }).implementationId).toBe('procedural-euclid-v2');
  });

  it('round-trips all released palettes', async () => {
    for (const presetId of presetIds) {
      const rack = createRackState({ ...STARTER_RACK, modules: [{ type: 'euclid', seed: 0x7800_0001, params: {}, sound: soundForPreset('euclid', presetId) }] });
      const shareable = toShareableRack(rack);
      const encoded = await serializeRack(shareable);
      expect(await deserializeRack(encoded)).toEqual(normalizeRack(shareable));
      expect(encoded.byteLength).toBeLessThanOrEqual(400);
    }
  });

  it('maps three independent rings to bounded pitch, decay, tone, and stereo values', () => {
    expect(frequencyForEuclidMidi(0)).toBeGreaterThan(8);
    expect(frequencyForEuclidMidi(127)).toBeLessThan(13_000);
    expect(euclidDecaySeconds(50, 0)).toBeGreaterThan(euclidDecaySeconds(50, 2));
    expect(euclidDecaySeconds(-1, 1)).toBe(euclidDecaySeconds(0, 1));
    expect(euclidDecaySeconds(101, 1)).toBe(euclidDecaySeconds(100, 1));
    expect(euclidToneCutoffHz(20, 0)).toBeLessThan(euclidToneCutoffHz(90, 0));
    expect(euclidToneCutoffHz(50, 0)).not.toBe(euclidToneCutoffHz(50, 2));
    expect(euclidRingPan(100, 0)).toBeLessThan(0);
    expect(euclidRingPan(100, 1)).toBe(0);
    expect(euclidRingPan(100, 2)).toBeGreaterThan(0);
    expect(euclidVelocityGain(20, 0)).toBeLessThan(euclidVelocityGain(110, 0));
  });

  it('preallocates exactly three tuned-percussion chains and preserves generator/MIDI bytes', () => {
    const source = readFileSync(new URL('../../src/lib/audio/voices/euclid.ts', import.meta.url), 'utf8');
    expect(source).toContain('Array.from({ length: 3 }');
    const triggerBody = source.slice(source.indexOf('  trigger(event:'), source.indexOf('  applySound('));
    expect(triggerBody).not.toMatch(/new (OscillatorNode|GainNode|BiquadFilterNode|StereoPannerNode|DelayNode)/u);
    expect(triggerBody).toContain('const start = time + (wasActive ? 0.0025 : 0)');
    expect(triggerBody).toContain('ring.envelope.gain.linearRampToValueAtTime(MIN_GAIN, start)');
    expect(moduleHelpFor('sound:euclid:spread', 'euclid', 'Euclid').body).toMatch(/monitoring only/u);

    const euclid = createModule('euclid', 0x7800_0002);
    const rack = createRackState(STARTER_RACK);
    rack.modules.push(euclid);
    const beforePattern = modulePattern(euclid, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    const changedEuclid = setModuleSoundParam(euclid, 'spread', 100);
    const changed = { ...rack, modules: rack.modules.map((module) => module.id === euclid.id ? changedEuclid : module) };
    expect(modulePattern(changedEuclid, changed.key, changed.modules)).toEqual(beforePattern);
    expect(createSmfType1(changed, 4)).toEqual(beforeSmf);
  });
});

describe('Phase 7.9 silent CC Control', () => {
  it('uses the formal silent contract and never constructs an internal voice', () => {
    const sound = soundForPreset('cc', 'silent-cc-v2');
    expect(createDefaultSound('cc').presetId).toBe('silent-cc-v2');
    expect(VOICE_FACTORY.identify({ type: 'cc', sound }).implementationId).toBe('silent-cc-v2');
    expect(VOICE_FACTORY.create(null as unknown as BaseAudioContext, { type: 'cc', sound }, null as unknown as AudioNode)).toBeNull();

    const factorySource = readFileSync(new URL('../../src/lib/audio/voice-factory.ts', import.meta.url), 'utf8');
    const engineSource = readFileSync(new URL('../../src/lib/audio/engine.ts', import.meta.url), 'utf8');
    const bounceSource = readFileSync(new URL('../../src/lib/export/bounce.ts', import.meta.url), 'utf8');
    expect(factorySource).toContain("if (module.type === 'cc') return null");
    expect(engineSource).toContain('if (isControlModule(module.type)) return { type: module.type, strip: null, voice: null');
    expect(bounceSource).toContain('!isControlModule(module.type)');
  });

  it('keeps automation, MIDI routing, and SMF bytes independent from the silent sound state', () => {
    const cc = createModule('cc', 0x7900_0001);
    const rack = createRackState(STARTER_RACK);
    rack.modules.push(cc);
    const beforePattern = modulePattern(cc, rack.key, rack.modules);
    const beforeSmf = createSmfType1(rack, 4);
    expect(() => setModuleSoundParam(cc, 'ignored', 50)).toThrow(/cc\.ignored is not a known sound parameter/u);
    expect(modulePattern(cc, rack.key, rack.modules)).toEqual(beforePattern);
    expect(createSmfType1(rack, 4)).toEqual(beforeSmf);
  });
});

describe('Phase 7.10 silent Mod', () => {
  it('uses the formal silent identity and never constructs an internal voice', () => {
    const sound = soundForPreset('mod', 'silent-mod-v2');
    expect(createDefaultSound('mod').presetId).toBe('silent-mod-v2');
    expect(VOICE_FACTORY.identify({ type: 'mod', sound }).implementationId).toBe('silent-mod-v2');
    expect(VOICE_FACTORY.create(null as unknown as BaseAudioContext, { type: 'mod', sound }, null as unknown as AudioNode)).toBeNull();

    const factorySource = readFileSync(new URL('../../src/lib/audio/voice-factory.ts', import.meta.url), 'utf8');
    const engineSource = readFileSync(new URL('../../src/lib/audio/engine.ts', import.meta.url), 'utf8');
    const bounceSource = readFileSync(new URL('../../src/lib/export/bounce.ts', import.meta.url), 'utf8');
    expect(factorySource).toContain("if (module.type === 'mod') return null");
    expect(engineSource).toContain('if (isControlModule(module.type)) return { type: module.type, strip: null, voice: null');
    expect(bounceSource).toContain('!isControlModule(module.type)');
  });

  it('keeps three maximum-rate LFOs in the external MIDI/SMF path without audio sound parameters', () => {
    const initial = createModule('mod', 0x7a00_0001);
    const mod = setModuleParams(initial, {
      ...initial.params,
      enabled1: 1, enabled2: 1, enabled3: 1,
      rate1: 0, rate2: 0, rate3: 0,
      depth1: 63, depth2: 63, depth3: 63,
    });
    const rack = createRackState(STARTER_RACK);
    rack.modules.push(mod);
    const pattern = modulePattern(mod, rack.key, rack.modules);
    expect(pattern.events).toHaveLength(768);
    expect(new Set(pattern.events.map(({ lane }) => lane))).toEqual(new Set([0, 1, 2]));
    expect(pattern.events.every((event) => event.cc !== undefined && event.value !== undefined && event.value >= 0 && event.value <= 127)).toBe(true);
    expect(createSmfType1(rack, 4).byteLength).toBeGreaterThan(0);
    expect(() => setModuleSoundParam(mod, 'ignored', 50)).toThrow(/mod\.ignored is not a known sound parameter/u);
  });
});

describe('Phase 7 sound control language', () => {
  it('uses knobs for continuous sound/mix macros while preserving discrete selectors', () => {
    for (const schema of Object.values(SOUND_PARAM_SCHEMAS)) {
      for (const definition of schema) {
        if (definition.options === undefined) expect(definition.control).toBe('knob');
        else expect(definition.control).toBe('segmented');
      }
    }
    expect(SOUND_OUTPUT_SCHEMA.every(({ control }) => control === 'knob')).toBe(true);
    expect(RACK_MIX_SCHEMA[0]?.control).toBe('select');
    // AD-021: Delay type and Reverb type are two-way segmented choices; every other rack control is a knob.
    expect(RACK_MIX_SCHEMA.filter(({ control }) => control === 'segmented').map(({ key }) => key)).toEqual(['delayType', 'reverbType']);
    expect(RACK_MIX_SCHEMA.slice(1).every(({ key, control }) => control === 'knob' || key === 'delayType' || key === 'reverbType')).toBe(true);
  });
});
