import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initCore, versions, validateOssie, validateReport } from '../index.js';

const root = new URL('../../../', import.meta.url);
await initCore(readFileSync(new URL('packages/core/dist/lakebi_core_bg.wasm', root)));

test('versions', async () => {
  const pkg = JSON.parse(readFileSync(new URL('packages/core/package.json', root), 'utf8'));
  assert.deepEqual(await versions(), { core: pkg.version, ossie: '0.3.0.dev0', reportSchema: 1 });
});

test('valid Ossie model', async () => {
  const r = await validateOssie(readFileSync(new URL('testdata/ossie/examples/tpcds_semantic_model.yaml', root), 'utf8'));
  assert.equal(r.diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.ok(r.model.datasets.length > 3);
});

test('located Ossie error', async () => {
  const r = await validateOssie('version: "0.3.0.dev0"\nname: m\ndatasets:\n  - name: a\n    source: t\n    colour: red\n');
  assert.equal(r.model, undefined);
  assert.deepEqual([r.diagnostics[0].code, r.diagnostics[0].line, r.diagnostics[0].path], ['ossie.schema', 6, '/datasets/0/colour']);
});

test('report example valid; broken report located', async () => {
  const src = readFileSync(new URL('schema/examples/sales-overview.json', root), 'utf8');
  assert.equal((await validateReport(src)).diagnostics.length, 0);
  const bad = await validateReport(src.replace('"schemaVersion": 1', '"schemaVersion": 7'));
  assert.equal(bad.diagnostics[0].code, 'report.schema');
  assert.ok(bad.diagnostics[0].line >= 1);
});

test('validation is fast enough for keystrokes', async () => {
  const src = readFileSync(new URL('testdata/ossie/examples/tpcds_semantic_model.yaml', root), 'utf8');
  const t = performance.now();
  for (let i = 0; i < 50; i++) await validateOssie(src);
  const ms = (performance.now() - t) / 50;
  console.log(`validateOssie(tpcds, ${src.length} B): ${ms.toFixed(2)} ms`);
  assert.ok(ms < 20);
});
