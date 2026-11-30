// The WebAssembly kernels built from wasm/ (AD-021) and where their committed copies live.
// Shared by copy-wasm.mjs (npm run wasm:build) and verify-wasm.mjs (npm run wasm:verify).
export const WASM_RELEASE_DIR = 'wasm/target/wasm32-unknown-unknown/release';
export const WASM_COMMITTED_DIR = 'src/lib/audio/wasm';

/** [cargo crate output name, committed file name without extension] */
export const WASM_MODULES = [
  ['acid_kernel', 'acid-kernel'],
  ['tape_delay', 'tape-delay'],
  ['hall_reverb', 'hall-reverb'],
  ['resonator', 'resonator']
];
