<template>
  <div class="lb-dp" data-test="data-pane">
    <div class="lb-dp__search">
      <v-text-field v-model="q" density="compact" variant="outlined" hide-details clearable prepend-inner-icon="mdi-magnify" placeholder="Search tables, columns, measures" data-test="data-search" />
    </div>
    <div class="lb-dp__scroll">
      <!-- Tables -->
      <div class="lb-dp__sec" @click="toggleSec('tables')">
        <v-icon size="18">{{ secOpen.tables ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
        <span>Tables</span>
        <span class="lb-dp__n">{{ datasets.length }}</span>
        <v-spacer />
        <v-btn icon="mdi-plus" size="x-small" variant="text" title="Add tables" data-test="add-tables" @click.stop="studio.addTables()" />
      </div>
      <template v-if="secOpen.tables">
        <div v-for="d in shownDatasets" :key="d.name" class="lb-dp__table">
          <div
            class="lb-dp__row lb-dp__row--table"
            :class="{ 'lb-dp__row--sel': isSel({ kind: 'dataset', ds: d.name }) }"
            :data-test="`tree-${d.name}`"
            @click="studio.select({ kind: 'dataset', ds: d.name })"
            @dblclick="studio.showData(d.name)"
          >
            <v-btn :icon="openTables.has(d.name) || q ? 'mdi-chevron-down' : 'mdi-chevron-right'" size="x-small" variant="text" density="compact" @click.stop="toggleTable(d.name)" />
            <v-icon size="16" class="mr-1">mdi-table</v-icon>
            <span class="lb-dp__name">{{ d.name }}</span>
            <v-menu location="bottom end">
              <template #activator="{ props: mp }">
                <v-btn v-bind="mp" icon="mdi-dots-horizontal" size="x-small" variant="text" density="compact" class="lb-dp__more" @click.stop />
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-sigma" title="New measure" @click="studio.newMeasure(d.name)" />
                <v-list-item prepend-icon="mdi-function-variant" title="New calculated column" @click="studio.newColumn(d.name)" />
                <v-list-item prepend-icon="mdi-vector-line" title="New relationship" @click="studio.editRelationship(null, { from: d.name })" />
                <v-list-item prepend-icon="mdi-table-eye" title="Show data" @click="studio.showData(d.name)" />
                <v-list-item prepend-icon="mdi-table-sync" title="Sync with table" @click="studio.syncTables(d.name)" />
                <v-divider />
                <v-list-item prepend-icon="mdi-delete-outline" base-color="error" title="Remove from model" @click="studio.removeDataset(d.name)" />
              </v-list>
            </v-menu>
          </div>
          <template v-if="openTables.has(d.name) || q">
            <div
              v-for="m in match(d.metrics ?? [], d.name)"
              :key="'m' + m.name"
              class="lb-dp__row lb-dp__row--child"
              :class="{ 'lb-dp__row--sel': isSel({ kind: 'metric', ds: d.name, name: m.name }) }"
              @click="studio.select({ kind: 'metric', ds: d.name, name: m.name })"
            >
              <v-icon size="14" color="primary" class="mr-2">mdi-sigma</v-icon>
              <span class="lb-dp__name">{{ m.name }}</span>
            </div>
            <div
              v-for="f in match(d.fields ?? [], d.name)"
              :key="'f' + f.name"
              class="lb-dp__row lb-dp__row--child"
              :class="{ 'lb-dp__row--sel': isSel({ kind: 'field', ds: d.name, name: f.name }) }"
              :data-test="`tree-${d.name}-${f.name}`"
              @click="studio.select({ kind: 'field', ds: d.name, name: f.name })"
              @dblclick="studio.showData(d.name, f.name)"
            >
              <v-icon size="14" class="mr-2" :color="(d.primary_key ?? []).includes(f.name) ? 'warning' : undefined">{{ icon(d, f) }}</v-icon>
              <span class="lb-dp__name">{{ f.name }}</span>
              <span class="lb-dp__type">{{ f.datatype ?? '' }}</span>
            </div>
          </template>
        </div>
        <div v-if="!datasets.length" class="lb-dp__empty">No tables yet.</div>
      </template>

      <!-- Model measures -->
      <div class="lb-dp__sec" @click="toggleSec('measures')">
        <v-icon size="18">{{ secOpen.measures ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
        <span>Model measures</span>
        <span class="lb-dp__n">{{ modelMetrics.length }}</span>
        <v-spacer />
        <v-btn icon="mdi-plus" size="x-small" variant="text" title="New model measure" :disabled="!datasets.length" data-test="add-model-metric" @click.stop="studio.newMeasure(null)" />
      </div>
      <template v-if="secOpen.measures">
        <div
          v-for="m in match(modelMetrics, '')"
          :key="m.name"
          class="lb-dp__row lb-dp__row--flat"
          :class="{ 'lb-dp__row--sel': isSel({ kind: 'metric', ds: null, name: m.name }) }"
          :data-test="`tree-metric-${m.name}`"
          @click="studio.select({ kind: 'metric', ds: null, name: m.name })"
        >
          <v-icon size="14" color="primary" class="mr-2">mdi-sigma</v-icon>
          <span class="lb-dp__name">{{ m.name }}</span>
        </div>
        <div v-if="!modelMetrics.length" class="lb-dp__empty">Measures across tables, e.g. revenue per customer.</div>
      </template>

      <!-- Relationships -->
      <div class="lb-dp__sec" @click="toggleSec('rels')">
        <v-icon size="18">{{ secOpen.rels ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
        <span>Relationships</span>
        <span class="lb-dp__n">{{ rels.length }}</span>
        <v-spacer />
        <v-btn icon="mdi-plus" size="x-small" variant="text" title="New relationship" :disabled="datasets.length < 2" @click.stop="studio.editRelationship(null)" />
      </div>
      <template v-if="secOpen.rels">
        <div
          v-for="r in rels"
          :key="r.name"
          class="lb-dp__row lb-dp__row--flat"
          :class="{ 'lb-dp__row--sel': isSel({ kind: 'relationship', name: r.name }) }"
          :data-test="`tree-rel-${r.name}`"
          @click="studio.select({ kind: 'relationship', name: r.name })"
          @dblclick="studio.editRelationship(r.name)"
        >
          <v-icon size="14" class="mr-2">mdi-vector-line</v-icon>
          <span class="lb-dp__name">{{ r.from }}.{{ r.from_columns.join('+') }} → {{ r.to }}.{{ r.to_columns.join('+') }}</span>
        </div>
        <div v-if="!rels.length" class="lb-dp__empty">Drag a column onto another table's column in the diagram.</div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { VBtn, VDivider, VIcon, VList, VListItem, VMenu, VSpacer, VTextField } from 'vuetify/components';
import type { DatasetJs, FieldJs } from '../builder/modelDoc';
import { TIME_TYPES } from '../builder/catalog';
import { sameSel, useStudio, type Sel } from './context';

const studio = useStudio();
const q = ref('');
const datasets = computed(() => studio.js.value.datasets ?? []);
const modelMetrics = computed(() => studio.js.value.metrics ?? []);
const rels = computed(() => studio.js.value.relationships ?? []);
const isSel = (s: Sel) => sameSel(studio.selection.value, s);

const KEY = 'lakebi.studio.datapane';
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as { secs?: Record<string, boolean> };
  } catch {
    return {};
  }
})();
const secOpen = reactive<Record<string, boolean>>({ tables: true, measures: true, rels: true, ...(saved.secs ?? {}) });
function toggleSec(k: string) {
  secOpen[k] = !secOpen[k];
  try {
    localStorage.setItem(KEY, JSON.stringify({ secs: secOpen }));
  } catch {
    // not remembered
  }
}
const openTables = reactive(new Set<string>());
function toggleTable(ds: string) {
  if (openTables.has(ds)) openTables.delete(ds);
  else openTables.add(ds);
}
// Selecting something inside a table opens it in the tree.
watch(
  () => studio.selection.value,
  (s) => {
    if ('ds' in s && s.ds && s.kind !== 'dataset') openTables.add(s.ds);
  },
);

const needle = computed(() => (q.value ?? '').toLowerCase());
const match = <T extends { name: string }>(items: T[], ds: string) => (needle.value ? items.filter((i) => `${ds}.${i.name}`.toLowerCase().includes(needle.value)) : items);
const shownDatasets = computed(() =>
  needle.value
    ? datasets.value.filter((d) => d.name.toLowerCase().includes(needle.value) || match(d.fields ?? [], d.name).length || match(d.metrics ?? [], d.name).length)
    : datasets.value,
);
function icon(d: DatasetJs, f: FieldJs) {
  if ((d.primary_key ?? []).includes(f.name)) return 'mdi-key-variant';
  if (f.dimension?.is_time ?? TIME_TYPES.has(f.datatype ?? '')) return 'mdi-calendar-blank-outline';
  if (['Integer', 'Decimal', 'Float'].includes(f.datatype ?? '')) return 'mdi-pound';
  if (f.datatype === 'Boolean') return 'mdi-toggle-switch-outline';
  return 'mdi-format-text';
}
</script>

<style scoped>
.lb-dp {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.lb-dp__search {
  padding: 10px 10px 6px;
  flex: none;
}
.lb-dp__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-bottom: 12px;
}
.lb-dp__sec {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 6px 4px 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.65);
  cursor: pointer;
  user-select: none;
}
.lb-dp__n {
  margin-left: 4px;
  padding: 0 6px;
  border-radius: 8px;
  font-size: 10.5px;
  background: rgba(var(--v-theme-on-surface), 0.07);
}
.lb-dp__row {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 6px 0 4px;
  margin: 0 6px;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}
.lb-dp__row:hover {
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.lb-dp__row--sel {
  background: rgba(var(--v-theme-primary), 0.12) !important;
  color: rgb(var(--v-theme-primary));
}
.lb-dp__row--table {
  font-weight: 500;
}
.lb-dp__row--child {
  padding-left: 36px;
}
.lb-dp__row--flat {
  padding-left: 14px;
}
.lb-dp__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-dp__type {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.45);
  margin-left: 6px;
}
.lb-dp__more {
  opacity: 0;
}
.lb-dp__row:hover .lb-dp__more {
  opacity: 1;
}
.lb-dp__empty {
  padding: 4px 16px 8px 30px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.5);
}
</style>
