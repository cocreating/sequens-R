import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const width of [1440, 360]) {
  test(`tempo controls remain usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const trigger = page.getByRole('button', { name: /^Tempo \d+ BPM$/u });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Tempo', exact: true });
    const input = panel.getByRole('spinbutton');
    await input.fill('120');
    await input.press('Enter');
    await panel.getByRole('button', { name: 'Increase BPM' }).click();
    await expect(input).toHaveValue('121');
    await panel.getByRole('button', { name: 'Decrease BPM' }).click();
    await panel.getByRole('button', { name: 'Half tempo' }).click();
    await expect(input).toHaveValue('60');
    await panel.getByRole('button', { name: 'Double tempo' }).click();
    await expect(input).toHaveValue('120');
    await input.fill('');
    await input.press('Tab');
    await expect(input).toHaveValue('120');
    await input.fill('999');
    await input.press('Enter');
    await expect(input).toHaveValue('300');
    await expect(panel.getByRole('button', { name: 'Increase BPM' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Double tempo' })).toBeDisabled();
    await input.fill('10');
    await input.press('Tab');
    await expect(input).toHaveValue('20');
    await expect(panel.getByRole('button', { name: 'Decrease BPM' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Half tempo' })).toBeDisabled();
    await input.fill('120');
    await input.press('Enter');
    await panel.getByRole('button', { name: 'Tap tempo', exact: true }).click();
    await expect(page.getByText('Tap tempo · tap again')).toBeVisible();
    const bounds = await panel.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const a11y = await new AxeBuilder({ page }).include('#tempo-controls').analyze();
    expect(a11y.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
    await panel.screenshot({ path: `output/playwright/tempo-${width}.png` });
    await page.keyboard.press('Escape');
    await expect(panel).not.toBeVisible();
    await expect(trigger).toBeFocused();
  });
}
