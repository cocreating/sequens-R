<script lang="ts">
  import { onMount } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { modulePattern, type RackModule } from '../state/rack';
  import type { MusicalKey } from '../core/pattern';
  import type { NumericParams } from '../generators';
  import { currentStep, formatEventCount, type OrbitAdapter, type OrbitControl } from '../orbit/core';
  import {
    activeFieldSegmentIndex,
    formatBarSpan,
    harmonicStackAt,
    type OrbitFieldSegment,
  } from '../orbit/field';
  import {
    activeHarmonyChordIndex,
    activeHarmonyVoiceIndices,
    type OrbitHarmonyChord,
  } from '../orbit/harmony';
  import {
    activeMelodyNoteIndices,
    formatDurationSteps,
    formatStepNumber,
    PITCH_NAMES,
    type OrbitMelodyNote,
  } from '../orbit/melody';
  import OrbitMidi from './OrbitMidi.svelte';
  import OrbitWheel from './OrbitWheel.svelte';
  import Icon from './Icon.svelte';

  interface Props {
    files: File[];
    module: RackModule;
    musicalKey: MusicalKey;
    bpm: number;
    playing: boolean;
    error: string;
    notice?: string;
    canUndo: boolean;
    canRedo: boolean;
    position: () => number | null;
    onplay: () => void;
    onstop: () => void;
    ontempo: (tempo: number) => void;
    onundo: () => void;
    onredo: () => void;
    onparam: (key: string, value: number) => void;
    oncommit: () => void;
    onedit: (params: NumericParams, group?: string) => void;
    adapter: OrbitAdapter;
    rackModules: readonly RackModule[];
    onsolo: (lane: number | null) => void;
    onclose: () => void;
  }

  const SCALE_LABELS: Readonly<Record<MusicalKey['scale'], string>> = {
    major: 'Major',
    minor: 'Minor',
    dorian: 'Dorian',
    phrygian: 'Phrygian',
    lydian: 'Lydian',
    mixolydian: 'Mixolydian',
    locrian: 'Locrian',
    harmonicMinor: 'Harmonic minor',
    pentMinor: 'Minor pentatonic',
    blues: 'Blues',
  };

  let { files = $bindable(), module, musicalKey, playing, bpm, error, notice = '', canUndo, canRedo, position, onplay, onstop, ontempo,
    onundo, onredo, onparam, oncommit, onedit, adapter, rackModules, onsolo, onclose }: Props = $props();

  let dialog: HTMLDialogElement;
  let active = $state(0);
  let solo = $state(false);
  let beat = $state<number | null>(null);
  // Melody selection tracks either a note startStep (with occurrence index for coincident notes) or a rest step.
  let selectedStart = $state<number | null>(null);
  let selectedOccurrence = $state(0);
  let selectedRestStep = $state<number | null>(null);
  // Continuous-field selection tracks the chosen segment index within the active voice lane.
  let selectedSegmentIndex = $state(0);
  // Harmony selection tracks the chosen chord index (or null for a rest).
  let selectedChordIndex = $state<number | null>(0);
  // A gesture previews one candidate locally and commits once on pointer-up.
  let pending = $state.raw<NumericParams | null>(null);
  let original = $derived(modulePattern(module, musicalKey, rackModules));
  let params = $derived(pending ?? module.params);
  let activeModule = $derived(pending ? { ...module, params } : module);
  let pattern = $derived(pending ? modulePattern(activeModule, musicalKey, rackModules) : original);
  let tracks = $derived(adapter.tracks(pattern, params, {
    rackModules,
    musicalKey,
    module: activeModule,
    sound: module.sound,
    bpm,
    engineNotice: notice || null,
  }));
  let activeIndex = $derived(Math.min(active, Math.max(0, tracks.length - 1)));
  let track = $derived(tracks[activeIndex]!);
  let melody = $derived(track.melody ?? null);
  let harmony = $derived(track.harmony ?? null);
  let isField = $derived(tracks.length > 0 && tracks.every((entry) => entry.field !== undefined));
  let activeField = $derived(track.field ?? null);
  let stepPosition = $derived(beat === null ? null : beat * pattern.stepsPerBeat);
  let wheelPosition = $derived(stepPosition !== null && prefersReducedMotion.current ? Math.floor(stepPosition) : stepPosition);
  let controls = $derived(adapter.controls(params, activeIndex, track));
  let keyLabel = $derived(`${PITCH_NAMES[musicalKey.root] ?? 'C'} ${SCALE_LABELS[musicalKey.scale]}`);
  let activeMelodySet = $derived(melody ? new Set(activeMelodyNoteIndices(melody, stepPosition)) : new Set<number>());
  let activeHarmonyIdx = $derived(harmony ? activeHarmonyChordIndex(harmony, stepPosition) : -1);
  let selectedHarmonyChord = $derived.by((): OrbitHarmonyChord | null => {
    if (!harmony || harmony.chords.length === 0) return null;
    if (selectedChordIndex === null) return harmony.rests.length > 0 ? null : harmony.chords[0]!;
    return harmony.chords[Math.min(selectedChordIndex, harmony.chords.length - 1)]!;
  });
  let selectedChordActiveVoices = $derived(
    harmony && selectedHarmonyChord && activeHarmonyIdx === selectedHarmonyChord.index
      ? new Set(activeHarmonyVoiceIndices(selectedHarmonyChord, stepPosition, harmony.length))
      : new Set<number>(),
  );
  let selectedFieldSegment = $derived(
    activeField && activeField.segments.length > 0
      ? activeField.segments[Math.min(selectedSegmentIndex, activeField.segments.length - 1)]!
      : null,
  );
  let fieldStack = $derived.by(() => {
    if (!isField || !activeField) return [];
    const sampleStep = stepPosition !== null
      ? stepPosition
      : selectedFieldSegment?.wrappedStartStep ?? 0;
    return harmonicStackAt(tracks, sampleStep);
  });

  let melodyCells = $derived.by(() => {
    if (!melody) return [];
    const byStep: OrbitMelodyNote[][] = Array.from({ length: melody.length }, () => []);
    for (const note of melody.notes) {
      byStep[note.stepIndex]?.push(note);
    }
    const cells: Array<{ key: string; step: number; note: OrbitMelodyNote | null }> = [];
    for (let step = 0; step < melody.length; step++) {
      const bucket = byStep[step]!;
      if (bucket.length > 0) {
        for (const note of bucket) cells.push({ key: `n-${note.index}`, step, note });
      } else {
        cells.push({ key: `r-${step}`, step, note: null });
      }
    }
    return cells;
  });

  let melodySelection = $derived.by((): { note: OrbitMelodyNote | null; step: number | null } => {
    if (!melody) return { note: null, step: null };
    if (melody.notes.length === 0) {
      return {
        note: null,
        step: selectedRestStep !== null && selectedRestStep < melody.length ? selectedRestStep : null,
      };
    }
    if (selectedRestStep !== null && selectedRestStep < melody.length) {
      const onRestStep = melody.notes.find((note) => note.stepIndex === selectedRestStep) ?? null;
      return { note: onRestStep, step: selectedRestStep };
    }
    if (selectedStart !== null && selectedStart < melody.length) {
      const exact = melody.notes.filter((note) => Math.abs(note.wrappedStartStep - selectedStart!) < 1e-6);
      if (exact.length > 0) {
        const chosen = exact[Math.min(selectedOccurrence, exact.length - 1)]!;
        return { note: chosen, step: chosen.stepIndex };
      }
      const stepIndex = Math.min(melody.length - 1, Math.floor(selectedStart));
      const sameStep = melody.notes.find((note) => note.stepIndex === stepIndex) ?? null;
      return { note: sameStep, step: stepIndex };
    }
    const first = melody.notes[0]!;
    return { note: first, step: first.stepIndex };
  });

  onMount(() => {
    dialog.showModal();
    return () => {
      if (solo) onsolo(null);
      oncommit();
      if (dialog.open) dialog.close();
    };
  });

  // Poll the audible transport only while this editor is visible.
  $effect(() => {
    let frame = 0;
    const running = playing;
    function tick() {
      beat = position();
      if (running) frame = requestAnimationFrame(tick);
    }
    tick();
    return () => cancelAnimationFrame(frame);
  });

  // Keep live lane solo synced if activeIndex changes (including when a control shrinks voice count).
  $effect(() => {
    if (solo) onsolo(activeIndex);
  });

  function select(index: number) {
    const clamped = Math.max(0, Math.min(tracks.length - 1, index));
    if (active === clamped) return;
    active = clamped;
    selectedStart = null;
    selectedOccurrence = 0;
    selectedRestStep = null;
    selectedSegmentIndex = 0;
    selectedChordIndex = 0;
  }

  function selectChord(chordIndex: number | null) {
    selectedChordIndex = chordIndex;
  }

  function selectFieldSegment(lane: number, segmentIndex: number) {
    const clampedLane = Math.max(0, Math.min(tracks.length - 1, lane));
    if (active !== clampedLane) active = clampedLane;
    selectedSegmentIndex = Math.max(0, segmentIndex);
  }

  function selectMelody(noteIndex: number | null, stepIndex: number) {
    if (!melody) return;
    if (noteIndex !== null && melody.notes[noteIndex]) {
      const note = melody.notes[noteIndex]!;
      const sameStart = melody.notes.filter((candidate) => Math.abs(candidate.wrappedStartStep - note.wrappedStartStep) < 1e-6);
      selectedStart = note.wrappedStartStep;
      selectedOccurrence = Math.max(0, sameStart.findIndex((candidate) => candidate.index === note.index));
      selectedRestStep = null;
      return;
    }
    selectedStart = null;
    selectedOccurrence = 0;
    selectedRestStep = stepIndex;
  }

  function toggle(lane: number, step: number) {
    select(lane);
    if (adapter.toggle) onedit(adapter.toggle(module, original, lane, step));
  }

  function preview(lane: number, shift: number, source: number | null) {
    pending = shift === 0 ? null : source === null
      ? adapter.rotate?.(module, original, lane, shift) ?? null
      : adapter.move?.(module, original, lane, source, source + shift) ?? null;
  }

  function finish(commit: boolean) {
    if (commit && pending && pending !== module.params) onedit(pending);
    pending = null;
  }

  function formatValue(control: OrbitControl): string {
    if (control.options) return control.options[control.value] ?? String(control.value);
    if (!control.unit) return String(control.value);
    return control.unit === '%' ? `${control.value}%` : `${control.value} ${control.unit}`;
  }

  function melodyPadLabel(cell: { step: number; note: OrbitMelodyNote | null }): string {
    if (!cell.note) return `Step ${cell.step + 1}, rest`;
    const parts = [
      cell.note.label,
      `step ${formatStepNumber(cell.note.startStep)}`,
      `velocity ${cell.note.velocity}`,
    ];
    if (cell.note.overlapCount > 1) parts.push(`${cell.note.overlapCount} overlapping voices`);
    if (cell.note.accent) parts.push('accent');
    if (cell.note.slide) parts.push('slide');
    if (cell.note.wraps) parts.push('wraps cycle');
    if (cell.note.tailWraps) parts.push('synthesis tail wraps cycle');
    return parts.join(', ');
  }

  function harmonyPadLabel(chord: OrbitHarmonyChord): string {
    const parts = [
      chord.symbol,
      ...(chord.roman ? [chord.roman] : []),
      `step ${formatStepNumber(chord.startStep)}`,
      `${formatDurationSteps(chord.durationSteps)} steps`,
      `${chord.voices.length} ${chord.voices.length === 1 ? 'voice' : 'voices'}`,
    ];
    if (chord.inversionLabel) parts.push(chord.inversionLabel);
    if (chord.isStrummed) parts.push(`strummed +${formatDurationSteps(chord.strumSpanSteps)} steps`);
    if (chord.wraps) parts.push('wraps cycle');
    return parts.join(', ');
  }

  function fieldSegmentLabel(rowName: string, seg: OrbitFieldSegment): string {
    const parts = [
      rowName,
      seg.label,
      formatBarSpan(seg),
      `${seg.durationBeats} ${seg.durationBeats === 1 ? 'beat' : 'beats'}`,
    ];
    if (seg.glidesFrom) parts.push(`glides from ${seg.glidesFrom}`);
    if (seg.wrapsToDifferentPitch && seg.glidesTo) parts.push(`wraps to ${seg.glidesTo}`);
    return parts.join(', ');
  }

  function pct(value: number, total: number): string {
    return `${Math.max(0, Math.min(100, (value / Math.max(1, total)) * 100))}%`;
  }
</script>

<dialog class="orbit" bind:this={dialog} aria-labelledby="orbit-heading" onclose={onclose}>
  <header>
    <h2 id="orbit-heading"><Icon name="clock" /> Orbit <span>{module.name}</span></h2>
    <div class="history">
      <button type="button" disabled={!canUndo} aria-label="Undo" onclick={onundo}><Icon name="arrow-uturn-left" /></button>
      <button type="button" disabled={!canRedo} aria-label="Redo" onclick={onredo}><Icon name="arrow-uturn-right" /></button>
    </div>
    <button class="close" type="button" aria-label="Close Orbit" title="Close Orbit (Escape)" onclick={() => dialog.close()}><Icon name="x-mark" /></button>
    <div class="transport">
      <label><input aria-label="Tempo in BPM" type="number" min="20" max="300" value={bpm}
        onchange={(event) => {
          const field = event.currentTarget;
          if (field.value && field.validity.valid) ontempo(field.valueAsNumber);
          else field.value = String(bpm);
          oncommit();
        }} /> BPM</label>
      <button type="button" class="listen" onclick={onplay}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : 'Play'}</button>
      <button type="button" aria-label="Stop" onclick={() => { onstop(); beat = null; }}><Icon name="stop" /></button>
    </div>
  </header>
  {#if error}<p role="alert">{error}</p>{:else if notice}<p class="engine-notice" role="status">{notice}</p>{/if}
  <div class="editor" style:--active={'var(--lane' + activeIndex + ')'}>
    <section class="clock" aria-label="Orbit sequencer">
      <OrbitWheel
        stepsPerBeat={pattern.stepsPerBeat}
        {tracks}
        {adapter}
        active={activeIndex}
        {solo}
        position={wheelPosition}
        selectedNote={melodySelection.note?.index ?? null}
        selectedStep={melodySelection.step}
        selectedSegment={selectedFieldSegment?.index ?? null}
        selectedChord={selectedHarmonyChord?.index ?? null}
        onselect={select}
        onselectnote={melody ? selectMelody : undefined}
        onselectsegment={isField ? selectFieldSegment : undefined}
        onselectchord={harmony ? selectChord : undefined}
        ontoggle={toggle}
        onpreview={preview}
        onfinish={finish}
      />
      <p>{adapter.hint}</p>
    </section>
    <section class="bank" aria-label="Orbit steps">
      <div class="summary">
        <h3>{adapter.title}</h3>
        <span class="code">{adapter.summary}</span>
        {#if melody || isField || harmony}
          <span class="code key-badge">{keyLabel}</span>
        {/if}
        {#if adapter.lengths}
          <div class="size" role="group" aria-label="Pattern length">
            {#each adapter.lengths as count (count)}
              <button type="button" aria-pressed={params.steps === count} onclick={() => { onparam('steps', count); oncommit(); }}>{count}</button>
            {/each}
          </div>
        {/if}
      </div>
      {#if adapter.midi}
        <OrbitMidi capabilities={adapter.midi} bind:files {module} {musicalKey} {bpm} {onedit} />
      {/if}
      {#if melody}
        {@const current = currentStep(track, stepPosition)}
        <div class="melody-bank" style:--voice="var(--active)">
          <div class="melody-header">
            <span class="melody-title"><i></i>{track.name}</span>
            {#if track.context}<span class="badge context-badge">{track.context}</span>{/if}
            {#if track.detail}<span class="code">{track.detail}</span>{/if}
          </div>
          <div class="melody-strip" role="group" aria-label={track.name + ' notes'}>
            {#each melodyCells as cell (cell.key)}
              {@const note = cell.note}
              {@const isSelected = note ? melodySelection.note?.index === note.index : melodySelection.note === null && melodySelection.step === cell.step}
              {@const isNow = note ? activeMelodySet.has(note.index) : current === cell.step}
              <button
                type="button"
                class="pad melody-pad"
                class:hit={note !== null}
                class:rest={note === null}
                class:selected={isSelected}
                class:now={isNow}
                class:accent={cell.step % pattern.stepsPerBeat === 0}
                class:note-accent={note?.accent === true}
                class:note-slide={note?.slide === true}
                aria-label={melodyPadLabel(cell)}
                aria-pressed={isSelected}
                aria-current={isNow ? 'step' : undefined}
                onclick={() => selectMelody(note ? note.index : null, cell.step)}
              >
                {#if note}
                  <span class="pitch-meter" aria-hidden="true" style:--pitch={note.pitchNorm}></span>
                  <span class="note-label">{note.label}</span>
                  {#if note.accent || note.slide}
                    <span class="note-flags" aria-hidden="true">{note.accent ? 'A' : ''}{note.slide ? 'S' : ''}</span>
                  {/if}
                {:else}
                  <span class="rest-label">{cell.step + 1}</span>
                {/if}
              </button>
            {/each}
          </div>
          <section class="inspector" aria-label="Note inspector">
            {#if melodySelection.note}
              {@const note = melodySelection.note}
              {@const slideTarget = note.slideTo !== null ? melody.notes[note.slideTo] : null}
              <div class="inspector-main">
                <strong>{note.label}</strong>
                <span class="code">Oct {note.octave}</span>
                <span class="code">MIDI {note.pitch}</span>
                <span class="code">Step {formatStepNumber(note.startStep)}</span>
                <span class="code">{melody.synthesisTail ? 'Gate' : 'Dur'} {formatDurationSteps(note.durationSteps)} st</span>
                <span class="code">Vel {note.velocity} ({Math.round(note.intensity * 100)}%)</span>
              </div>
              {#if melody.synthesisTail}
                <div class="inspector-synthesis">
                  <span class="code">Synthesis tail</span>
                  <span class="code">{melody.synthesisTail.label}{note.tailWraps ? ' · wraps cycle' : ''}</span>
                </div>
              {/if}
              {#if note.accent || note.slide || note.wraps || note.overlapCount > 1 || note.tailWraps}
                <div class="inspector-badges">
                  {#if note.overlapCount > 1}<span class="badge">Overlap ×{note.overlapCount}</span>{/if}
                  {#if note.accent}<span class="badge">Accent</span>{/if}
                  {#if note.slide}<span class="badge">{slideTarget ? `Slide → ${slideTarget.label}` : 'Slide'}</span>{/if}
                  {#if note.wraps}<span class="badge">Wraps cycle</span>{/if}
                  {#if note.tailWraps}<span class="badge">Tail wraps cycle</span>{/if}
                </div>
              {/if}
            {:else if melody.notes.length === 0}
              <div class="inspector-main">
                <strong>Silent pattern</strong>
                <span class="code">0 notes</span>
                <span class="code">{melody.length} rests</span>
              </div>
            {:else if melodySelection.step !== null}
              <div class="inspector-main">
                <strong>Rest</strong>
                <span class="code">Step {melodySelection.step + 1} / {melody.length}</span>
                <span class="code">{melody.silentSteps} {melody.silentSteps === 1 ? 'rest' : 'rests'}</span>
              </div>
            {/if}
          </section>
        </div>
      {:else if harmony}
        <div class="harmony-bank" style:--voice="var(--active)">
          <div class="melody-header">
            <span class="melody-title"><i></i>{track.name}</span>
            {#if track.context}<span class="badge context-badge">{track.context}</span>{/if}
            {#if track.detail}<span class="code">{track.detail}</span>{/if}
          </div>
          {#if harmony.chords.length > 0}
            <div class="harmony-strip" role="group" aria-label="Chord progression">
              {#each harmony.chords as chord (chord.index)}
                {@const isSelected = selectedHarmonyChord?.index === chord.index}
                {@const isNow = activeHarmonyIdx === chord.index}
                <button
                  type="button"
                  class="pad harmony-pad"
                  class:selected={isSelected}
                  class:now={isNow}
                  aria-label={harmonyPadLabel(chord)}
                  aria-pressed={isSelected}
                  aria-current={isNow ? 'step' : undefined}
                  onclick={() => selectChord(chord.index)}
                >
                  <span class="chord-symbol">{chord.symbol}</span>
                  <span class="chord-meta">
                    {#if chord.roman}{chord.roman} · {/if}St {formatStepNumber(chord.startStep)} · {chord.voices.length}v
                  </span>
                </button>
              {/each}
            </div>
          {/if}
          <section class="inspector harmony-inspector" aria-label="Chord inspector">
            {#if selectedHarmonyChord}
              {@const chord = selectedHarmonyChord}
              <div class="inspector-main">
                <strong>{chord.symbol}</strong>
                {#if chord.roman}<span class="code">{chord.roman}</span>{/if}
                <span class="code">{chord.qualityLabel}</span>
                <span class="code">Step {formatStepNumber(chord.startStep)}</span>
                <span class="code">Dur {formatDurationSteps(chord.durationSteps)} st</span>
                <span class="code">{chord.voices.length} {chord.voices.length === 1 ? 'voice' : 'voices'}</span>
                <span class="code">{chord.isStrummed ? `Strum +${formatDurationSteps(chord.strumSpanSteps)} st` : 'Simultaneous'}</span>
              </div>
              {#if chord.inversionLabel || chord.isStrummed || chord.wraps || !chord.diatonic}
                <div class="inspector-badges">
                  {#if chord.inversionLabel}<span class="badge">{chord.inversionLabel}</span>{/if}
                  {#if chord.isStrummed}<span class="badge">Strummed</span>{/if}
                  {#if chord.wraps}<span class="badge">Wraps cycle</span>{/if}
                  {#if !chord.diatonic}<span class="badge">Chromatic</span>{/if}
                </div>
              {/if}
              <div class="inspector-voices" aria-label="Chord voices">
                {#each chord.voices as voice (voice.index)}
                  <span class="voice-chip" class:sounding={selectedChordActiveVoices.has(voice.index)}>
                    <b>{voice.label}</b>
                    <span>St {formatStepNumber(voice.startStep)}</span>
                    <span>{formatDurationSteps(voice.durationSteps)}st</span>
                    <span>V{voice.velocity}</span>
                  </span>
                {/each}
              </div>
            {:else if harmony.chords.length === 0}
              <div class="inspector-main">
                <strong>Silent pattern</strong>
                <span class="code">0 chords</span>
                <span class="code">{harmony.length} steps</span>
              </div>
            {:else}
              <div class="inspector-main">
                <strong>Rest</strong>
                <span class="code">{harmony.rests.length} {harmony.rests.length === 1 ? 'rest span' : 'rest spans'}</span>
              </div>
            {/if}
          </section>
        </div>
      {:else if isField && activeField}
        <div class="field-bank">
          <div class="melody-header">
            <span class="melody-title" style:--voice="var(--active)"><i></i>{track.name}</span>
            {#if track.context}<span class="badge context-badge">{track.context}</span>{/if}
          </div>
          <div class="field-lanes" role="group" aria-label="Continuous field voices">
            {#each tracks as row, lane (lane)}
              {@const rowField = row.field!}
              {@const soundingSegment = activeFieldSegmentIndex(rowField, stepPosition)}
              <div class="field-lane" class:selected={activeIndex === lane} class:quiet={solo && activeIndex !== lane} style:--voice={'var(--lane' + lane + ')'}>
                <button type="button" class="field-lane-name" aria-pressed={activeIndex === lane} onclick={() => select(lane)}>
                  <i></i><span>{row.name}</span>
                  {#if row.detail}<span class="code field-lane-detail">{row.detail}</span>{/if}
                </button>
                <div class="field-track" style:--bars={rowField.bars} role="group" aria-label={row.name + ' harmonic spans'}>
                  {#each rowField.segments as seg (seg.index)}
                    {@const isSelected = activeIndex === lane && selectedFieldSegment?.index === seg.index}
                    {@const isNow = soundingSegment === seg.index}
                    <button
                      type="button"
                      class="field-seg"
                      class:anchor={seg.isAnchor}
                      class:selected={isSelected}
                      class:now={isNow}
                      class:wrap-end={seg.wrapsToDifferentPitch || seg.wraps}
                      style:left={pct(seg.wrappedStartStep, rowField.length)}
                      style:width={pct(Math.min(seg.durationSteps, rowField.length - seg.wrappedStartStep), rowField.length)}
                      aria-label={fieldSegmentLabel(row.name, seg)}
                      aria-pressed={isSelected}
                      aria-current={isNow ? 'step' : undefined}
                      onclick={() => selectFieldSegment(lane, seg.index)}
                    >
                      <span class="field-seg-label">{seg.label}</span>
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          <section class="inspector field-inspector" aria-label="Field inspector">
            {#if selectedFieldSegment}
              {@const seg = selectedFieldSegment}
              <div class="inspector-main">
                <strong>{seg.label}</strong>
                <span class="code">{track.name}</span>
                <span class="code">Oct {seg.octave}</span>
                <span class="code">MIDI {seg.pitch}</span>
                <span class="code">{formatBarSpan(seg)}</span>
                <span class="code">Musical span {seg.durationBeats} {seg.durationBeats === 1 ? 'beat' : 'beats'} ({seg.durationSteps} st)</span>
                <span class="code">Vel {seg.velocity}</span>
              </div>
              <div class="inspector-badges">
                {#if seg.isAnchor && activeField.transitionCount === 0}
                  <span class="badge">Uninterrupted anchor</span>
                {/if}
                {#if seg.glidesFrom}
                  <span class="badge">Glides from {seg.glidesFrom}</span>
                {/if}
                {#if seg.wrapsToDifferentPitch && seg.glidesTo}
                  <span class="badge">Wraps → {seg.glidesTo}</span>
                {:else if seg.glidesTo}
                  <span class="badge">Glides → {seg.glidesTo}</span>
                {/if}
                {#if seg.wraps}
                  <span class="badge">Wraps cycle</span>
                {/if}
              </div>
              {#if fieldStack.length > 1}
                <div class="inspector-stack">
                  <span class="code">Overlapping stack ({fieldStack.length} voices)</span>
                  <span class="code">{fieldStack.map((entry) => `${entry.name} ${entry.segment.label}`).join(' · ')}</span>
                </div>
              {/if}
              {#if activeField.synthesis}
                <div class="inspector-synthesis">
                  <span class="code">Synthesis envelope</span>
                  <span class="code">{activeField.synthesis.summary} · Continuous glide</span>
                </div>
              {/if}
            {:else}
              <div class="inspector-main">
                <strong>Silent lane</strong>
                <span class="code">{activeField.bars} {activeField.bars === 1 ? 'bar' : 'bars'}</span>
              </div>
            {/if}
          </section>
        </div>
      {:else}
        <div class="rows" class:cycles={adapter.selection === 'nearest'} class:long={pattern.lengthSteps === 32}>
          {#each tracks as row, lane (lane)}
            {@const current = currentStep(row, stepPosition)}
            <div class="lane" class:selected={activeIndex === lane} class:quiet={solo && activeIndex !== lane} style:--voice={'var(--lane' + lane + ')'}>
              <button type="button" class="name" aria-pressed={activeIndex === lane} onclick={() => select(lane)}>
                <i></i>{row.name}
                {#if row.detail}<span class="code">{row.detail}</span>{/if}
              </button>
              <div class="steps" role="group" aria-label={row.name + ' steps'}>
                {#each row.steps as cell, index (index)}
                  {@const now = current === index}
                  {#if adapter.toggle}
                    <button type="button" class="pad" class:hit={cell.active} class:now class:accent={index % pattern.stepsPerBeat === 0}
                      aria-label={row.name + ', step ' + (index + 1)} aria-pressed={cell.active}
                      aria-current={now ? 'step' : undefined} onclick={() => toggle(lane, index)}>
                      <span>{index + 1}</span>
                    </button>
                  {:else}
                    <span class="pad" class:hit={cell.active} class:now aria-hidden="true"></span>
                  {/if}
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
      <div class="tools" class:melody-tools={melody !== null || isField || harmony !== null}>
        <strong>{track.name}</strong>
        <span class="code count-label">{formatEventCount(adapter, harmony ? harmony.chords.length : track.events.length)}</span>
        {#if harmony}
          <span class="code articulation-summary">
            {harmony.totalVoices} {harmony.totalVoices === 1 ? 'note' : 'notes'}{#if harmony.maxVoiceCount > 0} · {harmony.minVoiceCount === harmony.maxVoiceCount ? `${harmony.maxVoiceCount}v` : `${harmony.minVoiceCount}–${harmony.maxVoiceCount}v`}{/if}{#if harmony.hasStrum} · Strum +{formatDurationSteps(harmony.maxStrumSpanSteps)} st{/if}
          </span>
        {:else if melody && (melody.accentCount > 0 || melody.slideCount > 0 || melody.maxOverlap > 1)}
          <span class="code articulation-summary">
            {#if melody.maxOverlap > 1}Max {melody.maxOverlap} voices{/if}{#if melody.maxOverlap > 1 && (melody.accentCount > 0 || melody.slideCount > 0)} · {/if}{#if melody.accentCount > 0}{melody.accentCount} acc{/if}{#if melody.accentCount > 0 && melody.slideCount > 0} · {/if}{#if melody.slideCount > 0}{melody.slideCount} slide{/if}
          </span>
        {/if}
        {#if adapter.solo}
          <button type="button" aria-pressed={solo} aria-label={'Solo ' + track.name}
            onclick={() => { solo = !solo; if (!solo) onsolo(null); }}>Solo</button>
        {/if}
        {#if adapter.rotate}
          {@const rotate = adapter.rotate}
          {#each [-1, 1] as direction (direction)}
            <button type="button" aria-label={direction === -1 ? 'Rotate left' : 'Rotate right'}
              onclick={() => onedit(rotate(module, original, activeIndex, direction))}>{direction === -1 ? '←' : '→'}</button>
          {/each}
        {/if}
      </div>
      <div class="params" class:grid={controls.length > 3}>
        {#each controls as control (control.key)}
          {#if control.options}
            <label class="select-control">
              <span class="code">{control.label}</span>
              <select
                aria-label={control.label}
                value={control.value}
                onchange={(event) => {
                  const value = Number(event.currentTarget.value);
                  if (control.change) onedit(control.change(value), control.key);
                  else onparam(control.key, value);
                  oncommit();
                }}
              >
                {#each control.options as option, optionIndex (option)}
                  <option value={control.min + optionIndex * (control.step ?? 1)}>{option}</option>
                {/each}
              </select>
            </label>
          {:else}
            <label>
              <span class="code">{control.label} <output>{formatValue(control)}</output></span>
              <input type="range" min={control.min} max={control.max} step={control.step ?? 1} value={control.value} aria-label={control.label}
                oninput={(event) => {
                  const value = event.currentTarget.valueAsNumber;
                  if (control.change) onedit(control.change(value), control.key);
                  else onparam(control.key, value);
                }} onchange={oncommit} />
            </label>
          {/if}
        {/each}
      </div>
    </section>
  </div>
</dialog>

<style>
  :global(body:has(dialog.orbit[open])) { overflow: hidden; }
  dialog {
    --lane0: var(--signal);
    --lane1: var(--hue-drums);
    --lane2: var(--hue-euclid);
    --lane3: var(--hue-piano);
    --lane4: var(--hue-chords);
    --lane5: var(--hue-resonator);
    --lane6: var(--hue-arp);
    --lane7: var(--hue-bass);
    width: min(100%, 74rem); max-width: 100%; max-height: 100dvh;
    margin: auto; padding: 0; overflow: auto; overscroll-behavior: contain;
    background: var(--n-640); color: var(--text); border: none; box-shadow: var(--elev-panel);
    container-type: inline-size;
  }
  dialog::backdrop { background: rgb(0 0 0 / 78%); }
  header, .transport, .history, h2, .summary, .tools, .name, .size, .melody-header, .melody-title, .inspector-main, .inspector-badges {
    display: flex; align-items: center; gap: 6px; min-width: 0;
  }
  header {
    position: sticky; top: 0; z-index: 4; flex-wrap: wrap; padding: 9px 12px;
    background: var(--grad-chrome); box-shadow: var(--elev-chrome);
  }
  h2, h3, p { margin: 0; }
  h2, h3 { font: 600 1.4rem/1 var(--font-label); }
  h2 { margin-right: auto; max-width: 60%; }
  h2 span {
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding-left: 9px;
    margin-left: 5px; border-left: 1px solid var(--n-460); color: var(--text-1); font-size: 1.1rem;
  }
  button { display: inline-flex; align-items: center; justify-content: center; padding: 0 10px; gap: 6px; font-weight: 600; }
  button:disabled { opacity: .45; }
  button:focus-visible, select:focus-visible { outline: 2px solid var(--text); outline-offset: 1px; z-index: 1; }
  header button, .tools button, .size button { min-width: 44px; min-height: 44px; }
  .transport { order: 1; flex: 1 1 100%; justify-content: end; }
  .transport label { margin-right: auto; color: var(--text-1); font: 500 11px var(--font-data); }
  .transport input { padding: 0; width: 4.2rem; text-align: center; font: 500 16px var(--font-data); color: var(--text); }
  .listen { background: var(--signal); color: var(--n-780); width: 6rem; text-transform: uppercase; letter-spacing: .05em; }
  .listen :global(.icon) { color: currentColor; }
  .clock {
    display: grid; place-items: center; align-content: center; gap: 6px; padding: 6px 6px 14px;
    background: radial-gradient(circle, var(--n-600), var(--n-825) 74%);
    border-bottom: 1px solid var(--n-460); box-shadow: var(--well-lg);
  }
  .clock p { color: var(--text-1); font-size: .96rem; text-align: center; line-height: 1.2; text-wrap: balance; }
  .bank { padding: clamp(10px, 2cqw, 28px); display: grid; align-content: center; gap: 13px; min-width: 0; }
  .summary { gap: 10px; flex-wrap: wrap; }
  .key-badge { margin-left: auto; color: var(--text-body); }
  .size { margin-left: auto; background: var(--n-800); padding: 3px; border-radius: 7px; gap: 2px; }
  .size button { background: transparent; padding: 0; font: 500 .85rem var(--font-data); border: 0; }
  .size button[aria-pressed=true] { background: var(--n-500); color: var(--text); }
  .code { font: 500 .7rem/1.2 var(--font-data); text-transform: uppercase; letter-spacing: .05em; color: var(--text-1); }
  .rows { display: grid; gap: 5px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .lane { display: contents; }
  .quiet { --voice-alpha: .5; }
  .name {
    gap: 6px; font-size: clamp(.86rem, 3.6cqw, 1.04rem); padding: 0 3px;
    font-weight: 500; color: var(--text-body); min-height: 44px; min-width: 0; white-space: nowrap;
  }
  .name[aria-pressed=true] {
    color: var(--voice); background: color-mix(in srgb, var(--voice) 11%, var(--n-800));
    box-shadow: inset 0 -2px var(--voice); font-weight: 600;
  }
  i { width: 6px; height: 6px; background: var(--voice); border-radius: 50%; flex-shrink: 0; }
  .selected i, .melody-title i { border-radius: 1px; rotate: 45deg; box-shadow: 0 0 7px var(--voice); }
  .steps { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 3px; grid-column: 1 / -1; opacity: var(--voice-alpha, 1); }
  .rows:not(.cycles) .steps { order: 1; margin-top: 5px; }
  .pad {
    position: relative; display: grid; place-items: center; min-width: 0; padding: 0; border: 0;
    border-radius: var(--radius-pad); background: var(--n-520); color: var(--text-body);
    font: 400 .72rem var(--font-data); box-shadow: var(--well-sm);
  }
  .pad.accent { background: var(--n-460); }
  .pad.hit { background: var(--voice); color: var(--n-900); }
  .pad.now { box-shadow: inset 0 0 0 2px var(--text); }
  .pad.now::before { content: ''; position: absolute; inset: auto 20% 3px; height: 2px; background: currentColor; }
  .pad.hit.now { background: color-mix(in srgb, var(--voice) 45%, var(--text-hi)); }
  .cycles { grid-template-columns: minmax(0, 1fr); gap: 9px; }
  .cycles .lane { position: relative; display: grid; padding: 4px 10px 12px; background: var(--n-750); border-radius: 7px; }
  .cycles .selected { background: color-mix(in srgb, var(--voice) 9%, var(--n-750)); box-shadow: inset 3px 0 var(--voice); }
  .cycles .name::after { content: ''; position: absolute; inset: 0; z-index: 1; }
  .cycles .steps { grid-template-columns: repeat(16, minmax(0, 1fr)); }
  .cycles .pad { height: 17px; }
  .cycles .name { background: transparent; border: none; box-shadow: none; justify-content: flex-start; font-size: 1.08rem; }
  .name .code { margin-left: auto; }
  .melody-bank { display: grid; gap: 10px; min-width: 0; }
  .melody-header { justify-content: space-between; flex-wrap: wrap; }
  .melody-title { color: var(--text); font-size: 1rem; font-weight: 600; }
  .melody-strip {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px;
    padding: 6px; background: var(--n-800); border-radius: 7px; box-shadow: var(--well-lg);
  }
  .melody-pad {
    min-height: 44px; overflow: hidden; padding: 4px 2px; gap: 2px;
    background: var(--n-700); color: var(--text-1);
  }
  .melody-pad.accent { background: var(--n-620); }
  .melody-pad.hit { background: color-mix(in srgb, var(--voice) 22%, var(--n-750)); color: var(--text); }
  .melody-pad.selected { box-shadow: inset 0 0 0 2px var(--text); }
  .melody-pad.hit.selected { background: var(--voice); color: var(--n-900); }
  .melody-pad.hit.now { background: color-mix(in srgb, var(--voice) 55%, var(--text-hi)); color: var(--n-900); }
  .pitch-meter {
    position: absolute; inset: auto 0 0; height: calc(16% + var(--pitch, 0) * 68%);
    background: currentColor; opacity: .16; pointer-events: none;
  }
  .note-label { position: relative; font: 600 .78rem/1 var(--font-data); }
  .rest-label { font: 500 .72rem/1 var(--font-data); color: var(--text-1); }
  .note-flags {
    position: absolute; top: 2px; right: 3px; font: 700 .58rem/1 var(--font-data);
    letter-spacing: .04em; opacity: .9;
  }
  .inspector {
    display: grid; gap: 6px; padding: 9px 11px; border-radius: 7px;
    background: var(--n-800); box-shadow: var(--well-md); min-width: 0;
  }
  .inspector-main { flex-wrap: wrap; gap: 6px 12px; }
  .inspector-main strong { color: var(--active); font: 600 1.05rem/1 var(--font-data); }
  .inspector-badges { flex-wrap: wrap; gap: 6px; }
  .inspector-synthesis, .inspector-stack {
    display: flex; flex-wrap: wrap; gap: 4px 10px; padding-top: 5px;
    border-top: 1px solid var(--n-620);
  }
  .inspector-synthesis .code:last-child, .inspector-stack .code:last-child { color: var(--text-body); }
  .harmony-bank { display: grid; gap: 10px; min-width: 0; }
  .harmony-strip {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(6.2rem, 1fr)); gap: 5px;
    padding: 6px; background: var(--n-800); border-radius: 7px; box-shadow: var(--well-lg);
  }
  .harmony-pad {
    min-height: 44px; padding: 6px 8px; gap: 2px;
    align-content: center; justify-items: start; text-align: left;
    background: color-mix(in srgb, var(--voice) 18%, var(--n-750)); color: var(--text);
  }
  .harmony-pad.selected {
    background: var(--voice); color: var(--n-900);
    box-shadow: inset 0 0 0 2px var(--text);
  }
  .harmony-pad.now { box-shadow: inset 0 0 0 2px var(--text-hi); }
  .harmony-pad.selected.now { background: color-mix(in srgb, var(--voice) 60%, var(--text-hi)); color: var(--n-900); }
  .chord-symbol { font: 600 .9rem/1.1 var(--font-data); }
  .chord-meta { font: 500 .66rem/1.1 var(--font-data); opacity: .88; }
  .inspector-voices {
    display: flex; flex-wrap: wrap; gap: 5px; padding-top: 6px;
    border-top: 1px solid var(--n-620);
  }
  .voice-chip {
    display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px;
    border-radius: var(--radius-chip); background: var(--n-700); color: var(--text-body);
    font: 500 .7rem/1.2 var(--font-data);
  }
  .voice-chip b { color: var(--text); font-weight: 600; }
  .voice-chip.sounding { background: var(--active); color: var(--n-900); }
  .voice-chip.sounding b { color: var(--n-900); }
  .field-bank { display: grid; gap: 10px; min-width: 0; }
  .field-lanes { display: grid; gap: 8px; min-width: 0; }
  .field-lane {
    display: grid; gap: 6px; padding: 6px 9px 9px; border-radius: 7px;
    background: var(--n-750); min-width: 0; opacity: var(--voice-alpha, 1);
  }
  .field-lane.selected {
    background: color-mix(in srgb, var(--voice) 10%, var(--n-750));
    box-shadow: inset 3px 0 var(--voice);
  }
  .field-lane-name {
    display: flex; align-items: center; gap: 6px; justify-content: flex-start;
    width: 100%; min-height: 34px; padding: 0; border: 0; background: transparent;
    color: var(--text); font-size: .96rem; font-weight: 600; text-align: left;
  }
  .field-lane-detail { margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 68%; }
  .field-track {
    position: relative; height: 44px; border-radius: 6px; overflow: hidden;
    background:
      repeating-linear-gradient(
        90deg,
        transparent 0 calc(100% / var(--bars, 4) - 1px),
        color-mix(in srgb, var(--n-460) 72%, transparent) calc(100% / var(--bars, 4) - 1px) calc(100% / var(--bars, 4))
      ),
      var(--n-825);
    box-shadow: var(--well-md);
  }
  .field-seg {
    position: absolute; inset-block: 3px; min-width: 24px; padding: 0 6px; border: 0;
    border-right: 1px solid var(--n-825); border-radius: 4px;
    background: color-mix(in srgb, var(--voice) 28%, var(--n-700));
    color: var(--text); font: 600 .76rem/1 var(--font-data);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .field-seg.anchor { background: color-mix(in srgb, var(--voice) 36%, var(--n-700)); }
  .field-seg.selected {
    background: var(--voice); color: var(--n-900);
    box-shadow: inset 0 0 0 2px var(--text);
  }
  .field-seg.now { box-shadow: inset 0 0 0 2px var(--text-hi); }
  .field-seg.selected.now { background: color-mix(in srgb, var(--voice) 65%, var(--text-hi)); color: var(--n-900); }
  .field-seg.wrap-end { border-right: 2px dashed var(--text); }
  .field-seg-label { overflow: hidden; text-overflow: ellipsis; }
  .engine-notice {
    padding: 8px 12px; background: var(--n-750); color: var(--text-body);
    border-bottom: 1px solid var(--n-460); font-size: .88rem;
  }
  .badge {
    display: inline-flex; align-items: center; padding: 2px 7px; border-radius: var(--radius-chip);
    background: var(--n-640); color: var(--text); font: 600 .66rem/1.2 var(--font-data);
    text-transform: uppercase; letter-spacing: .05em;
  }
  .tools { border-top: 1px solid var(--n-460); padding-top: 12px; flex-wrap: wrap; }
  .tools strong { color: var(--active); font-size: 1.18rem; white-space: nowrap; }
  .tools:not(.melody-tools) .code { display: none; }
  .articulation-summary { margin-left: auto; }
  .tools button:first-of-type { margin-left: auto; }
  .params { display: flex; gap: clamp(10px, 1.5cqw, 24px); }
  .params.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
  .params label { flex: 1; min-width: 0; display: grid; gap: 4px; }
  .params span { display: flex; justify-content: space-between; gap: 3px; font-size: clamp(.65rem, 1.4cqw, .74rem); }
  output { color: var(--text); }
  .params input { display: block; width: 100%; min-width: 0; margin: 0; padding: 0; accent-color: var(--active); background: transparent; }
  .params select {
    width: 100%; min-width: 0; min-height: 44px; padding: 0 8px;
    font: 500 .88rem var(--font-data); color: var(--text); background: var(--n-800);
    border: 1px solid var(--n-460); border-radius: var(--radius-control);
  }
  [role=alert] { padding: 10px; color: var(--danger); }
  @container (max-width: 719px) {
    .rows:not(.cycles) .lane:not(.selected) .steps { display: none; }
    .history { margin-left: auto; }
    .clock { padding-block: 4px 10px; }
    .clock :global(.wheel) { max-width: min(22rem, 43dvh); }
    .clock p { font-size: .9rem; }
    .bank { gap: 10px; }
  }
  @container (max-width: 355px) {
    .name { padding: 0; }
  }
  @container (max-width: 399px) {
    .name i { display: none; }
    .name { font-size: .84rem; }
    .params span { letter-spacing: 0; }
  }
  @container (width >= 420px) {
    .tools:not(.melody-tools) .code { display: inline; }
    .melody-strip { grid-template-columns: repeat(8, minmax(0, 1fr)); }
  }
  @container (width >= 720px) {
    h2 { max-width: 34%; }
    .transport { flex: 0 1 auto; }
    .transport label { margin-inline: 8px; }
    .history { order: 1; }
    .close { order: 2; }
    .editor { display: grid; grid-template-columns: minmax(0, .94fr) minmax(0, 1.16fr); }
    .clock { border: 0; border-right: 1px solid var(--n-460); }
    .bank { gap: 18px; }
    .rows:not(.cycles) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .rows:not(.cycles) .lane { display: grid; grid-template-columns: 19% minmax(0, 1fr); gap: 4px; padding: 3px; border-radius: 5px; }
    .rows:not(.cycles) .selected { background: color-mix(in srgb, var(--voice) 9%, transparent); }
    .rows:not(.cycles) .name { min-height: 0; padding: 0; border: 0; box-shadow: none; background: transparent; justify-content: flex-start; }
    .rows:not(.cycles) .lane .steps { display: grid; grid-column: 2; grid-template-columns: repeat(16, minmax(0, 1fr)); margin: 0; }
    .pad:nth-child(4n+5) { margin-left: 2px; }
    .melody-pad:nth-child(4n+5) { margin-left: 0; }
    .pad:not(.melody-pad) span { display: none; }
    .pad:not(.melody-pad).hit::after { content: ''; width: 4px; height: 4px; background: var(--n-800); opacity: .55; border-radius: 50%; }
    .name { font-size: clamp(.9rem, 1.7cqw, 1.12rem); }
    .selected button.pad.hit { box-shadow: 0 0 10px color-mix(in srgb, var(--voice) 25%, transparent); }
    .cycles .lane { padding: 5px 16px 16px; }
    .params.grid { grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr)); }
  }
  @media (pointer:fine) {
    @container (width >= 720px) {
      button.pad:not(.melody-pad) { min-height: clamp(23px, 2.8cqw, 32px); }
      button.melody-pad { min-height: 36px; }
      .tools button, .size button { min-width: 38px; min-height: 34px; }
      .long button.pad { min-height: 19px; }
      .params select { min-height: 34px; }
      button.pad:hover { outline: 1px solid var(--voice); }
    }
  }
  @media (width >= 760px) {
    dialog { max-width: calc(100vw - 32px); max-height: calc(100dvh - 32px); border-radius: var(--radius-plate); }
  }
</style>
