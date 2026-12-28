import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openMelodyOrbit(page: Page, type: 'acid' | 'bass') {
  const existing = page.locator('article').filter({ has: page.getByLabel(`${type} module name`) });
  if ((await existing.count()) === 0) {
    await page.getByRole('button', { name: 'Add Module', exact: true }).click();
    await page.locator(`.module-choice[data-module-type="${type}"]`).click();
  }
  const article = page.locator('article').filter({ has: page.getByLabel(`${type} module name`) }).first();
  const trigger = article.locator('.open-orbit');
  await trigger.click();
  const dialog = page.locator('dialog.orbit');
  await expect(dialog).toBeVisible();
  return { article, trigger, dialog };
}

test('Acid Orbit works without audio, inspects notes/rests, handles extremes, silence, undo/redo, slots and reload', async ({ page }) => {
  await page.goto('/');
  const { article, trigger, dialog } = await openMelodyOrbit(page, 'acid');

  // Only legal operations are shown (no rhythmic MIDI codec, no Solo, no Rotate).
  await expect(dialog.getByText('Import MIDI')).toHaveCount(0);
  await expect(dialog.getByText('MIDI Library')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Solo / })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Rotate / })).toHaveCount(0);

  // Separates note count from rhythmic "hits" labels.
  await expect(dialog.locator('.count-label')).toHaveText(/^\d+ notes?$/);

  // Check real Acid schema bounds.
  const steps = dialog.getByLabel('Steps', { exact: true });
  const fill = dialog.getByLabel('Fill', { exact: true });
  const range = dialog.getByLabel('Range', { exact: true });
  const decay = dialog.getByLabel('Decay', { exact: true });
  await expect(steps).toHaveAttribute('min', '4');
  await expect(steps).toHaveAttribute('max', '32');
  await expect(fill).toHaveAttribute('min', '0');
  await expect(fill).toHaveAttribute('max', '100');
  await expect(range).toHaveAttribute('min', '1');
  await expect(range).toHaveAttribute('max', '3');
  await expect(decay).toHaveAttribute('min', '0');
  await expect(decay).toHaveAttribute('max', '100');

  // Wheel renders melodic arcs and selectable circular targets.
  const noteTargets = dialog.locator('.melody-target');
  const arcs = dialog.locator('.melody-arc');
  expect(await noteTargets.count()).toBeGreaterThan(0);
  expect(await arcs.count()).toBeGreaterThan(0);

  // Select a note via wheel target and inspect pitch/octave/velocity.
  const inspector = dialog.getByRole('region', { name: 'Note inspector' });
  await expect(inspector).toContainText(/Oct \d/);
  await expect(inspector).toContainText(/Vel \d+/);
  if ((await noteTargets.count()) > 1) {
    await noteTargets.nth(1).click();
    await expect(noteTargets.nth(1)).toHaveAttribute('aria-pressed', 'true');
  }

  // Select a rest step if present and inspect rest state.
  const restPads = dialog.locator('.melody-pad.rest');
  if ((await restPads.count()) > 0) {
    await restPads.first().click();
    await expect(inspector).toContainText('Rest');
  }

  // Test silence (Fill = 0).
  await fill.fill('0');
  await fill.dispatchEvent('change');
  await expect(dialog.locator('.count-label')).toHaveText('0 notes');
  await expect(inspector).toContainText('Silent pattern');
  await expect(noteTargets).toHaveCount(0);

  // Undo restores non-silent pattern in one step; Redo restores silence; Undo again.
  await dialog.getByLabel('Undo', { exact: true }).click();
  await expect(dialog.locator('.count-label')).not.toHaveText('0 notes');
  await dialog.getByLabel('Redo', { exact: true }).click();
  await expect(dialog.locator('.count-label')).toHaveText('0 notes');
  await dialog.getByLabel('Undo', { exact: true }).click();

  // Test length extremes: 4 steps and 32 steps.
  await steps.fill('4');
  await steps.dispatchEvent('change');
  await expect(dialog.locator('.melody-pad')).toHaveCount(4);

  await steps.fill('32');
  await steps.dispatchEvent('change');
  await expect(dialog.locator('.melody-pad')).toHaveCount(32);

  // Escape closes Orbit and restores focus to trigger.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Verify seed and slot preservation across edits.
  await article.getByRole('button', { name: 'Acid slot 2' }).click();
  await article.getByText('Output & advanced').click();
  const seedBefore = await article.getByLabel('Seed', { exact: true }).inputValue();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await decay.fill('85');
  await decay.dispatchEvent('change');
  await range.fill('3');
  await range.dispatchEvent('change');
  await page.keyboard.press('Escape');
  await expect(article.getByRole('button', { name: 'Acid slot 2' })).toHaveAttribute('aria-pressed', 'true');
  await expect(article.getByLabel('Seed', { exact: true })).toHaveValue(seedBefore);

  // Wait for debounced autosave, reload, and verify persistence.
  await page.waitForTimeout(700);
  await page.reload();
  const reloaded = await openMelodyOrbit(page, 'acid');
  await expect(reloaded.dialog.getByLabel('Decay', { exact: true })).toHaveValue('85');
  await expect(reloaded.dialog.getByLabel('Range', { exact: true })).toHaveValue('3');
});

test('Bass Orbit edits style and controls, reacts to key changes, tracks playhead and respects reduced motion', async ({ page }) => {
  await page.goto('/');
  const { trigger, dialog } = await openMelodyOrbit(page, 'bass');

  // Verify all 7 Bass controls with real bounds and 6 style options.
  const style = dialog.getByLabel('Style', { exact: true });
  await expect(style.locator('option')).toHaveCount(6);
  await expect(dialog.getByLabel('Steps', { exact: true })).toHaveAttribute('min', '4');
  await expect(dialog.getByLabel('Steps', { exact: true })).toHaveAttribute('max', '32');
  await expect(dialog.getByLabel('Octave', { exact: true })).toHaveAttribute('min', '1');
  await expect(dialog.getByLabel('Octave', { exact: true })).toHaveAttribute('max', '4');
  await expect(dialog.getByLabel('Gate', { exact: true })).toHaveAttribute('min', '5');
  await expect(dialog.getByLabel('Gate', { exact: true })).toHaveAttribute('max', '100');
  await expect(dialog.getByLabel('Density', { exact: true })).toHaveAttribute('min', '0');
  await expect(dialog.getByLabel('Drive', { exact: true })).toHaveAttribute('min', '0');
  await expect(dialog.getByLabel('Range', { exact: true })).toHaveAttribute('min', '1');
  await expect(dialog.getByLabel('Range', { exact: true })).toHaveAttribute('max', '3');

  // Style and octave edits change notes and undo cleanly.
  const beforeLabels = await dialog.locator('.melody-pad.hit .note-label').allTextContents();
  await style.selectOption({ label: 'Walk' });
  await dialog.getByLabel('Octave', { exact: true }).fill('3');
  await dialog.getByLabel('Octave', { exact: true }).dispatchEvent('change');
  const afterLabels = await dialog.locator('.melody-pad.hit .note-label').allTextContents();
  expect(afterLabels).not.toEqual(beforeLabels);
  await dialog.getByLabel('Undo', { exact: true }).click();
  await dialog.getByLabel('Undo', { exact: true }).click();
  expect(await dialog.locator('.melody-pad.hit .note-label').allTextContents()).toEqual(beforeLabels);

  // Keyboard selection on a note pad updates inspector.
  const hitPads = dialog.locator('.melody-pad.hit');
  const inspector = dialog.getByRole('region', { name: 'Note inspector' });
  await hitPads.first().focus();
  await hitPads.first().press('Enter');
  await expect(hitPads.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector).toContainText(/Vel \d+/);

  // Key change updates Bass Orbit pitches and key badge.
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: /^Key / }).click();
  await page.getByRole('group', { name: 'Root note' }).getByRole('button', { name: 'G', exact: true }).click();
  await page.getByRole('group', { name: 'Scale' }).getByRole('button', { name: 'phrygian', exact: true }).click();
  await page.keyboard.press('Escape');
  await trigger.click();
  await expect(dialog.locator('.key-badge')).toHaveText('G Phrygian');
  const transposedLabels = await dialog.locator('.melody-pad.hit .note-label').allTextContents();
  expect(transposedLabels).not.toEqual(beforeLabels);

  // Playhead moves, freezes on Pause, clears on Stop, and works under reduced motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const hand = dialog.locator('.hand').first();
  await expect(hand).toHaveAttribute('opacity', '0');
  await dialog.locator('.listen').click();
  await expect.poll(async () => await hand.getAttribute('opacity')).toBe('1');
  await expect.poll(async () => await hand.getAttribute('transform')).not.toBe('rotate(0)');
  await dialog.locator('.listen').click();
  await expect(dialog.locator('.listen')).toHaveText(/Play/i);
  const pausedTransform = await hand.getAttribute('transform');
  await page.waitForTimeout(150);
  expect(await hand.getAttribute('transform')).toBe(pausedTransform);
  await dialog.getByLabel('Stop', { exact: true }).click();
  await expect(hand).toHaveAttribute('opacity', '0');
});

test('Acid produces identical MIDI exports and Orbit projections across TS and WASM kernels', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');

  // Add Acid and capture its Orbit projection + exported SMF under default TypeScript kernel.
  const { article, dialog } = await openMelodyOrbit(page, 'acid');
  const tsNotes = await dialog.locator('.melody-pad.hit .note-label').allTextContents();
  await page.keyboard.press('Escape');

  await article.getByLabel('Acid actions').click();
  const tsDownloadPromise = page.waitForEvent('download');
  await article.getByRole('button', { name: 'Export MIDI' }).click();
  const tsDownload = await tsDownloadPromise;
  const tsBytes = await readFile(await tsDownload.path());

  // Switch experimental Acid kernel to WebAssembly and verify identical Orbit notes + SMF bytes.
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByText('Diagnostics', { exact: true }).click();
  await page.getByLabel('WebAssembly Acid kernel').check();
  await page.keyboard.press('Escape');

  await article.locator('.open-orbit').click();
  await expect(dialog).toBeVisible();
  const wasmNotes = await dialog.locator('.melody-pad.hit .note-label').allTextContents();
  expect(wasmNotes).toEqual(tsNotes);
  await page.keyboard.press('Escape');

  await article.getByLabel('Acid actions').click();
  const wasmDownloadPromise = page.waitForEvent('download');
  await article.getByRole('button', { name: 'Export MIDI' }).click();
  const wasmDownload = await wasmDownloadPromise;
  const wasmBytes = await readFile(await wasmDownload.path());

  expect(wasmBytes.equals(tsBytes)).toBe(true);

  // Restore default preference.
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByText('Diagnostics', { exact: true }).click();
  await page.getByLabel('WebAssembly Acid kernel').uncheck();
});

test.describe('touch, responsive viewports and axe contrast', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  for (const type of ['acid', 'bass'] as const) {
    test(`${type} Orbit keeps square wheel, touch selection, no overflow (320–1440 px) and passes axe`, async ({ page }) => {
      await page.goto('/');
      const { dialog } = await openMelodyOrbit(page, type);

      const hitPads = dialog.locator('.melody-pad.hit');
      const targetIndex = (await hitPads.count()) > 1 ? 1 : 0;
      await hitPads.nth(targetIndex).tap();
      await expect(hitPads.nth(targetIndex)).toHaveAttribute('aria-pressed', 'true');

      for (const width of [320, 375, 800, 1440]) {
        await page.setViewportSize({ width, height: 720 });
        expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const box = (await dialog.locator('.wheel').boundingBox())!;
        expect(Math.abs(box.width - box.height)).toBeLessThan(1);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }

      const axe = await new AxeBuilder({ page }).include('dialog.orbit').analyze();
      expect(axe.violations).toEqual([]);
    });
  }
});
