<template>
  <v-app>
    <v-main class="lb-dev">
      <div v-if="error" class="pa-4 text-error">{{ error }}</div>
      <template v-else-if="ready">
        <ModelEditor
          v-if="page === 'model'"
          :text="initial"
          name="shop_model"
          :version="store.version"
          :catalog="catalog!"
          :backend="backend!"
          :save="saveTo(store)"
          :load="async () => ({ text: store.text, version: store.version ?? 0 })"
          :history="historyOf(store)"
          :read-version="readVersionOf(store)"
          today="2024-07-15"
        />
        <ReportBuilder
          v-else-if="page === 'report'"
          :text="initialReport"
          name="Shop report"
          :version="store.version"
          :resolver="resolver"
          :backend="backend!"
          :list-sources="listSources"
          :history="historyOf(store)"
          :read-version="readVersionOf(store)"
          :save="saveTo(store)"
          :load="async () => ({ text: store.text, version: store.version ?? 0 })"
          today="2024-07-15"
        />
        <SqlViewEditor
          v-else
          :catalog="catalog!"
          :backend="backend!"
          alias="shop"
          :create-view="createView"
          :namespace="['main']"
        />
      </template>
      <div v-else class="pa-4">Loading DuckDB-WASM…</div>
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import { initCore, validateOssie } from '@lakebi/core';
import { ModelEditor, ReportBuilder, SqlViewEditor, type CatalogBrowser, type ExecutionBackend, type SourceOption, type SourceResolver, type ViewSpec } from '../src';
import { createDuckDbBackend } from './duckdb';
import { duckCatalog, historyOf, memoryStore, readVersionOf, saveTo } from './catalog';
import dataSql from '../../../testdata/golden/shop/data.sql?raw';
import modelYaml from '../../../testdata/golden/shop/model.ossie.yaml?raw';
import demo from './demo-report.json';

const params = new URLSearchParams(location.search);
const page = (['sql', 'report'].includes(params.get('page') ?? '') ? params.get('page') : 'model') as 'model' | 'sql' | 'report';
// ?seed=1 opens the golden shop model as saved version 1.
const store = memoryStore();
const initial = page === 'model' && params.get('seed') === '1' ? modelYaml : '';
const initialReport = page === 'report' && params.get('seed') === '1' ? JSON.stringify(demo) : '';
if (initial || initialReport) store.bump(initial || initialReport);

// Dev sources: the golden shop model and one SQL view over it.
const MODEL = '00000000-0000-4000-8000-000000000001';
const VIEW = '00000000-0000-4000-8000-000000000002';
const listSources = async (): Promise<SourceOption[]> => [
  { kind: 'model', uuid: MODEL, name: 'shop', namespace: ['main'] },
  { kind: 'view', uuid: VIEW, name: 'order_facts', namespace: ['main'] },
];
const resolver: SourceResolver = {
  async loadModel() {
    const v = await validateOssie(modelYaml);
    if (!v.model) throw new Error('invalid dev model');
    return { model: v.model, name: 'shop' };
  },
  async loadView() {
    return {
      name: 'order_facts',
      sql: 'SELECT o.order_id, o.order_date, o.status, c.country, l.amount FROM orders o JOIN customers c USING (customer_id) JOIN order_lines l USING (order_id)',
      context: { alias: 'shop', defaultNamespace: ['main'] },
    };
  },
};
const backend = shallowRef<ExecutionBackend>();
const catalog = shallowRef<CatalogBrowser>();
const ready = ref(false);
const error = ref('');

async function createView(v: ViewSpec) {
  await new Promise((r) => setTimeout(r, 150));
  if (store.views.some((x) => x.name === v.name)) throw new Error(`View ${v.name} already exists`);
  store.views.push(v);
}

onMounted(async () => {
  try {
    await initCore();
    backend.value = await createDuckDbBackend(dataSql);
    catalog.value = duckCatalog(backend.value, 'shop');
    Object.assign(window, { lakebiStore: store, lakebiBackend: backend.value, lakebiLog: (backend.value as unknown as { log: string[] }).log });
    ready.value = true;
  } catch (e) {
    error.value = String((e as Error).message ?? e);
  }
});
</script>

<style>
html,
body,
#app {
  height: 100%;
  overflow: hidden;
}
.lb-dev {
  height: 100vh;
}
</style>
