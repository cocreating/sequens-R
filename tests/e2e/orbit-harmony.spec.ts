import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function ensureModule(page: Page, type: 'chords' | 'arp' | 'piano', instanceIndex = 0) {
  const existing = page.locator('article').filter({ has: page.getByLabel(`${type} module name`) });
  while ((await existing.count()) <= instanceIndex) {
    const before = await existing.count();
    await page.getByRole('button', { name: 'Add Module', exact: true }).click();
    await page.locator(`.module-choice[data-module-type="${type}"]`).click();
    await expect(existing).toHaveCount(before + 1);
  }
  const article = page.locator('article').filter({ has: page.getByLabel(`${type} module name`) }).nth(instanceIndex);
  const expand = article.getByRole('button', { name: /^Expand / });
  if (await expand.isVisible()) await expand.click();
  return article;
}

async function openOrbit(page: Page, type: 'chords' | 'arp', instanceIndex = 0) {
  const article = await ensureModule(page, type, instanceIndex);
  const trigger = article.locator('.open-orbit');
  await trigger.click();
  const dialog = page.locator('dialog.orbit');
  await expect(dialog).toBeVisible();
  return { article, trigger, dialog };
}

test('Chords Orbit inspects simultaneous and strummed voices, scale changes, cycle extremes, undo/redo, persistence and polyphonic SMF export', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');
  const { article, trigger, dialog } = await openOrbit(page, 'chords', 0);

  // Stopped playback: playhead hidden, legal operations only (no rhythmic MIDI, no Solo, no Rotate).
  await expect(dialog.locator('.hand').first()).toHaveAttribute('opacity', '0');
  await expect(dialog.getByText('Import MIDI')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Solo / })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Rotate / })).toHaveCount(0);
  await expect(dialog.locator('.count-label')).toHaveText(/^\d+ chords?$/);

  // Verify real Chords schema controls and bounds.
  const length = dialog.getByLabel('Chords', { exact: true });
  const quality = dialog.getByLabel('Quality', { exact: true });
  const duration = dialog.getByLabel('Duration', { exact: true });
  const strum = dialog.getByLabel('Strum', { exact: true });
  await expect(length).toHaveAttribute('min', '1');
  await expect(length).toHaveAttribute('max', '8');
  await expect(quality.locator('option')).toHaveCount(5);
  await expect(duration).toHaveAttribute('min', '4');
  await expect(duration).toHaveAttribute('max', '32');
  await expect(duration).toHaveAttribute('step', '4');
  await expect(strum).toHaveAttribute('min', '0');
  await expect(strum).toHaveAttribute('max', '100');

  // Default 4-chord progression: wheel targets and strip buttons match.
  await expect(dialog.locator('.harmony-target')).toHaveCount(4);
  await expect(dialog.locator('.harmony-pad')).toHaveCount(4);
  const inspector = dialog.getByRole('region', { name: 'Chord inspector' });
  await expect(inspector).toContainText('Simultaneous');
  await expect(inspector.locator('.voice-chip')).toHaveCount(3);

  // Select second chord via wheel target.
  await dialog.locator('.harmony-target').nth(1).click();
  await expect(dialog.locator('.harmony-target').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector).toContainText('Step 17');

  // Switch Quality to 9th and Strum to 100%: 5 staggered voices with real fractional start steps.
  await quality.selectOption({ label: '9th' });
  await expect(inspector.locator('.voice-chip')).toHaveCount(5);
  await strum.fill('100');
  await strum.dispatchEvent('change');
  await expect(inspector).toContainText('Strummed');
  await expect(inspector).toContainText('Strum +1 st');
  await expect(inspector.locator('.voice-chip').nth(1)).toContainText('St 17.25');
  expect(await dialog.locator('.harmony-strum[data-strum="true"]').count()).toBe(4);

  // Cycle extremes without assuming 1 chord per bar: 1 chord × 4 steps (1 beat) and 8 chords × 32 steps (16 bars).
  await length.fill('1');
  await length.dispatchEvent('change');
  await duration.fill('4');
  await duration.dispatchEvent('change');
  await expect(dialog.locator('.count-label')).toHaveText('1 chord');
  await expect(dialog.locator('.harmony-pad')).toHaveCount(1);

  await length.fill('8');
  await length.dispatchEvent('change');
  await duration.fill('32');
  await duration.dispatchEvent('change');
  await expect(dialog.locator('.count-label')).toHaveText('8 chords');
  await expect(dialog.locator('.harmony-pad')).toHaveCount(8);
  await expect(dialog.locator('.melody-header')).toContainText('16 bars (256 st)');

  // Undo restores 4 steps; Redo restores 32 steps.
  await dialog.getByLabel('Undo', { exact: true }).click();
  await expect(duration).toHaveValue('4');
  await dialog.getByLabel('Redo', { exact: true }).click();
  await expect(duration).toHaveValue('32');

  // Escape closes Orbit and restores focus to trigger.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Scale change updates Chords Orbit tonal context and chord symbols.
  await page.getByRole('button', { name: /^Key / }).click();
  await page.getByRole('group', { name: 'Root note' }).getByRole('button', { name: 'D', exact: true }).click();
  await page.getByRole('group', { name: 'Scale' }).getByRole('button', { name: 'minor', exact: true }).click();
  await page.keyboard.press('Escape');

  await trigger.click();
  await expect(dialog.locator('.key-badge')).toHaveText('D Minor');
  await expect(dialog.locator('.harmony-pad').first()).toContainText('Dm9');
  await page.keyboard.press('Escape');

  // Verify slot & seed preservation and reload persistence.
  await article.getByRole('button', { name: 'Chords slot 2' }).click();
  await article.getByText('Output & advanced').click();
  const seedBefore = await article.getByLabel('Seed', { exact: true }).inputValue();
  await trigger.click();
  await quality.selectOption({ label: '7th' });
  await duration.fill('8');
  await duration.dispatchEvent('change');
  await strum.fill('60');
  await strum.dispatchEvent('change');
  await page.keyboard.press('Escape');
  await expect(article.getByRole('button', { name: 'Chords slot 2' })).toHaveAttribute('aria-pressed', 'true');
  await expect(article.getByLabel('Seed', { exact: true })).toHaveValue(seedBefore);

  // Polyphonic SMF Type 1 MIDI export from Chords module menu.
  await article.getByLabel('Chords actions').click();
  const downloadPromise = page.waitForEvent('download');
  await article.getByRole('button', { name: 'Export MIDI' }).click();
  const download = await downloadPromise;
  const smfBytes = await readFile((await download.path())!);
  expect(Buffer.from(smfBytes.subarray(0, 4)).toString('ascii')).toBe('MThd');
  expect(smfBytes.length).toBeGreaterThan(60);

  // Wait for debounced autosave, reload, and verify persistence.
  await page.waitForTimeout(700);
  await page.reload();
  const reloaded = await openOrbit(page, 'chords', 0);
  await expect(reloaded.dialog.getByLabel('Quality', { exact: true })).toHaveValue('1');
  await expect(reloaded.dialog.getByLabel('Duration', { exact: true })).toHaveValue('8');
  await expect(reloaded.dialog.getByLabel('Strum', { exact: true })).toHaveValue('60');
});

test('Chords Orbit edits propagate live to Arp (Follow chords) and Piano harmony source', async ({ page }) => {
  await page.goto('/');
  await ensureModule(page, 'chords', 0);
  await ensureModule(page, 'arp', 0);
  const pianoArticle = await ensureModule(page, 'piano', 0);

  // Open Chords Orbit: context badge announces both downstream consumers.
  const chordsOrbit = await openOrbit(page, 'chords', 0);
  await expect(chordsOrbit.dialog.locator('.context-badge')).toHaveText('Feeds Arp & Piano');

  // Change Chords quality from Triad (3 voices) to 9th (5 voices).
  await chordsOrbit.dialog.getByLabel('Quality', { exact: true }).selectOption({ label: '9th' });
  await chordsOrbit.dialog.getByLabel('Duration', { exact: true }).fill('8');
  await chordsOrbit.dialog.getByLabel('Duration', { exact: true }).dispatchEvent('change');
  await page.keyboard.press('Escape');

  // Open Arp Orbit: verify it follows Chords and reflects the 9th chord tones.
  const arpOrbit = await openOrbit(page, 'arp', 0);
  await expect(arpOrbit.dialog.locator('.context-badge')).toContainText('Following Chords');
  const arpNotesWith9th = await arpOrbit.dialog.locator('.melody-pad.hit .note-label').allTextContents();
  await page.keyboard.press('Escape');

  // Switch Chords quality to Sus 2 and verify Arp's generated notes update accordingly.
  await chordsOrbit.trigger.click();
  await chordsOrbit.dialog.getByLabel('Quality', { exact: true }).selectOption({ label: 'Sus 2' });
  await page.keyboard.press('Escape');

  await arpOrbit.trigger.click();
  const arpNotesWithSus2 = await arpOrbit.dialog.locator('.melody-pad.hit .note-label').allTextContents();
  expect(arpNotesWithSus2).not.toEqual(arpNotesWith9th);
  await page.keyboard.press('Escape');

  // Switch Chords back to 9th and stamp the chord in Piano Roll: 5 notes stamped!
  await chordsOrbit.trigger.click();
  await chordsOrbit.dialog.getByLabel('Quality', { exact: true }).selectOption({ label: '9th' });
  await page.keyboard.press('Escape');

  const pianoExpand = pianoArticle.getByRole('button', { name: /^Expand / });
  if (await pianoExpand.isVisible()) await pianoExpand.click();
  await pianoArticle.getByRole('button', { name: 'Stamp chord' }).click();
  await expect(pianoArticle.locator('.piano-note')).toHaveCount(5);
});

test('Chords Orbit supports playhead pause/stop, reduced motion, multiple instances, touch, responsive viewports and axe', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const first = await openOrbit(page, 'chords', 0);

  // Play, Pause, Stop.
  await first.dialog.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(first.dialog.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(first.dialog.locator('.hand').first()).toHaveAttribute('opacity', '1');
  await first.dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(first.dialog.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await first.dialog.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(first.dialog.locator('.hand').first()).toHaveAttribute('opacity', '0');

  // Axe accessibility check on open Chords Orbit dialog.
  const axeResults = await new AxeBuilder({ page }).include('dialog.orbit').analyze();
  expect(axeResults.violations).toEqual([]);

  // Responsive layout checks at 320, 375, 800, 1440 px: no horizontal overflow and square wheel.
  for (const width of [320, 375, 800, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    const metrics = await first.dialog.evaluate((el) => {
      const wheel = el.querySelector('.wheel')!.getBoundingClientRect();
      return {
        overflow: el.scrollWidth - el.clientWidth,
        wheelWidth: Math.round(wheel.width),
        wheelHeight: Math.round(wheel.height),
      };
    });
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.wheelWidth - metrics.wheelHeight)).toBeLessThanOrEqual(2);
  }
  await page.keyboard.press('Escape');

  // Second independent Chords instance.
  await page.setViewportSize({ width: 1280, height: 820 });
  const second = await openOrbit(page, 'chords', 1);
  await second.dialog.getByLabel('Chords', { exact: true }).fill('2');
  await second.dialog.getByLabel('Chords', { exact: true }).dispatchEvent('change');
  await expect(second.dialog.locator('.count-label')).toHaveText('2 chords');
  await page.keyboard.press('Escape');

  await first.trigger.click();
  await expect(first.dialog.locator('.count-label')).toHaveText('4 chords');
});

test('Chords Orbit handles emulated touch selection at 375 px', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 780 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto('/');
  const { dialog } = await openOrbit(page, 'chords', 0);
  const secondPad = dialog.locator('.harmony-pad').nth(1);
  await secondPad.tap();
  await expect(secondPad).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('region', { name: 'Chord inspector' })).toContainText('Step 17');
  await context.close();
});
