import { readFileSync } from 'node:fs';
import { benchAcid } from '../tests/fixtures/acid-bench';

const bytes = readFileSync(new URL('../src/lib/audio/wasm/acid-kernel.wasm', import.meta.url));
console.log(JSON.stringify({ runtime: `node ${process.version}`, ...benchAcid(new Uint8Array(bytes)) }));
