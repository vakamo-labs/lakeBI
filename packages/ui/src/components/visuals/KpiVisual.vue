<template>
  <div class="lb-kpi">
    <div class="lb-kpi__value" data-test="kpi-value">{{ value }}</div>
    <div v-if="delta" class="lb-kpi__delta" :class="delta.cls" data-test="kpi-delta">
      <v-icon size="small" :icon="delta.icon" />
      {{ delta.text }}
      <span class="text-medium-emphasis">vs {{ delta.label }}</span>
    </div>
    <div v-if="target" class="lb-kpi__target text-medium-emphasis">Target {{ target }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { VIcon } from 'vuetify/components';
import type { ChartData } from '../../charts/options';
import { formatNumber, toNumber } from '../../engine/format';
import type { Visual } from '../../engine/report';

const props = defineProps<{ visual: Visual; data: ChartData; locale?: string }>();

const cell = (well: string) => {
  const w = props.data.wells.find((x) => x.well === well);
  if (!w) return undefined;
  const i = props.data.columns.findIndex((c) => c.name === w.column);
  return { col: props.data.columns[i], value: props.data.rows[0]?.[i] };
};
const fmt = (v: unknown, calc?: string) => formatNumber(v, props.visual.format?.numberFormat, props.locale, calc);

const value = computed(() => {
  const c = cell('value');
  return c ? fmt(c.value, c.col.calc) : '–';
});

const delta = computed(() => {
  const cur = toNumber(cell('value')?.value);
  const cmp = cell('comparison');
  const prev = toNumber(cmp?.value);
  if (cur === null || prev === null || !cmp) return null;
  const pct = prev === 0 ? null : (cur - prev) / Math.abs(prev);
  const up = cur >= prev;
  const kind = (props.visual.encoding?.comparison as { type?: string } | undefined)?.type;
  const label = kind === 'year_over_year' ? 'last year' : kind === 'previous_period' ? 'previous period' : fmt(prev);
  return {
    text: pct === null ? fmt(cur - prev) : formatNumber(pct, { type: 'percent' }, props.locale),
    icon: up ? 'mdi-arrow-up' : 'mdi-arrow-down',
    cls: up ? 'text-success' : 'text-error',
    label,
  };
});

const target = computed(() => {
  const t = cell('target');
  return t ? fmt(t.value) : null;
});
</script>

<style scoped>
.lb-kpi {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 4px;
}
.lb-kpi__value {
  font-size: 2rem;
  font-weight: 600;
  line-height: 1.2;
}
.lb-kpi__delta {
  font-size: 0.875rem;
}
</style>
