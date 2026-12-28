<script lang="ts">
  import { onMount } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { modulePattern, type RackModule } from '../state/rack';
  import type { MusicalKey } from '../core/pattern';
  import type { NumericParams } from '../generators';
  import { moveHit, orbitTracks, rotateLane, wrap } from './orbit';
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
    onstep: (lane: number, step: number) => void;
    onsolo: (lane: number | null) => void;
    onclose: () => void;
  }

  let { files = $bindable(), module, musicalKey, playing, bpm, error, canUndo, canRedo, position, onplay, onstop, ontempo,
    onundo, onredo, onparam, oncommit, onedit, onstep, onsolo, onclose }: Props = $props();

  let dialog: HTMLDialogElement;
  let active = $state(0);
  let solo = $state(false);
  let beat = $state<number | null>(null);
  // A gesture previews one candidate locally and commits once on pointer-up.
  let pending = $state.raw<NumericParams | null>(null);
  let drums = $derived(module.type === 'drums');
  let original = $derived(modulePattern(module, musicalKey));
  let params = $derived(pending ?? module.params);
  let pattern = $derived(pending ? modulePattern({ ...module, params }, musicalKey) : original);
  let tracks = $derived(orbitTracks(pattern, drums, params.swing ?? 0));
  let track = $derived(tracks[active]!);
  let stepPosition = $derived(beat === null ? null : beat * pattern.stepsPerBeat);
  let wheelPosition = $derived(stepPosition !== null && prefersReducedMotion.current ? Math.floor(stepPosition) : stepPosition);
  let controls = $derived(drums ? [
    { key: 'swing', label: 'Global swing', min: 0, max: 75 }
  ] : [
    { key: 'steps' + (active + 1), label: 'Steps', min: 2, max: 16 },
    { key: 'hits' + (active + 1), label: 'Hits', min: 0, max: track.length },
    { key: 'rotation' + (active + 1), label: 'Rotation', min: 0, max: track.length - 1 },
  ]);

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

  function select(index: number) {
    if (active === index) return;
    active = index;
    if (solo) onsolo(index);
  }

  function toggle(lane: number, step: number) {
    select(lane);
    onstep(lane, step);
  }

  function preview(lane: number, shift: number, source: number | null) {
    if (shift === 0) pending = null;
    else if (source === null) pending = rotateLane(module, original, lane, shift);
    else pending = moveHit(module, original, lane, source, source + shift);
  }

  function finish(commit: boolean) {
    if (commit && pending && pending !== module.params) onedit(pending);
    pending = null;
  }

  function change(key: string, value: number) {
    if (!drums && key === 'steps' + (active + 1)) {
      const hits = 'hits' + (active + 1);
      const rotation = 'rotation' + (active + 1);
      onedit({
        ...params, [key]: value,
        [hits]: Math.min(params[hits]!, value),
        [rotation]: params[rotation]! % value,
      }, key);
    } else {
      onparam(key, value);
    }
  }

  function currentStep(lane: number) {
    if (stepPosition === null) return -1;
    const cycle = tracks[lane]!;
    const step = wrap(stepPosition, cycle.length);
    const index = Math.floor(step);
    return step < cycle.steps[index]!.phase * cycle.length ? wrap(index - 1, cycle.length) : index;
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
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="editor" style:--active={'var(--lane' + active + ')'}>
    <section class="clock" aria-label="Orbit sequencer">
      <OrbitWheel {tracks} {drums} {active} {solo} position={wheelPosition}
        onselect={select} ontoggle={toggle} onpreview={preview} onfinish={finish} />
      <p>{drums ? 'Tap the outer ring to edit · Drag a hit to move it or the inside to rotate' : 'Drag a ring to rotate it · Each ring loops independently'}</p>
    </section>
    <section class="bank" aria-label="Orbit steps">
      <div class="summary">
        <h3>{drums ? 'Drums' : 'Euclid'}</h3>
        <span class="code">{drums ? '8 lanes' : '3 cycles'}</span>
        {#if drums}
          <div class="size" role="group" aria-label="Pattern length">
            {#each [16, 32] as count (count)}
              <button type="button" aria-pressed={params.steps === count} onclick={() => { onparam('steps', count); oncommit(); }}>{count}</button>
            {/each}
          </div>
        {/if}
      </div>
      <OrbitMidi bind:files {module} {musicalKey} {bpm} {onedit} />
      <div class="rows" class:euclid={!drums} class:long={drums && pattern.lengthSteps === 32}>
        {#each tracks as row, lane (lane)}
          {@const current = currentStep(lane)}
          <div class="lane" class:selected={active === lane} class:quiet={solo && active !== lane} style:--voice={'var(--lane' + lane + ')'}>
            <button type="button" class="name" aria-pressed={active === lane} onclick={() => select(lane)}>
              <i></i>{row.name}
              {#if !drums}<span class="code">{row.hits.length} / {row.length} · Rot {(params['rotation' + (lane + 1)] ?? 0) % row.length}</span>{/if}
            </button>
            <div class="steps" role="group" aria-label={row.name + ' steps'}>
              {#each row.steps as cell, index (index)}
                {@const now = current === index}
                {#if drums}
                  <button type="button" class="pad" class:hit={cell.active} class:now class:accent={index % 4 === 0}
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
      <div class="tools">
        <strong>{track.name}</strong>
        <span class="code">{track.hits.length} hits</span>
        <button type="button" aria-pressed={solo} aria-label={'Solo ' + track.name}
          onclick={() => { solo = !solo; onsolo(solo ? active : null); }}>Solo</button>
        {#each [-1, 1] as direction (direction)}
          <button type="button" aria-label={direction === -1 ? 'Rotate left' : 'Rotate right'}
            onclick={() => onedit(rotateLane(module, original, active, direction))}>{direction === -1 ? '←' : '→'}</button>
        {/each}
      </div>
      <div class="params">
        {#each controls as control (control.key)}
          {@const raw = params[control.key] ?? 0}
          {@const value = control.key.startsWith('rotation') ? raw % track.length : Math.min(raw, control.max)}
          <label>
            <span class="code">{control.label} <output>{value}{drums ? '%' : ''}</output></span>
            <input type="range" min={control.min} max={control.max} step="1" {value} aria-label={control.label}
              oninput={(event) => change(control.key, event.currentTarget.valueAsNumber)} onchange={oncommit} />
          </label>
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
  header, .transport, .history, h2, .summary, .tools, .name, .size {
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
  button:focus-visible { outline: 2px solid var(--text); outline-offset: 1px; z-index: 1; }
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
  .summary { gap: 10px; }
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
  .selected i { border-radius: 1px; rotate: 45deg; box-shadow: 0 0 7px var(--voice); }
  .steps { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 3px; grid-column: 1 / -1; opacity: var(--voice-alpha, 1); }
  .rows:not(.euclid) .steps { order: 1; margin-top: 5px; }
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
  .euclid { grid-template-columns: minmax(0, 1fr); gap: 9px; }
  .euclid .lane { position: relative; display: grid; padding: 4px 10px 12px; background: var(--n-750); border-radius: 7px; }
  .euclid .selected { background: color-mix(in srgb, var(--voice) 9%, var(--n-750)); box-shadow: inset 3px 0 var(--voice); }
  .euclid .name::after { content: ''; position: absolute; inset: 0; z-index: 1; }
  .euclid .steps { grid-template-columns: repeat(16, minmax(0, 1fr)); }
  .euclid .pad { height: 17px; }
  .euclid .name { background: transparent; border: none; box-shadow: none; justify-content: flex-start; font-size: 1.08rem; }
  .name .code { margin-left: auto; }
  .tools { border-top: 1px solid var(--n-460); padding-top: 12px; }
  .tools strong { color: var(--active); font-size: 1.18rem; white-space: nowrap; }
  .tools .code { display: none; }
  .tools button:first-of-type { margin-left: auto; }
  .params { display: flex; gap: clamp(10px, 1.5cqw, 24px); }
  .params label { flex: 1; min-width: 0; }
  .params span { display: flex; justify-content: space-between; gap: 3px; font-size: clamp(.61rem, 1.4cqw, .72rem); }
  output { color: var(--text); }
  .params input { display: block; width: 100%; min-width: 0; margin: 0; padding: 0; accent-color: var(--active); background: transparent; }
  [role=alert] { padding: 10px; color: var(--danger); }
  @container (max-width: 719px) {
    .rows:not(.euclid) .lane:not(.selected) .steps { display: none; }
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
    .tools .code { display: inline; }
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
    .rows:not(.euclid) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .rows:not(.euclid) .lane { display: grid; grid-template-columns: 19% minmax(0, 1fr); gap: 4px; padding: 3px; border-radius: 5px; }
    .rows:not(.euclid) .selected { background: color-mix(in srgb, var(--voice) 9%, transparent); }
    .rows:not(.euclid) .name { min-height: 0; padding: 0; border: 0; box-shadow: none; background: transparent; justify-content: flex-start; }
    .rows:not(.euclid) .lane .steps { display: grid; grid-column: 2; grid-template-columns: repeat(16, minmax(0, 1fr)); margin: 0; }
    .pad:nth-child(4n+5) { margin-left: 2px; }
    .pad span { display: none; }
    .pad.hit::after { content: ''; width: 4px; height: 4px; background: var(--n-800); opacity: .55; border-radius: 50%; }
    .name { font-size: clamp(.9rem, 1.7cqw, 1.12rem); }
    .selected button.pad.hit { box-shadow: 0 0 10px color-mix(in srgb, var(--voice) 25%, transparent); }
    .euclid .lane { padding: 5px 16px 16px; }
  }
  @media (pointer:fine) {
    @container (width >= 720px) {
      button.pad { min-height: clamp(23px, 2.8cqw, 32px); }
      .tools button, .size button { min-width: 38px; min-height: 34px; }
      .long button.pad { min-height: 19px; }
      button.pad:hover { outline: 1px solid var(--voice); }
    }
  }
  @media (width >= 760px) {
    dialog { max-width: calc(100vw - 32px); max-height: calc(100dvh - 32px); border-radius: var(--radius-plate); }
  }
</style>
