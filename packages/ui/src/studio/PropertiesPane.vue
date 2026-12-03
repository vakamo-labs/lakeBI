<template>
  <div class="lb-pp" data-test="properties-pane">
    <div class="lb-pp__head">
      <v-icon size="20" :color="headIconColor" class="mr-2">{{ headIcon }}</v-icon>
      <div class="lb-pp__title">
        <div class="lb-pp__kind">{{ kindLabel }}</div>
        <div class="lb-pp__name" :title="headName">{{ headName }}</div>
      </div>
      <v-menu v-if="actions.length" location="bottom end">
        <template #activator="{ props: mp }">
          <v-btn v-bind="mp" icon="mdi-dots-vertical" size="small" variant="text" title="Actions" data-test="props-actions" />
        </template>
        <v-list density="compact">
          <v-list-item v-for="a in actions" :key="a.title" :prepend-icon="a.icon" :title="a.title" :base-color="a.danger ? 'error' : undefined" @click="a.run" />
        </v-list>
      </v-menu>
    </div>

    <div class="lb-pp__scroll">
      <v-expansion-panels v-model="openGroups" multiple variant="accordion" class="lb-pp__groups">
        <!-- ===== Model ===== -->
        <template v-if="sel.kind === 'model'">
          <v-expansion-panel value="general" title="General">
            <v-expansion-panel-text>
              <v-text-field :model-value="m.name ?? ''" label="Model name" v-bind="field" data-test="model-name" @change="(e: Event) => setProp({ kind: 'model' }, 'name', val(e) || m.name)" />
              <v-textarea :model-value="m.description ?? ''" label="Description" rows="2" auto-grow v-bind="field" @change="(e: Event) => setProp({ kind: 'model' }, 'description', val(e))" />
              <div class="text-caption text-medium-emphasis mb-2">
                Written in <a href="https://github.com/apache/ossie" target="_blank" rel="noopener">Apache Ossie</a> {{ m.version ?? '' }}: the open semantic model standard. Portable to any tool that reads Ossie.
              </div>
              <div class="lb-pp__stats">
                <div><b>{{ m.datasets?.length ?? 0 }}</b> tables</div>
                <div><b>{{ m.relationships?.length ?? 0 }}</b> relationships</div>
                <div><b>{{ measureCount }}</b> measures</div>
              </div>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <AiContextPanel :value="m.ai_context" @set="(v) => setProp({ kind: 'model' }, 'ai_context', v)" />
        </template>

        <!-- ===== Table ===== -->
        <template v-else-if="sel.kind === 'dataset' && ds">
          <v-expansion-panel value="general" title="General">
            <v-expansion-panel-text>
              <v-text-field :model-value="ds.name" label="Name" v-bind="field" :error-messages="renameError" data-test="dataset-name" @change="(e: Event) => rename(val(e))" />
              <v-text-field
                :model-value="ds.source"
                label="Source table"
                v-bind="field"
                :hint="studio.missingSources.value[ds.name] ? '' : 'warehouse.namespace.table'"
                persistent-hint
                :error-messages="studio.missingSources.value[ds.name] ? `This table is ${studio.missingSources.value[ds.name]}.` : ''"
                @change="(e: Event) => setProp(target!, 'source', val(e) || ds!.source)">
                <template #append-inner>
                  <v-btn size="x-small" variant="text" class="text-none" prepend-icon="mdi-table-search" data-test="pick-source" @click.stop="studio.pickSource(ds!.name)">Pick…</v-btn>
                </template>
              </v-text-field>
              <v-textarea :model-value="ds.description ?? ''" label="Description" rows="2" auto-grow v-bind="field" @change="(e: Event) => setProp(target!, 'description', val(e))" />
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel value="keys" title="Keys">
            <v-expansion-panel-text>
              <v-autocomplete
                :model-value="ds.primary_key ?? []"
                :items="(ds.fields ?? []).map((f) => f.name)"
                label="Primary key"
                multiple
                chips
                closable-chips
                v-bind="field"
                hint="Columns that identify one row. Relationships point at it."
                persistent-hint
                data-test="primary-key"
                @update:model-value="(v: string[]) => setProp(target!, 'primary_key', v, true)"
              />
              <div class="lb-pp__label mt-3">Relationships</div>
              <div v-if="!dsRels.length" class="text-caption text-medium-emphasis">None. Drag one of its columns onto another table's column.</div>
              <div v-for="r in dsRels" :key="r.name" class="lb-pp__link" @click="studio.select({ kind: 'relationship', name: r.name })">
                <v-icon size="14" class="mr-1">mdi-vector-line</v-icon>
                {{ r.from }}.{{ r.from_columns.join('+') }} → {{ r.to }}.{{ r.to_columns.join('+') }}
              </div>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <AiContextPanel :value="ds.ai_context" @set="(v) => setProp(target!, 'ai_context', v)" />
        </template>

        <!-- ===== Column ===== -->
        <template v-else-if="sel.kind === 'field' && fld && ds">
          <v-expansion-panel value="general" title="General">
            <v-expansion-panel-text>
              <v-text-field :model-value="fld.name" label="Name" v-bind="field" :error-messages="renameError" data-test="field-name" @change="(e: Event) => rename(val(e))" />
              <div class="lb-pp__label">Expression</div>
              <CodeEditor
                v-model="draft"
                language="sql"
                inline
                :completions="studio.completionsFor(ds.name)"
                :diagnostics="exprDiags"
                placeholder="column or SQL expression, e.g. first_name || ' ' || last_name"
                data-test="field-expression"
                @blur="commitExpr"
                @run="commitExpr"
              />
              <div v-for="(d, i) in exprMessages" :key="i" class="lb-pp__err">{{ d }}</div>
              <v-textarea :model-value="fld.description ?? ''" label="Description" rows="2" auto-grow v-bind="field" class="mt-3" @change="(e: Event) => setProp(target!, 'description', val(e))" />
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel value="type" title="Type & role">
            <v-expansion-panel-text>
              <v-select :model-value="fld.datatype ?? ''" :items="DATATYPE_ITEMS" label="Data type" v-bind="field" data-test="field-datatype" @update:model-value="(v: string) => setProp(target!, 'datatype', v)" />
              <v-btn-toggle :model-value="timeRole" density="compact" variant="outlined" divided mandatory class="mb-3 lb-pp__toggle" @update:model-value="setTimeRole">
                <v-btn value="auto" size="small">Time: auto</v-btn>
                <v-btn value="yes" size="small">Time</v-btn>
                <v-btn value="no" size="small">Not time</v-btn>
              </v-btn-toggle>
              <v-switch :model-value="(ds.primary_key ?? []).includes(fld.name)" label="Part of the primary key" density="compact" hide-details color="primary" @update:model-value="togglePk" />
              <v-text-field :model-value="fld.label ?? ''" label="Group label" placeholder="e.g. Address" v-bind="field" class="mt-3" @change="(e: Event) => setProp(target!, 'label', val(e))" />
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel value="usage" title="Used by">
            <v-expansion-panel-text>
              <div v-if="!usage.length" class="text-caption text-medium-emphasis">Nothing in the model uses this column.</div>
              <div v-for="u in usage" :key="u.label" class="lb-pp__link" @click="studio.select(u.sel)">
                <v-icon size="14" class="mr-1">{{ u.icon }}</v-icon>{{ u.label }}
              </div>
              <v-btn size="small" variant="text" prepend-icon="mdi-chart-box-outline" class="mt-2" @click="studio.showData(ds.name, fld.name)">Column profile</v-btn>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <AiContextPanel :value="fld.ai_context" @set="(v) => setProp(target!, 'ai_context', v)" />
        </template>

        <!-- ===== Measure ===== -->
        <template v-else-if="sel.kind === 'metric' && met">
          <v-expansion-panel value="general" title="Formula">
            <v-expansion-panel-text>
              <v-text-field :model-value="met.name" label="Name" v-bind="field" :error-messages="renameError" data-test="metric-name" @change="(e: Event) => rename(val(e))" />
              <div class="lb-pp__label d-flex align-center">
                Expression
                <v-spacer />
                <v-menu location="bottom end">
                  <template #activator="{ props: mp }">
                    <v-btn v-bind="mp" size="x-small" variant="text" append-icon="mdi-menu-down" data-test="metric-templates">Templates</v-btn>
                  </template>
                  <v-list density="compact" max-height="360">
                    <template v-if="sel.ds">
                      <v-list-subheader>Aggregate a column</v-list-subheader>
                      <v-list-item v-for="t in columnTemplates" :key="t.sql" :title="t.title" @click="applyTemplate(t.sql)" />
                    </template>
                    <template v-else>
                      <v-list-subheader>Table measures</v-list-subheader>
                      <v-list-item v-for="r in dsMetricRefs" :key="r" :title="`AGG(${r})`" @click="applyTemplate(`AGG(${r})`)" />
                      <v-list-subheader>Ratios</v-list-subheader>
                      <v-list-item v-for="t in ratioTemplates" :key="t" :title="t" @click="applyTemplate(t)" />
                    </template>
                  </v-list>
                </v-menu>
              </div>
              <CodeEditor
                v-model="draft"
                language="sql"
                inline
                :completions="studio.completionsFor(sel.ds)"
                :diagnostics="exprDiags"
                :placeholder="sel.ds ? 'SUM(amount)' : 'AGG(orders.revenue) / AGG(customers.customer_count)'"
                data-test="metric-expression"
                @blur="commitExpr"
                @run="commitExpr"
              />
              <div v-for="(d, i) in exprMessages" :key="i" class="lb-pp__err">{{ d }}</div>
              <div class="text-caption text-medium-emphasis mt-1">
                {{ sel.ds ? `An aggregate over ${sel.ds}'s columns. Add FILTER (WHERE …) for a conditional measure.` : 'Use table.column, or AGG(table.measure) to reuse a table measure.' }} ⌘↵ applies.
              </div>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel value="preview" title="Value">
            <v-expansion-panel-text>
              <div class="d-flex align-center ga-2 mb-2">
                <v-autocomplete
                  v-model="breakdown"
                  :items="breakdownItems"
                  label="Break down by"
                  clearable
                  v-bind="field"
                  class="flex-grow-1"
                  data-test="metric-breakdown"
                />
                <v-btn icon="mdi-refresh" size="small" variant="text" :loading="previewing" title="Recalculate" @click="runPreview" />
              </div>
              <div v-if="previewError" class="lb-pp__err">{{ previewError }}</div>
              <div v-else-if="previewValue !== null" class="lb-pp__value" data-test="metric-value">{{ previewValue }}</div>
              <v-table v-else-if="previewRows.length" density="compact" class="lb-pp__mini">
                <tbody>
                  <tr v-for="(r, i) in previewRows" :key="i">
                    <td>{{ r[0] ?? '(blank)' }}</td>
                    <td class="text-right">{{ r[1] }}</td>
                  </tr>
                </tbody>
              </v-table>
              <div v-else-if="!studio.validModel.value" class="text-caption text-medium-emphasis">Fix the model's problems to calculate.</div>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel value="format" title="Type & description">
            <v-expansion-panel-text>
              <v-select :model-value="met.datatype ?? ''" :items="DATATYPE_ITEMS" label="Data type" v-bind="field" @update:model-value="(v: string) => setProp(target!, 'datatype', v)" />
              <v-textarea :model-value="met.description ?? ''" label="Description" rows="2" auto-grow v-bind="field" @change="(e: Event) => setProp(target!, 'description', val(e))" />
            </v-expansion-panel-text>
          </v-expansion-panel>
          <AiContextPanel :value="met.ai_context" @set="(v) => setProp(target!, 'ai_context', v)" />
        </template>

        <!-- ===== Relationship ===== -->
        <template v-else-if="sel.kind === 'relationship' && rel">
          <v-expansion-panel value="general" title="Relationship">
            <v-expansion-panel-text>
              <div class="lb-pp__relcard">
                <div><span class="lb-pp__badge">*</span><b>{{ rel.from }}</b>.{{ rel.from_columns.join(', ') }}</div>
                <v-icon size="18" class="my-1">mdi-arrow-down</v-icon>
                <div><span class="lb-pp__badge">1</span><b>{{ rel.to }}</b>.{{ rel.to_columns.join(', ') }}</div>
              </div>
              <v-btn variant="tonal" size="small" prepend-icon="mdi-pencil-outline" class="mt-3" data-test="edit-relationship" @click="studio.editRelationship(rel.name)">Edit keys & check data</v-btn>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </template>
      </v-expansion-panels>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { compileQuery } from '@lakebi/core';
import { VAutocomplete, VBtn, VBtnToggle, VExpansionPanel, VExpansionPanels, VExpansionPanelText, VIcon, VList, VListItem, VListSubheader, VMenu, VSelect, VSpacer, VSwitch, VTable, VTextarea, VTextField } from 'vuetify/components';
import { DATATYPES, safeName } from '../builder/catalog';
import type { Target } from '../builder/modelDoc';
import { formatNumber } from '../engine/format';
import AiContextPanel from './AiContextPanel.vue';
import CodeEditor, { type EditorDiagnostic } from './CodeEditor.vue';
import { useStudio } from './context';

const studio = useStudio();
const field = { density: 'compact' as const, variant: 'outlined' as const, hideDetails: 'auto' as const, class: 'mb-3' };
const DATATYPE_ITEMS = [{ title: 'Unknown', value: '' }, ...DATATYPES.map((d) => ({ title: d, value: d }))];
const val = (e: Event) => (e.target as HTMLInputElement).value.trim();
const msg = (e: unknown) => String((e as Error)?.message ?? e);

const m = computed(() => studio.js.value);
const sel = computed(() => studio.selection.value);
const openGroups = ref(['general', 'keys', 'type', 'preview', 'usage', 'format']);

const ds = computed(() => ('ds' in sel.value && sel.value.ds ? m.value.datasets?.find((d) => d.name === (sel.value as { ds: string }).ds) : undefined));
const fld = computed(() => (sel.value.kind === 'field' ? ds.value?.fields?.find((f) => f.name === (sel.value as { name: string }).name) : undefined));
const met = computed(() => {
  const s = sel.value;
  if (s.kind !== 'metric') return undefined;
  return (s.ds ? ds.value?.metrics : m.value.metrics)?.find((x) => x.name === s.name);
});
const rel = computed(() => (sel.value.kind === 'relationship' ? m.value.relationships?.find((r) => r.name === (sel.value as { name: string }).name) : undefined));
const target = computed<Target | null>(() => {
  const s = sel.value;
  if (s.kind === 'model') return { kind: 'model' };
  if (s.kind === 'dataset') return { kind: 'dataset', ds: s.ds };
  if (s.kind === 'field') return { kind: 'field', ds: s.ds, name: s.name };
  if (s.kind === 'metric') return { kind: 'metric', ds: s.ds, name: s.name };
  return { kind: 'relationship', name: s.name };
});
const measureCount = computed(() => (m.value.metrics?.length ?? 0) + (m.value.datasets ?? []).reduce((a, d) => a + (d.metrics?.length ?? 0), 0));

const kindLabel = computed(() => ({ model: 'Model', dataset: 'Table', field: 'Column', metric: sel.value.kind === 'metric' && !sel.value.ds ? 'Model measure' : 'Measure', relationship: 'Relationship' })[sel.value.kind]);
const headName = computed(() => {
  const s = sel.value;
  if (s.kind === 'model') return m.value.name ?? '';
  if (s.kind === 'dataset') return s.ds;
  if (s.kind === 'relationship') return s.name;
  return s.ds ? `${s.ds}.${s.name}` : s.name;
});
const headIcon = computed(() => ({ model: 'mdi-graph-outline', dataset: 'mdi-table', field: 'mdi-table-column', metric: 'mdi-sigma', relationship: 'mdi-vector-line' })[sel.value.kind]);
const headIconColor = computed(() => (sel.value.kind === 'metric' ? 'primary' : 'secondary'));

// ---- edits ----
const renameError = ref('');
watch(sel, () => (renameError.value = ''));
function setProp(t: Target, key: string, v: unknown, flow = false) {
  studio.edit((d) => d.setProp(t, key, v, flow));
}
function rename(next: string) {
  renameError.value = '';
  const s = sel.value;
  const n = next.trim();
  if (!n || ('name' in s && s.name === n) || (s.kind === 'dataset' && s.ds === n)) return;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) {
    renameError.value = `Letters, digits and _ only — e.g. ${safeName(n)}`;
    return;
  }
  const err = studio.edit(
    (d) => {
      if (s.kind === 'dataset') d.renameDataset(s.ds, n);
      else if (s.kind === 'field') d.renameField(s.ds, s.name, n);
      else if (s.kind === 'metric') d.renameMetric(s.ds, s.name, n);
    },
    { quiet: true },
  );
  if (err) renameError.value = err;
  else if (s.kind === 'dataset') studio.select({ kind: 'dataset', ds: n });
  else if (s.kind === 'field') studio.select({ kind: 'field', ds: s.ds, name: n });
  else if (s.kind === 'metric') studio.select({ kind: 'metric', ds: s.ds, name: n });
}

// ---- expression draft (columns and measures) ----
const draft = ref('');
const currentExpr = computed(() => (fld.value ?? met.value)?.expression?.sql ?? '');
watch(
  () => [sel.value, currentExpr.value] as const,
  () => (draft.value = currentExpr.value),
  { immediate: true },
);
function commitExpr() {
  const t = target.value;
  const v = draft.value.trim();
  if (!t || !v || v === currentExpr.value) return;
  studio.edit((d) => d.setProp(t, 'expression', { sql: v }, true));
}
function applyTemplate(sql: string) {
  draft.value = sql;
  commitExpr();
}
/** Diagnostics whose JSON pointer is this item. */
const itemPath = computed(() => {
  const s = sel.value;
  const di = (n: string) => (m.value.datasets ?? []).findIndex((d) => d.name === n);
  if (s.kind === 'field') return `/datasets/${di(s.ds)}/fields/${ds.value?.fields?.findIndex((f) => f.name === s.name)}`;
  if (s.kind === 'metric') return s.ds ? `/datasets/${di(s.ds)}/metrics/${ds.value?.metrics?.findIndex((x) => x.name === s.name)}` : `/metrics/${m.value.metrics?.findIndex((x) => x.name === s.name)}`;
  return '';
});
const itemDiags = computed(() => (itemPath.value ? studio.diagnostics.value.filter((d) => d.path === itemPath.value || d.path.startsWith(itemPath.value + '/')) : []));
const exprDiags = computed<EditorDiagnostic[]>(() => (itemDiags.value.length ? [{ line: 1, message: itemDiags.value[0].message, severity: itemDiags.value[0].severity }] : []));
const exprMessages = computed(() => itemDiags.value.map((d) => d.message));

// ---- templates ----
const columnTemplates = computed(() => {
  const out: Array<{ title: string; sql: string }> = [{ title: 'Count rows', sql: 'COUNT(*)' }];
  for (const f of ds.value?.fields ?? []) {
    const numeric = ['Integer', 'Decimal', 'Float'].includes(f.datatype ?? '');
    if (numeric) out.push({ title: `Sum of ${f.name}`, sql: `SUM(${f.name})` }, { title: `Average of ${f.name}`, sql: `AVG(${f.name})` });
    out.push({ title: `Distinct count of ${f.name}`, sql: `COUNT(DISTINCT ${f.name})` });
    if (numeric || ['Date', 'DateTime', 'DateTimeTz'].includes(f.datatype ?? '')) out.push({ title: `Max of ${f.name}`, sql: `MAX(${f.name})` }, { title: `Min of ${f.name}`, sql: `MIN(${f.name})` });
  }
  return out;
});
const dsMetricRefs = computed(() => (m.value.datasets ?? []).flatMap((d) => (d.metrics ?? []).map((x) => `${d.name}.${x.name}`)));
const ratioTemplates = computed(() => {
  const r = dsMetricRefs.value;
  const out: string[] = [];
  for (const a of r) for (const b of r) if (a !== b && out.length < 12) out.push(`AGG(${a}) / AGG(${b})`);
  return out;
});

// ---- usage ----
const usage = computed(() => {
  const s = sel.value;
  if (s.kind !== 'field') return [];
  const out: Array<{ label: string; icon: string; sel: typeof s | { kind: 'relationship'; name: string } | { kind: 'metric'; ds: string | null; name: string } }> = [];
  const word = new RegExp(`(?<![\\w."])${s.name}(?![\\w"])`);
  const qual = new RegExp(`(?<![\\w."])${s.ds}\\.${s.name}(?![\\w"])`);
  for (const r of m.value.relationships ?? [])
    if ((r.from === s.ds && r.from_columns.includes(s.name)) || (r.to === s.ds && r.to_columns.includes(s.name))) out.push({ label: `Relationship ${r.name}`, icon: 'mdi-vector-line', sel: { kind: 'relationship', name: r.name } });
  for (const x of ds.value?.metrics ?? []) if (word.test(x.expression?.sql ?? '')) out.push({ label: `Measure ${s.ds}.${x.name}`, icon: 'mdi-sigma', sel: { kind: 'metric', ds: s.ds, name: x.name } });
  for (const x of m.value.metrics ?? []) if (qual.test(x.expression?.sql ?? '')) out.push({ label: `Model measure ${x.name}`, icon: 'mdi-sigma', sel: { kind: 'metric', ds: null, name: x.name } });
  return out;
});
function togglePk(on: boolean | null) {
  const s = sel.value;
  if (s.kind !== 'field') return;
  const pk = new Set(ds.value?.primary_key ?? []);
  if (on) pk.add(s.name);
  else pk.delete(s.name);
  setProp({ kind: 'dataset', ds: s.ds }, 'primary_key', [...pk], true);
}
const timeRole = computed(() => {
  const t = fld.value?.dimension?.is_time;
  return t === undefined ? 'auto' : t ? 'yes' : 'no';
});
function setTimeRole(v: string) {
  setProp(target.value!, 'dimension', v === 'auto' ? undefined : { is_time: v === 'yes' }, true);
}

// ---- measure value preview ----
const breakdown = ref<string | null>(null);
const breakdownItems = computed(() => (m.value.datasets ?? []).flatMap((d) => (d.fields ?? []).map((f) => `${d.name}.${f.name}`)));
const previewing = ref(false);
const previewError = ref('');
const previewValue = ref<string | null>(null);
const previewRows = ref<unknown[][]>([]);
let pseq = 0;
async function runPreview() {
  const s = sel.value;
  const model = studio.validModel.value;
  previewError.value = '';
  previewValue.value = null;
  previewRows.value = [];
  if (s.kind !== 'metric' || !model || !studio.backend) return;
  const id = ++pseq;
  previewing.value = true;
  try {
    const ref = s.ds ? `${s.ds}.${s.name}` : s.name;
    const relations: Record<string, string> = {};
    for (const d of model.datasets) relations[d.source] = studio.relationOf(d.name);
    // No undefined keys: they do not survive the wasm bridge.
    const query = breakdown.value
      ? { dimensions: [breakdown.value], measures: [ref], sort: [{ by: ref, dir: 'desc' as const }], limit: 10 }
      : { measures: [ref] };
    const opts = studio.today ? { relations, today: studio.today } : { relations };
    const c = await compileQuery(model, query, opts);
    if (c.error) throw new Error(c.error.message);
    const r = await studio.backend.run(c.ok.sql, undefined, { label: `measure ${ref}${breakdown.value ? ` by ${breakdown.value}` : ''}` });
    if (id !== pseq) return;
    const mi = r.columns.indexOf('m0');
    const fmtv = (v: unknown) => formatNumber(v, undefined);
    if (breakdown.value) {
      const di = r.columns.indexOf('d0');
      previewRows.value = r.rows.map((row) => [row[di], fmtv(row[mi])]);
    } else previewValue.value = fmtv(r.rows[0]?.[mi]);
  } catch (e) {
    if (id === pseq) previewError.value = msg(e);
  } finally {
    if (id === pseq) previewing.value = false;
  }
}
let ptimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => [sel.value, currentExpr.value, breakdown.value, studio.validModel.value] as const,
  () => {
    clearTimeout(ptimer);
    if (sel.value.kind === 'metric') ptimer = setTimeout(runPreview, 300);
  },
  { immediate: true },
);
watch(sel, () => (breakdown.value = null));

// ---- relationships of a table ----
const dsRels = computed(() => (m.value.relationships ?? []).filter((r) => ds.value && (r.from === ds.value.name || r.to === ds.value.name)));

// ---- header actions ----
const actions = computed(() => {
  const s = sel.value;
  const out: Array<{ title: string; icon: string; run: () => void; danger?: boolean }> = [];
  if (s.kind === 'dataset') {
    out.push({ title: 'New measure', icon: 'mdi-sigma', run: () => studio.newMeasure(s.ds) });
    out.push({ title: 'New calculated column', icon: 'mdi-function-variant', run: () => studio.newColumn(s.ds) });
    out.push({ title: 'Show data', icon: 'mdi-table-eye', run: () => studio.showData(s.ds) });
    out.push({ title: 'Sync with table', icon: 'mdi-table-sync', run: () => void studio.syncTables(s.ds) });
    out.push({ title: 'Remove from model', icon: 'mdi-delete-outline', danger: true, run: () => studio.removeDataset(s.ds) });
  } else if (s.kind === 'field') {
    out.push({ title: 'Column profile', icon: 'mdi-chart-box-outline', run: () => studio.showData(s.ds, s.name) });
    out.push({ title: 'Delete column', icon: 'mdi-delete-outline', danger: true, run: () => studio.edit((d) => d.removeField(s.ds, s.name)) === null && studio.select({ kind: 'dataset', ds: s.ds }) });
  } else if (s.kind === 'metric') {
    out.push({ title: 'Delete measure', icon: 'mdi-delete-outline', danger: true, run: () => studio.edit((d) => d.removeMetric(s.ds, s.name)) === null && studio.select(s.ds ? { kind: 'dataset', ds: s.ds } : { kind: 'model' }) });
  } else if (s.kind === 'relationship') {
    out.push({ title: 'Edit relationship', icon: 'mdi-pencil-outline', run: () => studio.editRelationship(s.name) });
    out.push({ title: 'Delete relationship', icon: 'mdi-delete-outline', danger: true, run: () => studio.edit((d) => d.removeRelationship(s.name)) === null && studio.select({ kind: 'model' }) });
  }
  return out;
});
</script>

<style scoped>
.lb-pp :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}
.lb-pp {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.lb-pp__head {
  display: flex;
  align-items: center;
  padding: 12px 8px 10px 14px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
}
.lb-pp__title {
  flex: 1;
  min-width: 0;
}
.lb-pp__kind {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.55);
}
.lb-pp__name {
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-pp__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.lb-pp__groups :deep(.v-expansion-panel-title) {
  min-height: 40px !important;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 600;
}
.lb-pp__groups :deep(.v-expansion-panel-text__wrapper) {
  padding: 6px 14px 14px;
}
.lb-pp__groups :deep(.v-expansion-panel) {
  border-radius: 0 !important;
}
.lb-pp__groups :deep(.v-expansion-panel::after) {
  opacity: 0.12 !important;
}
.lb-pp__label {
  font-size: 12px;
  font-weight: 600;
  margin: 0 0 4px;
  color: rgba(var(--v-theme-on-surface), 0.75);
}
.lb-pp__err {
  font-size: 12px;
  color: rgb(var(--v-theme-error));
  margin-top: 4px;
}
.lb-pp__stats {
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: rgba(var(--v-theme-on-surface), 0.75);
}
.lb-pp__link {
  display: flex;
  align-items: center;
  padding: 3px 4px;
  border-radius: 4px;
  font-size: 12.5px;
  cursor: pointer;
}
.lb-pp__link:hover {
  background: rgba(var(--v-theme-primary), 0.08);
}
.lb-pp__value {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.lb-pp__mini td {
  font-size: 12.5px !important;
  height: 28px !important;
}
.lb-pp__toggle {
  width: 100%;
}
.lb-pp__toggle .v-btn {
  flex: 1;
}
.lb-pp__relcard {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 10px 12px;
  border: 1px solid rgba(var(--v-border-color), 0.15);
  border-radius: 8px;
  font-size: 13px;
}
.lb-pp__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-right: 8px;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 700;
  background: rgba(var(--v-theme-primary), 0.12);
  color: rgb(var(--v-theme-primary));
}
</style>
