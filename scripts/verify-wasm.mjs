// Rebuilds the WebAssembly kernels from wasm/ with the pinned toolchain (rust-toolchain.toml) and
// checks that every committed module in src/lib/audio/wasm/ is byte-identical to the fresh build.
// It never overwrites the committed files: on a mismatch, run `npm run wasm:build` and commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { WASM_COMMITTED_DIR, WASM_MODULES, WASM_RELEASE_DIR } from './wasm-modules.mjs';

execFileSync(
  'cargo',
  ['build', '--manifest-path', 'wasm/Cargo.toml', '--release', '--target', 'wasm32-unknown-unknown', '--locked'],
  { stdio: 'inherit' }
);

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
let failures = 0;
for (const [crate, target] of WASM_MODULES) {
  const built = `${WASM_RELEASE_DIR}/${crate}.wasm`;
  const committed = `${WASM_COMMITTED_DIR}/${target}.wasm`;
  if (!existsSync(committed)) {
    console.error(`MISSING  ${committed}`);
    failures++;
    continue;
  }
  const [a, b] = [sha256(built), sha256(committed)];
  if (a === b) {
    console.log(`OK       ${committed}  ${a.slice(0, 12)}`);
  } else {
    console.error(`STALE    ${committed}  committed ${b.slice(0, 12)} != built ${a.slice(0, 12)}`);
    failures++;
  }
}
if (failures > 0) {
  console.error(`\n${failures} committed WebAssembly module(s) do not match wasm/. Run npm run wasm:build and commit.`);
  process.exit(1);
}
console.log('\nAll committed WebAssembly modules match a fresh build of wasm/.');
