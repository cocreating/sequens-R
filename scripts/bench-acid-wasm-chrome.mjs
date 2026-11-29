// Runs the Acid TS-versus-WASM benchmark (tests/fixtures/acid-bench.ts) in installed Google Chrome.
// Usage: npm run bench:acid-wasm:chrome
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const result = await build({ configFile: false, publicDir: false, logLevel: 'error', build: {
  write: false, lib: { entry: 'tests/fixtures/acid-bench.ts', name: 'AcidBench', formats: ['iife'] },
} });
const bundle = Array.isArray(result) ? result[0] : result;
const code = bundle.output.find((item) => item.type === 'chunk').code;
const bytes = Array.from(readFileSync('src/lib/audio/wasm/acid-kernel.wasm'));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.setContent('<html></html>');
  await page.addScriptTag({ content: code });
  const bench = await page.evaluate((wasm) => window.AcidBench.benchAcid(new Uint8Array(wasm)), bytes);
  const prints = await page.evaluate((wasm) => window.AcidBench.acidFingerprints(new Uint8Array(wasm)), bytes);
  console.log(JSON.stringify({ runtime: `chrome ${browser.version()} ${process.platform}-${process.arch}`, ...bench, fingerprints: prints }));
} finally {
  await browser.close();
}
