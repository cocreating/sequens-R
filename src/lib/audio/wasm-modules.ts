import acidKernelUrl from './wasm/acid-kernel.wasm?url';
import tapeDelayUrl from './wasm/tape-delay.wasm?url';
import hallReverbUrl from './wasm/hall-reverb.wasm?url';
import resonatorUrl from './wasm/resonator.wasm?url';

/** WebAssembly DSP modules (AD-021). Each is compiled once per page on the main thread and handed to
 * AudioWorklet processors through `processorOptions`, because an AudioWorkletGlobalScope cannot fetch.
 * The files are same-origin build assets precached by the PWA; nothing is loaded from the network at
 * runtime beyond the app's own origin. A module that fails to load is reported once and its feature
 * falls back to the native/TypeScript path. */
export type WasmModuleName = 'acid' | 'tapeDelay' | 'hallReverb' | 'resonator';

const URLS: Readonly<Record<WasmModuleName, string>> = { acid: acidKernelUrl, tapeDelay: tapeDelayUrl, hallReverb: hallReverbUrl, resonator: resonatorUrl };
const compiled = new Map<WasmModuleName, WebAssembly.Module>();
const pending = new Map<WasmModuleName, Promise<WebAssembly.Module | null>>();
const failed = new Set<WasmModuleName>();

export function loadWasmModule(name: WasmModuleName): Promise<WebAssembly.Module | null> {
  const ready = compiled.get(name);
  if (ready !== undefined) return Promise.resolve(ready);
  let promise = pending.get(name);
  if (promise === undefined) {
    promise = fetch(URLS[name])
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((bytes) => WebAssembly.compile(bytes))
      .then((module) => {
        compiled.set(name, module);
        failed.delete(name);
        return module;
      })
      .catch((error: unknown) => {
        console.warn(`The ${name} WebAssembly module could not be loaded; using the built-in path.`, error);
        failed.add(name);
        pending.delete(name);
        return null;
      });
    pending.set(name, promise);
  }
  return promise;
}

export async function loadAllWasmModules(): Promise<void> {
  await Promise.all((Object.keys(URLS) as WasmModuleName[]).map((name) => loadWasmModule(name)));
}

/** The compiled module if it has finished loading, otherwise null (callers then use the built-in path). */
export function wasmModule(name: WasmModuleName): WebAssembly.Module | null {
  return compiled.get(name) ?? null;
}

/** Shown when a rack with a Resonator plays but its module could not load (AD-023): it has no native
 * fallback, so the user is told why it is silent. */
export const RESONATOR_UNAVAILABLE_MESSAGE = 'Resonator modules are silent because this browser could not load their WebAssembly engine. Their MIDI output and the other modules still work.';

/** Modules whose last load attempt failed (AD-023). Empty before the first load and after success. */
export function unavailableWasmModules(): WasmModuleName[] {
  return [...failed];
}

/** Test and benchmark seam: supplies an already compiled module (the page fixtures compile the
 * committed bytes themselves). Not used by the app. */
export function provideWasmModule(name: WasmModuleName, module: WebAssembly.Module): void {
  compiled.set(name, module);
  failed.delete(name);
}
