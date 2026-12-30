import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openInstrumentOrbit(page: Page, type: 'resonator' | 'drone', instanceIndex = 0) {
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
  const trigger = article.locator('.open-orbit');
  await trigger.click();
  const dialog = page.locator('dialog.orbit');
  await expect(dialog).toBeVisible();
  return { article, trigger, dialog };
}

test('Resonator Orbit works with stopped playback, distinguishes musical gate from synthesis tail, shows overlap, wrap, multiple instances and reload', async ({ page }) => {
  await page.goto('/');
  const { article, trigger, dialog } = await openInstrumentOrbit(page, 'resonator', 0);

  // Stopped playback: playhead hidden, legal operations only (no rhythmic MIDI, no Solo, no Rotate).
  await expect(dialog.locator('.hand').first()).toHaveAttribute('opacity', '0');
  await expect(dialog.getByText('Import MIDI')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Solo / })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Rotate / })).toHaveCount(0);
  await expect(dialog.locator('.count-label')).toHaveText(/^\d+ excitations?$/);

  // Verify real Resonator generator controls and schema bounds.
  const style = dialog.getByLabel('Style', { exact: true });
  const steps = dialog.getByLabel('Steps', { exact: true });
  const density = dialog.getByLabel('Density', { exact: true });
  const octave = dialog.getByLabel('Octave', { exact: true });
  const range = dialog.getByLabel('Range', { exact: true });
  const gate = dialog.getByLabel('Gate', { exact: true });
  const dynamics = dialog.getByLabel('Dynamics', { exact: true });
  await expect(style.locator('option')).toHaveCount(4);
  await expect(steps).toHaveAttribute('min', '8');
  await expect(steps).toHaveAttribute('max', '64');
  await expect(steps).toHaveAttribute('step', '8');
  await expect(density).toHaveAttribute('min', '0');
  await expect(density).toHaveAttribute('max', '100');
  await expect(octave).toHaveAttribute('min', '2');
  await expect(octave).toHaveAttribute('max', '6');
  await expect(range).toHaveAttribute('min', '1');
  await expect(range).toHaveAttribute('max', '3');
  await expect(gate).toHaveAttribute('min', '10');
  await expect(gate).toHaveAttribute('max', '100');
  await expect(dynamics).toHaveAttribute('min', '0');
  await expect(dynamics).toHaveAttribute('max', '100');

  // Switch to Strum with high density to produce overlapping voices and wrapped synthesis tails.
  await style.selectOption({ label: 'Strum' });
  await density.fill('85');
  await density.dispatchEvent('change');
  await gate.fill('80');
  await gate.dispatchEvent('change');

  // Musical gate arcs (.melody-arc) and distinct synthesis ring tail arcs (.melody-tail) both render.
  expect(await dialog.locator('.melody-arc').count()).toBeGreaterThan(2);
  expect(await dialog.locator('.melody-tail').count()).toBeGreaterThan(2);
  expect(await dialog.locator('.melody-tail[data-tail-wraps="true"]').count()).toBeGreaterThan(0);

  // Inspector distinguishes musical Gate from Synthesis tail and shows overlapping voices.
  const inspector = dialog.getByRole('region', { name: 'Note inspector' });
  await expect(inspector).toContainText(/Gate \d/);
  await expect(inspector).toContainText('Synthesis tail');
  await expect(inspector).toContainText(/Ring ~\d/);
  await expect(dialog.locator('.articulation-summary')).toContainText(/Max (?:[3-9]|[1-9]\d+) voices/);

  // Selecting an overlapping excitation updates the inspector with overlap badge.
  const targets = dialog.locator('.melody-target');
  await targets.nth(2).click();
  await expect(targets.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector).toContainText(/Overlap ×(?:[2-9]|[1-9]\d+)/);

  // Extremes: 8 steps, 64 steps, and density=0 anchor.
  await steps.fill('8');
  await steps.dispatchEvent('change');
  await expect(dialog.locator('.melody-pad')).toHaveCount(8);

  await steps.fill('64');
  await steps.dispatchEvent('change');
  await expect(dialog.locator('.melody-pad')).toHaveCount(64);

  await style.selectOption({ label: 'Rain' });
  await density.fill('0');
  await density.dispatchEvent('change');
  await expect(dialog.locator('.count-label')).toHaveText('1 excitation');

  // Undo restores density=85; Redo restores 1 excitation; Undo again.
  await dialog.getByLabel('Undo', { exact: true }).click();
  await expect(dialog.locator('.count-label')).not.toHaveText('1 excitation');
  await dialog.getByLabel('Redo', { exact: true }).click();
  await expect(dialog.locator('.count-label')).toHaveText('1 excitation');
  await dialog.getByLabel('Undo', { exact: true }).click();

  // Escape closes Orbit and restores focus to trigger.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Changing Resonator sound preset updates synthesis tail declaratively without altering musical notes.
  await article.locator('.sound-panel > summary').click();
  await article.getByLabel('Preset').selectOption({ label: 'Glass Bowl' });
  await trigger.click();
  await expect(dialog.locator('.context-badge')).toHaveText('Strike / Glass');
  await expect(dialog.getByRole('region', { name: 'Note inspector' })).toContainText('Strike / Glass');
  await page.keyboard.press('Escape');

  // Add a second independent Resonator instance.
  const second = await openInstrumentOrbit(page, 'resonator', 1);
  await second.dialog.getByLabel('Style', { exact: true }).selectOption({ label: 'Pulse' });
  await second.dialog.getByLabel('Steps', { exact: true }).fill('16');
  await second.dialog.getByLabel('Steps', { exact: true }).dispatchEvent('change');
  await expect(second.dialog.locator('.melody-pad')).toHaveCount(16);
  await page.keyboard.press('Escape');

  // Reopen first Resonator and verify independence + reload persistence.
  await page.waitForTimeout(700);
  await page.reload();
  const reloadedFirst = await openInstrumentOrbit(page, 'resonator', 0);
  await expect(reloadedFirst.dialog.getByLabel('Steps', { exact: true })).toHaveValue('64');
  await page.keyboard.press('Escape');
  const reloadedSecond = await openInstrumentOrbit(page, 'resonator', 1);
  await expect(reloadedSecond.dialog.getByLabel('Steps', { exact: true })).toHaveValue('16');
});

test.describe('Resonator musical availability without WASM audio', () => {
  test.use({ serviceWorkers: 'block' });

  test('keeps Resonator Orbit editing and MIDI export fully functional when the WASM kernel cannot load', async ({ page }) => {
    await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
    await page.route('**/resonator-*.wasm', (route) => route.abort());
    await page.goto('/');

    const { article, dialog } = await openInstrumentOrbit(page, 'resonator', 0);

    // Start playback inside Orbit -> WASM fails to load, alert explains silence, musical UI stays active.
    await dialog.locator('.listen').click();
    await expect(dialog.locator('[role="alert"]')).toContainText('Resonator modules are silent');
    await expect(dialog.locator('.context-badge')).toHaveText('WASM audio unavailable · Musical & MIDI active');

    // Musical controls, selection, undo/redo still work without WASM.
    await dialog.getByLabel('Style', { exact: true }).selectOption({ label: 'Chime' });
    await dialog.getByLabel('Steps', { exact: true }).fill('48');
    await dialog.getByLabel('Steps', { exact: true }).dispatchEvent('change');
    await expect(dialog.locator('.melody-pad')).toHaveCount(48);
    expect(await dialog.locator('.melody-target').count()).toBeGreaterThan(0);

    await dialog.getByLabel('Undo', { exact: true }).click();
    await expect(dialog.locator('.melody-pad')).toHaveCount(32);
    await dialog.getByLabel('Redo', { exact: true }).click();
    await expect(dialog.locator('.melody-pad')).toHaveCount(48);

    await dialog.getByLabel('Stop', { exact: true }).click();
    await page.keyboard.press('Escape');

    // Diagnostics confirms unavailable WASM, and SMF MIDI export still produces valid non-empty bytes.
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    await page.getByText('Diagnostics', { exact: true }).click();
    await expect(page.getByTestId('wasm-status')).toHaveText('Unavailable: Resonator');
    await page.keyboard.press('Escape');

    await article.getByLabel('Resonator actions').click();
    const downloadPromise = page.waitForEvent('download');
    await article.getByRole('button', { name: 'Export MIDI' }).click();
    const download = await downloadPromise;
    const smfBytes = await readFile(await download.path());
    expect(smfBytes.subarray(0, 4).toString('ascii')).toBe('MThd');
    expect(smfBytes.byteLength).toBeGreaterThan(40);
  });
});

test('Drone Orbit renders a continuous field without invented attacks, handles 8-bar long drones, wrap, solo, playhead and multiple instances', async ({ page }) => {
  await page.goto('/');
  const { trigger, dialog } = await openInstrumentOrbit(page, 'drone', 0);

  // Stopped playback: playhead hidden, continuous rings rendered with zero percussive hit dots or step grids.
  await expect(dialog.locator('.hand').first()).toHaveAttribute('opacity', '0');
  await expect(dialog.locator('.field-ring')).toHaveCount(3);
  await expect(dialog.locator('.field-lane')).toHaveCount(3);
  await expect(dialog.locator('.dot')).toHaveCount(0);
  await expect(dialog.locator('.melody-pad')).toHaveCount(0);
  await expect(dialog.getByText('Import MIDI')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Solo Anchor' })).toBeVisible();

  // Verify real Drone generator controls and schema bounds.
  const field = dialog.getByLabel('Field', { exact: true });
  const cycle = dialog.getByLabel('Cycle', { exact: true });
  const voices = dialog.getByLabel('Voices', { exact: true });
  const register = dialog.getByLabel('Register', { exact: true });
  const spread = dialog.getByLabel('Spread', { exact: true });
  const changes = dialog.getByLabel('Changes', { exact: true });
  const tension = dialog.getByLabel('Tension', { exact: true });
  await expect(field.locator('option')).toHaveCount(6);
  await expect(cycle.locator('option')).toHaveCount(4);
  await expect(voices).toHaveAttribute('min', '2');
  await expect(voices).toHaveAttribute('max', '4');
  await expect(register).toHaveAttribute('min', '1');
  await expect(register).toHaveAttribute('max', '5');
  await expect(spread).toHaveAttribute('min', '0');
  await expect(spread).toHaveAttribute('max', '100');
  await expect(changes).toHaveAttribute('min', '0');
  await expect(changes).toHaveAttribute('max', '100');
  await expect(tension).toHaveAttribute('min', '0');
  await expect(tension).toHaveAttribute('max', '100');

  // Long 8-bar (128-step), 4-voice evolving drone with glides and loop-boundary transitions.
  await field.selectOption({ label: 'Wandering' });
  await cycle.selectOption({ label: '8 bars' });
  await voices.fill('4');
  await voices.dispatchEvent('change');
  await changes.fill('95');
  await changes.dispatchEvent('change');
  await tension.fill('65');
  await tension.dispatchEvent('change');

  await expect(dialog.locator('.field-ring')).toHaveCount(4);
  await expect(dialog.locator('.field-lane')).toHaveCount(4);
  await expect(dialog.locator('.context-badge')).toContainText('8 bars (128 steps) · 4 voices');
  await expect(dialog.locator('svg text.major')).toHaveCount(8);
  expect(await dialog.locator('.field-seam').count()).toBeGreaterThan(0);

  // Inspector distinguishes musical span from synthesis envelope and lists the overlapping 4-voice stack.
  const inspector = dialog.getByRole('region', { name: 'Field inspector' });
  await expect(inspector).toContainText('Musical span 32 beats (128 st)');
  await expect(inspector).toContainText('Uninterrupted anchor');
  await expect(inspector).toContainText('Overlapping stack (4 voices)');
  await expect(inspector).toContainText('Synthesis envelope');
  await expect(inspector).toContainText('Continuous glide');

  // Select Voice 4 (lane 3), then shrink Voices 4 -> 2 to verify safe active-lane clamping without errors.
  await dialog.locator('.field-lane-name', { hasText: 'Voice 4' }).click();
  await expect(dialog.locator('.tools strong')).toHaveText('Voice 4');
  await voices.fill('2');
  await voices.dispatchEvent('change');
  await expect(dialog.locator('.field-ring')).toHaveCount(2);
  await expect(dialog.locator('.tools strong')).toHaveText('Voice 2');

  // Undo restores 4 voices.
  await dialog.getByLabel('Undo', { exact: true }).click();
  await expect(dialog.locator('.field-ring')).toHaveCount(4);

  // Select an upper-voice segment via keyboard/click and verify Solo + playhead (Play -> Pause -> Stop) under reduced motion.
  const upperTargets = dialog.locator('.field-target');
  expect(await upperTargets.count()).toBeGreaterThan(4);
  await upperTargets.last().focus();
  await upperTargets.last().press('Enter');
  await expect(upperTargets.last()).toHaveAttribute('aria-pressed', 'true');

  const soloBtn = dialog.getByRole('button', { name: /^Solo / });
  await soloBtn.click();
  await expect(soloBtn).toHaveAttribute('aria-pressed', 'true');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const hand = dialog.locator('.hand').first();
  await dialog.locator('.listen').click();
  await expect.poll(async () => await hand.getAttribute('opacity')).toBe('1');
  await expect.poll(async () => await hand.getAttribute('transform')).not.toBe('rotate(0)');
  await dialog.locator('.listen').click();
  const pausedTransform = await hand.getAttribute('transform');
  await page.waitForTimeout(150);
  expect(await hand.getAttribute('transform')).toBe(pausedTransform);
  await dialog.getByLabel('Stop', { exact: true }).click();
  await expect(hand).toHaveAttribute('opacity', '0');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Add a second independent Drone instance (1 bar, 2 voices, Cluster).
  const second = await openInstrumentOrbit(page, 'drone', 1);
  await second.dialog.getByLabel('Field', { exact: true }).selectOption({ label: 'Cluster' });
  await second.dialog.getByLabel('Cycle', { exact: true }).selectOption({ label: '1 bar' });
  await second.dialog.getByLabel('Voices', { exact: true }).fill('2');
  await second.dialog.getByLabel('Voices', { exact: true }).dispatchEvent('change');
  await expect(second.dialog.locator('.context-badge')).toContainText('Cluster · 1 bar (16 steps) · 2 voices');
  await page.keyboard.press('Escape');

  await page.waitForTimeout(700);
  await page.reload();
  const reloadedFirst = await openInstrumentOrbit(page, 'drone', 0);
  await expect(reloadedFirst.dialog.locator('.context-badge')).toContainText('Wandering · 8 bars (128 steps) · 4 voices');
  await page.keyboard.press('Escape');
  const reloadedSecond = await openInstrumentOrbit(page, 'drone', 1);
  await expect(reloadedSecond.dialog.locator('.context-badge')).toContainText('Cluster · 1 bar (16 steps) · 2 voices');
});

test('Resonator and Drone Orbit pass layout, square wheel, touch selection and axe accessibility at 320, 375, 800 and 1440 px', async ({ browser }) => {
  const viewports = [
    { width: 320, height: 640 },
    { width: 375, height: 667 },
    { width: 800, height: 760 },
    { width: 1440, height: 900 },
  ];

  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width <= 375 });
    const page = await context.newPage();
    const pageErrors: Error[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    await page.goto('/');

    for (const type of ['resonator', 'drone'] as const) {
      const { dialog } = await openInstrumentOrbit(page, type);
      const metrics = await dialog.evaluate((el) => {
        const wheel = el.querySelector('.wheel')?.getBoundingClientRect();
        return {
          docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          dialogOverflow: el.scrollWidth > el.clientWidth + 1,
          wheelWidth: wheel?.width ?? 0,
          wheelHeight: wheel?.height ?? 0,
        };
      });
      expect(metrics.docOverflow, `${type} doc overflow at ${viewport.width}px`).toBe(false);
      expect(metrics.dialogOverflow, `${type} dialog overflow at ${viewport.width}px`).toBe(false);
      expect(metrics.wheelWidth).toBeGreaterThan(180);
      expect(Math.abs(metrics.wheelWidth - metrics.wheelHeight)).toBeLessThan(2);

      if (viewport.width === 375) {
        const selector = type === 'resonator' ? '.melody-target' : '.field-target';
        const targets = dialog.locator(selector);
        if ((await targets.count()) > 1) {
          await targets.nth(1).tap();
          await expect(targets.nth(1)).toHaveAttribute('aria-pressed', 'true');
        }
      }

      const axe = await new AxeBuilder({ page }).analyze();
      expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')), `${type} axe at ${viewport.width}px`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }

    expect(pageErrors).toEqual([]);
    await context.close();
  }
});
