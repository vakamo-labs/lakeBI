<template>
  <v-dialog :model-value="modelValue" max-width="1040" scrollable @update:model-value="emit('update:modelValue', $event)">
    <v-card data-test="relationship-dialog" class="lb-rel">
      <v-card-title class="d-flex align-center">
        <v-icon class="mr-2" color="secondary">mdi-vector-link</v-icon>
        {{ original ? 'Edit relationship' : 'New relationship' }}
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" title="Close" @click="emit('update:modelValue', false)" />
      </v-card-title>
      <v-card-text class="lb-rel__body">
        <p class="text-body-2 text-medium-emphasis mb-3">
          Pick the table and key columns on each side. Many rows on the first side point to one row on the second. Rows in the preview are the first five; key columns are highlighted.
        </p>

        <section v-for="side in sides" :key="side.key" class="lb-rel__side" :data-test="`rel-side-${side.key}`">
          <div class="lb-rel__sidehead">
            <span class="lb-rel__badge">{{ side.key === 'from' ? '*' : '1' }}</span>
            <span class="text-subtitle-2">{{ side.key === 'from' ? 'Many side' : 'One side' }}</span>
            <span v-if="stats[side.key]" class="text-caption text-medium-emphasis ml-3" :data-test="`rel-stats-${side.key}`">
              {{ fmt(stats[side.key]!.n) }} rows · {{ fmt(stats[side.key]!.d) }} distinct keys{{ stats[side.key]!.nulls ? ` · ${fmt(stats[side.key]!.nulls)} blank` : '' }}
              <v-icon v-if="unique(side.key)" size="14" color="success" class="ml-1" title="Key values are unique">mdi-check-decagram</v-icon>
            </span>
          </div>
          <div class="d-flex ga-3 mb-2">
            <v-autocomplete
              :model-value="side.ds.value"
              :items="tables"
              label="Table"
              density="compact"
              variant="outlined"
              hide-details
              style="max-width: 280px"
              :data-test="`rel-table-${side.key}`"
              @update:model-value="(v: string) => setTable(side.key, v)"
            />
            <v-autocomplete
              :model-value="side.cols.value"
              :items="fieldItems(side.ds.value)"
              label="Key columns"
              multiple
              chips
              closable-chips
              density="compact"
              variant="outlined"
              hide-details
              :data-test="`rel-cols-${side.key}`"
              @update:model-value="(v: string[]) => (side.cols.value = v)"
            />
          </div>
          <div class="lb-rel__preview">
            <v-progress-linear v-if="loadingPreview[side.key]" indeterminate height="2" />
            <div v-if="previewError[side.key]" class="text-caption text-error pa-2">{{ previewError[side.key] }}</div>
            <v-table v-else-if="preview[side.key]" density="compact" class="lb-rel__grid">
              <thead>
                <tr>
                  <th v-for="c in preview[side.key]!.columns" :key="c" :class="{ 'lb-rel__key': side.cols.value.includes(c) }" @click="toggleCol(side.key, c)">
                    {{ c }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in preview[side.key]!.rows" :key="i">
                  <td v-for="(v, j) in r" :key="j" :class="{ 'lb-rel__key': side.cols.value.includes(preview[side.key]!.columns[j]) }">{{ cell(v) }}</td>
                </tr>
              </tbody>
            </v-table>
            <div v-else-if="!side.ds.value" class="text-caption text-medium-emphasis pa-3">Pick a table.</div>
          </div>
        </section>

        <div class="lb-rel__verdict">
          <v-btn variant="tonal" size="small" prepend-icon="mdi-swap-vertical" data-test="rel-swap" @click="swap">Swap sides</v-btn>
          <v-select
            v-model="card"
            :items="cardItems"
            label="Cardinality"
            density="compact"
            variant="outlined"
            hide-details
            style="max-width: 240px"
            data-test="rel-cardinality"
          />
          <v-progress-circular v-if="analysing" indeterminate size="18" width="2" />
          <v-chip v-else-if="detected" size="small" variant="tonal" :color="detected === 'many-to-many' ? 'error' : 'success'" data-test="rel-detected">
            Detected: {{ CARDINALITY_LABEL[detected] }}
          </v-chip>
        </div>

        <v-alert v-if="swappedNote" type="info" variant="tonal" density="compact" class="mt-3">{{ swappedNote }}</v-alert>
        <v-alert v-if="detected === 'one-to-many'" type="warning" variant="tonal" density="compact" class="mt-3">
          The second table's keys repeat and the first table's do not: the sides look swapped.
          <template #append><v-btn size="small" variant="text" @click="swap">Swap</v-btn></template>
        </v-alert>
        <v-alert v-if="detected === 'many-to-many'" type="error" variant="tonal" density="compact" class="mt-3" data-test="rel-many-many">
          Neither side's key is unique, so every match would count rows more than once. Pick the key of the one side (often its primary key), or add a table with one row per key between them.
        </v-alert>
        <v-alert v-if="integrity" :type="integrity.orphans ? 'warning' : 'success'" variant="tonal" density="compact" class="mt-3" data-test="rel-integrity">
          <template v-if="integrity.orphans">
            {{ fmt(integrity.orphans) }} row{{ integrity.orphans === 1 ? '' : 's' }} of {{ fromDs }} ({{ fmt(integrity.keys) }} key value{{ integrity.keys === 1 ? '' : 's' }}) have no match in {{ toDs }}. They will be grouped under “(blank)”.
          </template>
          <template v-else>Every key in {{ fromDs }} has a match in {{ toDs }}.</template>
        </v-alert>
        <v-alert v-if="analysisError" type="warning" variant="tonal" density="compact" class="mt-3">Could not check the data: {{ analysisError }}</v-alert>
        <v-alert v-if="mismatch" type="error" variant="tonal" density="compact" class="mt-3">Pick the same number of key columns on both sides.</v-alert>

        <v-expansion-panels variant="accordion" class="mt-3">
          <v-expansion-panel title="Advanced">
            <v-expansion-panel-text>
              <v-text-field :model-value="name" label="Relationship name" density="compact" variant="outlined" hide-details data-test="rel-name" @update:model-value="(v: string) => ((name = v), (nameTouched = true))" />
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mt-3">{{ error }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="original" variant="text" color="error" prepend-icon="mdi-delete-outline" data-test="rel-delete" @click="emit('delete', original)">Delete</v-btn>
        <v-spacer />
        <v-btn variant="text" @click="emit('update:modelValue', false)">Cancel</v-btn>
        <v-btn variant="flat" color="primary" :disabled="!ok" data-test="rel-save" @click="save">{{ original ? 'Apply' : 'Create relationship' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { VAlert, VAutocomplete, VBtn, VCard, VCardActions, VCardText, VCardTitle, VChip, VDialog, VExpansionPanel, VExpansionPanels, VExpansionPanelText, VIcon, VProgressCircular, VProgressLinear, VSelect, VSpacer, VTable, VTextField } from 'vuetify/components';
import type { ModelJs, RelationshipSpec } from '../builder/modelDoc';
import { singularName, uniqueName } from '../builder/catalog';
import type { ExecutionBackend } from '../engine/types';
import { CARDINALITY_LABEL, cardinality, keyStatsSql, num, orphanSql, type Cardinality, type KeyStats } from './profile';

type Side = 'from' | 'to';
const props = defineProps<{
  modelValue: boolean;
  model: ModelJs;
  initial: Partial<RelationshipSpec>;
  /** Name of the relationship being edited; null for a new one. */
  original: string | null;
  relationOf: (ds: string) => string;
  backend?: ExecutionBackend;
  error?: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [v: boolean]; save: [r: RelationshipSpec, original: string | null]; delete: [name: string] }>();

const fromDs = ref('');
const toDs = ref('');
const fromCols = ref<string[]>([]);
const toCols = ref<string[]>([]);
const name = ref('');
const nameTouched = ref(false);
const card = ref<'many-to-one' | 'one-to-one'>('many-to-one');
const cardItems = [
  { title: CARDINALITY_LABEL['many-to-one'], value: 'many-to-one' },
  { title: CARDINALITY_LABEL['one-to-one'], value: 'one-to-one' },
];
const sides = [
  { key: 'from' as Side, ds: fromDs, cols: fromCols },
  { key: 'to' as Side, ds: toDs, cols: toCols },
];

const tables = computed(() => (props.model.datasets ?? []).map((d) => d.name));
const dsOf = (n: string) => props.model.datasets?.find((d) => d.name === n);
const fieldItems = (ds: string) => (dsOf(ds)?.fields ?? []).map((f) => ({ title: `${f.name}${f.datatype ? ` · ${f.datatype}` : ''}`, value: f.name }));
const exprOf = (ds: string, f: string) => dsOf(ds)?.fields?.find((x) => x.name === f)?.expression?.sql ?? `"${f}"`;
const mismatch = computed(() => fromCols.value.length > 0 && toCols.value.length > 0 && fromCols.value.length !== toCols.value.length);
const ok = computed(
  () => !!fromDs.value && !!toDs.value && fromDs.value !== toDs.value && fromCols.value.length > 0 && !mismatch.value && !!name.value && detected.value !== 'many-to-many',
);

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    const i = props.initial;
    fromDs.value = i.from ?? '';
    toDs.value = i.to ?? '';
    fromCols.value = i.fromColumns ?? [];
    toCols.value = i.toColumns ?? [];
    if (toDs.value && !toCols.value.length) toCols.value = [...(dsOf(toDs.value)?.primary_key ?? [])];
    if (fromDs.value && toDs.value && !fromCols.value.length && toCols.value.length) {
      const fields = (dsOf(fromDs.value)?.fields ?? []).map((f) => f.name);
      fromCols.value = toCols.value.map((k) => fields.find((f) => f === k || f === `${singularName(toDs.value)}_${k}`) ?? '').filter(Boolean);
    }
    name.value = props.original ?? i.name ?? '';
    nameTouched.value = !!props.original;
    swappedNote.value = '';
    autoSwapped = false;
    card.value = 'many-to-one';
    suggestName();
  },
  { immediate: true },
);
function suggestName() {
  if (nameTouched.value || !fromDs.value || !toDs.value) return;
  name.value = uniqueName(`${fromDs.value}_${singularName(toDs.value)}`, (props.model.relationships ?? []).map((r) => r.name).filter((n) => n !== props.original));
}
watch([fromDs, toDs], suggestName);

function setTable(side: Side, ds: string) {
  if (side === 'from') {
    fromDs.value = ds;
    fromCols.value = [];
  } else {
    toDs.value = ds;
    toCols.value = [...(dsOf(ds)?.primary_key ?? [])];
  }
}
function toggleCol(side: Side, c: string) {
  const r = side === 'from' ? fromCols : toCols;
  r.value = r.value.includes(c) ? r.value.filter((x) => x !== c) : [...r.value, c];
}
function swap() {
  [fromDs.value, toDs.value] = [toDs.value, fromDs.value];
  [fromCols.value, toCols.value] = [toCols.value, fromCols.value];
  swappedNote.value = '';
  nameTouched.value = false;
  suggestName();
}

// ---- data preview per side ----
const preview = reactive<Record<Side, { columns: string[]; rows: unknown[][] } | null>>({ from: null, to: null });
const loadingPreview = reactive<Record<Side, boolean>>({ from: false, to: false });
const previewError = reactive<Record<Side, string>>({ from: '', to: '' });
async function loadPreview(side: Side, ds: string) {
  preview[side] = null;
  previewError[side] = '';
  if (!ds || !props.backend) return;
  const fields = dsOf(ds)?.fields ?? [];
  if (!fields.length) return;
  loadingPreview[side] = true;
  try {
    const cols = fields.map((f) => `${f.expression?.sql ?? `"${f.name}"`} AS "${f.name.replace(/"/g, '""')}"`).join(', ');
    preview[side] = await props.backend.run(`SELECT ${cols} FROM ${props.relationOf(ds)} LIMIT 5`, undefined, { label: `preview ${ds}` });
  } catch (e) {
    previewError[side] = String((e as Error)?.message ?? e);
  } finally {
    loadingPreview[side] = false;
  }
}
watch(() => [props.modelValue, fromDs.value] as const, ([o, d]) => o && loadPreview('from', d), { immediate: true });
watch(() => [props.modelValue, toDs.value] as const, ([o, d]) => o && loadPreview('to', d), { immediate: true });

// ---- analysis: key uniqueness and unmatched keys ----
const stats = reactive<Record<Side, KeyStats | null>>({ from: null, to: null });
const integrity = ref<{ orphans: number; keys: number } | null>(null);
const analysing = ref(false);
const analysisError = ref('');
const swappedNote = ref('');
let autoSwapped = false;
const detected = computed<Cardinality | null>(() => (stats.from && stats.to ? cardinality(stats.from, stats.to) : null));
const unique = (s: Side) => !!stats[s] && stats[s]!.d >= stats[s]!.n - stats[s]!.nulls;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => [props.modelValue, fromDs.value, toDs.value, fromCols.value.join(','), toCols.value.join(',')],
  () => {
    clearTimeout(timer);
    stats.from = stats.to = null;
    integrity.value = null;
    analysisError.value = '';
    if (!props.modelValue || !props.backend || !fromDs.value || !toDs.value || !fromCols.value.length || fromCols.value.length !== toCols.value.length) return;
    timer = setTimeout(analyse, 250);
  },
);
async function analyse() {
  const id = ++seq;
  analysing.value = true;
  try {
    const fe = fromCols.value.map((c) => exprOf(fromDs.value, c));
    const te = toCols.value.map((c) => exprOf(toDs.value, c));
    const fr = props.relationOf(fromDs.value);
    const tr = props.relationOf(toDs.value);
    const what = `${fromDs.value} → ${toDs.value}`;
    const [a, b, o] = await Promise.all([
      props.backend!.run(keyStatsSql(fr, fe), undefined, { label: `keys of ${fromDs.value} (relationship check)` }),
      props.backend!.run(keyStatsSql(tr, te), undefined, { label: `keys of ${toDs.value} (relationship check)` }),
      props.backend!.run(orphanSql(fr, fe, tr, te), undefined, { label: `unmatched keys ${what}` }),
    ]);
    if (id !== seq) return;
    const read = (r: { columns: string[]; rows: unknown[][] }): KeyStats => ({ n: num(r.rows[0][r.columns.indexOf('n')]), d: num(r.rows[0][r.columns.indexOf('d')]), nulls: num(r.rows[0][r.columns.indexOf('nulls')]) });
    stats.from = read(a);
    stats.to = read(b);
    integrity.value = { orphans: num(o.rows[0][o.columns.indexOf('orphans')]), keys: num(o.rows[0][o.columns.indexOf('orphan_keys')]) };
    const c = cardinality(stats.from, stats.to);
    if (c === 'one-to-one') card.value = 'one-to-one';
    else if (c === 'many-to-one') card.value = 'many-to-one';
    // Dragged the wrong way round: put the one side second, once.
    if (c === 'one-to-many' && !props.original && !autoSwapped) {
      autoSwapped = true;
      swap();
      swappedNote.value = `Swapped: ${fromDs.value} is the many side and ${toDs.value} the one side.`;
    }
  } catch (e) {
    if (id === seq) analysisError.value = String((e as Error)?.message ?? e);
  } finally {
    if (id === seq) analysing.value = false;
  }
}

const fmt = (n: number) => n.toLocaleString();
const cell = (v: unknown) => (v === null || v === undefined ? '∅' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

function save() {
  emit('save', { name: name.value.trim(), from: fromDs.value, to: toDs.value, fromColumns: fromCols.value, toColumns: toCols.value }, props.original);
}
</script>

<style scoped>
.lb-rel__body {
  max-height: 78vh;
}
.lb-rel__side {
  padding: 12px;
  margin-bottom: 12px;
  border: 1px solid rgba(var(--v-border-color), 0.15);
  border-radius: 8px;
}
.lb-rel__sidehead {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.lb-rel__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-weight: 700;
  background: rgba(var(--v-theme-primary), 0.12);
  color: rgb(var(--v-theme-primary));
}
.lb-rel__preview {
  border: 1px solid rgba(var(--v-border-color), 0.12);
  border-radius: 6px;
  overflow: auto;
  max-height: 200px;
}
.lb-rel__grid th {
  cursor: pointer;
  white-space: nowrap;
  font-size: 12px !important;
}
.lb-rel__grid td {
  white-space: nowrap;
  font-size: 12px !important;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lb-rel__key {
  background: rgba(var(--v-theme-primary), 0.1);
  font-weight: 600;
}
.lb-rel__verdict {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
</style>
