<template>
  <div class="lb-scroll">
    <v-table density="compact" fixed-header height="100%">
      <thead>
        <tr>
          <th v-for="r in rowCols" :key="r.name">{{ label(r) }}</th>
          <template v-for="ck in colKeys" :key="ck.key">
            <th v-for="m in valCols" :key="ck.key + m.name" class="text-right">
              {{ [ck.label, valCols.length > 1 || !ck.label ? label(m) : ''].filter(Boolean).join(' · ') }}
            </th>
          </template>
        </tr>
      </thead>
      <tbody>
        <template v-for="g in groups" :key="g.key">
          <tr v-if="hasLevels" class="lb-sub lb-row" data-test="matrix-group" @click="emit('select', ref(rowCols[0]), g.raw)">
            <td :colspan="rowCols.length">
              <v-btn
                :icon="open.has(g.key) ? 'mdi-chevron-down' : 'mdi-chevron-right'"
                size="x-small"
                variant="text"
                @click.stop="toggle(g.key)"
              />
              {{ g.label }}
            </td>
            <template v-for="ck in colKeys" :key="ck.key">
              <td v-for="m in valCols" :key="m.name" class="text-right">{{ fmt(cell(levels[1], g.key, ck.key, m), m) }}</td>
            </template>
          </tr>
          <template v-if="!hasLevels || open.has(g.key)">
            <tr v-for="row in g.rows" :key="row.key" class="lb-row" @click="emit('select', ref(rowCols[rowCols.length - 1]), row.raw[rowCols.length - 1])">
              <td v-for="(r, k) in rowCols" :key="r.name" :class="{ 'pl-8': hasLevels && k > 0 }">
                {{ hasLevels && k === 0 ? '' : row.labels[k] }}
              </td>
              <template v-for="ck in colKeys" :key="ck.key">
                <td v-for="m in valCols" :key="m.name" class="text-right">{{ fmt(cell(data, row.key, ck.key, m), m) }}</td>
              </template>
            </tr>
          </template>
        </template>
        <tr v-if="levels[0]" class="font-weight-bold" data-test="matrix-total">
          <td :colspan="rowCols.length">Total</td>
          <template v-for="ck in colKeys" :key="ck.key">
            <td v-for="m in valCols" :key="m.name" class="text-right">{{ fmt(cell(levels[0], '', ck.key, m), m) }}</td>
          </template>
        </tr>
      </tbody>
    </v-table>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { VBtn, VTable } from 'vuetify/components';
import type { OutColumn } from '@lakebi/core';
import { label, type ChartData } from '../../charts/options';
import { formatDimension, formatNumber } from '../../engine/format';
import type { Visual } from '../../engine/report';

const props = defineProps<{
  visual: Visual;
  data: ChartData;
  /** Totals by number of leading row dimensions kept (0 = grand total, 1 = first-level subtotals). */
  levels: Array<ChartData | null>;
  locale?: string;
}>();
const emit = defineEmits<{ select: [field: string | null, value: unknown] }>();

const byWell = (w: string) => props.data.wells.filter((x) => x.well === w).map((x) => props.data.columns.find((c) => c.name === x.column)!);
const rowCols = computed(() => byWell('rows'));
const colCols = computed(() => byWell('columns'));
const valCols = computed(() => byWell('values'));
const hasLevels = computed(() => rowCols.value.length > 1 && props.visual.encoding?.subtotals !== false);
const ref = (c: OutColumn) => (typeof c.ref === 'string' ? c.ref : '');

/** Index of a column with the same ref in another result (totals queries rename columns). */
function colIn(d: ChartData, c: OutColumn) {
  return d.columns.findIndex((x) => JSON.stringify(x.ref) === JSON.stringify(c.ref));
}
const keyOf = (d: ChartData, r: unknown[], cs: OutColumn[]) => JSON.stringify(cs.map((c) => r[colIn(d, c)]));

const colKeys = computed(() => {
  const seen = new Map<string, string>();
  for (const r of props.data.rows) {
    const k = keyOf(props.data, r, colCols.value);
    if (!seen.has(k)) seen.set(k, colCols.value.map((c) => formatDimension(r[colIn(props.data, c)], ref(c), props.locale)).join(' · '));
  }
  return [...seen].map(([key, label]) => ({ key, label }));
});

const groups = computed(() => {
  const out = new Map<string, { key: string; raw: unknown; label: string; rows: Array<{ key: string; raw: unknown[]; labels: string[] }> }>();
  const seenRows = new Set<string>();
  for (const r of props.data.rows) {
    const raw = rowCols.value.map((c) => r[colIn(props.data, c)]);
    const rk = JSON.stringify(raw);
    if (seenRows.has(rk)) continue;
    seenRows.add(rk);
    const gk = JSON.stringify([raw[0]]);
    if (!out.has(gk)) out.set(gk, { key: gk, raw: raw[0], label: formatDimension(raw[0], ref(rowCols.value[0]), props.locale), rows: [] });
    out.get(gk)!.rows.push({ key: rk, raw, labels: rowCols.value.map((c, k) => formatDimension(raw[k], ref(c), props.locale)) });
  }
  return [...out.values()];
});

const open = reactive(new Set<string>());
const expandedLevel = (props.visual.encoding?.expandedLevel as number | undefined) ?? 0;
if (expandedLevel > 0) for (const g of groups.value) open.add(g.key);
function toggle(k: string) {
  if (open.has(k)) open.delete(k);
  else open.add(k);
}

/** Cell lookup: `rowKey` covers the leading row dims present in `d`. */
function cell(d: ChartData | null | undefined, rowKey: string, colKey: string, m: OutColumn) {
  if (!d) return null;
  const mi = colIn(d, m);
  const nRow = rowCols.value.filter((c) => colIn(d, c) >= 0);
  for (const r of d.rows) {
    const rk = nRow.length ? keyOf(d, r, nRow) : '';
    if (rk === rowKey && keyOf(d, r, colCols.value) === colKey) return r[mi];
  }
  return null;
}
const fmt = (v: unknown, m: OutColumn) => formatNumber(v, props.visual.format?.numberFormat, props.locale, m.calc);
</script>

<style scoped>
.lb-scroll {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.lb-row {
  cursor: pointer;
}
.lb-sub td {
  font-weight: 600;
}
</style>
