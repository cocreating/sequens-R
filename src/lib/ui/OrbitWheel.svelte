<script lang="ts">
  import { prefersReducedMotion } from 'svelte/motion';
  import { formatEventCount, nearestStep, wrap, type OrbitAdapter, type OrbitTrack } from '../orbit/core';
  import { activeMelodyNoteIndex, formatStepNumber, type OrbitMelodyNote } from '../orbit/melody';

  interface Props {
    tracks: OrbitTrack[];
    adapter: OrbitAdapter;
    stepsPerBeat: number;
    active: number;
    solo: boolean;
    position: number | null;
    selectedNote?: number | null | undefined;
    selectedStep?: number | null | undefined;
    onselect: (lane: number) => void;
    onselectnote?: ((noteIndex: number | null, stepIndex: number) => void) | undefined;
    ontoggle: (lane: number, step: number) => void;
    onpreview: (lane: number, shift: number, source: number | null) => void;
    onfinish: (commit: boolean) => void;
  }

  let {
    tracks, adapter, stepsPerBeat, active, solo, position,
    selectedNote = null, selectedStep = null,
    onselect, onselectnote, ontoggle, onpreview, onfinish,
  }: Props = $props();

  const tau = 2 * Math.PI;
  const MELODY_R_MIN = 82;
  const MELODY_R_MAX = 188;

  let wheel: HTMLDivElement;
  let track = $derived(tracks[active]!);
  let melody = $derived(track.melody ?? null);
  let length = $derived(track.length);
  let outer = $derived(adapter.selection === 'outer');
  let shared = $derived(adapter.playhead === 'shared');
  let interactiveDrag = $derived(Boolean(adapter.move || adapter.rotate));
  let activeMelodyIndex = $derived(melody ? activeMelodyNoteIndex(melody, position) : -1);
  let selectedMelodyNote = $derived(
    melody && selectedNote !== null ? melody.notes[selectedNote] ?? null : null,
  );
  let radii = $derived(tracks.map((_, i) => {
    if (!outer) return 190 - i * Math.min(48, 132 / Math.max(1, tracks.length - 1));
    if (i === active) return 190;
    return 173 - 16 * (i < active ? i : i - 1);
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
    if (note.accent) parts.push('accent');
    if (note.slide) parts.push('slide');
    if (note.wraps) parts.push('wraps cycle');
    return parts.join(', ');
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

  function begin(event: PointerEvent) {
    if (gesture || !event.isPrimary || event.button !== 0) return;
    const { x, y, phase, radius } = polar(event);
    if (radius < 52 || radius > 220) return;
    if (melody && !interactiveDrag && !adapter.toggle) {
      if (event.target instanceof HTMLButtonElement) return;
      selectMelodyAt(x, y, phase);
      return;
    }
    const edit = !!(adapter.move || adapter.toggle) && outer && (radius >= 178 || event.target instanceof HTMLButtonElement);
    const lane = outer ? active : radii.reduce((best, r, i) =>
      Math.abs(r - radius) < Math.abs(radii[best]! - radius) ? i : best, active);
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
    {#each Array(length) as _, index (index)}
      {@const major = shared ? index % stepsPerBeat === 0 : index === 0}
      {@const label = point(index / length, 233)}
      <line transform={'rotate(' + index * 360 / length + ')'} y1="-53" y2="-204" stroke="var(--n-460)" opacity={major ? 0.9 : 0.4} />
      {#if major || length <= 16 || (length <= 32 && index % 2 === 0)}
        <text class:major x={label.x} y={label.y}>{String(index + 1).padStart(2, '0')}</text>
      {/if}
    {/each}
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
          {@const p = point(note.startPhase, r)}
          {@const isSelected = selectedNote === note.index}
          {@const isSounding = activeMelodyIndex === note.index}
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
    {:else}
      {#each tracks as row, lane (lane)}
        {@const r = radii[lane]!}
        {@const phase = position === null ? null : wrap(position, row.length)}
        {@const focused = lane === active}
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
  {:else if adapter.toggle && outer}
    {#each track.steps as step, index (index)}
      {@const target = point(step.phase, 38)}
      <button type="button" class="target" aria-label={track.name + ', circular step ' + (index + 1)}
        aria-pressed={step.active} style:left={50 + target.x + '%'} style:top={50 + target.y + '%'}
        style:width={length === 32 ? '6%' : '11%'}
        onclick={(event) => { if (event.detail === 0) ontoggle(active, index); }}></button>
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
  .melody-slide { fill: none; stroke: var(--text); stroke-width: 1.8; stroke-dasharray: 4 3; stroke-linecap: round; opacity: .82; }
  .melody-slide.selected { stroke-width: 2.4; opacity: 1; }
  .dot { filter: drop-shadow(0 0 4px currentColor); }
  button.target {
    position: absolute; translate: -50% -50%; border-radius: 50%; min-width: 0; min-height: 0;
    aspect-ratio: 1; background: transparent; padding: 0; border: 0; box-shadow: none;
  }
  button.target:focus-visible, button.target:hover { box-shadow: inset 0 0 0 2px var(--text); }
  @container (max-width: 379px) { text:not(.major, .name, .count) { display: none; } }
</style>
