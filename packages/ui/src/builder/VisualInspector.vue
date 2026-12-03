<template>
  <div class="lb-vi" data-test="visual-inspector">
    <div class="lb-vi__types">
      <v-btn
        v-for="t in VISUAL_TYPES"
        :key="t.type"
        :icon="t.icon"
        size="small"
        :variant="t.type === visual.type ? 'tonal' : 'text'"
        :color="t.type === visual.type ? 'primary' : undefined"
        :title="t.title"
        :data-test="`type-${t.type}`"
        @click="t.type !== visual.type && emit('edit', (v) => changeType(v, t.type, isField))"
      />
    </div>

    <template v-if="visual.type === 'text'">
      <v-textarea
        :model-value="visual.text ?? ''"
        label="Text (Markdown)"
        rows="6"
        auto-grow
        density="compact"
        variant="outlined"
        data-test="text-body"
        @update:model-value="(t: string) => emit('edit', (v) => void (v.text = t))"
      />
    </template>

    <template v-else>
      <v-select
        v-if="sources.length > 1"
        :model-value="visual.source"
        :items="sources"
        label="Source"
        density="compact"
        variant="outlined"
        hide-details
        class="mb-3"
        @update:model-value="(s: string) => emit('edit', (v) => void ((v.source = s), (v.encoding = {}), delete v.sort))"
      />

      <div v-for="w in wells" :key="w.key" class="lb-vi__well" :data-test="`well-${w.key}`">
        <div class="lb-vi__wlabel">
          {{ w.label }}<span v-if="w.required" class="text-error">*</span>
          <span class="text-medium-emphasis ml-1">{{ w.kind === 'measure' ? 'metric' : w.kind === 'field' ? 'field' : 'field or metric' }}{{ w.multi ? 's' : '' }}</span>
        </div>
        <div
          class="lb-vi__drop"
          :class="{ 'lb-vi__drop--over': over === w.key }"
          @dragover="onDragOver($event, w.key)"
          @dragleave="over = null"
          @drop="onDrop($event, w)"
        >
          <v-menu v-for="(it, i) in wellItems(visual, w.key)" :key="i + JSON.stringify(it)" location="bottom start">
            <template #activator="{ props: mp }">
              <v-chip v-bind="mp" size="small" closable class="ma-1" :color="isField(it) ? undefined : 'primary'" variant="tonal" @click:close="remove(w.key, i)">
                {{ itemLabel(it) }}
              </v-chip>
            </template>
            <v-list density="compact">
              <template v-if="isField(it) && isTime(it)">
                <v-list-subheader>Time grain</v-list-subheader>
                <v-list-item v-for="g in GRAINS" :key="g.value" :active="grainOf(it) === g.value" :title="g.title" @click="replace(w.key, i, withGrain(it, g.value))" />
              </template>
              <template v-if="!isField(it)">
                <template v-if="aggOf(it)">
                  <v-list-subheader>Aggregate</v-list-subheader>
                  <v-list-item v-for="(t, a) in AGG_LABEL" :key="a" :active="aggOf(it) === a" :title="t" @click="replace(w.key, i, withAgg(it, a))" />
                </template>
                <v-list-subheader>Show as</v-list-subheader>
                <v-list-item :active="!calcOf(it)" title="Value" @click="replace(w.key, i, withCalc(it, null))" />
                <v-list-item v-for="(t, c) in CALC_LABEL" :key="c" :active="calcOf(it) === c" :title="t" @click="replace(w.key, i, withCalc(it, c))" />
              </template>
              <v-list-item v-if="w.multi && i > 0" prepend-icon="mdi-arrow-up" title="Move up" @click="moveUp(w.key, i)" />
            </v-list>
          </v-menu>
          <v-autocomplete
            v-if="w.multi || !wellItems(visual, w.key).length"
            :items="candidates(w)"
            item-title="title"
            item-value="key"
            :model-value="null"
            density="compact"
            variant="plain"
            hide-details
            placeholder="Add…"
            class="lb-vi__add"
            :data-test="`add-${w.key}`"
            @update:model-value="(k: string | null) => k && add(w, k)"
          />
        </div>
      </div>

      <div class="lb-vi__sec">Options</div>
      <template v-if="visual.type === 'bar'">
        <v-btn-toggle :model-value="(enc.orientation as string | undefined) ?? 'vertical'" density="compact" variant="outlined" divided mandatory class="mb-2" @update:model-value="(o: string) => setEnc('orientation', o === 'vertical' ? undefined : o)">
          <v-btn value="vertical" icon="mdi-chart-bar" title="Columns" />
          <v-btn value="horizontal" icon="mdi-chart-gantt" title="Bars" />
        </v-btn-toggle>
      </template>
      <v-select
        v-if="visual.type === 'bar' || visual.type === 'area'"
        :model-value="(enc.stack as string | undefined) ?? 'none'"
        :items="[{ title: 'Side by side', value: 'none' }, { title: 'Stacked', value: 'stacked' }, { title: '100% stacked', value: 'percent' }]"
        label="Series"
        density="compact"
        variant="outlined"
        hide-details
        class="mb-2"
        @update:model-value="(s: string) => setEnc('stack', s === 'none' ? undefined : s)"
      />
      <v-switch v-if="visual.type === 'pie'" :model-value="!!enc.donut" label="Donut" density="compact" hide-details color="primary" @update:model-value="(b) => setEnc('donut', b || undefined)" />
      <v-switch v-if="visual.type === 'combo'" :model-value="!!enc.secondaryAxis" label="Lines on a second axis" density="compact" hide-details color="primary" @update:model-value="(b) => setEnc('secondaryAxis', b || undefined)" />
      <v-select
        v-if="visual.type === 'kpi'"
        :model-value="(enc.comparison as { type?: string } | undefined)?.type ?? 'none'"
        :items="[{ title: 'No comparison', value: 'none' }, { title: 'vs previous period', value: 'previous_period' }, { title: 'vs last year', value: 'year_over_year' }]"
        label="Comparison"
        density="compact"
        variant="outlined"
        hide-details
        class="mb-2"
        data-test="kpi-comparison"
        @update:model-value="(c: string) => setEnc('comparison', c === 'none' ? undefined : { type: c })"
      />
      <v-switch v-if="visual.type === 'table'" :model-value="!!enc.totals" label="Totals row" density="compact" hide-details color="primary" @update:model-value="(b) => setEnc('totals', b || undefined)" />
      <v-switch v-if="visual.type === 'matrix'" :model-value="enc.subtotals !== false" label="Subtotals" density="compact" hide-details color="primary" @update:model-value="(b) => setEnc('subtotals', b ? undefined : false)" />
      <template v-if="visual.type === 'slicer'">
        <v-select
          :model-value="(enc.mode as string | undefined) ?? 'list'"
          :items="[{ title: 'List', value: 'list' }, { title: 'Dropdown', value: 'dropdown' }, { title: 'Date range', value: 'date_range' }]"
          label="Style"
          density="compact"
          variant="outlined"
          hide-details
          class="mb-2"
          @update:model-value="(m: string) => setEnc('mode', m)"
        />
        <v-switch :model-value="enc.multi !== false" label="Multiple values" density="compact" hide-details color="primary" @update:model-value="(b) => setEnc('multi', b ? undefined : false)" />
      </template>

      <template v-if="sortable">
        <div class="d-flex ga-2 mt-2">
          <v-select
            :model-value="visual.sort ? JSON.stringify(visual.sort.by) : ''"
            :items="[{ title: 'Default order', value: '' }, ...sortItems]"
            label="Sort by"
            density="compact"
            variant="outlined"
            hide-details
            data-test="sort-by"
            @update:model-value="(k: string) => emit('edit', (v) => void (k ? (v.sort = { by: JSON.parse(k), dir: v.sort?.dir ?? 'desc' }) : delete v.sort))"
          />
          <v-btn
            v-if="visual.sort"
            :icon="visual.sort.dir === 'asc' ? 'mdi-sort-ascending' : 'mdi-sort-descending'"
            variant="text"
            size="small"
            :title="visual.sort.dir === 'asc' ? 'Ascending' : 'Descending'"
            @click="emit('edit', (v) => void (v.sort!.dir = v.sort!.dir === 'asc' ? 'desc' : 'asc'))"
          />
        </div>
        <v-text-field
          :model-value="visual.limit ?? ''"
          label="Show at most (rows)"
          type="number"
          min="1"
          density="compact"
          variant="outlined"
          hide-details
          class="mt-2"
          @change="(e: Event) => emit('edit', (v) => { const n = parseInt((e.target as HTMLInputElement).value, 10); if (n > 0) v.limit = n; else delete v.limit; })"
        />
      </template>
    </template>

    <div class="lb-vi__sec">Format</div>
    <v-text-field
      :model-value="visual.format?.title ?? ''"
      label="Title"
      density="compact"
      variant="outlined"
      hide-details
      class="mb-2"
      data-test="visual-title"
      @update:model-value="(t: string) => setFormat('title', t || undefined)"
    />
    <template v-if="visual.type !== 'text'">
      <div class="d-flex ga-2">
        <v-select
          :model-value="visual.format?.numberFormat?.type ?? ''"
          :items="[{ title: 'Model default', value: '' }, { title: 'Number', value: 'number' }, { title: 'Currency', value: 'currency' }, { title: 'Percent', value: 'percent' }, { title: 'Compact (1.2k)', value: 'compact' }]"
          label="Numbers"
          density="compact"
          variant="outlined"
          hide-details
          @update:model-value="(t: string) => setNumber({ type: (t || undefined) as NumberFormat['type'] })"
        />
        <v-text-field
          v-if="visual.format?.numberFormat?.type === 'currency'"
          :model-value="visual.format?.numberFormat?.currency ?? ''"
          label="Currency"
          placeholder="EUR"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 90px"
          @change="(e: Event) => setNumber({ currency: (e.target as HTMLInputElement).value.toUpperCase() || undefined })"
        />
        <v-text-field
          :model-value="visual.format?.numberFormat?.decimals ?? ''"
          label="Decimals"
          type="number"
          min="0"
          max="10"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 90px"
          @change="(e: Event) => { const n = parseInt((e.target as HTMLInputElement).value, 10); setNumber({ decimals: n >= 0 && n <= 10 ? n : undefined }); }"
        />
      </div>
      <div class="d-flex flex-wrap">
        <v-switch v-if="hasLegend" :model-value="visual.format?.legend !== false" label="Legend" density="compact" hide-details color="primary" class="mr-4" @update:model-value="(b) => setFormat('legend', b ? undefined : false)" />
        <v-switch v-if="hasLegend" :model-value="!!visual.format?.dataLabels" label="Data labels" density="compact" hide-details color="primary" @update:model-value="(b) => setFormat('dataLabels', b || undefined)" />
      </div>
    </template>

    <div class="lb-vi__actions">
      <v-btn size="small" variant="text" prepend-icon="mdi-content-copy" @click="emit('duplicate')">Duplicate</v-btn>
      <v-btn size="small" variant="text" prepend-icon="mdi-arrange-bring-to-front" @click="emit('front')">To front</v-btn>
      <v-spacer />
      <v-btn size="small" variant="text" color="error" prepend-icon="mdi-delete-outline" data-test="delete-visual" @click="emit('delete')">Delete</v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { VAutocomplete, VBtn, VBtnToggle, VChip, VList, VListItem, VListSubheader, VMenu, VSelect, VSpacer, VSwitch, VTextarea, VTextField } from 'vuetify/components';
import type { Measure } from '@lakebi/core';
import type { NumberFormat, Visual, VisualFormat } from '../engine/report';
import { DRAG_TYPE, type FieldEntry } from './fields';
import { AGG_LABEL, CALC_LABEL, changeType, itemLabel, setWell, VISUAL_TYPES, WELLS, wellItems, type Item, type WellDef } from './wells';

const props = defineProps<{ visual: Visual; sources: Array<{ title: string; value: string }>; fields: FieldEntry[] }>();
const emit = defineEmits<{ edit: [fn: (v: Visual) => Visual | void]; delete: []; duplicate: []; front: [] }>();

const GRAINS = [
  { title: 'Exact', value: '' },
  { title: 'Day', value: 'day' },
  { title: 'Week', value: 'week' },
  { title: 'Month', value: 'month' },
  { title: 'Quarter', value: 'quarter' },
  { title: 'Year', value: 'year' },
];

const enc = computed(() => (props.visual.encoding ?? {}) as Record<string, unknown>);
const wells = computed(() => WELLS[props.visual.type]);
const byRef = computed(() => new Map(props.fields.filter((f) => typeof f.item === 'string').map((f) => [f.item as string, f])));
const isField = (i: Item) => typeof i === 'string' && !!byRef.value.get(i.split('@')[0])?.isField;
const isTime = (i: Item) => typeof i === 'string' && !!byRef.value.get(i.split('@')[0])?.time;
const grainOf = (i: Item) => (typeof i === 'string' ? (i.split('@')[1] ?? '') : '');
const withGrain = (i: Item, g: string): Item => (typeof i === 'string' ? i.split('@')[0] + (g ? `@${g}` : '') : i);
const baseOf = (i: Item): string | { agg: string; column: string } => (typeof i === 'object' && 'of' in i ? (i.of as string | { agg: string; column: string }) : (i as string | { agg: string; column: string }));
const calcOf = (i: Item) => (typeof i === 'object' && 'of' in i ? (i.calc ?? null) : null);
const aggOf = (i: Item) => {
  const b = baseOf(i);
  return typeof b === 'object' ? b.agg : null;
};
const withCalc = (i: Item, c: string | null): Item => (c ? ({ of: baseOf(i), calc: c } as Measure) : (baseOf(i) as Measure));
const withAgg = (i: Item, a: string): Item => {
  const b = baseOf(i) as { agg: string; column: string };
  const nb = { ...b, agg: a };
  const c = calcOf(i);
  return (c ? { of: nb, calc: c } : nb) as Measure;
};

/** Autocomplete keys are JSON of the item. */
function candidates(w: WellDef) {
  const have = new Set(wellItems(props.visual, w.key).map((i) => JSON.stringify(i)));
  return props.fields
    .filter((f) => w.kind === 'any' || f.isField === (w.kind === 'field'))
    .filter((f) => !have.has(JSON.stringify(f.item)))
    .map((f) => ({ title: `${f.group} · ${f.label}`, key: JSON.stringify(f.item) }));
}

function add(w: WellDef, key: string) {
  const item = JSON.parse(key) as Item;
  emit('edit', (v) => setWell(v, w.key, w.multi ? [...wellItems(v, w.key), item] : [item]));
}
function remove(key: string, i: number) {
  emit('edit', (v) => setWell(v, key, wellItems(v, key).filter((_, j) => j !== i)));
}
function replace(key: string, i: number, item: Item) {
  emit('edit', (v) => setWell(v, key, wellItems(v, key).map((x, j) => (j === i ? item : x))));
}
function moveUp(key: string, i: number) {
  emit('edit', (v) => {
    const xs = wellItems(v, key);
    [xs[i - 1], xs[i]] = [xs[i], xs[i - 1]];
    setWell(v, key, xs);
  });
}
function setEnc(k: string, val: unknown) {
  emit('edit', (v) => {
    const e = { ...(v.encoding ?? {}) };
    if (val === undefined) delete e[k];
    else e[k] = val;
    v.encoding = e;
  });
}
function setFormat<K extends keyof VisualFormat>(k: K, val: VisualFormat[K] | undefined) {
  emit('edit', (v) => {
    const f = { ...(v.format ?? {}) };
    if (val === undefined) delete f[k];
    else f[k] = val;
    if (Object.keys(f).length) v.format = f;
    else delete v.format;
  });
}
function setNumber(patch: Partial<NumberFormat>) {
  const n: NumberFormat = { ...(props.visual.format?.numberFormat ?? {}), ...patch };
  for (const k of Object.keys(n) as Array<keyof NumberFormat>) if (n[k] === undefined) delete n[k];
  if (n.type !== 'currency') delete n.currency;
  setFormat('numberFormat', Object.keys(n).length ? n : undefined);
}

const sortable = computed(() => !['kpi', 'slicer', 'text', 'map'].includes(props.visual.type));
const sortItems = computed(() =>
  wells.value.flatMap((w) => wellItems(props.visual, w.key)).map((i) => ({ title: itemLabel(i), value: JSON.stringify(i) })),
);
const hasLegend = computed(() => ['bar', 'line', 'area', 'combo', 'pie', 'scatter'].includes(props.visual.type));

// ---- drops onto a well ----
const over = ref<string | null>(null);
function onDragOver(e: DragEvent, key: string) {
  if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
  e.preventDefault();
  over.value = key;
}
function onDrop(e: DragEvent, w: WellDef) {
  over.value = null;
  const raw = e.dataTransfer?.getData(DRAG_TYPE);
  if (!raw) return;
  e.preventDefault();
  const entry = JSON.parse(raw) as FieldEntry;
  if (w.kind !== 'any' && entry.isField !== (w.kind === 'field')) return;
  add(w, JSON.stringify(entry.item));
}
</script>

<style scoped>
.lb-vi {
  padding: 12px;
}
.lb-vi :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}
.lb-vi__types {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-bottom: 12px;
}
.lb-vi__well {
  margin-bottom: 10px;
}
.lb-vi__wlabel {
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 2px;
}
.lb-vi__wlabel .text-medium-emphasis {
  font-weight: 400;
}
.lb-vi__drop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-height: 36px;
  padding: 2px 4px;
  border: 1px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 6px;
}
.lb-vi__drop--over {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
}
.lb-vi__add {
  flex: 1;
  min-width: 120px;
}
.lb-vi__add :deep(.v-field__input) {
  padding-top: 4px;
  padding-bottom: 4px;
  min-height: 28px;
  font-size: 13px;
}
.lb-vi__sec {
  margin: 14px 0 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.lb-vi__actions {
  display: flex;
  align-items: center;
  margin-top: 16px;
  padding-top: 8px;
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
}
</style>
