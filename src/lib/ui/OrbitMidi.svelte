<script lang="ts">
  import type { RackModule } from '../state/rack';
  import type { MusicalKey } from '../core/pattern';
  import type { NumericParams } from '../generators';
  import { binaryBlob, safeFileName, saveBlob } from '../export/download';
  import type { OrbitMidiCapabilities } from '../orbit/core';
  import { midiLibrary } from '../midi/library';
  import { maxMidiBytes, type DrumMap, readMidi, type MidiClip } from '../midi/orbit';

  interface Props {
    module: RackModule;
    capabilities: OrbitMidiCapabilities;
    musicalKey: MusicalKey;
    bpm: number;
    files: File[];
    onedit: (params: NumericParams) => void;
  }

  let { capabilities, module, musicalKey, bpm, files = $bindable(), onedit }: Props = $props();

  type Source = 'library' | 'files';
  let source = $state<Source | null>(null);
  let libraryIndex = $state(0);
  let selected = $state(0);
  let start = $state(0);
  let drumMap = $state<DrumMap>('gm');
  let clip = $state.raw<MidiClip | null>(null);
  let error = $state('');
  let picker: HTMLInputElement;
  let request = 0;

  let importer = $derived(capabilities.import);
  let preview = $derived(clip && importer?.preview(clip, module, start, drumMap));
  let width = $derived(importer?.bars ?? 1);

  async function choose(kind: Source, index: number) {
    const id = ++request;
    source = kind;
    if (kind === 'files') selected = index;
    else libraryIndex = index;
    start = 0;
    clip = null;
    error = '';
    try {
      let bytes: ArrayBuffer;
      const entry = kind === 'library' ? midiLibrary[index] : undefined;
      if (entry) {
        const response = await fetch('/midi/' + entry.file);
        if (!response.ok) throw new Error('Cannot open this library clip.');
        bytes = await response.arrayBuffer();
      } else {
        const file = files[index]!;
        if (file.size > maxMidiBytes) throw new Error('Choose a MIDI file up to 512 KB.');
        bytes = await file.arrayBuffer();
      }
      if (id !== request) return;
      const parsed = readMidi(new Uint8Array(bytes));
      clip = parsed;
      drumMap = entry && !entry.drums ? 'rhythm' : parsed.hint?.[0] === 0 ? 'rack' : 'gm';
    } catch (reason) {
      if (id === request) error = reason instanceof Error ? reason.message : 'Cannot read this file.';
    }
  }

  function toggle(kind: Source) {
    if (source !== kind) {
      void choose(kind, kind === 'library' ? libraryIndex : selected);
      return;
    }
    request++;
    source = null;
    error = '';
  }

  async function save() {
    error = '';
    try {
      if (!capabilities.export) return;
      const bytes = capabilities.export(module, musicalKey, bpm);
      const name = safeFileName(module.name, module.type) + '-slot-' + (module.activeSlot + 1) + '.mid';
      await saveBlob(binaryBlob(bytes, 'audio/midi'), name, {
        description: 'MIDI rhythm', mime: 'audio/midi', extensions: ['.mid'],
      });
    } catch {
      error = 'Could not save MIDI. Try another location.';
    }
  }
</script>

<div class="midi">
  <input hidden type="file" accept=".mid,.midi,audio/midi,audio/x-midi" multiple bind:this={picker}
    onchange={(event) => {
      const input = event.currentTarget;
      if (input.files?.length) {
        files = Array.from(input.files);
        void choose('files', 0);
      }
      input.value = '';
    }} />
  {#if importer}<button type="button" onclick={() => picker.click()}>Import MIDI</button>{/if}
  {#if capabilities.export}<button type="button" onclick={save}>Export MIDI</button>{/if}
  {#if importer}
    <button type="button" aria-expanded={source === 'library'} onclick={() => toggle('library')}>MIDI Library</button>
    {#if files.length}
      <button type="button" aria-expanded={source === 'files'} onclick={() => toggle('files')}>Files ({files.length})</button>
    {/if}
  {/if}
</div>
{#if source && importer}
  <section aria-label="MIDI preview">
    {#if source === 'library'}
      <select aria-label="Library clip" value={libraryIndex} onchange={event => choose('library', event.currentTarget.selectedIndex)}>
        {#each [true, false] as percussion (percussion)}
          <optgroup label={percussion ? 'Drums' : 'Chords & arp · Rhythm only'}>
            {#each midiLibrary as entry, index (entry.file)}
              {#if entry.drums === percussion}
                <option value={index}>{entry.title} · {entry.bpm} BPM</option>
              {/if}
            {/each}
          </optgroup>
        {/each}
      </select>
    {:else}
      <select aria-label="Local MIDI file" value={selected} onchange={event => choose('files', event.currentTarget.selectedIndex)}>
        {#each files as file, i (i)}
          <option value={i}>{file.name}</option>
        {/each}
      </select>
    {/if}
    {#if clip && preview}
      <div class="midi">
        <select aria-label="Bars" bind:value={start}>
          {#each Array(Math.ceil(clip.bars / width)) as _, index (index)}
            {@const first = index * width + 1}
            <option value={first - 1}>{width === 2 && first < clip.bars ? 'Bars ' + first + '–' + (first + 1) : 'Bar ' + first}</option>
          {/each}
        </select>
        {#if importer.drumMap}
          <select aria-label="Drum map" bind:value={drumMap}>
            <option value="gm">General MIDI</option>
            <option value="rack">Sequens-R · 36–43</option>
            <option value="rhythm">Rhythm → Kick</option>
          </select>
        {/if}
      </div>
      <p role="status">{importer.describe(preview)}</p>
      {#if !preview.count}
        <p>{importer.empty}</p>
      {/if}
      <p>{importer.grid} · Rack tempo</p>
      <button type="button" class="load" disabled={!preview.count} onclick={() => {
        if (preview?.count) {
          onedit(preview.params);
          source = null;
        }
      }}>Load slot {module.activeSlot + 1}</button>
    {/if}
  </section>
{/if}
{#if error}<p role="alert">{error}</p>{/if}

<style>
  .midi { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  button, select { min-height: 44px; padding: 0 9px; font-size: .92rem; }
  select { min-width: 0; max-width: 100%; }
  section { display: grid; gap: 8px; padding: 10px; background: var(--n-800); box-shadow: var(--well-lg); min-width: 0; }
  section > select { width: 100%; }
  p { color: var(--text-1); margin: 0; font: 500 .88rem/1.35 var(--font-data); }
  p[role=alert] { color: var(--text); }
  .load { background: var(--signal); color: var(--n-780); font-weight: 600; }
  .load:disabled { opacity: .55; }
  @media (pointer: fine) {
    button, select { min-height: 32px; }
  }
</style>
