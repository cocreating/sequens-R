// Copies the release WebAssembly kernels built by `cargo build --manifest-path wasm/Cargo.toml` into
// src/lib/audio/wasm/, where the app, tests and Vercel builds read the committed modules (AD-021).
import { copyFileSync } from 'node:fs';
import { WASM_COMMITTED_DIR, WASM_MODULES, WASM_RELEASE_DIR } from './wasm-modules.mjs';

for (const [crate, target] of WASM_MODULES) {
  copyFileSync(`${WASM_RELEASE_DIR}/${crate}.wasm`, `${WASM_COMMITTED_DIR}/${target}.wasm`);
  console.log(`${crate}.wasm -> ${WASM_COMMITTED_DIR}/${target}.wasm`);
}
