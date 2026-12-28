import { expect, test, type Page } from '@playwright/test';

async function openOrbit(page: Page, type: 'drums' | 'euclid') {
  await page.goto('/');
  if (type === 'euclid') {
    await page.getByRole('button', { name: 'Add Module', exact: true }).click();
    await page.locator('.module-choice[data-module-type="euclid"]').click();
  }
  const trigger = page.locator('article').filter({ has: page.getByLabel(type + ' module name') }).first().locator('.open-orbit');
  await trigger.click();
  const dialog = page.locator('dialog.orbit');
  await expect(dialog).toBeVisible();
  return { trigger, dialog };
}

test('Drums shares keyboard, drag, rotation and history with the circular targets', async ({ page }) => {
  const { trigger, dialog } = await openOrbit(page, 'drums');
  const targets = dialog.locator('.target');
  const first = targets.first();
  const pad = dialog.locator('.pad').first();
  const before = await pad.getAttribute('aria-pressed');
  await first.press('Space');
  await expect(pad).toHaveAttribute('aria-pressed', String(before !== 'true'));
  await dialog.getByLabel('Undo', { exact: true }).click();
  await expect(pad).toHaveAttribute('aria-pressed', before!);
  await dialog.getByLabel('Redo', { exact: true }).click();
  await expect(first).toHaveAttribute('aria-pressed', String(before !== 'true'));
  await first.press('Enter');
  await expect(first).toHaveAttribute('aria-pressed', before!);
  const state = () => targets.evaluateAll(nodes => nodes.map(node => node.ariaPressed));
  const original = await state();
  const from = original.indexOf('true');
  const to = original.indexOf('false');
  expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
  await targets.nth(from).dragTo(targets.nth(to));
  await expect(targets.nth(from)).toHaveAttribute('aria-pressed', 'false');
  await expect(targets.nth(to)).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('Undo', { exact: true }).click();
  expect(await state()).toEqual(original);
  await dialog.getByLabel('Rotate right').click();
  expect(await state()).toEqual([original.at(-1), ...original.slice(0, -1)]);
  await dialog.getByRole('button', { name: '32', exact: true }).click();
  await expect(targets).toHaveCount(32);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('Euclid keeps per-ring rotation, grouped resize, Solo and transport phase', async ({ page }) => {
  const { dialog, trigger } = await openOrbit(page, 'euclid');
  const names = dialog.locator('button.name');
  const slider = (name: string) => dialog.getByLabel(name, { exact: true });
  await expect(dialog.locator('.target')).toHaveCount(0);
  await slider('Solo Ring 1').click();
  await names.nth(2).click();
  await expect(slider('Solo Ring 3')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.quiet')).toHaveCount(2);
  await slider('Rotate left').click();
  await expect(slider('Rotation')).toHaveValue('8');
  await slider('Steps').press('Home');
  await expect(slider('Hits')).toHaveValue('2');
  await expect(slider('Rotation')).toHaveValue('0');
  await slider('Undo').click();
  await expect(slider('Steps')).toHaveValue('9');
  await expect(slider('Rotation')).toHaveValue('8');
  const hands = dialog.locator('.hand');
  const angles = () => hands.evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')));
  await expect(hands).toHaveCount(3);
  await dialog.locator('.listen').click();
  await expect.poll(async () => new Set(await angles()).size).toBe(3);
  await dialog.locator('.listen').click();
  await expect(dialog.locator('.listen')).toHaveText(/Play/i);
  const paused = await angles();
  await page.waitForTimeout(150);
  expect(await angles()).toEqual(paused);
  await slider('Stop').click();
  await expect(dialog.locator('.hand[opacity="0"]')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await trigger.click();
  await expect(slider('Solo Ring 1')).toHaveAttribute('aria-pressed', 'false');
});

test.describe('touch layout', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });
  for (const type of ['drums', 'euclid'] as const) {
    test(type + ' keeps the wheel and controls accessible at narrow widths', async ({ page }) => {
      const { dialog } = await openOrbit(page, type);
      if (type === 'drums') {
        const first = dialog.locator('.target').first();
        const original = await first.getAttribute('aria-pressed');
        await first.tap();
        await expect(first).toHaveAttribute('aria-pressed', String(original !== 'true'));
      } else {
        await dialog.locator('button.name').nth(1).tap();
        await expect(dialog.getByLabel('Steps', { exact: true })).toHaveValue('12');
      }
      for (const width of [320, 375, 800, 1440]) {
        await page.setViewportSize({ width, height: 720 });
        expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const box = (await dialog.locator('.wheel').boundingBox())!;
        expect(Math.abs(box.width - box.height)).toBeLessThan(1);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    });
  }
});
