import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('Orbit previews local clips, loads one undoable edit and shares the file list with Euclid', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');
  await page.locator('.open-orbit').first().click();
  const dialog = page.locator('dialog.orbit');
  const hit = dialog.locator('.pad').first();
  const original = await hit.getAttribute('aria-pressed');
  const download = page.waitForEvent('download');
  await dialog.getByText('Export MIDI').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.mid$/);
  await hit.click();
  const edited = await hit.getAttribute('aria-pressed');
  expect(edited).not.toEqual(original);
  await dialog.locator('input[type=file]').setInputFiles([
    { name: 'broken.mid', mimeType: 'audio/midi', buffer: Buffer.alloc(2) },
    { name: 'local.mid', mimeType: 'audio/midi', buffer: await readFile(await file.path()) },
  ]);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Local MIDI file').selectOption({ index: 1 });
  await expect(dialog.getByLabel('Drum map').locator('option:checked')).toContainText('36–43');
  await expect(hit).toHaveAttribute('aria-pressed', edited!);
  await dialog.getByText('Load slot 1').click();
  await expect(hit).toHaveAttribute('aria-pressed', original!);
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await expect(hit).toHaveAttribute('aria-pressed', edited!);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add Module', exact: true }).click();
  await page.locator('.module-choice[data-module-type="euclid"]').click();
  await page.locator('article').filter({ has: page.getByLabel('euclid module name') }).locator('.open-orbit').click();
  await page.setViewportSize({ width: 375, height: 667 });
  await dialog.getByText('MIDI Library').click();
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await expect(dialog.getByLabel('Library clip').locator('option')).toHaveCount(12);
  await dialog.getByLabel('Library clip').selectOption({ index: 11 });
  await expect(dialog.getByLabel('Bars').locator('option')).toHaveCount(4);
  await expect(dialog.getByText('Load slot 1')).toBeEnabled();
  await dialog.getByText('Files (2)').click();
  await dialog.getByLabel('Local MIDI file').selectOption({ index: 1 });
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(dialog.getByRole('region', { name: 'MIDI preview' }).getByRole('status')).toContainText('moved by Euclid');
  await dialog.getByText('Load slot 1').click();
  await expect(dialog.getByLabel('Steps', { exact: true })).toHaveValue('16');
});

test('Drums opens bundled clips with the right bar ranges and map before editing', async ({ page }) => {
  await page.goto('/');
  await page.locator('.open-orbit').first().click();
  const dialog = page.locator('dialog.orbit');
  await dialog.getByText('MIDI Library').click();
  const bars = dialog.getByLabel('Bars');
  await expect(bars.locator('option')).toHaveCount(2);
  await bars.selectOption({ index: 1 });
  await expect(bars.locator('option:checked')).toHaveText('Bars 3–4');
  const library = dialog.getByLabel('Library clip');
  await library.selectOption({ label: 'Orb Arp · 174 BPM' });
  await expect(bars.locator('option')).toHaveCount(8);
  await expect(dialog.getByLabel('Drum map')).toHaveValue('rhythm');
  await bars.selectOption({ index: 7 });
  await dialog.getByText('Load slot 1').click();
  await expect(dialog.getByRole('group', { name: 'Kick steps' }).locator('.hit').first()).toBeVisible();
  await expect(dialog.locator('.steps').nth(1).locator('.hit')).toHaveCount(0);
});
