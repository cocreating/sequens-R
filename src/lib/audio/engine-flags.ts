/** Experimental engine switches (AD-021). Stored per browser, never in projects or links, and read
 * when a voice is created. Every switch defaults to the released path. */
export const ACID_KERNEL_STORAGE_KEY = 'sequens-r:acid-kernel';
export type AcidKernel = 'typescript' | 'webassembly';

export function acidKernelPreference(): AcidKernel {
  try {
    return globalThis.localStorage?.getItem(ACID_KERNEL_STORAGE_KEY) === 'webassembly' ? 'webassembly' : 'typescript';
  } catch {
    return 'typescript';
  }
}

export function setAcidKernelPreference(kernel: AcidKernel): void {
  try {
    if (kernel === 'webassembly') globalThis.localStorage?.setItem(ACID_KERNEL_STORAGE_KEY, kernel);
    else globalThis.localStorage?.removeItem(ACID_KERNEL_STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode, blocked); the released kernel stays in use.
  }
}
