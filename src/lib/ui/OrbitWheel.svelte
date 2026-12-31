<script lang="ts">
  import { prefersReducedMotion } from 'svelte/motion';
  import { formatEventCount, nearestStep, wrap, type OrbitAdapter, type OrbitTrack } from '../orbit/core';
  import { activeFieldSegmentIndex, formatBarSpan, type OrbitFieldSegment } from '../orbit/field';
  import { activeHarmonyChordIndex, activeHarmonyVoiceIndices, type OrbitHarmonyChord } from '../orbit/harmony';
  import { activeMelodyNoteIndices, formatDurationSteps, formatStepNumber, type OrbitMelodyNote } from '../orbit/melody';

  interface Props {
    tracks: OrbitTrack[];
    adapter: OrbitAdapter;
    stepsPerBeat: number;
    active: number;
    solo: boolean;
    position: number | null;
    selectedNote?: number | null | undefined;
    selectedStep?: number | null | undefined;
    selectedSegment?: number | null | undefined;
    selectedChord?: number | null | undefined;
    onselect: (lane: number) => void;
    onselectnote?: ((noteIndex: number | null, stepIndex: number) => void) | undefined;
    onselectsegment?: ((lane: number, segmentIndex: number) => void) | undefined;
    onselectchord?: ((chordIndex: number | null) => void) | undefined;
    ontoggle: (lane: number, step: number) => void;
    onpreview: (lane: number, shift: number, source: number | null) => void;
    onfinish: (commit: boolean) => void;
  }

  let {
    tracks, adapter, stepsPerBeat, active, solo, position,
    selectedNote = null, selectedStep = null, selectedSegment = null, selectedChord = null,
    onselect, onselectnote, onselectsegment, onselectchord, ontoggle, onpreview, onfinish,
  }: Props = $props();

  const tau = 2 * Math.PI;
  const MELODY_R_MIN = 82;
  const MELODY_R_MAX = 188;

  let wheel: HTMLDivElement;
  let activeIndex = $derived(Math.min(active, Math.max(0, tracks.length - 1)));
  let track = $derived(tracks[activeIndex]!);
  let melody = $derived(track.melody ?? null);
  let harmony = $derived(track.harmony ?? null);
  let isField = $derived(tracks.length > 0 && tracks.every((entry) => entry.field !== undefined));
  let activeField = $derived(track.field ?? null);
  let length = $derived(track.length);
  let outer = $derived(adapter.selection === 'outer');
  let shared = $derived(adapter.playhead === 'shared');
  let interactiveDrag = $derived(Boolean(adapter.move || adapter.rotate));
  let activeMelodySet = $derived(melody ? new Set(activeMelodyNoteIndices(melody, position)) : new Set<number>());
  let activeChordIdx = $derived(harmony ? activeHarmonyChordIndex(harmony, position) : -1);
  let selectedMelodyNote = $derived(
    melody && selectedNote !== null ? melody.notes[selectedNote] ?? null : null,
  );
  let selectedHarmonyChord = $derived(
    harmony && selectedChord !== null ? harmony.chords[selectedChord] ?? null : null,
  );
  let selectedFieldSegment = $derived(
    activeField && selectedSegment !== null ? activeField.segments[selectedSegment] ?? activeField.segments[0] ?? null : activeField?.segments[0] ?? null,
  );
  let radii = $derived(tracks.map((_, i) => {
    if (isField) return 190 - i * Math.min(46, 114 / Math.max(1, tracks.length - 1));
    if (!outer) return 190 - i * Math.min(48, 132 / Math.max(1, tracks.length - 1));
    if (i === activeIndex) return 190;
    return 173 - 16 * (i < activeIndex ? i : i - 1);
  }));

  interface Gesture {
    pointer: number;
    lane: number;
    track: OrbitTrack;
    from: number;
    phase: number;
    x: number;
    y: number;
    edit: boolean;
    dragged: boolean;
    shift: number;
  }
  let gesture: Gesture | null = null;

  function point(phase: number, radius: number) {
    return { x: Math.sin(phase * tau) * radius, y: -Math.cos(phase * tau) * radius };
  }

  function noteRadius(pitchNorm: number): number {
    return MELODY_R_MIN + pitchNorm * (MELODY_R_MAX - MELODY_R_MIN);
  }

  function arcPath(radius: number, startPhase: number, endPhase: number): string {
    const delta = endPhase - startPhase;
    if (delta <= 1e-4) return '';
    if (delta >= 0.9999) {
      const top = point(startPhase, radius);
      const mid = point(wrap(startPhase + 0.5, 1), radius);
      return `M ${top.x.toFixed(2)} ${top.y.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 1 ${mid.x.toFixed(2)} ${mid.y.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 1 ${top.x.toFixed(2)} ${top.y.toFixed(2)}`;
    }
    const start = point(startPhase, radius);
    const end = point(endPhase, radius);
    const largeArc = delta > 0.5 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  function slidePath(from: OrbitMelodyNote, to: OrbitMelodyNote): string {
    const r1 = noteRadius(from.pitchNorm);
    const r2 = noteRadius(to.pitchNorm);
    const p1 = point(from.startPhase, r1);
    const p2 = point(to.startPhase, r2);
    const delta = wrap(to.startPhase - from.startPhase, 1);
    const midPhase = wrap(from.startPhase + delta * 0.5, 1);
    const midRadius = (r1 + r2) * 0.5 + 8;
    const ctrl = point(midPhase, midRadius);
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${ctrl.x.toFixed(2)} ${ctrl.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  function contourPath(notes: readonly OrbitMelodyNote[]): string {
    if (notes.length < 2) return '';
    return notes.map((note, idx) => {
      const p = point(note.startPhase, noteRadius(note.pitchNorm));
      return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    }).join(' ');
  }

  function noteAriaLabel(note: OrbitMelodyNote): string {
    const parts = [
      note.label,
      `step ${formatStepNumber(note.startStep)}`,
      `velocity ${note.velocity}`,
    ];
    if (note.overlapCount > 1) parts.push(`${note.overlapCount} overlapping voices`);
    if (note.accent) parts.push('accent');
    if (note.slide) parts.push('slide');
    if (note.wraps) parts.push('wraps cycle');
    if (note.tailWraps) parts.push('synthesis tail wraps cycle');
    return parts.join(', ');
  }

  function fieldSegmentAriaLabel(trackName: string, seg: OrbitFieldSegment): string {
    const parts = [
      trackName,
      seg.label,
      formatBarSpan(seg),
      `${seg.durationBeats} ${seg.durationBeats === 1 ? 'beat' : 'beats'}`,
    ];
    if (seg.glidesFrom) parts.push(`glides from ${seg.glidesFrom}`);
    if (seg.wrapsToDifferentPitch && seg.glidesTo) parts.push(`wraps to ${seg.glidesTo}`);
    return parts.join(', ');
  }

  function fieldMidPhase(seg: OrbitFieldSegment): number {
    if (seg.spanPhase >= 0.999) return 0.5;
    return wrap(seg.startPhase + seg.spanPhase * 0.5, 1);
  }

  function selectFieldAt(phase: number, radius: number) {
    if (!isField) return;
    const lane = radii.reduce((best, r, i) =>
      Math.abs(r - radius) < Math.abs(radii[best]! - radius) ? i : best, activeIndex);
    const field = tracks[lane]?.field;
    if (!field || field.segments.length === 0) {
      onselect(lane);
      return;
    }
    const step = phase * field.length;
    const segIdx = activeFieldSegmentIndex(field, step);
    const resolved = segIdx >= 0 ? segIdx : 0;
    if (onselectsegment) onselectsegment(lane, resolved);
    else onselect(lane);
  }

  function polar(event: PointerEvent) {
    const rect = wheel.getBoundingClientRect();
    const x = 500 * ((event.clientX - rect.left) / rect.width - 0.5);
    const y = 500 * ((event.clientY - rect.top) / rect.height - 0.5);
    return { x, y, phase: wrap(Math.atan2(x, -y) / tau, 1), radius: Math.hypot(x, y) };
  }

  function selectMelodyAt(x: number, y: number, phase: number) {
    if (!melody || !onselectnote) return;
    let bestNote: OrbitMelodyNote | null = null;
    let bestDistance = 26;
    for (const note of melody.notes) {
      const p = point(note.startPhase, noteRadius(note.pitchNorm));
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestNote = note;
      }
    }
    if (bestNote) {
      onselectnote(bestNote.index, bestNote.stepIndex);
      return;
    }
    const step = nearestStep(phase, track);
    const onStep = melody.notes.find((note) => note.stepIndex === step);
    onselectnote(onStep ? onStep.index : null, step);
  }

  function chordSpinePath(chord: OrbitHarmonyChord): string {
    if (chord.voices.length < 2) return '';
    return chord.voices.map((voice, idx) => {
      const p = point(voice.startPhase, noteRadius(voice.pitchNorm));
      return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    }).join(' ');
  }

  function chordAriaLabel(chord: OrbitHarmonyChord): string {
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

  function selectHarmonyAt(phase: number) {
    if (!harmony || !onselectchord) return;
    const step = phase * harmony.length;
    const hit = activeHarmonyChordIndex(harmony, step);
    if (hit >= 0) {
      onselectchord(hit);
      return;
    }
    if (harmony.rests.length > 0) {
      onselectchord(null);
      return;
    }
    if (harmony.chords.length > 0) {
      let best = 0;
      let bestDist = Infinity;
      for (const chord of harmony.chords) {
        const dist = Math.abs(wrap(chord.startPhase - phase + 0.5, 1) - 0.5);
        if (dist < bestDist) {
          bestDist = dist;
          best = chord.index;
        }
      }
      onselectchord(best);
    }
  }

  function begin(event: PointerEvent) {
    if (gesture || !event.isPrimary || event.button !== 0) return;
    const { x, y, phase, radius } = polar(event);
    if (radius < 52 || radius > 220) return;
    if (isField && !interactiveDrag && !adapter.toggle) {
      if (event.target instanceof HTMLButtonElement) return;
      selectFieldAt(phase, radius);
      return;
    }
    if (harmony && !interactiveDrag && !adapter.toggle) {
      if (event.target instanceof HTMLButtonElement) return;
      selectHarmonyAt(phase);
      return;
    }
    if (melody && !interactiveDrag && !adapter.toggle) {
      if (event.target instanceof HTMLButtonElement) return;
      selectMelodyAt(x, y, phase);
      return;
    }
    const edit = !!(adapter.move || adapter.toggle) && outer && (radius >= 178 || event.target instanceof HTMLButtonElement);
    const lane = outer ? activeIndex : radii.reduce((best, r, i) =>
      Math.abs(r - radius) < Math.abs(radii[best]! - radius) ? i : best, activeIndex);
    const ring = tracks[lane]!;
    gesture = {
      pointer: event.pointerId, lane, track: ring, phase, edit, from: nearestStep(phase, ring),
      x: event.clientX, y: event.clientY, dragged: false, shift: 0,
    };
    wheel.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    const drag = gesture;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.dragged && Math.hypot(drag.x - event.clientX, drag.y - event.clientY) < 6) return;
    drag.dragged = true;
    const { phase, radius } = polar(event);
    const source = drag.edit ? drag.from : null;
    let shift = Math.round((phase - drag.phase) * drag.track.length);
    if (drag.edit ? !adapter.move : !adapter.rotate) return;
    if (drag.edit) {
      const destination = nearestStep(phase, drag.track);
      shift = destination - drag.from;
    }
    if (radius < 52) shift = 0;
    if (drag.shift === shift) return;
    drag.shift = shift;
    onselect(drag.lane);
    onpreview(drag.lane, shift, source);
  }

  function finish(event: PointerEvent, cancel = false) {
    if (gesture?.pointer !== event.pointerId) return;
    if (!cancel) move(event);
    const drag = gesture;
    gesture = null;
    if (wheel.hasPointerCapture(event.pointerId)) wheel.releasePointerCapture(event.pointerId);
    if (cancel || drag.dragged) onfinish(!cancel && drag.shift !== 0);
    else if (drag.edit && adapter.toggle) ontoggle(drag.lane, drag.from);
    else onselect(drag.lane);
  }
</script>

<div class="wheel" class:grabbable={interactiveDrag} role="group" aria-label="Circular pattern" bind:this={wheel}
  onpointerdown={begin} onpointermove={move} onpointerup={(event) => finish(event)}
  onpointercancel={(event) => finish(event, true)} onlostpointercapture={(event) => finish(event, true)}>
  <svg aria-hidden="true" viewBox="-250 -250 500 500">
    <defs>
      <radialGradient id="orbit-surface">
        <stop stop-color="var(--n-640)" />
        <stop offset="1" stop-color="var(--n-800)" />
      </radialGradient>
    </defs>
    <circle r="216" fill="url(#orbit-surface)" stroke="var(--n-460)" />
    {#each Array(64) as _, t (t)}
      <line transform={'rotate(' + t * 360 / 64 + ')'} y1={t % 16 === 0 ? -204 : t % 4 === 0 ? -209 : -213} y2="-217"
        stroke={t % 16 === 0 ? 'var(--text)' : 'var(--text-dim)'} stroke-width={t % 16 === 0 ? 2 : 1} />
    {/each}
    {#if isField && activeField}
      {@const bars = activeField.bars}
      {@const subdivisions = bars <= 2 ? bars * 4 : bars <= 4 ? bars * 2 : bars}
      {#each Array(subdivisions) as _, index (index)}
        {@const stepPerSub = subdivisions / bars}
        {@const isBar = index % stepPerSub === 0}
        {@const barNum = Math.floor(index / stepPerSub) + 1}
        {@const label = point(index / subdivisions, 233)}
        <line transform={'rotate(' + index * 360 / subdivisions + ')'} y1="-53" y2="-204" stroke="var(--n-460)" opacity={isBar ? 0.85 : 0.3} />
        {#if isBar}
          <text class="major" x={label.x} y={label.y}>B{barNum}</text>
        {/if}
      {/each}
    {:else if harmony && harmony.length > 32}
      {@const stepsPerBar = Math.max(1, stepsPerBeat) * 4}
      {@const barCount = Math.max(1, Math.ceil(harmony.length / stepsPerBar))}
      {@const labelEvery = barCount > 8 ? 2 : 1}
      {#each Array(barCount) as _, barIdx (barIdx)}
        {@const barPhase = (barIdx * stepsPerBar) / harmony.length}
        {@const label = point(barPhase, 233)}
        <line transform={'rotate(' + barPhase * 360 + ')'} y1="-53" y2="-204" stroke="var(--n-460)" opacity={barIdx % labelEvery === 0 ? 0.82 : 0.34} />
        {#if barIdx % labelEvery === 0}
          <text class="major" x={label.x} y={label.y}>B{barIdx + 1}</text>
        {/if}
      {/each}
      {#each harmony.chords as chord (chord.index)}
        <line transform={'rotate(' + chord.startPhase * 360 + ')'} y1="-53" y2="-204" stroke="var(--text-1)" opacity=".36" />
      {/each}
    {:else}
      {#each Array(length) as _, index (index)}
        {@const major = shared ? index % stepsPerBeat === 0 : index === 0}
        {@const label = point(index / length, 233)}
        <line transform={'rotate(' + index * 360 / length + ')'} y1="-53" y2="-204" stroke="var(--n-460)" opacity={major ? 0.9 : 0.4} />
        {#if major || length <= 16 || (length <= 32 && index % 2 === 0)}
          <text class:major x={label.x} y={label.y}>{String(index + 1).padStart(2, '0')}</text>
        {/if}
      {/each}
    {/if}
    {#if melody}
      {@const phase = position === null ? null : wrap(position, melody.length)}
      {@const dense = melody.length > 24 || melody.notes.length > 24}
      <g class="melody-layer" style:color="var(--active)">
        <circle r={MELODY_R_MIN} fill="none" stroke="var(--n-460)" opacity=".45" />
        <circle r={(MELODY_R_MIN + MELODY_R_MAX) / 2} fill="none" stroke="var(--n-460)" stroke-dasharray="3 5" opacity=".32" />
        <circle r={MELODY_R_MAX} fill="none" stroke="var(--n-460)" opacity=".55" />
        {#each melody.guides as guide (guide.pitch)}
          {@const gr = noteRadius(guide.norm)}
          <circle r={gr} fill="none" stroke="var(--text-1)" stroke-dasharray="2 6" opacity=".28" />
          <text class="guide-label" x="14" y={-gr}>{guide.label}</text>
        {/each}
        {#if selectedMelodyNote === null && selectedStep !== null && selectedStep < melody.length}
          {@const restPoint = point(selectedStep / melody.length, 198)}
          <line transform={'rotate(' + selectedStep * 360 / melody.length + ')'} y1="-53" y2="-202" stroke="var(--text)" stroke-width="1.5" opacity=".55" />
          <circle cx={restPoint.x} cy={restPoint.y} r="4.5" fill="var(--n-800)" stroke="var(--text)" stroke-width="1.6" />
        {/if}
        {#each track.steps as cell, index (index)}
          {#if !cell.active}
            {@const rp = point(cell.phase, 198)}
            <circle class="rest-dot" cx={rp.x} cy={rp.y} r="2.2" fill="var(--n-500)" />
          {/if}
        {/each}
        {#if melody.notes.length > 1}
          <path class="melody-contour" d={contourPath(melody.notes)} />
        {/if}
        {#each melody.notes as note (note.index)}
          {@const r = noteRadius(note.pitchNorm)}
          {@const isSelected = selectedNote === note.index}
          {@const isSounding = activeMelodySet.has(note.index)}
          {@const tailWidth = (dense ? 2 : 2.5) + note.intensity * 1.4}
          {#each note.tailSegments as segment, segIndex (segIndex)}
            {@const td = arcPath(r, segment.start, segment.end)}
            {#if td}
              <path
                class="melody-tail"
                class:selected={isSelected}
                class:sounding={isSounding}
                data-tail-note={note.index}
                data-tail-wraps={note.tailWraps ? 'true' : undefined}
                d={td}
                stroke-width={isSelected || isSounding ? tailWidth + 1 : tailWidth}
              />
            {/if}
          {/each}
        {/each}
        {#each melody.notes as note (note.index)}
          {@const r = noteRadius(note.pitchNorm)}
          {@const p = point(note.startPhase, r)}
          {@const isSelected = selectedNote === note.index}
          {@const isSounding = activeMelodySet.has(note.index)}
          {@const head = (dense ? 3.8 : 4.6) + note.intensity * (dense ? 2.6 : 3.4)}
          {@const arcWidth = (dense ? 3.2 : 4) + note.intensity * 2.8}
          {#if note.slide && note.slideTo !== null}
            <path class="melody-slide" class:selected={isSelected} d={slidePath(note, melody.notes[note.slideTo]!)} />
          {/if}
          {#each note.segments as segment, segIndex (segIndex)}
            {@const d = arcPath(r, segment.start, segment.end)}
            {#if d}
              <path
                class="melody-arc"
                class:selected={isSelected}
                class:sounding={isSounding}
                class:accent={note.accent}
                class:slide={note.slide}
                data-note-index={note.index}
                data-wraps={note.wraps ? 'true' : undefined}
                d={d}
                stroke-width={isSelected || isSounding ? arcWidth + 1.4 : arcWidth}
              />
            {/if}
          {/each}
          {#if phase !== null && !prefersReducedMotion.current}
            {@const elapsed = wrap(phase - note.wrappedStartStep, melody.length)}
            {#if elapsed < 1}
              <circle cx={p.x} cy={p.y} r={head + 15 * elapsed} fill="none" stroke="currentColor" stroke-width="2" opacity={1 - elapsed} />
            {/if}
          {/if}
          <circle cx={p.x} cy={p.y} r={head * 1.85} fill="currentColor" opacity={isSelected || isSounding ? 0.28 : 0.14} />
          {#if note.accent}
            <circle class="accent-ring" cx={p.x} cy={p.y} r={head + 3.2} fill="none" stroke="var(--text)" stroke-width="1.5" opacity=".88" />
          {/if}
          <circle class="dot" cx={p.x} cy={p.y} r={head} fill={isSounding ? 'var(--text-hi)' : 'currentColor'} />
          {#if isSelected}
            <circle class="select-ring" cx={p.x} cy={p.y} r={head + 5.5} fill="none" stroke="var(--text)" stroke-width="2" />
          {/if}
        {/each}
      </g>
    {:else if harmony}
      {@const phase = position === null ? null : wrap(position, harmony.length)}
      <g class="harmony-layer" style:color="var(--active)">
        <circle r={MELODY_R_MIN} fill="none" stroke="var(--n-460)" opacity=".45" />
        <circle r={(MELODY_R_MIN + MELODY_R_MAX) / 2} fill="none" stroke="var(--n-460)" stroke-dasharray="3 5" opacity=".32" />
        <circle r={MELODY_R_MAX} fill="none" stroke="var(--n-460)" opacity=".55" />
        {#each harmony.guides as guide (guide.pitch)}
          {@const gr = noteRadius(guide.norm)}
          <circle r={gr} fill="none" stroke="var(--text-1)" stroke-dasharray="2 6" opacity=".28" />
          <text class="guide-label" x="14" y={-gr}>{guide.label}</text>
        {/each}
        {#each harmony.rests as rest, restIdx (restIdx)}
          {@const rd = arcPath(198, rest.startPhase, rest.endPhase)}
          {#if rd}
            <path class="harmony-rest" d={rd} />
          {/if}
        {/each}
        {#each harmony.chords as chord (chord.index)}
          {@const isSelected = selectedHarmonyChord?.index === chord.index}
          {@const isSounding = activeChordIdx === chord.index}
          {@const activeVoices = isSounding ? new Set(activeHarmonyVoiceIndices(chord, position, harmony.length)) : new Set<number>()}
          <g class="harmony-chord" class:selected={isSelected} class:sounding={isSounding} data-chord-index={chord.index}>
            {#if chord.voices.length > 1}
              <path
                class={chord.isStrummed ? 'harmony-strum' : 'harmony-spine'}
                class:selected={isSelected}
                class:sounding={isSounding}
                data-strum={chord.isStrummed ? 'true' : undefined}
                d={chordSpinePath(chord)}
              />
            {/if}
            {#each chord.voices as voice (voice.index)}
              {@const r = noteRadius(voice.pitchNorm)}
              {@const p = point(voice.startPhase, r)}
              {@const voiceSounding = activeVoices.has(voice.index)}
              {@const head = 3.6 + voice.intensity * 2.4}
              {@const arcWidth = 3 + voice.intensity * 2}
              {#each voice.segments as segment, segIndex (segIndex)}
                {@const d = arcPath(r, segment.start, segment.end)}
                {#if d}
                  <path
                    class="harmony-arc"
                    class:selected={isSelected}
                    class:sounding={voiceSounding}
                    data-chord-index={chord.index}
                    data-voice-index={voice.index}
                    data-wraps={voice.wraps ? 'true' : undefined}
                    d={d}
                    stroke-width={isSelected || voiceSounding ? arcWidth + 1.2 : arcWidth}
                  />
                {/if}
              {/each}
              {#if phase !== null && !prefersReducedMotion.current}
                {@const elapsed = wrap(phase - voice.wrappedStartStep, harmony.length)}
                {#if elapsed < 1}
                  <circle cx={p.x} cy={p.y} r={head + 12 * elapsed} fill="none" stroke="currentColor" stroke-width="1.8" opacity={1 - elapsed} />
                {/if}
              {/if}
              <circle cx={p.x} cy={p.y} r={head * 1.7} fill="currentColor" opacity={isSelected || voiceSounding ? 0.26 : 0.12} />
              <circle class="dot" cx={p.x} cy={p.y} r={head} fill={voiceSounding ? 'var(--text-hi)' : 'currentColor'} />
              {#if isSelected}
                <circle class="select-ring" cx={p.x} cy={p.y} r={head + 3.5} fill="none" stroke="var(--text)" stroke-width="1.5" />
              {/if}
            {/each}
          </g>
        {/each}
      </g>
    {:else if isField}
      {#each tracks as row, lane (lane)}
        {@const field = row.field!}
        {@const r = radii[lane]!}
        {@const focused = lane === activeIndex}
        {@const soundingIndex = activeFieldSegmentIndex(field, position)}
        {@const bandBase = tracks.length >= 4 ? 10 : 12}
        <g class="field-ring" data-field-lane={lane} style:color={'var(--lane' + lane + ')'} opacity={focused ? 1 : solo ? 0.16 : 0.78}>
          <circle {r} fill="none" stroke="var(--n-460)" stroke-width={bandBase + 4} opacity=".22" />
          {#each field.segments as seg (seg.index)}
            {@const isSelected = focused && selectedFieldSegment?.index === seg.index}
            {@const isSounding = soundingIndex === seg.index}
            {@const width = bandBase + seg.intensity * 4 + (seg.isAnchor ? 2 : 0)}
            {#each seg.segments as arc, arcIdx (arcIdx)}
              {@const d = arcPath(r, arc.start, arc.end)}
              {#if d}
                <path
                  class="field-aura"
                  d={d}
                  stroke-width={width + 8}
                  opacity={isSelected || isSounding ? 0.24 : 0.1}
                />
                <path
                  class="field-arc"
                  class:anchor={seg.isAnchor}
                  class:focused
                  class:selected={isSelected}
                  class:sounding={isSounding}
                  data-field-lane={lane}
                  data-field-segment={seg.index}
                  data-wraps={seg.wraps || seg.wrapsToDifferentPitch ? 'true' : undefined}
                  d={d}
                  stroke-width={isSelected ? width + 2 : width}
                />
              {/if}
            {/each}
            {#if seg.glidesFrom !== null}
              {@const seamInner = point(seg.startPhase, r - width * 0.65)}
              {@const seamOuter = point(seg.startPhase, r + width * 0.65)}
              <line
                class="field-seam"
                class:wrap-seam={seg.startPhase < 1e-6}
                data-wrap-seam={seg.startPhase < 1e-6 ? 'true' : undefined}
                x1={seamInner.x}
                y1={seamInner.y}
                x2={seamOuter.x}
                y2={seamOuter.y}
              />
            {/if}
          {/each}
        </g>
      {/each}
    {:else}
      {#each tracks as row, lane (lane)}
        {@const r = radii[lane]!}
        {@const phase = position === null ? null : wrap(position, row.length)}
        {@const focused = lane === activeIndex}
        {@const points = row.events.map(event => point(event.startStep / row.length, r))}
        <g style:color={'var(--lane' + lane + ')'} opacity={focused ? 1 : solo ? 0.16 : 0.72}>
          <circle {r} fill="none" stroke={focused ? 'currentColor' : 'var(--n-460)'} opacity=".65" />
          {#if points.length > 1}
            <polygon class:focused points={points.map(p => p.x + ',' + p.y).join(' ')} />
          {/if}
          {#each row.steps as cell, index (index)}
            {@const p = point(cell.phase, r)}
            {@const size = focused ? length === 32 ? 6.5 : 8 : outer ? 4 : 6}
            {#if cell.active}
              {#if phase !== null && !prefersReducedMotion.current && (!solo || focused)}
                {@const elapsed = wrap(phase - cell.phase * row.length, row.length)}
                {#if elapsed < 1}
                  <circle cx={p.x} cy={p.y} r={size + 16 * elapsed} fill="none" stroke="currentColor" stroke-width="2" opacity={1 - elapsed} />
                {/if}
              {/if}
              <circle cx={p.x} cy={p.y} r={size * 1.9} fill="currentColor" opacity={focused ? 0.17 : 0.08} />
              <circle class="dot" cx={p.x} cy={p.y} r={size} fill="currentColor" />
              {#if focused}<circle cx={p.x} cy={p.y} r="2" fill="var(--n-900)" />{/if}
            {:else if focused || !outer}
              <circle cx={p.x} cy={p.y} r={focused ? 5 : 3} fill="var(--n-800)" stroke="currentColor" stroke-width="1.5" />
            {/if}
          {/each}
        </g>
      {/each}
    {/if}
    <circle r="51" fill="var(--n-800)" stroke="var(--n-460)" />
    {#if melody}
      {#if selectedMelodyNote}
        <text class="name" y="-10">{selectedMelodyNote.label}</text>
        <text class="count" y="15">STEP {formatStepNumber(selectedMelodyNote.startStep)} · V{selectedMelodyNote.velocity}</text>
      {:else if selectedStep !== null && selectedStep < melody.length}
        <text class="name" y="-10">REST</text>
        <text class="count" y="15">STEP {selectedStep + 1} / {length}</text>
      {:else}
        <text class="name" class:long={track.name.length > 8} y="-10">{track.name.toUpperCase()}</text>
        <text class="count" y="15">{formatEventCount(adapter, melody.notes.length).toUpperCase()}</text>
      {/if}
    {:else if harmony}
      {#if selectedHarmonyChord}
        <text class="name" class:long={selectedHarmonyChord.symbol.length > 6} y="-10">{selectedHarmonyChord.symbol}</text>
        <text class="count" y="15">{selectedHarmonyChord.roman ? `${selectedHarmonyChord.roman} · ` : ''}{selectedHarmonyChord.voices.length}V</text>
      {:else if harmony.chords.length === 0}
        <text class="name" y="-10">SILENT</text>
        <text class="count" y="15">0 CHORDS</text>
      {:else}
        <text class="name" y="-10">REST</text>
        <text class="count" y="15">{formatEventCount(adapter, harmony.chords.length).toUpperCase()}</text>
      {/if}
    {:else if isField && activeField}
      {#if selectedFieldSegment}
        <text class="name" y="-10">{selectedFieldSegment.label}</text>
        <text class="count" y="15">{track.name.toUpperCase()} · {activeField.bars}B</text>
      {:else}
        <text class="name" class:long={track.name.length > 8} y="-10">{track.name.toUpperCase()}</text>
        <text class="count" y="15">{activeField.bars} {activeField.bars === 1 ? 'BAR' : 'BARS'}</text>
      {/if}
    {:else}
      <text class="name" class:long={track.name.length > 8} y="-10">{track.name.toUpperCase()}</text>
      <text class="count" y="15">{track.events.length} / {length}</text>
    {/if}
    {#each (shared ? tracks.slice(0, 1) : tracks) as ring, i (i)}
      {@const radius = shared ? 190 : radii[i]!}
      <g class="hand" data-lane={i} opacity={position === null ? 0 : 1} transform={'rotate(' + ((position ?? 0) % ring.length / ring.length * 360) + ')'}>
        <line y1={shared ? -52 : -radius + 18} y2={-radius - 14} stroke="var(--text)" stroke-width="2" />
        <circle cy={-radius - 14} r="5" fill={shared ? 'var(--text)' : 'var(--lane' + i + ')'} />
      </g>
    {/each}
  </svg>
  {#if melody && onselectnote}
    {#each melody.notes as note (note.index)}
      {@const target = point(note.startPhase, noteRadius(note.pitchNorm) / 5)}
      <button type="button" class="target melody-target" aria-label={noteAriaLabel(note)}
        aria-pressed={selectedNote === note.index}
        style:left={50 + target.x + '%'} style:top={50 + target.y + '%'}
        style:width={length > 24 || melody.notes.length > 24 ? '6.5%' : '9%'}
        onclick={() => onselectnote(note.index, note.stepIndex)}></button>
    {/each}
  {:else if harmony && onselectchord}
    {#each harmony.chords as chord (chord.index)}
      {@const target = point(chord.startPhase, noteRadius(chord.midPitchNorm) / 5)}
      <button type="button" class="target harmony-target" aria-label={chordAriaLabel(chord)}
        aria-pressed={selectedHarmonyChord?.index === chord.index}
        style:left={50 + target.x + '%'} style:top={50 + target.y + '%'}
        style:width={harmony.chords.length > 6 ? '8.5%' : '10.5%'}
        onclick={() => onselectchord(chord.index)}></button>
    {/each}
  {:else if isField && onselectsegment}
    {#each tracks as row, lane (lane)}
      {@const field = row.field!}
      {@const r = radii[lane]! / 5}
      {#each field.segments as seg (seg.index)}
        {@const target = point(fieldMidPhase(seg), r)}
        <button type="button" class="target field-target" aria-label={fieldSegmentAriaLabel(row.name, seg)}
          aria-pressed={activeIndex === lane && selectedFieldSegment?.index === seg.index}
          style:left={50 + target.x + '%'} style:top={50 + target.y + '%'}
          style:width="8.5%"
          onclick={() => onselectsegment(lane, seg.index)}></button>
      {/each}
    {/each}
  {:else if adapter.toggle && outer}
    {#each track.steps as step, index (index)}
      {@const target = point(step.phase, 38)}
      <button type="button" class="target" aria-label={track.name + ', circular step ' + (index + 1)}
        aria-pressed={step.active} style:left={50 + target.x + '%'} style:top={50 + target.y + '%'}
        style:width={length === 32 ? '6%' : '11%'}
        onclick={(event) => { if (event.detail === 0) ontoggle(activeIndex, index); }}></button>
    {/each}
  {/if}
</div>

<style>
  .wheel {
    position: relative; width: min(100%, 33rem); aspect-ratio: 1;
    touch-action: none; user-select: none; cursor: pointer; -webkit-user-select: none;
  }
  .wheel.grabbable { cursor: grab; }
  .wheel.grabbable:active { cursor: grabbing; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  text { fill: var(--text-1); text-anchor: middle; dominant-baseline: central; font: 400 14px var(--font-data); }
  .major { fill: var(--text); font-size: 16px; }
  .name { fill: var(--active); font: 600 25px var(--font-label); letter-spacing: 0.025em; }
  .long { font-size: 17px; }
  .count { font-size: 12px; }
  .guide-label { font-size: 10px; fill: var(--text-1); text-anchor: start; opacity: .75; }
  polygon { fill: currentColor; fill-opacity: .035; stroke: currentColor; stroke-width: 1.6; stroke-linejoin: round; }
  .focused { stroke-width: 2.8; fill-opacity: .11; filter: drop-shadow(0 0 5px color-mix(in srgb, currentColor 32%, transparent)); }
  .melody-contour { fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linejoin: round; opacity: .24; }
  .melody-arc { fill: none; stroke: currentColor; stroke-linecap: round; opacity: .72; }
  .melody-arc.accent { opacity: .9; }
  .melody-arc.selected, .melody-arc.sounding { opacity: 1; filter: drop-shadow(0 0 5px color-mix(in srgb, currentColor 40%, transparent)); }
  .melody-tail { fill: none; stroke: currentColor; stroke-linecap: round; stroke-dasharray: 4 4; opacity: .28; }
  .melody-tail.selected, .melody-tail.sounding { opacity: .58; }
  .melody-slide { fill: none; stroke: var(--text); stroke-width: 1.8; stroke-dasharray: 4 3; stroke-linecap: round; opacity: .82; }
  .melody-slide.selected { stroke-width: 2.4; opacity: 1; }
  .harmony-rest { fill: none; stroke: var(--n-500); stroke-width: 2; stroke-dasharray: 3 5; opacity: .55; }
  .harmony-spine { fill: none; stroke: currentColor; stroke-width: 1.6; opacity: .48; }
  .harmony-spine.selected, .harmony-spine.sounding { stroke: var(--text); stroke-width: 2.2; opacity: .9; }
  .harmony-strum { fill: none; stroke: var(--text); stroke-width: 1.6; stroke-dasharray: 3 3; opacity: .68; }
  .harmony-strum.selected, .harmony-strum.sounding { stroke-width: 2.2; opacity: 1; }
  .harmony-arc { fill: none; stroke: currentColor; stroke-linecap: round; opacity: .6; }
  .harmony-arc.selected, .harmony-arc.sounding { opacity: 1; filter: drop-shadow(0 0 5px color-mix(in srgb, currentColor 38%, transparent)); }
  .field-aura { fill: none; stroke: currentColor; stroke-linecap: butt; }
  .field-arc { fill: none; stroke: currentColor; stroke-linecap: butt; opacity: .58; }
  .field-arc.anchor { opacity: .74; }
  .field-arc.focused { opacity: .8; }
  .field-arc.selected, .field-arc.sounding { opacity: 1; filter: drop-shadow(0 0 6px color-mix(in srgb, currentColor 42%, transparent)); }
  .field-seam { stroke: var(--n-825); stroke-width: 2.4; stroke-linecap: round; }
  .field-seam.wrap-seam { stroke: var(--text); stroke-width: 2; stroke-dasharray: 2 2; }
  .dot { filter: drop-shadow(0 0 4px currentColor); }
  button.target {
    position: absolute; translate: -50% -50%; border-radius: 50%; min-width: 0; min-height: 0;
    aspect-ratio: 1; background: transparent; padding: 0; border: 0; box-shadow: none;
  }
  button.target:focus-visible, button.target:hover { box-shadow: inset 0 0 0 2px var(--text); }
  @container (max-width: 379px) { text:not(.major, .name, .count) { display: none; } }
</style>
