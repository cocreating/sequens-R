import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 375, height: 667 } });

test('Resonator plays, mutates, shapes its physical model, shares, and restores on mobile', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  await page.goto('/');

  await page.getByRole('button', { name: 'Add Module', exact: true }).click();
  await page.locator('.module-choice[data-module-type="resonator"]').click();
  await expect(page.getByText('Resonator added')).toBeVisible();
  const resonator = page.locator('article').filter({ has: page.getByRole('textbox', { name: 'resonator module name' }) });

  await resonator.getByLabel('Style', { exact: true }).selectOption({ label: 'Chime' });
  await resonator.getByLabel('Density').fill('60');
  await resonator.getByLabel('Gate').fill('55');
  await resonator.getByRole('button', { name: /Mutate Resonator, level 2/u }).click();
  await expect(resonator.getByRole('button', { name: 'Revert' })).toBeEnabled();

  await resonator.locator('.sound-panel > summary').click();
  await resonator.getByLabel('Preset').selectOption({ label: 'Temple Bell' });
  await expect(resonator.getByRole('group', { name: 'Material' }).getByRole('button', { name: 'Bell' })).toHaveAttribute('aria-pressed', 'true');
  await resonator.getByRole('group', { name: 'Exciter' }).getByRole('button', { name: 'Bow' }).click();
  await resonator.getByLabel('Sympathy').fill('64');

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('Transport playing')).toBeVisible();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText(/Patch link copied/u)).toBeVisible();
  const sharedUrl = page.url();

  const recipient = await context.newPage();
  await recipient.goto(sharedUrl);
  const restored = recipient.locator('article').filter({ has: recipient.getByRole('textbox', { name: 'resonator module name' }) });
  await expect(restored.getByLabel('Style', { exact: true })).toHaveValue('2');
  await restored.locator('.sound-panel > summary').click();
  await expect(restored.getByRole('group', { name: 'Material' }).getByRole('button', { name: 'Bell' })).toHaveAttribute('aria-pressed', 'true');
  await expect(restored.getByRole('group', { name: 'Exciter' }).getByRole('button', { name: 'Bow' })).toHaveAttribute('aria-pressed', 'true');

  const results = await new AxeBuilder({ page: recipient }).analyze();
  expect(results.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([]);
  expect(await recipient.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(pageErrors).toEqual([]);
});
