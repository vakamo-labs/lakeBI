<template>
  <v-app>
    <v-main class="lb-dev">
      <div v-if="error" class="pa-4 text-error">{{ error }}</div>
      <report-viewer v-else-if="ready" :report="report" :resolver="resolver" :backend="backend!" today="2024-07-15" show-sql />
      <div v-else class="pa-4">Loading DuckDB-WASM…</div>
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import { initCore, validateOssie, validateReport } from '@lakebi/core';
import { ReportViewer, AccessDenied, type ExecutionBackend, type Report, type SourceResolver } from '../src';
import { createDuckDbBackend } from './duckdb';
import modelYaml from '../../../testdata/golden/shop/model.ossie.yaml?raw';
import dataSql from '../../../testdata/golden/shop/data.sql?raw';
import demo from './demo-report.json';

const report = demo as unknown as Report;
const backend = shallowRef<ExecutionBackend>();
const ready = ref(false);
const error = ref('');

// ?deny=1 simulates a user without read on the model (no-access state).
const deny = new URLSearchParams(location.search).get('deny') === '1';
const resolver: SourceResolver = {
  async loadModel() {
    if (deny) throw new AccessDenied();
    const v = await validateOssie(modelYaml);
    if (!v.model) throw new Error(v.diagnostics[0]?.message ?? 'invalid model');
    return { model: v.model, name: 'shop' };
  },
  async loadView() {
    throw new Error('no views in the dev harness');
  },
};

onMounted(async () => {
  try {
    await initCore();
    const r = await validateReport(JSON.stringify(report));
    if (r.diagnostics.length) throw new Error('demo report invalid: ' + r.diagnostics.map((d) => `${d.path}: ${d.message}`).join('; '));
    const real = await createDuckDbBackend(dataSql);
    // ?cors=1 fails every table read the way LoQE words a bucket without CORS.
    backend.value = new URLSearchParams(location.search).get('cors') === '1'
      ? Object.assign(Object.create(real), {
          log: real.log,
          async run() {
            throw new Error(
              'Could not access the table’s data files in object storage. The browser request was blocked — usually either the storage bucket is missing a CORS configuration that allows browser access, or the vended storage credentials expired and a stale cached catalog response is being reused. Configure CORS on the bucket; if CORS is already set, reload the page to obtain freshly vended storage credentials.\n\nDuckDB reported:\nIO Error: Full download failed for s3://warehouse/sales/orders/metadata/00001-abc.metadata.json (might be a CORS issue)',
            );
          },
        })
      : real;
    (window as unknown as { lakebiLog: string[] }).lakebiLog = (backend.value as unknown as { log: string[] }).log;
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
  padding: 8px 16px !important;
}
</style>
