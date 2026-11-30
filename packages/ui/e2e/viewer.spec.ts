// Viewer against DuckDB-WASM with the golden shop data (dev harness, today = 2024-07-15).
import { expect, test, type Page } from '@playwright/test';

const frame = (page: Page, id: string) => page.locator(`[data-visual="${id}"]`);
const kpi = (page: Page, id: string) => frame(page, id).locator('[data-test=kpi-value]');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(kpi(page, 'kpi_rev')).toHaveText('€1,375');
});

test('overview renders every visual with correct numbers', async ({ page }) => {
  await expect(page.locator('[data-test=visual-error]')).toHaveCount(0);
  await expect(frame(page, 'kpi_rev').locator('[data-test=kpi-delta]')).toContainText('159.4%');
  await expect(kpi(page, 'kpi_orders')).toHaveText('5');
  await expect(kpi(page, 'kpi_aov')).toHaveText('€218.50');
  await expect(frame(page, 'tbl_cust').getByRole('row').nth(1)).toContainText('Anna');
  await expect(frame(page, 'tbl_cust')).toContainText('Total');
  for (const id of ['bar_country', 'line_month', 'pie_cat', 'combo_month']) {
    await expect(frame(page, id).locator('canvas').first()).toBeVisible();
  }
});

test('clicking a table row cross-filters the other visuals', async ({ page }) => {
  await frame(page, 'tbl_cust').getByRole('cell', { name: 'Ben', exact: true }).click();
  await expect(page.locator('[data-test=cross-filter]')).toBeVisible();
  await expect(kpi(page, 'kpi_aov')).toHaveText('€207.50');
  await page.locator('[data-test=cross-filter] .v-chip__close').click();
  await expect(kpi(page, 'kpi_aov')).toHaveText('€218.50');
});

test('slicer selection filters the page', async ({ page }) => {
  await frame(page, 'slicer_country').locator('.v-field').click();
  await page.getByRole('option', { name: 'FR' }).click();
  await page.keyboard.press('Escape');
  await expect(kpi(page, 'kpi_aov')).toHaveText('€105.00');
});

test('details page: matrix subtotals and grand total', async ({ page }) => {
  await page.getByRole('tab', { name: 'Details' }).click();
  const m = frame(page, 'matrix');
  await expect(m.locator('[data-test=matrix-group]').first()).toContainText('730');
  await expect(m.locator('[data-test=matrix-total]')).toContainText('810');
  await expect(page.locator('[data-test=visual-error]')).toHaveCount(0);
});

test('no read access shows no-access on data visuals, text still renders', async ({ page }) => {
  await page.goto('/?deny=1');
  await expect(page.locator('[data-test=no-access]').first()).toBeVisible();
  await expect(page.locator('[data-test=no-access]')).toHaveCount(9);
  await expect(page.getByText('Shop overview').first()).toBeVisible();
});
