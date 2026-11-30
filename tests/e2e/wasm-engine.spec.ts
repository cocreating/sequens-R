import { expect, test } from '@playwright/test';

// AD-021: the live engine loads the four WebAssembly kernels from the app's own origin, the Mixer
// switches the shared effects to Tape and Hall while playing, and the experimental Acid switch persists.
test('loads the WebAssembly kernels and plays Tape delay and Hall reverb from the Mixer', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text()); });
  const wasm: Array<{ url: string; status: number }> = [];
  page.on('response', (response) => { if (response.url().endsWith('.wasm')) wasm.push({ url: response.url(), status: response.status() }); });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => wasm.length).toBe(4);
  expect(wasm.every(({ status }) => status === 200)).toBe(true);
  expect(wasm.map(({ url }) => url.split('/').at(-1)!.split('-').slice(0, -1).join('-')).sort()).toEqual(['acid-kernel', 'hall-reverb', 'resonator', 'tape-delay']);

  await page.getByRole('button', { name: 'Mixer', exact: true }).click();
  const mixer = page.getByRole('group', { name: 'Rack mixer controls' });
  const delayType = mixer.getByRole('group', { name: 'Delay type' });
  const reverbType = mixer.getByRole('group', { name: 'Reverb type' });
  await expect(delayType.getByRole('button', { name: 'Clean' })).toHaveAttribute('aria-pressed', 'true');
  await expect(reverbType.getByRole('button', { name: 'Room' })).toHaveAttribute('aria-pressed', 'true');
  await mixer.getByLabel('Delay return').fill('60');
  await mixer.getByLabel('Reverb return').fill('60');
  await delayType.getByRole('button', { name: 'Tape' }).click();
  await reverbType.getByRole('button', { name: 'Hall' }).click();
  await expect(delayType.getByRole('button', { name: 'Tape' })).toHaveAttribute('aria-pressed', 'true');
  await expect(reverbType.getByRole('button', { name: 'Hall' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1_500);
  await expect.poll(() => page.evaluate(() => document.querySelector('[aria-label^="Master peak"]')?.getAttribute('aria-label') ?? '')).not.toBe('Master peak -120 dBFS');
  expect(problems).toEqual([]);
});

test('the experimental WebAssembly Acid kernel switch persists in this browser only', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByText('Diagnostics', { exact: true }).click();
  const toggle = page.getByLabel('WebAssembly Acid kernel');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  expect(await page.evaluate(() => localStorage.getItem('sequens-r:acid-kernel'))).toBe('webassembly');
  await page.reload();
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByText('Diagnostics', { exact: true }).click();
  await expect(page.getByLabel('WebAssembly Acid kernel')).toBeChecked();
  await page.getByLabel('WebAssembly Acid kernel').uncheck();
  expect(await page.evaluate(() => localStorage.getItem('sequens-r:acid-kernel'))).toBeNull();
});

// AD-023: the Resonator has no native fallback, so a failed module load is explained rather than silent.
// The PWA service worker would otherwise serve the precached module past the blocked route.
test.describe('without the Resonator module', () => {
  test.use({ serviceWorkers: 'block' });
  test('explains a silent Resonator when its WebAssembly module cannot load', async ({ page }) => {
    await page.route('**/resonator-*.wasm', (route) => route.abort());
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Add Module', exact: true }).click();
    await page.locator('.module-choice[data-module-type="resonator"]').click();
    await expect(page.getByText('Resonator added')).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('p.error[role="alert"]')).toContainText('Resonator modules are silent');

    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    await page.getByText('Diagnostics', { exact: true }).click();
    await expect(page.getByTestId('wasm-status')).toHaveText('Unavailable: Resonator');
  });
});
