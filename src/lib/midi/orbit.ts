import { orbitSignature } from '../export/smf';
import { bjorklund } from '../generators/euclid';
import type { NumericParams } from '../generators';
import type { RackModule } from '../state/rack';

export const maxMidiBytes = 512 * 1024;
export type DrumMap = 'gm' | 'rack' | 'rhythm';
type Hit = { step: number; pitch: number; channel: number };
export interface MidiClip {
  hits: Hit[];
  bars: number;
  hint?: Uint8Array;
}

class Reader {
  private cursor = 0;
  constructor(private data: Uint8Array) {}

  get remaining() { return this.data.length - this.cursor; }

  take(length: number) {
    if (length > this.remaining) throw new Error('Incomplete MIDI file.');
    const start = this.cursor;
    this.cursor += length;
    return this.data.subarray(start, this.cursor);
  }

  byte() {
    if (!this.remaining) throw new Error('Incomplete MIDI event.');
    return this.data[this.cursor++]!;
  }

  number(length: number) {
    let n = 0;
    for (const byte of this.take(length)) n = n * 256 + byte;
    return n;
  }

  variable() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.byte();
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new Error('Invalid MIDI event length.');
  }

  chunk(tag: string) {
    if (String.fromCharCode(...this.take(4)) !== tag) throw new Error('Expected a standard MIDI file.');
    return new Reader(this.take(this.number(4)));
  }
}

function readTrack(reader: Reader, ppq: number, clip: MidiClip) {
  let tick = 0;
  let running = 0;
  while (reader.remaining) {
    tick += reader.variable();
    if (tick > 64 * 4 * ppq) throw new Error('Choose a clip of up to 64 bars.');
    let first = reader.byte();
    if (first >= 128) {
      running = first;
      if (running === 0xff) {
        const type = reader.byte();
        const data = reader.take(reader.variable());
        if (type === 0x58 && (data[0] !== 4 || data[1] !== 2)) throw new Error('Choose a 4/4 clip.');
        if (type === 0x7f && orbitSignature.every((v, i) => data[i] === v)) {
          clip.hint = data.subarray(orbitSignature.length);
        }
        if (type === 0x2f) {
          if (data.length || reader.remaining) throw new Error('Invalid track ending.');
          clip.bars = Math.max(clip.bars, Math.ceil(tick / (ppq * 4)));
          return;
        }
        running = 0;
        continue;
      }
      if (running === 0xf0 || running === 0xf7) {
        reader.take(reader.variable());
        running = 0;
        continue;
      }
      if (running >= 0xf0) throw new Error('Unsupported MIDI event.');
      first = reader.byte();
    }
    if (!running || first >= 128) throw new Error('Invalid MIDI status.');
    const kind = running >> 4;
    if (kind === 12 || kind === 13) continue;
    const second = reader.byte();
    if (second >= 128) throw new Error('Invalid MIDI data.');
    if (kind === 9 && second > 0) {
      if (clip.hits.length >= 8192) throw new Error('Choose a smaller rhythm clip.');
      clip.hits.push({ step: tick * 4 / ppq, pitch: first, channel: (running & 15) + 1 });
      clip.bars = Math.max(clip.bars, Math.floor(tick / (ppq * 4)) + 1);
    }
  }
  throw new Error('Missing MIDI track ending.');
}

export function readMidi(bytes: Uint8Array): MidiClip {
  if (bytes.length > maxMidiBytes) throw new Error('Choose a MIDI file up to 512 KB.');
  const reader = new Reader(bytes);
  const header = reader.chunk('MThd');
  const format = header.number(2);
  const tracks = header.number(2);
  const ppq = header.number(2);
  if (format > 1 || !tracks || tracks > 128 || (format === 0 && tracks !== 1) || !ppq || ppq >= 32768) {
    throw new Error('Use MIDI type 0 or 1 with beat-based timing.');
  }
  const clip: MidiClip = { hits: [], bars: 1 };
  for (let i = 0; i < tracks; i++) readTrack(reader.chunk('MTrk'), ppq, clip);
  if (reader.remaining || clip.bars > 64) throw new Error('Expected a short MIDI clip of up to 64 bars.');
  if (!clip.hits.length && !clip.hint) throw new Error('No note hits in this file.');
  return clip;
}

function gmLane(note: number) {
  if (note === 35 || note === 36) return 0;
  if (note === 38 || note === 40) return 1;
  if (note === 42 || note === 44) return 2;
  if (note === 46) return 3;
  if (note === 39) return 4;
  if ([41, 43, 45, 47, 48, 50].includes(note)) return 5;
  if (note === 37) return 6;
  return note >= 49 && note <= 81 ? 7 : -1;
}

function fitDrums(params: NumericParams, hits: Hit[], steps: number, map: DrumMap, swing: number) {
  const next: NumericParams = { ...params, steps, swing, overrideLanes: 255, mutationDepth: 0 };
  const masks = Array<number>(8).fill(0);
  let count = 0;
  const channel10 = map === 'gm' && hits.some(hit => hit.channel === 10);
  for (const hit of hits) {
    if (channel10 && hit.channel !== 10) continue;
    const lane = map === 'rhythm' ? 0 : map === 'rack' ? hit.pitch - 36 : gmLane(hit.pitch);
    if (lane < 0 || lane > 7) continue;
    const bit = 1 << Math.min(steps - 1, Math.round(hit.step));
    if ((masks[lane]! & bit) === 0) count++;
    masks[lane] = (masks[lane]! | bit) >>> 0;
  }
  masks.forEach((mask, lane) => { next['lane' + lane] = mask; });
  return { params: next, count, moved: 0 };
}

function restoreRings(params: NumericParams, hint: Uint8Array, hits: Hit[]) {
  if (hint.length !== 13 || hint[0] !== 1) return null;
  const expected: number[] = [];
  const next = { ...params };
  for (let ring = 1; ring <= 3; ring++) {
    const offset = 4 * ring - 3;
    const steps = hint[offset]!;
    const count = hint[offset + 1]!;
    const rotation = hint[offset + 2]!;
    const note = hint[offset + 3]!;
    if (steps < 2 || steps > 16 || count > steps || rotation > 15 || note > 127) return null;
    next['steps' + ring] = steps;
    next['hits' + ring] = count;
    next['rotation' + ring] = rotation;
    next['note' + ring] = note;
    const cycle = bjorklund(steps, count, rotation);
    for (let step = 0; step < 16; step++) {
      if (cycle[step % steps]) expected.push(step * 128 + note);
    }
  }
  // An external editor may have changed the notes but retained the private event.
  const actual = hits.map(hit => hit.step * 128 + hit.pitch).sort((a, b) => a - b);
  expected.sort((a, b) => a - b);
  if (actual.length !== expected.length || expected.some((n, i) => actual[i] !== n)) return null;
  return { params: next, count: hits.length, moved: 0 };
}

function fitRings(params: NumericParams, hits: Hit[]) {
  const voices = new Map<number, Set<number>>();
  for (const { channel, pitch, step } of hits) {
    const id = channel * 128 + pitch;
    if (!voices.has(id)) voices.set(id, new Set());
    voices.get(id)!.add(Math.min(15, Math.round(step)));
  }
  const groups = [...voices].sort((a, b) => b[1].size - a[1].size);
  let count = 0;
  let moved = 0;
  for (let ring = 1; ring <= 3; ring++) {
    const voice = groups[ring - 1];
    params['hits' + ring] = voice?.[1].size ?? 0;
    if (!voice) continue;
    const [id, cells] = voice;
    count += cells.size;
    params['note' + ring] = id % 128;
    params['steps' + ring] = 16;
    let best = -1;
    for (let rotation = 0; rotation < 16; rotation++) {
      const cycle = bjorklund(16, cells.size, rotation);
      const match = [...cells].filter(step => cycle[step]).length;
      if (match > best) {
        best = match;
        params['rotation' + ring] = rotation;
      }
    }
    moved += cells.size - best;
  }
  return { params, count, moved };
}

export function previewMidi(clip: MidiClip, module: RackModule, startBar: number, map: DrumMap) {
  const bars = module.type === 'drums' ? Math.min(2, clip.bars - startBar) : 1;
  const hits = clip.hits.filter(hit => hit.step >= startBar * 16 && hit.step < (startBar + bars) * 16)
    .map(hit => ({ ...hit, step: hit.step - startBar * 16 }));
  const hint = clip.hint;
  const swing = map === 'rack' && hint?.[0] === 0 && hint[1] !== undefined && hint[1] <= 75 ? hint[1] : 0;
  const rings = module.type === 'euclid' && hint && startBar === 0 ? restoreRings(module.params, hint, hits) : null;
  const fit = module.type === 'drums'
    ? fitDrums(module.params, hits, bars * 16, map, swing)
    : rings ?? fitRings({ ...module.params }, hits);
  return { ...fit, ignored: hits.length - fit.count, bars };
}
