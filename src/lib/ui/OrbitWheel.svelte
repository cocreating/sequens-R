<script lang="ts">
  import { prefersReducedMotion } from 'svelte/motion';
  import { nearestStep, wrap, type OrbitAdapter, type OrbitTrack } from '../orbit/core';

  interface Props {
    tracks: OrbitTrack[];
    adapter: OrbitAdapter;
    stepsPerBeat: number;
    active: number;
    solo: boolean;
    position: number | null;
    onselect: (lane: number) => void;
    ontoggle: (lane: number, step: number) => void;
    onpreview: (lane: number, shift: number, source: number | null) => void;
    onfinish: (commit: boolean) => void;
  }

  let { tracks, adapter, stepsPerBeat, active, solo, position, onselect, ontoggle, onpreview, onfinish }: Props = $props();
  const tau = 2 * Math.PI;
  let wheel: HTMLDivElement;
  let track = $derived(tracks[active]!);
  let length = $derived(track.length);
  let outer = $derived(adapter.selection === 'outer');
  let shared = $derived(adapter.playhead === 'shared');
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

  function polar(event: PointerEvent) {
    const rect = wheel.getBoundingClientRect();
    const x = 500 * ((event.clientX - rect.left) / rect.width - 0.5);
    const y = 500 * ((event.clientY - rect.top) / rect.height - 0.5);
    return { phase: wrap(Math.atan2(x, -y) / tau, 1), radius: Math.hypot(x, y) };
  }

  function begin(event: PointerEvent) {
    if (gesture || !event.isPrimary || event.button !== 0) return;
    const { phase, radius } = polar(event);
    if (radius < 52 || radius > 220) return;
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

<div class="wheel" role="group" aria-label="Circular pattern" bind:this={wheel}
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
      {#if major || length <= 16 || index % 2 === 0}
        <text class:major x={label.x} y={label.y}>{String(index + 1).padStart(2, '0')}</text>
      {/if}
    {/each}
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
    <circle r="51" fill="var(--n-800)" stroke="var(--n-460)" />
    <text class="name" class:long={track.name.length > 8} y="-10">{track.name.toUpperCase()}</text>
    <text class="count" y="15">{track.events.length} / {length}</text>
    {#each (shared ? tracks.slice(0, 1) : tracks) as ring, i (i)}
      {@const radius = shared ? 190 : radii[i]!}
      <g class="hand" data-lane={i} opacity={position === null ? 0 : 1} transform={'rotate(' + ((position ?? 0) % ring.length / ring.length * 360) + ')'}>
        <line y1={shared ? -52 : -radius + 18} y2={-radius - 14} stroke="var(--text)" stroke-width="2" />
        <circle cy={-radius - 14} r="5" fill={shared ? 'var(--text)' : 'var(--lane' + i + ')'} />
      </g>
    {/each}
  </svg>
  {#if adapter.toggle && outer}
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
    touch-action: none; user-select: none; cursor: grab; -webkit-user-select: none;
  }
  .wheel:active { cursor: grabbing; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  text { fill: var(--text-1); text-anchor: middle; dominant-baseline: central; font: 400 14px var(--font-data); }
  .major { fill: var(--text); font-size: 16px; }
  .name { fill: var(--active); font: 600 25px var(--font-label); letter-spacing: 0.025em; }
  .long { font-size: 17px; }
  .count { font-size: 13px; }
  polygon { fill: currentColor; fill-opacity: .035; stroke: currentColor; stroke-width: 1.6; stroke-linejoin: round; }
  .focused { stroke-width: 2.8; fill-opacity: .11; filter: drop-shadow(0 0 5px color-mix(in srgb, currentColor 32%, transparent)); }
  .dot { filter: drop-shadow(0 0 4px currentColor); }
  button.target {
    position: absolute; translate: -50% -50%; border-radius: 50%; min-width: 0; min-height: 0;
    aspect-ratio: 1; background: transparent; padding: 0; border: 0; box-shadow: none;
  }
  button.target:focus-visible, button.target:hover { box-shadow: inset 0 0 0 1px var(--active); }
  @container (max-width: 379px) { text:not(.major, .name, .count) { display:none; } }
</style>
