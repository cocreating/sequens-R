import { assertBpm, beatsToSeconds, quantizeUp } from '../core/time';
import type { ClockTickMessage, EngineSnapshot, ScheduledNote } from './types';

const LOOK_AHEAD_SECONDS = 0.15;
const START_DELAY_SECONDS = 0.05;
const SNAPSHOT_BOUNDARY_BEATS = 4;
const MIDI_CLOCKS_PER_BEAT = 24;

interface PendingSnapshot {
  snapshot: EngineSnapshot;
  boundaryBeat: number;
}

export function collectWindowEvents(
  snapshot: EngineSnapshot,
  fromBeat: number,
  toBeat: number,
  originTime: number,
): ScheduledNote[] {
  if (toBeat <= fromBeat) return [];
  const anySolo = snapshot.modules.some((module) => module.solo);
  const scheduled: ScheduledNote[] = [];

  for (const module of snapshot.modules) {
    if (module.mute || (anySolo && !module.solo)) continue;
    for (const event of module.pattern.events) {
      const laneLength = event.lane === undefined ? undefined : module.pattern.laneLengths?.[event.lane];
      const cycleBeats = (laneLength ?? module.pattern.lengthSteps) / module.pattern.stepsPerBeat;
      if (cycleBeats <= 0) continue;
      const firstCycle = Math.floor(fromBeat / cycleBeats);
      const finalCycle = Math.ceil(toBeat / cycleBeats);
      for (let cycle = firstCycle; cycle <= finalCycle; cycle += 1) {
        const eventBeat = cycle * cycleBeats + event.startStep / module.pattern.stepsPerBeat;
        if (eventBeat < fromBeat || eventBeat >= toBeat) continue;
        scheduled.push({
          moduleId: module.id,
          moduleType: module.type,
          event,
          time: originTime + beatsToSeconds(eventBeat, snapshot.bpm),
          duration: beatsToSeconds(event.durationSteps / module.pattern.stepsPerBeat, snapshot.bpm),
        });
      }
    }
  }
  return scheduled.sort((left, right) => left.time - right.time);
}

export class AudioScheduler {
  readonly #context: AudioContext;
  readonly #scheduleNote: (note: ScheduledNote) => void;
  readonly #onBar: ((bar: number) => void) | null;
  readonly #scheduleClock: ((contextTime: number) => void) | null;
  readonly #onPosition: ((beat: number | null) => void) | null;
  #clock: AudioWorkletNode | null = null;
  #snapshot: EngineSnapshot;
  #pending: PendingSnapshot | null = null;
  #originTime = 0;
  #activeFromTime = 0;
  #scheduledUntil = 0;
  #playing = false;
  #paused = false;
  #resumeBeat = 0;
  readonly #timingOffsets: number[] = [];
  #lastTimingContextTime: number | null = null;
  #lastTimingPerformanceTime: number | null = null;
  #lastReportedBar = -1;
  #lastReportedStep = -1;

  constructor(context: AudioContext, initialSnapshot: EngineSnapshot, scheduleNote: (note: ScheduledNote) => void, onBar: ((bar: number) => void) | null = null, scheduleClock: ((contextTime: number) => void) | null = null, onPosition: ((beat: number | null) => void) | null = null) {
    assertBpm(initialSnapshot.bpm);
    this.#context = context;
    this.#snapshot = initialSnapshot;
    this.#scheduleNote = scheduleNote;
    this.#onBar = onBar;
    this.#scheduleClock = scheduleClock;
    this.#onPosition = onPosition;
  }

  attachClock(clock: AudioWorkletNode): void {
    this.#clock = clock;
    clock.port.onmessage = (message: MessageEvent<ClockTickMessage>) => {
      if (message.data.type === 'tick') {
        if (message.data.active) this.#recordTiming(message.data.contextTime);
        this.#tick(message.data.contextTime);
      }
    };
  }

  get messageJitterMs(): number | null {
    if (this.#timingOffsets.length < 10) return null;
    const mean = this.#timingOffsets.reduce((sum, value) => sum + value, 0) / this.#timingOffsets.length;
    const variance = this.#timingOffsets.reduce((sum, value) => sum + (value - mean) ** 2, 0) / this.#timingOffsets.length;
    return Math.sqrt(variance);
  }

  publish(snapshot: EngineSnapshot): void {
    assertBpm(snapshot.bpm);
    if (!this.#playing) {
      this.#snapshot = snapshot;
      this.#pending = null;
      return;
    }
    const safeTime = Math.max(this.#context.currentTime, this.#scheduledUntil);
    const safeBeat = this.#timeToBeat(safeTime);
    this.#pending = { snapshot, boundaryBeat: quantizeUp(safeBeat, SNAPSHOT_BOUNDARY_BEATS) };
  }

  start(): void {
    if (this.#playing) return;
    this.#timingOffsets.length = 0;
    this.#lastTimingContextTime = null;
    this.#lastTimingPerformanceTime = null;
    const resumeBeat = this.#paused ? this.#resumeBeat : 0;
    const resuming = this.#paused;
    this.#playing = true;
    this.#paused = false;
    this.#activeFromTime = this.#context.currentTime + START_DELAY_SECONDS;
    this.#originTime = this.#activeFromTime - beatsToSeconds(resumeBeat, this.#snapshot.bpm);
    this.#scheduledUntil = this.#activeFromTime;
    this.#lastReportedBar = resuming ? Math.floor(resumeBeat / SNAPSHOT_BOUNDARY_BEATS) : -1;
    const stepsPerBeat = Math.max(1, ...this.#snapshot.modules.map((module) => module.pattern.stepsPerBeat));
    this.#lastReportedStep = resuming ? Math.floor(resumeBeat * stepsPerBeat) : -1;
    this.#onPosition?.(resumeBeat);
    this.#tick(this.#context.currentTime);
  }

  pause(): number | null {
    if (!this.#playing) return null;
    if (this.#context.currentTime >= this.#activeFromTime) this.#resumeBeat = this.#timeToBeat(this.#context.currentTime);
    this.#playing = false;
    this.#paused = true;
    if (this.#pending !== null) this.#snapshot = this.#pending.snapshot;
    this.#pending = null;
    this.#scheduledUntil = 0;
    this.#onPosition?.(this.#resumeBeat);
    return this.#resumeBeat;
  }

  stop(): void {
    this.#playing = false;
    this.#paused = false;
    this.#resumeBeat = 0;
    this.#pending = null;
    this.#activeFromTime = 0;
    this.#scheduledUntil = 0;
    this.#lastReportedBar = -1;
    this.#lastReportedStep = -1;
    this.#onPosition?.(null);
  }

  get playing(): boolean {
    return this.#playing;
  }

  get positionBeat(): number | null {
    if (!this.#playing) return this.#paused ? this.#resumeBeat : null;
    return this.#timeToBeat(Math.max(this.#activeFromTime, this.#context.currentTime));
  }

  get paused(): boolean {
    return this.#paused;
  }

  #timeToBeat(time: number): number {
    return Math.max(0, (time - this.#originTime) * this.#snapshot.bpm / 60);
  }

  #beatToTime(beat: number): number {
    return this.#originTime + beatsToSeconds(beat, this.#snapshot.bpm);
  }

  #emitWindow(fromTime: number, toTime: number): void {
    if (toTime <= fromTime) return;
    const fromBeat = this.#timeToBeat(fromTime);
    const toBeat = this.#timeToBeat(toTime);
    for (const note of collectWindowEvents(this.#snapshot, fromBeat, toBeat, this.#originTime)) {
      this.#scheduleNote(note);
    }
    if (this.#scheduleClock !== null) {
      const firstTick = Math.ceil(fromBeat * MIDI_CLOCKS_PER_BEAT - 1e-9);
      const finalTick = Math.ceil(toBeat * MIDI_CLOCKS_PER_BEAT - 1e-9);
      for (let tick = firstTick; tick < finalTick; tick += 1) {
        this.#scheduleClock(this.#beatToTime(tick / MIDI_CLOCKS_PER_BEAT));
      }
    }
  }

  #applyPending(boundaryTime: number): void {
    const pending = this.#pending;
    if (pending === null) return;
    this.#snapshot = pending.snapshot;
    this.#originTime = boundaryTime - beatsToSeconds(pending.boundaryBeat, this.#snapshot.bpm);
    this.#pending = null;
  }

  #tick(contextTime: number): void {
    if (!this.#playing) return;
    if (contextTime >= this.#activeFromTime) {
      const currentBeat = this.#timeToBeat(contextTime);
      const currentBar = Math.floor(currentBeat / SNAPSHOT_BOUNDARY_BEATS);
      if (currentBar > this.#lastReportedBar) {
        this.#lastReportedBar = currentBar;
        this.#onBar?.(currentBar);
      }
      const stepsPerBeat = Math.max(1, ...this.#snapshot.modules.map((module) => module.pattern.stepsPerBeat));
      const currentStep = Math.floor(currentBeat * stepsPerBeat);
      if (currentStep !== this.#lastReportedStep) {
        this.#lastReportedStep = currentStep;
        this.#onPosition?.(currentBeat);
      }
    }
    const windowEnd = Math.max(contextTime, this.#context.currentTime) + LOOK_AHEAD_SECONDS;
    if (windowEnd <= this.#scheduledUntil) return;

    const pending = this.#pending;
    if (pending !== null) {
      const boundaryTime = this.#beatToTime(pending.boundaryBeat);
      if (boundaryTime < windowEnd) {
        this.#emitWindow(this.#scheduledUntil, boundaryTime);
        this.#applyPending(boundaryTime);
        this.#emitWindow(boundaryTime, windowEnd);
        this.#scheduledUntil = windowEnd;
        return;
      }
    }
    this.#emitWindow(this.#scheduledUntil, windowEnd);
    this.#scheduledUntil = windowEnd;
  }

  #recordTiming(contextTime: number): void {
    const performanceTime = performance.now();
    if (this.#lastTimingContextTime !== null && this.#lastTimingPerformanceTime !== null) {
      const contextInterval = (contextTime - this.#lastTimingContextTime) * 1000;
      const deliveryInterval = performanceTime - this.#lastTimingPerformanceTime;
      this.#timingOffsets.push(deliveryInterval - contextInterval);
      if (this.#timingOffsets.length > 64) this.#timingOffsets.shift();
    }
    this.#lastTimingContextTime = contextTime;
    this.#lastTimingPerformanceTime = performanceTime;
  }
}
