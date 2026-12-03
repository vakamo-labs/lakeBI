<template>
  <div class="lbq" data-test="sql-editor">
    <div class="lbq__bar">
      <v-btn :icon="catalogOpen ? 'mdi-arrow-collapse-left' : 'mdi-arrow-expand-right'" size="small" variant="text" color="secondary" :title="catalogOpen ? 'Hide catalog' : 'Show catalog'" @click="catalogOpen = !catalogOpen" />
      <v-icon size="20" color="secondary" class="mx-2">mdi-database-search-outline</v-icon>
      <span class="lbq__title">New SQL view</span>
      <v-chip size="x-small" variant="tonal" color="warning" class="ml-2" prepend-icon="mdi-alert-decagram-outline" title="Views are not governed like semantic models: they hold any SQL">Unmanaged SQL</v-chip>
      <v-spacer />
      <v-btn size="small" variant="tonal" color="primary" prepend-icon="mdi-play" :loading="running" :disabled="!sql.trim() || !namespace" title="Run (⌘↵)" data-test="view-run" class="mr-3" @click="run">Run</v-btn>
      <v-divider vertical class="my-2 mr-3" />
      <v-select v-model="namespace" :items="nsItems" :loading="loadingNs" label="Namespace" density="compact" variant="outlined" hide-details class="lbq__ns" data-test="view-namespace" />
      <v-text-field v-model="name" label="View name" density="compact" variant="outlined" hide-details class="lbq__name" :error="!!nameError" :title="nameError" data-test="view-name" />
      <v-btn variant="flat" color="primary" size="small" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="!canSave" :title="saveHint" data-test="view-save" @click="save">Create view</v-btn>
    </div>
    <v-alert v-if="saveError" type="error" variant="tonal" density="compact" closable class="ma-2 mb-0" data-test="view-save-error" @click:close="saveError = ''">{{ saveError }}</v-alert>
    <v-alert v-if="created" type="success" variant="tonal" density="compact" class="ma-2 mb-0" data-test="view-created">View {{ created }} created. Reports can now use it as a source.</v-alert>

    <div class="lbq__main">
      <FoldPane :open="catalogOpen" side="left" :initial="270" :min="200" :max="460" storage-key="lakebi.sql.catalog">
        <div class="lbq__catalog">
          <v-text-field v-model="filter" density="compact" variant="outlined" hide-details clearable prepend-inner-icon="mdi-magnify" placeholder="Filter tables" class="ma-2 lbq__filter" />
          <div class="lbq__tree">
            <div v-if="nsError" class="text-error text-body-2 pa-3">{{ nsError }}</div>
            <div v-for="ns in namespaces" :key="ns.join('.')">
              <div class="lbq__row lbq__row--ns" @click="toggleNs(ns)">
                <v-icon size="16">{{ openNs.has(ns.join('.')) ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
                <v-icon size="16" class="mx-1">mdi-folder-outline</v-icon>
                <span class="lbq__label">{{ ns.join('.') }}</span>
              </div>
              <template v-if="openNs.has(ns.join('.'))">
                <div v-if="tablesError[ns.join('.')]" class="text-error text-caption px-8">{{ tablesError[ns.join('.')] }}</div>
                <div v-for="t in shownTables(ns)" :key="t.name">
                  <div class="lbq__row lbq__row--table" title="Double-click to use in the query" @click="toggleTable(t)" @dblclick.stop="insertTable(t)">
                    <v-icon size="16">{{ openTables.has(key(t)) ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
                    <v-icon size="15" class="mx-1">mdi-table</v-icon>
                    <span class="lbq__label">{{ t.name }}</span>
                    <v-btn
                      icon="mdi-code-braces"
                      size="x-small"
                      variant="text"
                      density="compact"
                      class="lbq__ins"
                      :title="sql.trim() ? 'Use in query: adds the table name at the cursor' : 'Use in query: starts SELECT * FROM this table'"
                      :data-test="`use-${t.name}`"
                      @click.stop="insertTable(t)"
                    />
                  </div>
                  <template v-if="openTables.has(key(t))">
                    <div v-for="c in columns[key(t)] ?? []" :key="c.name" class="lbq__row lbq__row--col" title="Click to add to the query" @click="insert(ident(c.name))">
                      <span class="lbq__label">{{ c.name }}</span>
                      <span class="lbq__type">{{ c.type }}</span>
                    </div>
                  </template>
                </div>
              </template>
            </div>
          </div>
        </div>
      </FoldPane>

      <section class="lbq__center">
        <div ref="editorBox" class="lbq__editor">
          <!-- Hosts put their own SQL editor here (the console uses LoQE's); bind `editorRef` so catalog clicks insert at the cursor.
               `height` is the measured pixel height of this area, for editors that need a fixed size. -->
          <slot name="editor" :value="sql" :update="(v: string) => (sql = v)" :run="run" :editor-ref="setEditor" :height="`${editorHeight}px`">
            <CodeEditor ref="code" v-model="sql" language="sql" :completions="completions" placeholder="SELECT … FROM orders JOIN customers USING (customer_id)" data-test="view-sql" @run="run" />
          </slot>
        </div>
        <FoldPane :open="true" side="bottom" :initial="300" :min="120" :max="700" storage-key="lakebi.sql.results">
          <div class="lbq__results">
            <div class="lbq__rbar">
              <v-tabs v-model="resultTab" density="compact" height="38" class="lbq__tabs">
                <v-tab value="rows" size="small" prepend-icon="mdi-table">Results</v-tab>
                <v-tab value="schema" size="small" prepend-icon="mdi-format-list-bulleted-type" :disabled="!schema.length">Columns{{ schema.length ? ` · ${schema.length}` : '' }}</v-tab>
              </v-tabs>
            </div>
            <div class="lbq__rbody">
              <div v-if="running" class="lbq__msg"><v-progress-circular indeterminate size="18" width="2" class="mr-2" />Running…</div>
              <div v-else-if="error" class="lbq__msg lbq__msg--err" data-test="view-error">
                <v-icon color="error" class="mr-2">mdi-alert-circle-outline</v-icon>
                <div>
                  <div>{{ error }}</div>
                  <div v-if="errorCode" class="text-caption text-medium-emphasis"><code>{{ errorCode }}</code></div>
                </div>
              </div>
              <div v-else-if="!result" class="lbq__msg">Write a SELECT and run it (⌘↵). Unqualified tables resolve in {{ namespace?.join('.') ?? 'the chosen namespace' }}. Only reads are allowed.</div>
              <v-table v-else-if="resultTab === 'rows'" density="compact" fixed-header height="100%" class="lbq__grid" data-test="view-result">
                <thead>
                  <tr>
                    <th v-for="c in schema" :key="c.name" :class="{ 'text-right': isNum(c.type) }">
                      {{ c.name }}<span class="lbq__th-type">{{ c.type }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, i) in result.rows" :key="i">
                    <td v-for="(v, j) in r" :key="j" :class="{ 'lbq__null': v === null, 'text-right': isNum(schema[j]?.type) }">{{ cell(v) }}</td>
                  </tr>
                </tbody>
              </v-table>
              <v-table v-else density="compact" fixed-header height="100%" class="lbq__grid">
                <thead>
                  <tr><th>#</th><th>Column</th><th>Iceberg type</th></tr>
                </thead>
                <tbody>
                  <tr v-for="(c, i) in schema" :key="c.name"><td>{{ i + 1 }}</td><td>{{ c.name }}</td><td><code>{{ c.type }}</code></td></tr>
                </tbody>
              </v-table>
            </div>
          </div>
        </FoldPane>
      </section>
    </div>

    <div class="lbq__status">
      <template v-if="result">
        <v-icon size="14" color="success">mdi-check-circle-outline</v-icon>
        <span>{{ result.rows.length.toLocaleString() }} row{{ result.rows.length === 1 ? '' : 's' }}{{ result.rows.length >= LIMIT ? ` (first ${LIMIT})` : '' }}</span>
        <span>{{ elapsed }} ms</span>
        <span>reads {{ tablesRead.map((t) => t.join('.')).join(', ') || 'no tables' }}</span>
      </template>
      <span v-else-if="error" class="text-error">Failed</span>
      <span v-else>Ready</span>
      <span v-if="draftNote" class="text-medium-emphasis" data-test="draft-note">{{ draftNote }}</span>
      <v-spacer />
      <span v-if="ranSql && ranSql !== sql" class="text-warning">The query changed since it ran — run it again before creating the view.</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { expandView } from '@lakebi/core';
import { VAlert, VBtn, VChip, VDivider, VIcon, VProgressCircular, VSelect, VSpacer, VTab, VTable, VTabs, VTextField } from 'vuetify/components';
import type { ExecutionBackend } from '../engine/types';
import CodeEditor, { type EditorCompletion } from '../studio/CodeEditor.vue';
import FoldPane from '../studio/FoldPane.vue';
import { icebergType } from './catalog';
import type { CatalogBrowser, CatalogColumn, CatalogTable, CreateViewFn } from './host';

const LIMIT = 500;
const props = defineProps<{
  catalog: CatalogBrowser;
  backend: ExecutionBackend;
  /** Catalog alias the backend reads tables under. */
  alias: string;
  createView: CreateViewFn;
  namespace?: string[];
  initialSql?: string;
}>();
const emit = defineEmits<{ created: [v: { namespace: string[]; name: string }] }>();

const msg = (e: unknown) => String((e as Error)?.message ?? e);
const denied = (e: unknown) => (e as Error)?.name === 'AccessDenied';
const key = (t: CatalogTable) => [...t.namespace, t.name].join('\x1F');
const ident = (s: string) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
const code = ref<InstanceType<typeof CodeEditor>>();

const catalogOpen = ref(true);
const sql = ref(props.initialSql ?? '');
const name = ref('');
const namespace = ref<string[] | null>(props.namespace ?? null);
const namespaces = ref<string[][]>([]);
const loadingNs = ref(false);
const nsError = ref('');
const nsItems = computed(() => namespaces.value.map((n) => ({ title: n.join('.'), value: n })));
const tables = reactive<Record<string, CatalogTable[]>>({});
const tablesError = reactive<Record<string, string>>({});
const columns = reactive<Record<string, CatalogColumn[]>>({});
const openNs = reactive(new Set<string>());
const openTables = reactive(new Set<string>());
const filter = ref('');

// ---- draft: the SQL, namespace and name survive a reload (per warehouse, this browser only) ----
const draftKey = computed(() => `lakebi.sql.draft.${props.catalog.name}`);
const draftNote = ref('');
function readDraft(): { sql?: string; namespace?: string[]; name?: string } | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey.value) ?? 'null');
  } catch {
    return null;
  }
}
if (!props.initialSql) {
  const d = readDraft();
  if (d?.sql) {
    sql.value = d.sql;
    if (d.name) name.value = d.name;
    if (d.namespace?.length && !props.namespace) namespace.value = d.namespace;
    draftNote.value = 'Draft restored';
  }
}
let draftTimer: ReturnType<typeof setTimeout> | undefined;
watch([sql, namespace, name], () => {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      if (sql.value.trim()) localStorage.setItem(draftKey.value, JSON.stringify({ sql: sql.value, namespace: namespace.value, name: name.value }));
      else localStorage.removeItem(draftKey.value);
      draftNote.value = sql.value.trim() ? 'Draft kept in this browser' : '';
    } catch {
      draftNote.value = '';
    }
  }, 400);
});

// ---- measured editor height for host editors that take a fixed size ----
const editorBox = ref<HTMLElement>();
const editorHeight = ref(240);
let editorRo: ResizeObserver | undefined;
onMounted(() => {
  if (!editorBox.value) return;
  editorRo = new ResizeObserver(([e]) => {
    const h = Math.max(80, Math.floor(e.contentRect.height));
    if (Math.abs(h - editorHeight.value) > 1) editorHeight.value = h;
  });
  editorRo.observe(editorBox.value);
});
onBeforeUnmount(() => editorRo?.disconnect());

onMounted(async () => {
  loadingNs.value = true;
  try {
    namespaces.value = (await props.catalog.listNamespaces()).sort((a, b) => a.join('.').localeCompare(b.join('.')));
    if (!namespace.value && namespaces.value.length) namespace.value = namespaces.value[0];
    if (namespace.value) void toggleNs(namespace.value);
  } catch (e) {
    nsError.value = denied(e) ? 'The namespaces of this warehouse are not visible to you.' : msg(e);
  } finally {
    loadingNs.value = false;
  }
});

async function toggleNs(ns: string[]) {
  const k = ns.join('.');
  if (openNs.has(k)) return void openNs.delete(k);
  openNs.add(k);
  if (tables[k]) return;
  try {
    tables[k] = (await props.catalog.listTables(ns)).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    tablesError[k] = denied(e) ? 'Not visible to you.' : msg(e);
  }
}
const shownTables = (ns: string[]) => (tables[ns.join('.')] ?? []).filter((t) => !filter.value || t.name.toLowerCase().includes(filter.value.toLowerCase()));
async function toggleTable(t: CatalogTable) {
  const k = key(t);
  if (openTables.has(k)) return void openTables.delete(k);
  openTables.add(k);
  if (columns[k]) return;
  try {
    columns[k] = (await props.catalog.describe(t)).columns;
  } catch (e) {
    columns[k] = [{ name: denied(e) ? 'not visible to you' : msg(e), type: '' }];
  }
}
function insertTable(t: CatalogTable) {
  const same = namespace.value && namespace.value.join('\x1F') === t.namespace.join('\x1F');
  const ref = same ? ident(t.name) : [...t.namespace, t.name].map(ident).join('.');
  // Nothing written yet: start a query on the table rather than pasting a bare name.
  if (!sql.value.trim()) sql.value = `SELECT *\nFROM ${ref}\nLIMIT 100`;
  else insert(ref);
}
const completions = computed<EditorCompletion[]>(() => [
  ...Object.values(tables).flat().map((t) => ({ label: t.name, type: 'table' as const, detail: t.namespace.join('.') })),
  ...Object.values(columns).flat().map((c) => ({ label: c.name, type: 'column' as const, detail: c.type })),
]);

/** A host editor (slot) exposing `insertAtCursor(text)` or `insert(text)`. */
let hostEditor: { insertAtCursor?: (t: string) => void; insert?: (t: string) => void } | null = null;
function setEditor(el: unknown) {
  hostEditor = (el as typeof hostEditor) ?? null;
}
function insert(text: string) {
  if (hostEditor?.insertAtCursor) hostEditor.insertAtCursor(text);
  else if (hostEditor?.insert) hostEditor.insert(text);
  else if (code.value) code.value.insert(text);
  else sql.value += (sql.value && !/\s$/.test(sql.value) ? ' ' : '') + text;
}

// ---- run ----
const running = ref(false);
const error = ref('');
const errorCode = ref('');
const result = shallowRef<{ columns: string[]; rows: unknown[][] } | null>(null);
const schema = ref<CatalogColumn[]>([]);
const tablesRead = ref<string[][]>([]);
const ranSql = ref('');
const elapsed = ref(0);
const resultTab = ref<'rows' | 'schema'>('rows');

async function run() {
  if (!sql.value.trim() || !namespace.value) return;
  running.value = true;
  error.value = errorCode.value = '';
  result.value = null;
  schema.value = [];
  const text = sql.value;
  const t0 = performance.now();
  try {
    const ex = await expandView(text, { defaultCatalog: props.catalog.name, defaultNamespace: namespace.value, alias: props.alias });
    if (ex.error) {
      error.value = ex.error.message;
      errorCode.value = ex.error.code;
      return;
    }
    tablesRead.value = ex.ok.tables;
    const inner = `(${ex.ok.sql}) AS lakebi_view`;
    const [rows, desc] = await Promise.all([
      props.backend.run(`SELECT * FROM ${inner} LIMIT ${LIMIT}`, undefined, { label: name.value ? `run ${name.value}` : 'run' }),
      props.backend.run(`DESCRIBE SELECT * FROM ${inner}`, undefined, { internal: true }),
    ]);
    const ni = desc.columns.indexOf('column_name');
    const ti = desc.columns.indexOf('column_type');
    schema.value = desc.rows.map((r) => ({ name: String(r[ni]), type: icebergType(String(r[ti])) }));
    result.value = rows;
    ranSql.value = text;
    elapsed.value = Math.round(performance.now() - t0);
  } catch (e) {
    error.value = denied(e) ? 'A table this query reads is not visible to you.' : msg(e);
  } finally {
    running.value = false;
  }
}

// ---- save ----
const saving = ref(false);
const saveError = ref('');
const created = ref('');
const nameError = computed(() => (name.value && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name.value) ? 'Letters, digits and _ only' : ''));
const ranCurrent = computed(() => !!result.value && ranSql.value === sql.value);
const canSave = computed(() => !!name.value && !nameError.value && !!namespace.value && ranCurrent.value && !saving.value);
const saveHint = computed(() => (!ranCurrent.value ? 'Run the query first, so the view’s columns are known' : !name.value ? 'Name the view' : 'Create the view in the catalog'));
watch(sql, () => (created.value = ''));

async function save() {
  if (!canSave.value || !namespace.value) return;
  saving.value = true;
  saveError.value = '';
  try {
    await props.createView({ namespace: namespace.value, name: name.value, sql: sql.value.trim(), columns: schema.value });
    created.value = [...namespace.value, name.value].join('.');
    try {
      localStorage.removeItem(draftKey.value);
    } catch {
      // nothing kept
    }
    draftNote.value = '';
    emit('created', { namespace: namespace.value, name: name.value });
  } catch (e) {
    saveError.value = denied(e) ? `You may not create views in ${namespace.value.join('.')}.` : msg(e);
  } finally {
    saving.value = false;
  }
}

const isNum = (t?: string) => !!t && /^(int|long|float|double|decimal)/.test(t);
function cell(v: unknown) {
  if (v === null || v === undefined) return '∅';
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
</script>

<style scoped>
.lbq {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.12);
  border-radius: 8px;
  overflow: hidden;
}
.lbq__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  padding: 0 8px 0 6px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
}
.lbq__bar .v-btn {
  text-transform: none;
  letter-spacing: 0;
}
.lbq__title {
  font-size: 15px;
  font-weight: 600;
}
.lbq__ns,
.lbq__name {
  max-width: 200px;
}
.lbq__main {
  flex: 1;
  min-height: 0;
  display: flex;
}
.lbq__catalog {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.lbq__filter {
  flex: none;
}
.lbq__tree {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-bottom: 8px;
}
.lbq__row {
  display: flex;
  align-items: center;
  height: 28px;
  margin: 0 6px;
  padding-right: 4px;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}
.lbq__row:hover {
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.lbq__row--ns {
  padding-left: 4px;
  font-weight: 500;
}
.lbq__row--table {
  padding-left: 20px;
}
.lbq__row--col {
  padding-left: 58px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}
.lbq__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lbq__type {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.45);
}
.lbq__ins {
  opacity: 0;
}
.lbq__row:hover .lbq__ins {
  opacity: 1;
}
.lbq__center {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lbq__editor {
  flex: 1;
  min-height: 80px;
  overflow: hidden;
}
.lbq__results {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.lbq__rbar {
  flex: none;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
}
.lbq__tabs :deep(.v-tab) {
  text-transform: none;
  letter-spacing: 0;
}
.lbq__rbody {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lbq__grid {
  flex: 1;
  min-height: 0;
}
.lbq__grid th {
  white-space: nowrap;
  font-size: 12px !important;
  font-weight: 600 !important;
}
.lbq__th-type {
  margin-left: 6px;
  font-weight: 400;
  color: rgba(var(--v-theme-on-surface), 0.45);
}
.lbq__grid td {
  white-space: nowrap;
  font-size: 12px !important;
  height: 28px !important;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.lbq__null {
  color: rgba(var(--v-theme-on-surface), 0.4);
}
.lbq__msg {
  display: flex;
  align-items: flex-start;
  padding: 16px;
  font-size: 13px;
  color: rgba(var(--v-theme-on-surface), 0.65);
}
.lbq__msg--err {
  color: rgb(var(--v-theme-on-surface));
}
.lbq__status {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 26px;
  padding: 0 12px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  background: rgba(var(--v-theme-on-surface), 0.02);
  flex: none;
}
</style>
