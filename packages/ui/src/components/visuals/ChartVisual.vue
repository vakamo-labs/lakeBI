<template>
  <!-- The chart is absolutely placed: it can never size its own container, so autoresize cannot feed back. -->
  <div style="position: relative; width: 100%; height: 100%; min-height: 0; overflow: hidden">
    <v-chart class="lb-chart" style="position: absolute; inset: 0" :option="spec?.option ?? {}" autoresize @click="onClick" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, PieChart, ScatterChart, TreemapChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { chartSpec, type ChartData } from '../../charts/options';
import type { Visual } from '../../engine/report';

use([BarChart, LineChart, PieChart, ScatterChart, TreemapChart, HeatmapChart, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

const props = defineProps<{ visual: Visual; data: ChartData; locale?: string }>();
const emit = defineEmits<{ select: [field: string | null, value: unknown] }>();

const spec = computed(() => chartSpec(props.visual, props.data, props.locale));

function onClick(p: { dataIndex?: number; seriesIndex?: number; data?: unknown }) {
  const hit = spec.value?.pick(p);
  if (hit) emit('select', hit.field, hit.value);
}
</script>

<style scoped>
.lb-chart {
  width: 100%;
  height: 100%;
}
</style>
