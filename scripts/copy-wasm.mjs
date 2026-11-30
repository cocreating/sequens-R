// Copies the release WebAssembly kernels built by `cargo build --manifest-path wasm/Cargo.toml` into
// src/lib/audio/wasm/, where the app, tests and Vercel builds read the committed modules (AD-021).
import { copyFileSync } from 'node:fs';

const release = 'wasm/target/wasm32-unknown-unknown/release';
for (const [crate, target] of [['acid_kernel', 'acid-kernel'], ['tape_delay', 'tape-delay'], ['hall_reverb', 'hall-reverb'], ['resonator', 'resonator']]) {
  copyFileSync(`${release}/${crate}.wasm`, `src/lib/audio/wasm/${target}.wasm`);
  console.log(`${crate}.wasm -> src/lib/audio/wasm/${target}.wasm`);
}
