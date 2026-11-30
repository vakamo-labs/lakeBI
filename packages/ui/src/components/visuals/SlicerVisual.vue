<template>
  <div class="lb-slicer">
    <template v-if="mode === 'date_range'">
      <div class="d-flex ga-2">
        <v-menu v-for="(end, k) in ['from', 'to']" :key="end" :close-on-content-click="false">
          <template #activator="{ props: act }">
            <v-text-field
              v-bind="act"
              :model-value="range[k] ?? ''"
              :label="end"
              density="compact"
              hide-details
              readonly
              clearable
              prepend-inner-icon="mdi-calendar"
              @click:clear="setRange(k, null)"
            />
          </template>
          <v-date-picker :model-value="range[k] ? new Date(range[k]!) : undefined" @update:model-value="(d: unknown) => setRange(k, d as Date)" />
        </v-menu>
      </div>
    </template>
    <v-select
      v-else-if="mode === 'dropdown'"
      :model-value="selected"
      :items="items"
      :multiple="multi"
      density="compact"
      hide-details
      clearable
      chips
      @update:model-value="(v: unknown) => setValues(v)"
    />
    <div v-else class="lb-list">
      <v-checkbox
        v-for="it in items"
        :key="String(it.value)"
        :model-value="selected"
        :value="it.value"
        :label="it.title"
        :multiple="multi"
        density="compact"
        hide-details
        @update:model-value="(v: unknown) => setValues(v)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { VCheckbox, VDatePicker, VMenu, VSelect, VTextField } from 'vuetify/components';
import type { Filter } from '@lakebi/core';
import type { ChartData } from '../../charts/options';
import { formatDimension } from '../../engine/format';
import type { Visual } from '../../engine/report';

const props = defineProps<{ visual: Visual; data: ChartData; filter: Filter | null; locale?: string }>();
const emit = defineEmits<{ change: [filter: Filter | null] }>();

const enc = computed(() => props.visual.encoding ?? {});
const field = computed(() => enc.value.field as string);
const mode = computed(() => (enc.value.mode as string) ?? 'list');
const multi = computed(() => enc.value.multi !== false);

const items = computed(() =>
  props.data.rows.map((r) => ({ value: r[0], title: formatDimension(r[0], field.value, props.locale) })),
);

const selected = computed(() => {
  const f = props.filter;
  const vals = f && f.op === 'in' ? (f.values ?? []) : [];
  return multi.value ? vals : (vals[0] ?? null);
});

function setValues(v: unknown) {
  const vals = Array.isArray(v) ? v : v === null || v === undefined ? [] : [v];
  emit('change', vals.length ? { field: field.value, op: 'in', values: vals } : null);
}

const range = computed<[string | null, string | null]>(() => {
  const f = props.filter;
  if (f?.op === 'between') return [String(f.values?.[0]), String(f.values?.[1])];
  if (f?.op === '>=') return [String(f.value), null];
  if (f?.op === '<=') return [null, String(f.value)];
  return [null, null];
});

function setRange(k: number, d: Date | null) {
  const next = [...range.value] as [string | null, string | null];
  next[k] = d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : null;
  const [a, b] = next;
  emit(
    'change',
    a && b ? { field: field.value, op: 'between', values: [a, b] } : a ? { field: field.value, op: '>=', value: a } : b ? { field: field.value, op: '<=', value: b } : null,
  );
}
</script>

<style scoped>
.lb-slicer {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lb-list {
  overflow-y: auto;
  min-height: 0;
  flex: 1;
}
</style>
