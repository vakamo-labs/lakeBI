<template>
  <div
    class="lb-tn"
    :class="{ 'lb-tn--sel': tableSelected, 'lb-tn--dim': data.dimmed, 'lb-tn--fact': data.fact }"
    :data-test="`node-${ds.name}`"
    @dragstart.prevent
  >
    <div class="lb-tn__head" @click.stop="studio.select({ kind: 'dataset', ds: ds.name })" @dblclick.stop="studio.showData(ds.name)">
      <v-icon size="16" class="lb-tn__ico">{{ data.fact ? 'mdi-table-large' : 'mdi-table' }}</v-icon>
      <span class="lb-tn__name" :title="ds.source">{{ ds.name }}</span>
      <v-icon
        v-if="studio.missingSources.value[ds.name]"
        size="16"
        color="warning"
        class="nodrag"
        :title="`Source table ${studio.missingSources.value[ds.name]} — click to pick a table`"
        :data-test="`missing-${ds.name}`"
        @click.stop="studio.pickSource(ds.name)">
        mdi-alert-outline
      </v-icon>
      <span class="lb-tn__count">{{ ds.fields?.length ?? 0 }}</span>
      <v-btn
        :icon="data.collapsed ? 'mdi-chevron-down' : 'mdi-chevron-up'"
        size="x-small"
        variant="text"
        density="comfortable"
        class="lb-tn__toggle nodrag"
        :title="data.collapsed ? 'Show all columns' : 'Show keys only'"
        @click.stop="data.onToggle()"
      />
      <v-menu location="bottom end">
        <template #activator="{ props: mp }">
          <v-btn v-bind="mp" icon="mdi-dots-vertical" size="x-small" variant="text" density="comfortable" class="nodrag" title="Table actions" @click.stop />
        </template>
        <v-list density="compact">
          <v-list-item prepend-icon="mdi-sigma" title="New measure" @click="studio.newMeasure(ds.name)" />
          <v-list-item prepend-icon="mdi-function-variant" title="New calculated column" @click="studio.newColumn(ds.name)" />
          <v-list-item prepend-icon="mdi-vector-line" title="New relationship" @click="studio.editRelationship(null, { from: ds.name })" />
          <v-list-item prepend-icon="mdi-table-eye" title="Show data" @click="studio.showData(ds.name)" />
          <v-list-item prepend-icon="mdi-table-sync" title="Sync with table" @click="studio.syncTables(ds.name)" />
          <v-divider />
          <v-list-item prepend-icon="mdi-delete-outline" base-color="error" title="Remove from model" @click="studio.removeDataset(ds.name)" />
        </v-list>
      </v-menu>
    </div>
    <div class="lb-tn__src">{{ ds.source }}</div>

    <div class="lb-tn__cols">
      <div
        v-for="f in visibleFields"
        :key="f.name"
        class="lb-tn__col"
        :class="{ 'lb-tn__col--sel': isSel('field', f.name), 'lb-tn__col--joined': data.joined.has(f.name) }"
        :data-test="`col-${ds.name}-${f.name}`"
        @click.stop="studio.select({ kind: 'field', ds: ds.name, name: f.name })"
        @dblclick.stop="studio.showData(ds.name, f.name)"
      >
        <Handle :id="`${f.name}::l`" type="source" :position="Position.Left" class="lb-tn__h" :title="`Drag to another table's column to join on ${f.name}`" />
        <v-icon size="13" class="lb-tn__cico" :color="pk.has(f.name) ? 'warning' : undefined">{{ colIcon(f) }}</v-icon>
        <span class="lb-tn__cname">{{ f.name }}</span>
        <v-icon v-if="calculated(f)" size="12" class="lb-tn__calc" title="Calculated column">mdi-function-variant</v-icon>
        <span class="lb-tn__type">{{ short(f.datatype) }}</span>
        <Handle :id="`${f.name}::r`" type="source" :position="Position.Right" class="lb-tn__h" :title="`Drag to another table's column to join on ${f.name}`" />
      </div>
      <div v-if="hiddenCount" class="lb-tn__more" @click.stop="data.onToggle()">{{ hiddenCount }} more column{{ hiddenCount === 1 ? '' : 's' }}</div>
    </div>

    <div v-if="ds.metrics?.length" class="lb-tn__measures">
      <div
        v-for="m in ds.metrics"
        :key="m.name"
        class="lb-tn__col lb-tn__col--m"
        :class="{ 'lb-tn__col--sel': isSel('metric', m.name) }"
        @click.stop="studio.select({ kind: 'metric', ds: ds.name, name: m.name })"
      >
        <v-icon size="13" class="lb-tn__cico" color="primary">mdi-sigma</v-icon>
        <span class="lb-tn__cname">{{ m.name }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Handle, Position } from '@xyflow/vue';
import { VBtn, VDivider, VIcon, VList, VListItem, VMenu } from 'vuetify/components';
import type { DatasetJs, FieldJs } from '../builder/modelDoc';
import { TIME_TYPES } from '../builder/catalog';
import { useStudio } from './context';

const props = defineProps<{
  data: { ds: DatasetJs; fact: boolean; collapsed: boolean; dimmed: boolean; joined: Set<string>; onToggle: () => void };
}>();
const studio = useStudio();
const ds = computed(() => props.data.ds);
const pk = computed(() => new Set(ds.value.primary_key ?? []));
const tableSelected = computed(() => {
  const s = studio.selection.value;
  return s.kind === 'dataset' && s.ds === ds.value.name;
});
const isSel = (kind: 'field' | 'metric', name: string) => {
  const s = studio.selection.value;
  return s.kind === kind && 'ds' in s && s.ds === ds.value.name && s.name === name;
};
/** Keys first; collapsed shows only keys and joined columns. */
const ordered = computed(() => {
  const all = ds.value.fields ?? [];
  return [...all.filter((f) => pk.value.has(f.name)), ...all.filter((f) => !pk.value.has(f.name))];
});
const visibleFields = computed(() =>
  props.data.collapsed ? ordered.value.filter((f) => pk.value.has(f.name) || props.data.joined.has(f.name) || isSel('field', f.name)) : ordered.value,
);
const hiddenCount = computed(() => (ds.value.fields?.length ?? 0) - visibleFields.value.length);
const PLAIN = /^("([^"]|"")+"|[A-Za-z_][A-Za-z0-9_]*)$/;
const calculated = (f: FieldJs) => !PLAIN.test(f.expression?.sql ?? '');
function colIcon(f: FieldJs) {
  if (pk.value.has(f.name)) return 'mdi-key-variant';
  if (f.dimension?.is_time ?? TIME_TYPES.has(f.datatype ?? '')) return 'mdi-calendar-blank-outline';
  if (['Integer', 'Decimal', 'Float'].includes(f.datatype ?? '')) return 'mdi-pound';
  if (f.datatype === 'Boolean') return 'mdi-toggle-switch-outline';
  return 'mdi-format-text';
}
const SHORT: Record<string, string> = { String: 'text', Integer: 'int', Decimal: 'dec', Float: 'float', Boolean: 'bool', Date: 'date', Time: 'time', DateTime: 'datetime', DateTimeTz: 'datetime tz', Opaque: '?' };
const short = (t?: string) => (t ? (SHORT[t] ?? t) : '');
</script>

<style scoped>
.lb-tn {
  width: 260px;
  user-select: none;
  -webkit-user-select: none;
  border-radius: 10px;
  border: 1px solid rgba(var(--v-border-color), 0.2);
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.06),
    0 4px 12px rgba(0, 0, 0, 0.06);
  font-size: 12.5px;
  overflow: visible;
  transition:
    opacity 0.15s,
    box-shadow 0.15s;
}
.lb-tn--sel {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 3px rgba(var(--v-theme-primary), 0.25);
}
.lb-tn--dim {
  opacity: 0.35;
}
.lb-tn__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px 2px 12px;
  border-radius: 10px 10px 0 0;
  border-top: 4px solid rgba(var(--v-theme-secondary), 0.7);
  cursor: grab;
}
.lb-tn--fact .lb-tn__head {
  border-top-color: rgb(var(--v-theme-primary));
}
.lb-tn__name {
  flex: 1;
  font-weight: 600;
  font-size: 13.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-tn__count {
  font-size: 11px;
  padding: 0 6px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.07);
  color: rgba(var(--v-theme-on-surface), 0.65);
}
.lb-tn__src {
  padding: 0 12px 6px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.5);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-tn__cols,
.lb-tn__measures {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  padding: 2px 0;
}
.lb-tn__col {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 24px;
  padding: 0 12px;
  cursor: pointer;
}
.lb-tn__col:hover {
  background: rgba(var(--v-theme-primary), 0.06);
}
.lb-tn__col--sel {
  background: rgba(var(--v-theme-primary), 0.14) !important;
}
.lb-tn__col--joined .lb-tn__cname {
  font-weight: 600;
}
.lb-tn__col--m {
  color: rgb(var(--v-theme-primary));
}
.lb-tn__cico {
  opacity: 0.75;
}
.lb-tn__cname {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-tn__calc {
  opacity: 0.6;
}
.lb-tn__type {
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.45);
}
.lb-tn__more {
  padding: 2px 12px 4px 32px;
  font-size: 11.5px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  cursor: pointer;
}
.lb-tn__more:hover {
  color: rgb(var(--v-theme-primary));
}
.lb-tn__h {
  width: 9px !important;
  height: 9px !important;
  min-width: 0 !important;
  border: 2px solid rgb(var(--v-theme-surface)) !important;
  background: rgb(var(--v-theme-primary)) !important;
  opacity: 0;
  transition: opacity 0.1s;
}
.lb-tn__col:hover .lb-tn__h,
.lb-tn__col--joined .lb-tn__h,
:global(.xy-flow__connectionline) ~ * .lb-tn__h {
  opacity: 1;
}
</style>
