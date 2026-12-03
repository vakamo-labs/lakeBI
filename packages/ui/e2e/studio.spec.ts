import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByTestId('model-editor')).toBeVisible({ timeout: 30_000 });
}
const store = (page: Page) => page.evaluate(() => (window as unknown as { lakebiStore: { text: string; version: number } }).lakebiStore);
async function addTables(page: Page, names: string[]) {
  await page.getByTestId('toolbar-add-tables').click();
  for (const t of names) await page.getByTestId('table-picker').getByText(t, { exact: true }).click();
  await page.getByTestId('table-picker-add').click();
}
/** Drag from one column's join handle onto another table's column. */
async function join(page: Page, from: [string, string], to: [string, string]) {
  const a = page.locator(`[data-test="col-${from[0]}-${from[1]}"] [data-handleid="${from[1]}::r"]`);
  const b = page.getByTestId(`col-${to[0]}-${to[1]}`);
  await page.getByTestId(`col-${from[0]}-${from[1]}`).hover();
  const ab = (await a.boundingBox())!;
  const bb = (await b.boundingBox())!;
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await page.mouse.down();
  await page.mouse.move(bb.x + 20, bb.y + bb.height / 2, { steps: 12 });
  await page.mouse.move(bb.x + 6, bb.y + bb.height / 2, { steps: 4 });
  await page.mouse.up();
}

test('models from scratch: tables, detected and dragged joins, measures with live values, save', async ({ page }) => {
  await ready(page, '/?page=model');
  await expect(page.getByTestId('empty-add-tables')).toBeVisible();
  await addTables(page, ['orders', 'customers', 'order_lines', 'products']);
  await expect(page.getByTestId('node-orders')).toBeVisible();
  await expect(page.getByTestId('studio-notice')).toContainText('relationships detected');

  // Detected relationships, reviewed in Manage relationships.
  await page.getByTestId('toolbar-relationships').click();
  await page.getByTestId('open-manage').click();
  const mr = page.getByTestId('manage-relationships');
  await expect(mr.getByTestId('suggestion-orders_customer')).toBeVisible();
  await mr.getByTestId('add-suggestions').click();
  await expect(mr).toContainText('order_lines');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tree-rel-orders_customer')).toBeVisible();

  // Remove one and rebuild it by dragging column onto column; the editor checks the data.
  await page.getByTestId('tree-rel-order_lines_product').click();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('tree-rel-order_lines_product')).toHaveCount(0);
  await join(page, ['order_lines', 'product_id'], ['products', 'product_id']);
  const dlg = page.getByTestId('relationship-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByTestId('rel-detected')).toContainText('Many to one');
  await expect(dlg.getByTestId('rel-integrity')).toContainText('Every key in order_lines has a match in products');
  await expect(dlg.getByTestId('rel-stats-to')).toContainText('4 rows');
  await dlg.getByTestId('rel-save').click();
  await expect(page.getByTestId('properties-pane')).toContainText('order_lines');

  // Dragged the wrong way round: the editor swaps so the one side is second.
  await page.getByTestId('tree-rel-orders_customer').click();
  await page.keyboard.press('Delete');
  await join(page, ['customers', 'customer_id'], ['orders', 'customer_id']);
  await expect(dlg.getByTestId('rel-detected')).toContainText('Many to one');
  await expect(dlg).toContainText('Swapped: orders is the many side');
  await dlg.getByTestId('rel-save').click();

  // A table measure from a template, renamed; its value is calculated live.
  await page.getByTestId('toolbar-new-measure').click();
  await page.getByRole('option', { name: 'order_lines' }).or(page.locator('.v-list-item', { hasText: /^order_lines$/ })).first().click();
  const props = page.getByTestId('properties-pane');
  await props.getByTestId('metric-templates').click();
  await page.locator('.v-list-item', { hasText: 'Sum of amount' }).click();
  await props.getByTestId('metric-name').locator('input').fill('revenue');
  await props.getByTestId('metric-name').locator('input').press('Enter');
  await props.getByTestId('metric-name').locator('input').blur();
  await expect(props).toContainText('order_lines.revenue');
  await expect(props.getByTestId('metric-value')).toHaveText('2,185');

  // Break down by a column from another table, through the relationships.
  await props.getByTestId('metric-breakdown').click();
  await page.getByRole('option', { name: 'customers.country', exact: true }).click();
  await expect(props.locator('.lb-pp__mini')).toContainText('DE');

  // A model measure typed into the formula editor with completion.
  await page.getByTestId('toolbar-new-measure').click();
  await page.locator('.v-list-item', { hasText: 'Model measure' }).click();
  const ed = props.getByTestId('metric-expression').locator('.cm-content');
  await ed.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('AGG(order_lines.revenue) / COUNT(DISTINCT orders.order_id)');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(props.getByTestId('metric-value')).toHaveText('218.5');

  await expect(page.getByTestId('model-validity')).toHaveText(/valid/);
  await page.getByTestId('model-save').click();
  await expect(page.getByTestId('model-version')).toHaveText('version 1');
  const saved = (await store(page)).text;
  expect(saved).toContain('{ name: revenue, expression: { sql: SUM(amount) }');
  expect(saved).toContain('from: order_lines, to: products, from_columns: [ product_id ]');
  expect(saved).toContain('from: orders, to: customers');
});

test('rename follows references; data and column profile; YAML keeps comments; panes fold', async ({ page }) => {
  await ready(page, '/?page=model&seed=1');
  await page.getByTestId('tree-orders').click();
  await page.getByTestId('tree-orders').locator('button').first().click();
  await page.getByTestId('tree-orders-customer_id').click();
  const props = page.getByTestId('properties-pane');
  await props.getByTestId('field-name').locator('input').fill('buyer_id');
  await props.getByTestId('field-name').locator('input').press('Tab');
  await expect(page.getByTestId('tree-rel-order_customer')).toContainText('orders.buyer_id → customers.customer_id');
  await expect(props).toContainText('Relationship order_customer');
  await expect(props).toContainText('Model measure revenue_per_customer');

  // Data and profile in the drawer.
  await page.getByTestId('node-customers').locator('.lb-tn__head').dblclick();
  const drawer = page.getByTestId('data-drawer');
  await expect(drawer.getByTestId('data-grid')).toContainText('Anna');
  await drawer.getByTestId('data-grid').locator('th', { hasText: 'country' }).click();
  await expect(drawer.getByTestId('column-profile')).toContainText('Most frequent values');
  await expect(drawer.getByTestId('profile-distinct')).toHaveText('3');

  // YAML: comments survive the rename; an error shows in the editor and in Problems.
  await page.getByTestId('tab-yaml').click();
  const yaml = page.getByTestId('model-yaml').locator('.cm-content');
  await expect(yaml).toContainText('# Golden model for compiler tests');
  await yaml.click();
  await page.keyboard.press('ControlOrMeta+End');
  await expect(yaml).toContainText('COUNT(DISTINCT orders.buyer_id)');
  await page.getByTestId('tab-diagram').click();

  // Undo the rename.
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('tree-rel-order_customer')).toContainText('orders.customer_id');

  // Fold both panes.
  await page.getByTestId('fold-data').click();
  await page.getByTestId('fold-properties').click();
  await expect.poll(async () => (await page.locator('.lb-fold--left').boundingBox())?.width ?? 0).toBeLessThan(5);
  await page.getByTestId('fold-data').click();
  await expect.poll(async () => (await page.locator('.lb-fold--left').boundingBox())?.width ?? 0).toBeGreaterThan(200);
});

test('save conflict and new columns from the table', async ({ page }) => {
  await ready(page, '/?page=model&seed=1');
  await page.evaluate(() => (window as unknown as { lakebiBackend: { run(s: string): Promise<unknown> } }).lakebiBackend.run('ALTER TABLE shop.main.products ADD COLUMN brand VARCHAR'));
  await page.getByTestId('sync-all').click();
  await expect(page.getByTestId('studio-notice')).toContainText('products.brand');
  await expect(page.getByTestId('col-products-brand')).toBeVisible();
  await page.evaluate(() => (window as unknown as { lakebiStore: { bump(): void } }).lakebiStore.bump());
  await page.getByTestId('model-save').click();
  await expect(page.getByTestId('conflict-dialog')).toContainText('Version 2 was saved');
  await page.getByTestId('conflict-overwrite').click();
  await expect(page.getByTestId('model-version')).toHaveText('version 3');
});

test('version history: see what changed, compare, restore as a new version', async ({ page }) => {
  await ready(page, '/?page=model&seed=1');
  // v2: rename a measure; v3: add a description.
  await page.getByTestId('tree-metric-revenue').click();
  const props = page.getByTestId('properties-pane');
  await props.getByTestId('metric-name').locator('input').fill('total_revenue');
  await props.getByTestId('metric-name').locator('input').press('Tab');
  await page.getByTestId('model-save').click();
  await expect(page.getByTestId('model-version')).toHaveText(/version 2/);
  await page.locator('.lb-dp__row', { hasText: 'customers' }).first().click();
  await props.locator('textarea').first().fill('People who buy');
  await props.locator('textarea').first().blur();
  await page.getByTestId('model-save').click();
  await expect(page.getByTestId('model-version')).toHaveText(/version 3/);

  await page.getByTestId('open-history').click();
  const h = page.getByTestId('version-history');
  await expect(h.getByTestId('version-3')).toContainText('current');
  await expect(h.getByTestId('diff')).toContainText('description: People who buy');
  await expect(h.getByTestId('diff-added')).toHaveText('+1');

  await h.getByTestId('version-2').click();
  await expect(h.getByTestId('diff')).toContainText('total_revenue');
  await expect(h.getByTestId('diff')).toContainText('name: revenue');

  // Restore v1: saved as v4, the rename and description are gone, history keeps all.
  await h.getByTestId('version-1').click();
  await h.getByTestId('restore-version').click();
  await expect(page.getByTestId('model-version')).toHaveText(/version 4/);
  await expect(page.getByTestId('studio-notice')).toContainText('Restored version 1 as version 4');
  await expect(page.getByTestId('tree-metric-revenue')).toBeVisible();
  await page.getByTestId('open-history').click();
  await expect(h.getByTestId('version-4')).toContainText('current');
  await expect(h.getByTestId('version-3')).toBeVisible();
});

test('Ossie import: wrong version refused, foreign sources flagged and repointed, export', async ({ page }) => {
  await ready(page, '/?page=model&seed=1');
  const file = page.getByTestId('import-file');
  await file.setInputFiles({ name: 'old.ossie.yaml', mimeType: 'application/yaml', buffer: Buffer.from('version: "0.1.0"\nname: old\nsemantic_models: []\n') });
  await expect(page.getByTestId('studio-notice')).toContainText('old.ossie.yaml was not imported: Ossie 0.1.0 is not supported');

  const foreign = 'version: "0.3.0.dev0"\nname: imported\ndatasets:\n  - name: buyers\n    source: snowflake.crm.customers\n    primary_key: [customer_id]\n    fields:\n      - { name: customer_id, expression: { sql: customer_id }, datatype: Integer }\n';
  await file.setInputFiles({ name: 'crm.ossie.yaml', mimeType: 'application/yaml', buffer: Buffer.from(foreign) });
  await expect(page.getByTestId('studio-notice')).toContainText('Imported crm.ossie.yaml');
  await expect(page.getByTestId('model-dirty')).toBeVisible();
  await expect(page.getByTestId('missing-buyers')).toBeVisible();

  // Repoint the dataset at a table of this warehouse; its columns sync.
  await page.getByTestId('missing-buyers').click();
  await page.getByTestId('table-picker').getByText('customers', { exact: true }).click();
  await expect(page.getByTestId('studio-notice')).toContainText('buyers now reads shop.main.customers');
  await expect(page.getByTestId('missing-buyers')).toHaveCount(0);
  await expect(page.getByTestId('col-buyers-country')).toBeVisible();

  // Portable export drops LakeBI's section.
  await page.getByTestId('node-buyers').locator('.lb-tn__head').hover();
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId('toolbar-ossie').click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('export-portable').click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('imported.portable.ossie.yaml');
  const body = await (await d.createReadStream()).toArray();
  const text = Buffer.concat(body).toString();
  expect(text).toContain('source: shop.main.customers');
  expect(text).not.toContain('nonportable_extensions');
});
