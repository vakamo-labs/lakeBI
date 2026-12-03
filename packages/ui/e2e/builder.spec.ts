import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('[data-test=model-editor], [data-test=sql-editor]')).toBeVisible({ timeout: 30_000 });
}

test('runs SQL, infers the view schema and creates the view', async ({ page }) => {
  await ready(page, '/?page=sql');
  await expect(page.getByTestId('view-save')).toBeDisabled();
  await page.getByTestId('view-sql').locator('.cm-content').fill('SELECT c.country, SUM(l.amount) AS revenue FROM order_lines l JOIN orders o USING (order_id) JOIN customers c USING (customer_id) GROUP BY 1 ORDER BY 2 DESC');
  await page.getByTestId('view-run').click();
  const res = page.getByTestId('view-result');
  await expect(res).toContainText('country');
  await expect(res).toContainText('decimal');
  await expect(res.locator('tbody tr')).not.toHaveCount(0);
  await page.getByTestId('view-name').locator('input').fill('revenue_by_country');
  await page.getByTestId('view-save').click();
  await expect(page.getByTestId('view-created')).toContainText('main.revenue_by_country');
  const views = await page.evaluate(() => (window as unknown as { lakebiStore: { views: Array<{ name: string; columns: Array<{ name: string; type: string }> }> } }).lakebiStore.views);
  expect(views[0].columns.map((c) => c.name)).toEqual(['country', 'revenue']);
  expect(views[0].columns[0].type).toBe('string');

  // Writes are refused before they reach the engine.
  await page.getByTestId('view-sql').locator('.cm-content').fill('DELETE FROM orders');
  await page.getByTestId('view-run').click();
  await expect(page.getByTestId('view-error')).toBeVisible();
});


test('use a table in the query: starts SELECT * when empty, adds the name otherwise', async ({ page }) => {
  await ready(page, '/?page=sql');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId('sql-editor')).toBeVisible({ timeout: 30_000 });
  const row = page.locator('.lbq__row--table', { hasText: 'orders' });
  await row.hover();
  await page.getByTestId('use-orders').click();
  await expect(page.getByTestId('view-sql').locator('.cm-content')).toContainText('SELECT *FROM ordersLIMIT 100');
  await page.getByTestId('view-run').click();
  await expect(page.getByTestId('view-result')).toContainText('order_date');
  // The draft survives a reload.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId('view-sql').locator('.cm-content')).toContainText('FROM orders', { timeout: 30_000 });
  await expect(page.getByTestId('draft-note')).toHaveText('Draft restored');
});
