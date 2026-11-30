<template>
  <div class="lb-scroll">
    <v-table density="compact" fixed-header height="100%">
      <thead>
        <tr>
          <th v-for="c in cols" :key="c.name" :class="{ 'text-right': c.role === 'measure' }">{{ label(c) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(r, i) in data.rows" :key="i" class="lb-row" @click="emitRow(r)">
          <td v-for="c in cols" :key="c.name" :class="{ 'text-right': c.role === 'measure' }">{{ cellText(c, r) }}</td>
        </tr>
        <tr v-if="totals" class="font-weight-bold">
          <td v-for="(c, k) in cols" :key="c.name" :class="{ 'text-right': c.role === 'measure' }">
            {{ c.role === 'measure' ? totalText(c) : k === 0 ? 'Total' : '' }}
          </td>
        </tr>
      </tbody>
    </v-table>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { VTable } from 'vuetify/components';
import type { OutColumn } from '@lakebi/core';
import { label, type ChartData } from '../../charts/options';
import { formatDimension, formatNumber } from '../../engine/format';
import type { Visual } from '../../engine/report';

const props = defineProps<{ visual: Visual; data: ChartData; totals?: ChartData | null; locale?: string }>();
const emit = defineEmits<{ select: [field: string | null, value: unknown] }>();

/** Columns in encoding order (wells), not SQL order. */
const cols = computed(() => props.data.wells.map((w) => props.data.columns.find((c) => c.name === w.column)!));
const ix = (c: OutColumn, d: ChartData) => d.columns.findIndex((x) => x.name === c.name);
const ref = (c: OutColumn) => (typeof c.ref === 'string' ? c.ref : '');

function cellText(c: OutColumn, r: unknown[]) {
  const v = r[ix(c, props.data)];
  return c.role === 'measure' ? formatNumber(v, props.visual.format?.numberFormat, props.locale, c.calc) : formatDimension(v, ref(c), props.locale);
}

function totalText(c: OutColumn) {
  const t = props.totals;
  if (!t) return '';
  const m = t.columns.find((x) => JSON.stringify(x.ref) === JSON.stringify(c.ref));
  if (!m) return '';
  return formatNumber(t.rows[0]?.[t.columns.indexOf(m)], props.visual.format?.numberFormat, props.locale, m.calc);
}

function emitRow(r: unknown[]) {
  const first = cols.value.find((c) => c.role === 'dimension');
  if (first) emit('select', ref(first), r[ix(first, props.data)]);
}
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
</style>
