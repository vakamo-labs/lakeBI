<template>
  <div class="lb-frame" :class="{ 'lb-frame--card': visual.type !== 'text' }" :data-visual="visual.id">
    <div v-if="title" class="lb-frame__title">
      <span class="text-truncate">{{ title }}</span>
      <v-spacer />
      <v-tooltip v-if="ignored" location="top" text="Some filters don't apply to this visual's source">
        <template #activator="{ props: tip }">
          <v-icon v-bind="tip" size="small" icon="mdi-filter-off-outline" class="text-medium-emphasis" />
        </template>
      </v-tooltip>
      <v-tooltip v-if="sql" location="top" max-width="640">
        <template #activator="{ props: tip }">
          <v-icon v-bind="tip" size="small" icon="mdi-code-tags" class="text-medium-emphasis ml-1" />
        </template>
        <pre class="lb-sql">{{ sql }}</pre>
      </v-tooltip>
    </div>
    <div class="lb-frame__body">
      <text-visual v-if="visual.type === 'text'" :text="visual.text ?? ''" />
      <div v-else-if="state.status === 'loading' || state.status === 'idle'" class="lb-center">
        <v-progress-circular indeterminate size="24" width="2" />
      </div>
      <div v-else-if="state.status === 'denied'" class="lb-center text-medium-emphasis" data-test="no-access">
        <v-icon icon="mdi-lock-outline" class="mr-1" /> No access to this data
      </div>
      <div v-else-if="renderError" class="lb-center lb-error" data-test="visual-error">
        <v-icon icon="mdi-alert-circle-outline" color="error" class="mr-1" />
        <span>This visual could not be drawn: {{ renderError }}</span>
      </div>
      <div v-else-if="state.status === 'error'" class="lb-center lb-error" data-test="visual-error">
        <v-icon icon="mdi-alert-circle-outline" color="error" class="mr-1" />
        <span>{{ covered ? 'Cannot load — see the message above the page.' : err!.headline }}</span>
        <v-tooltip v-if="!covered && (err!.explanation !== err!.headline || err!.raw)" location="top" max-width="560">
          <template #activator="{ props: tip }">
            <v-icon v-bind="tip" size="small" icon="mdi-information-outline" class="ml-1 text-medium-emphasis" data-test="visual-error-details" />
          </template>
          <div class="lb-errtip">{{ err!.explanation }}</div>
          <div v-if="err!.raw" class="lb-errtip lb-errtip--raw">{{ err!.raw }}</div>
        </v-tooltip>
      </div>
      <div v-else-if="data && !data.rows.length && visual.type !== 'kpi' && visual.type !== 'slicer'" class="lb-center text-medium-emphasis" data-test="visual-empty">
        <v-icon icon="mdi-database-off-outline" class="mr-1" /> No data for this selection
      </div>
      <template v-else-if="data">
        <kpi-visual v-if="visual.type === 'kpi'" :visual="visual" :data="data" :locale="locale" />
        <table-visual
          v-else-if="visual.type === 'table'"
          :visual="visual"
          :data="data"
          :totals="levels[0] ?? null"
          :locale="locale"
          @select="(f, v) => emit('select', f, v)"
        />
        <matrix-visual
          v-else-if="visual.type === 'matrix'"
          :visual="visual"
          :data="data"
          :levels="levels"
          :locale="locale"
          @select="(f, v) => emit('select', f, v)"
        />
        <slicer-visual
          v-else-if="visual.type === 'slicer'"
          :visual="visual"
          :data="data"
          :filter="slicerFilter ?? null"
          :locale="locale"
          @change="(f) => emit('slicer', f)"
        />
        <div v-else-if="visual.type === 'map'" class="lb-center text-medium-emphasis">
          <v-icon icon="mdi-map-outline" class="mr-1" /> Region maps are not available yet
        </div>
        <chart-visual v-else :visual="visual" :data="data" :locale="locale" @select="(f, v) => emit('select', f, v)" />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { splitError } from '../engine/errors';
import { computed, onErrorCaptured, ref, watch } from 'vue';
import { VIcon, VProgressCircular, VSpacer, VTooltip } from 'vuetify/components';
import type { Filter } from '@lakebi/core';
import type { ChartData } from '../charts/options';
import type { Visual } from '../engine/report';
import type { VisualState } from '../engine/types';
import ChartVisual from './visuals/ChartVisual.vue';
import KpiVisual from './visuals/KpiVisual.vue';
import MatrixVisual from './visuals/MatrixVisual.vue';
import SlicerVisual from './visuals/SlicerVisual.vue';
import TableVisual from './visuals/TableVisual.vue';
import TextVisual from './visuals/TextVisual.vue';

const props = defineProps<{
  visual: Visual;
  state: VisualState;
  levels?: Array<ChartData | null>;
  slicerFilter?: Filter | null;
  ignored?: number;
  locale?: string;
  showSql?: boolean;
  /** The page shows this visual's error as a banner. */
  covered?: boolean;
}>();
const emit = defineEmits<{ select: [field: string | null, value: unknown]; slicer: [filter: Filter | null] }>();

const data = computed<ChartData | null>(() =>
  props.state.status === 'ready' ? { columns: props.state.columns, rows: props.state.rows, wells: props.state.wells } : null,
);
const levels = computed(() => props.levels ?? []);
const err = computed(() => (props.state.status === 'error' ? splitError(props.state.message) : null));
// One broken visual must never take the page down: catch its render errors here.
const renderError = ref('');
onErrorCaptured((e) => {
  renderError.value = String((e as Error)?.message ?? e);
  return false;
});
watch(
  () => [props.state, props.visual],
  () => (renderError.value = ''),
);
const title = computed(() => {
  const f = props.visual.format;
  if (props.visual.type === 'text' || f?.showTitle === false) return '';
  return f?.title ?? '';
});
const sql = computed(() => (props.showSql && props.state.status === 'ready' ? props.state.compiled.sql : ''));
</script>

<style scoped>
.lb-frame {
  position: absolute;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.lb-frame--card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 6px;
  padding: 8px;
}
.lb-frame__title {
  display: flex;
  align-items: center;
  font-weight: 600;
  font-size: 0.875rem;
  margin-bottom: 4px;
  min-height: 20px;
}
.lb-frame__body {
  flex: 1;
  min-height: 0;
  position: relative;
}
.lb-center {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.8125rem;
  text-align: center;
}
.lb-error {
  padding: 8px;
  overflow: auto;
}
.lb-sql {
  white-space: pre-wrap;
  font-size: 11px;
  max-height: 400px;
  overflow: auto;
}
.lb-errtip {
  white-space: pre-wrap;
  font-size: 12px;
}
.lb-errtip--raw {
  margin-top: 6px;
  opacity: 0.75;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
