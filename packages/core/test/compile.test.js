import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initCore, validateOssie, compileQuery, compileViewQuery, visualQuery, expandView } from '../index.js';

const root = new URL('../../../', import.meta.url);
await initCore(readFileSync(new URL('packages/core/dist/lakebi_core_bg.wasm', root)));
const { model } = await validateOssie(readFileSync(new URL('testdata/golden/shop/model.ossie.yaml', root), 'utf8'));

test('compileQuery returns SQL, columns and tables', async () => {
  const r = await compileQuery(model, { dimensions: ['customers.country'], measures: ['revenue'] }, {
    relations: { 'shop.main.orders': '"lk"."main"."orders"' },
  });
  assert.equal(r.error, undefined);
  assert.match(r.ok.sql, /"lk"\."main"\."orders" AS "orders"/);
  assert.deepEqual(r.ok.columns.map((c) => [c.name, c.role]), [['d0', 'dimension'], ['m0', 'measure']]);
  assert.deepEqual(r.ok.tables.map((t) => t.dataset), ['customers', 'order_lines', 'orders']);
});

test('compile errors are data', async () => {
  const r = await compileQuery(model, { dimensions: ['products.category'], measures: ['customers.customer_count'] });
  assert.equal(r.ok, undefined);
  assert.equal(r.error.code, 'compile.no_path');
});

test('visualQuery maps encoding to wells', async () => {
  const v = { id: 'b', type: 'bar', source: 's', position: { x: 0, y: 0, w: 10, h: 10 },
    encoding: { category: 'customers.country', value: ['revenue'] } };
  const r = await visualQuery(v, [{ field: 'customers.country', op: 'in', values: ['DE'] }], model);
  assert.deepEqual(r.ok.wells, [{ well: 'category', column: 'd0' }, { well: 'value', column: 'm0' }]);
  assert.equal(r.ok.query.filters.length, 1);
  const text = await visualQuery({ id: 't', type: 'text', position: {}, text: 'hi' });
  assert.equal(text.ok, null);
});

test('view expansion feeds the view compiler', async () => {
  const ex = await expandView('SELECT country, amount FROM orders', { defaultNamespace: ['sales'], alias: 'lk' });
  assert.deepEqual(ex.ok.tables, [['sales', 'orders']]);
  const r = await compileViewQuery('top', ex.ok.sql, { dimensions: ['top.country'], measures: [{ agg: 'sum', column: 'top.amount' }] });
  assert.match(r.ok.sql, /FROM \(SELECT country, amount FROM "lk"\."sales"\."orders"\) AS "top"/);
  assert.equal((await expandView('DROP TABLE x', { alias: 'lk' })).error.code, 'view.not_a_query');
});
