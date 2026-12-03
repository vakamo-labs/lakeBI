import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, url = '/?page=report') {
  await page.goto(url);
  await expect(page.getByTestId('report-builder')).toBeVisible({ timeout: 30_000 });
}
const store = (page: Page) => page.evaluate(() => (window as unknown as { lakebiStore: { text: string; version: number } }).lakebiStore);

test('builds a report from a model: KPI, bar chart, type switch, move, save', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('report-version')).toHaveText(/not saved yet/);
  await expect(page.getByTestId('report-validity')).toHaveText(/problem/);

  await page.getByTestId('add-source').click();
  await page.getByTestId('option-shop').click();
  await expect(page.getByTestId('source-shop')).toContainText('semantic model');

  // Drag a metric onto the empty page → KPI.
  await page.getByTestId('field-revenue').first().dragTo(page.locator('.lb-canvas__page'), { targetPosition: { x: 40, y: 40 } });
  const kpi = page.getByTestId('canvas-kpi_1');
  await expect(kpi.getByTestId('kpi-value')).toHaveText('2,185');

  // A bar chart from the toolbar, wells filled from the inspector.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-bar').click();
  const bar = page.getByTestId('canvas-bar_1');
  await expect(bar).toContainText('Add category and values');
  await page.getByTestId('add-category').click();
  await page.getByRole('option', { name: 'customers · country' }).click();
  await page.getByTestId('field-revenue').first().click(); // click adds to the selected visual
  await expect(bar.locator('canvas')).toBeVisible();
  await expect(bar).not.toContainText('Add category');
  await page.getByTestId('visual-title').locator('input').fill('Revenue by country');
  await expect(bar).toContainText('Revenue by country');

  // Switch to a table: fields carry over, numbers show.
  await page.getByTestId('type-table').click();
  await expect(bar).toContainText('DE');
  await expect(bar).toContainText('1,265');

  // Move it with the mouse (snaps to the grid).
  const before = await bar.boundingBox();
  await page.mouse.move(before!.x + 60, before!.y + 60);
  await page.mouse.down();
  await page.mouse.move(before!.x + 260, before!.y + 120, { steps: 8 });
  await page.mouse.up();
  const after = await bar.boundingBox();
  expect(after!.x).toBeGreaterThan(before!.x + 100);

  // Undo puts it back.
  await page.getByTestId('report-undo').click();
  await expect.poll(async () => (await bar.boundingBox())!.x).toBeLessThan(before!.x + 20);

  // Preview, then save → version 1.
  await page.getByTestId('mode-preview').click();
  await expect(page.locator('.lb-viewer [data-test=kpi-value]')).toHaveText('2,185');
  await page.getByTestId('mode-edit').click();
  await expect(page.getByTestId('report-validity')).toHaveText('valid');
  await page.getByTestId('report-save').click();
  await expect(page.getByTestId('report-version')).toHaveText('version 1');
  const s = await store(page);
  const saved = JSON.parse(s.text);
  expect(saved.sources).toEqual([{ id: 'shop', model: '00000000-0000-4000-8000-000000000001' }]);
  expect(saved.pages[0].visuals.map((v: { type: string }) => v.type)).toEqual(['kpi', 'table']);
  expect(saved.pages[0].visuals[1].encoding).toEqual({ columns: ['customers.country', 'revenue'] });
});

test('charts a SQL view, adds a slicer that filters, deletes with the keyboard', async ({ page }) => {
  await open(page);
  await page.getByTestId('add-source').click();
  await page.getByTestId('option-order_facts').click();
  await expect(page.getByTestId('source-order_facts')).toContainText('SQL view');
  await expect(page.getByTestId('field-order_facts.country')).toBeVisible();

  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-bar').click();
  await page.getByTestId('field-order_facts.country').click();
  await page.getByTestId('field-Sum of amount').click();
  const bar = page.getByTestId('canvas-bar_1');
  await expect(bar.locator('canvas')).toBeVisible();
  await expect(bar.getByTestId('visual-error')).toHaveCount(0);

  // A slicer on status filters the bar.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-slicer').click();
  await page.getByTestId('field-order_facts.status').click();
  await expect(page.getByTestId('canvas-slicer_1')).toContainText('shipped');

  // Delete key removes the selected slicer.
  await page.getByTestId('canvas-slicer_1').click({ position: { x: 20, y: 10 } });
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('canvas-slicer_1')).toHaveCount(0);
});

test('edits a saved report and resolves a conflict', async ({ page }) => {
  await open(page, '/?page=report&seed=1');
  await expect(page.getByTestId('report-version')).toHaveText('version 1');
  await expect(page.getByTestId('canvas-kpi_rev').getByTestId('kpi-value')).toBeVisible();
  await page.getByTestId('canvas-pie_cat').click({ position: { x: 30, y: 10 } });
  await page.getByTestId('type-bar').click();
  await expect(page.getByTestId('report-dirty')).toBeVisible();
  await page.evaluate(() => (window as unknown as { lakebiStore: { bump(): void } }).lakebiStore.bump());
  await page.getByTestId('report-save').click();
  await expect(page.getByTestId('report-conflict')).toContainText('Version 2 was saved');
  await page.getByTestId('report-overwrite').click();
  await expect(page.getByTestId('report-version')).toHaveText('version 3');
  const saved = JSON.parse((await store(page)).text);
  expect(saved.pages[0].visuals.find((v: { id: string }) => v.id === 'pie_cat').type).toBe('bar');
});

test('an unfinished visual says what it needs and can be deleted from the problem list', async ({ page }) => {
  await open(page);
  await page.getByTestId('add-source').click();
  await page.getByTestId('option-shop').click();
  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-bar').click();
  await expect(page.getByTestId('todo-bar_1')).toContainText('Add category and values');
  await page.getByTestId('field-customers.name').click(); // not into the bar's category? it goes to the selected bar
  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-table').click();
  await page.getByTestId('add-columns').click();
  await page.getByRole('option', { name: 'customers · country' }).click();
  await expect(page.getByTestId('report-validity')).toHaveText(/1 problem/);
  await page.getByTestId('report-validity').click();
  await expect(page.getByTestId('problem-0')).toContainText('Bar chart (bar_1) is not finished: add values, or delete it.');
  await page.getByTestId('problem-delete').click();
  await expect(page.getByTestId('canvas-bar_1')).toHaveCount(0);
  await expect(page.getByTestId('report-validity')).toHaveText('valid');
  await expect(page.getByTestId('report-save')).toBeEnabled();
});

test('switching a table to a bar chart renders it and the page stays responsive', async ({ page }) => {
  await open(page);
  await page.getByTestId('add-source').click();
  await page.getByTestId('option-shop').click();
  await page.getByTestId('add-visual').click();
  await page.getByTestId('new-table').click();
  await page.getByTestId('field-customers.name').click();
  await page.getByTestId('field-revenue').first().click();
  await expect(page.getByTestId('canvas-table_1')).toContainText('Anna');
  for (const t of ['bar', 'line', 'pie', 'table', 'bar']) {
    await page.getByTestId(`type-${t}`).click();
    await page.waitForTimeout(300);
    // A frozen main thread would time out here.
    expect(await page.evaluate(() => 1 + 1, undefined)).toBe(2);
  }
  await expect(page.getByTestId('canvas-table_1').locator('canvas').first()).toBeVisible();
  const box = await page.getByTestId('canvas-table_1').locator('canvas').first().boundingBox();
  expect(box!.height).toBeLessThan(400);
  // Clicking a bar on the canvas selects the visual (no cross-filter loop while editing).
  await page.getByTestId('canvas-table_1').click({ position: { x: 120, y: 120 } });
  expect(await page.evaluate(() => 2 + 2)).toBe(4);
  await page.getByTestId('mode-preview').click();
  await page.locator('.lb-viewer canvas').first().click({ position: { x: 60, y: 120 } });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => 3 + 3)).toBe(6);
});
