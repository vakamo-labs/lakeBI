<template>
  <div class="lbs" data-test="model-editor">
    <!-- Toolbar: folds for the panes it uncovers, identity, then actions grouped by what they act on. -->
    <div class="lbs__bar">
      <v-btn
        :icon="leftOpen ? 'mdi-arrow-collapse-left' : 'mdi-arrow-expand-right'"
        size="small"
        variant="text"
        color="secondary"
        :title="leftOpen ? 'Hide data' : 'Show data'"
        data-test="fold-data"
        @click="leftOpen = !leftOpen"
      />
      <div class="lbs__id">
        <v-icon size="20" color="secondary" class="mr-2">mdi-graph-outline</v-icon>
        <span class="lbs__name" :title="js.name">{{ js.name || 'Untitled model' }}</span>
        <v-chip
          size="x-small"
          variant="tonal"
          class="ml-2"
          :prepend-icon="history && version !== null ? 'mdi-history' : undefined"
          :title="history && version !== null ? 'Version history' : undefined"
          data-test="model-version"
          @click="history && version !== null && (historyOpen = true)"
        >
          {{ version === null ? 'not saved yet' : `version ${version}` }}
        </v-chip>
        <v-chip
          size="x-small"
          variant="tonal"
          class="ml-1"
          :color="yamlError || errors.length ? 'error' : warnings.length ? 'warning' : 'success'"
          :prepend-icon="yamlError || errors.length ? 'mdi-alert-circle-outline' : 'mdi-check-circle-outline'"
          data-test="model-validity"
          @click="openDrawer('problems')"
        >
          {{ validityText }}
        </v-chip>
        <v-chip v-if="dirty" size="x-small" variant="tonal" color="warning" class="ml-1" data-test="model-dirty">unsaved</v-chip>
        <v-tooltip location="bottom" max-width="360">
          <template #activator="{ props: tip }">
            <a v-bind="tip" class="lbs__ossie" href="https://github.com/apache/ossie" target="_blank" rel="noopener" data-test="ossie-badge">
              <v-icon size="14" class="mr-1">mdi-graph-outline</v-icon>Apache Ossie {{ ossieVersion }}
            </a>
          </template>
          Semantic models are written in Apache Ossie, an open standard for semantic models. The YAML is portable: other Ossie tools read the same file.
        </v-tooltip>
      </div>
      <v-spacer />
      <div class="lbs__actions">
        <v-btn size="small" variant="text" prepend-icon="mdi-table-plus" :loading="adding" data-test="toolbar-add-tables" @click="picker = true">Tables</v-btn>
        <v-menu location="bottom">
          <template #activator="{ props: mp }">
            <v-btn v-bind="mp" size="small" variant="text" prepend-icon="mdi-sigma" append-icon="mdi-menu-down" :disabled="!js.datasets?.length" data-test="toolbar-new-measure">Measure</v-btn>
          </template>
          <v-list density="compact">
            <v-list-subheader>On a table</v-list-subheader>
            <v-list-item v-for="d in js.datasets ?? []" :key="d.name" :title="d.name" prepend-icon="mdi-table" @click="newMeasure(d.name)" />
            <v-divider />
            <v-list-item title="Model measure (across tables)" prepend-icon="mdi-graph-outline" @click="newMeasure(null)" />
          </v-list>
        </v-menu>
        <v-btn size="small" variant="text" prepend-icon="mdi-function-variant" :disabled="!selectedTable" :title="selectedTable ? `New calculated column on ${selectedTable}` : 'Select a table first'" @click="selectedTable && newColumn(selectedTable)">Column</v-btn>
        <v-menu location="bottom">
          <template #activator="{ props: mp }">
            <v-btn v-bind="mp" size="small" variant="text" prepend-icon="mdi-vector-link" append-icon="mdi-menu-down" :disabled="(js.datasets?.length ?? 0) < 2" data-test="toolbar-relationships">
              Relationships
              <v-badge v-if="suggestions.length" :content="suggestions.length" color="secondary" inline />
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-plus" title="New relationship…" @click="editRelationship(null)" />
            <v-list-item prepend-icon="mdi-vector-polyline" title="Manage relationships…" data-test="open-manage" @click="manageOpen = true" />
            <v-list-item prepend-icon="mdi-auto-fix" :title="`Detect relationships${suggestions.length ? ` (${suggestions.length})` : ''}…`" @click="manageOpen = true" />
          </v-list>
        </v-menu>
        <v-menu location="bottom">
          <template #activator="{ props: mp }">
            <v-btn v-bind="mp" size="small" variant="text" prepend-icon="mdi-swap-vertical" append-icon="mdi-menu-down" data-test="toolbar-ossie">Ossie</v-btn>
          </template>
          <v-list density="compact" min-width="300">
            <v-list-subheader>Export (Ossie {{ ossieVersion }})</v-list-subheader>
            <v-list-item prepend-icon="mdi-download" title="Download .ossie.yaml" subtitle="With LakeBI's diagram layout" data-test="export-yaml" @click="exportYaml(false)" />
            <v-list-item prepend-icon="mdi-download-outline" title="Download portable .ossie.yaml" subtitle="Without LakeBI's section, for other tools" data-test="export-portable" @click="exportYaml(true)" />
            <v-list-item prepend-icon="mdi-content-copy" title="Copy YAML" @click="copyYaml" />
            <v-divider />
            <v-list-subheader>Import</v-list-subheader>
            <v-list-item prepend-icon="mdi-upload" title="Import an Ossie file…" subtitle="Replaces the content; save to keep it" data-test="import-yaml" @click="importInput?.click()" />
          </v-list>
        </v-menu>
        <input ref="importInput" type="file" accept=".yaml,.yml,application/yaml,text/yaml" class="d-none" data-test="import-file" @change="onImportFile" />
        <v-btn size="small" variant="text" prepend-icon="mdi-table-sync" :loading="syncing" :disabled="!js.datasets?.length" title="Add columns that appeared in the tables" data-test="sync-all" @click="syncTables()">Sync</v-btn>
      </div>
      <v-divider vertical class="mx-2 my-2" />
      <v-btn-toggle v-model="view" density="compact" variant="outlined" divided mandatory class="lbs__view">
        <v-btn value="diagram" size="small" prepend-icon="mdi-sitemap-outline" data-test="tab-diagram">Diagram</v-btn>
        <v-btn value="yaml" size="small" prepend-icon="mdi-code-braces" data-test="tab-yaml">Ossie YAML</v-btn>
      </v-btn-toggle>
      <v-divider vertical class="mx-2 my-2" />
      <v-btn v-if="history" icon="mdi-history" size="small" variant="text" :disabled="version === null" title="Version history: compare and restore" data-test="open-history" @click="historyOpen = true" />
      <v-btn icon="mdi-undo" size="small" variant="text" :disabled="!undoStack.length" title="Undo (⌘Z)" data-test="undo" @click="undo" />
      <v-btn icon="mdi-redo" size="small" variant="text" :disabled="!redoStack.length" title="Redo (⇧⌘Z)" data-test="redo" @click="redo" />
      <v-btn
        class="ml-2"
        variant="flat"
        color="primary"
        size="small"
        prepend-icon="mdi-content-save-outline"
        :loading="saving"
        :disabled="!dirty || !!yamlError || errors.length > 0"
        :title="errors.length || yamlError ? 'Fix the problems before saving' : 'Save (⌘S)'"
        data-test="model-save"
        @click="save()"
      >
        Save
      </v-btn>
      <v-btn
        :icon="rightOpen ? 'mdi-arrow-collapse-right' : 'mdi-arrow-expand-left'"
        size="small"
        variant="text"
        color="secondary"
        class="ml-1"
        :title="rightOpen ? 'Hide properties' : 'Show properties'"
        data-test="fold-properties"
        @click="rightOpen = !rightOpen"
      />
    </div>
    <v-alert v-if="notice" :type="notice.type" variant="tonal" density="compact" closable class="lbs__notice" data-test="studio-notice" @click:close="notice = null">
      {{ notice.text }}
    </v-alert>

    <div class="lbs__main">
      <FoldPane :open="leftOpen" side="left" :initial="280" :min="220" :max="480" storage-key="lakebi.studio.left">
        <DataPane />
      </FoldPane>

      <div class="lbs__center">
        <div class="lbs__content">
          <ErDiagram v-show="view === 'diagram'" ref="diagram" :layout="layout" />
          <div v-if="view === 'yaml'" class="lbs__yaml">
            <div class="lbs__yamlbar">
              <v-alert v-if="yamlError" type="error" variant="tonal" density="compact" class="flex-grow-1 mr-2">YAML syntax: {{ yamlError }}</v-alert>
              <v-spacer v-else />
              <v-btn
                size="small"
                variant="text"
                :prepend-icon="wrap ? 'mdi-wrap' : 'mdi-wrap-disabled'"
                :active="wrap"
                data-test="yaml-wrap"
                @click="wrap = !wrap"
              >
                Wrap lines
              </v-btn>
            </div>
            <CodeEditor ref="yamlEditor" :model-value="text" language="yaml" :wrap="wrap" :diagnostics="yamlDiags" data-test="model-yaml" class="lbs__cm" @update:model-value="onYaml" />
          </div>
        </div>
        <FoldPane :open="drawerOpen" side="bottom" :initial="260" :min="140" :max="640" storage-key="lakebi.studio.drawer">
          <DataDrawer v-model:tab="drawerTab" :ds="drawerDs" :field="drawerField" :problems="problems" @close="drawerOpen = false" @profile="(c) => drawerDs && showData(drawerDs, c)" @problem="goToProblem" />
        </FoldPane>
      </div>

      <FoldPane :open="rightOpen" side="right" :initial="340" :min="280" :max="560" storage-key="lakebi.studio.right">
        <PropertiesPane />
      </FoldPane>
    </div>

    <div class="lbs__status">
      <span>{{ js.datasets?.length ?? 0 }} tables</span>
      <span>{{ js.relationships?.length ?? 0 }} relationships</span>
      <span>{{ measureCount }} measures</span>
      <span v-if="errors.length || warnings.length" class="lbs__statuslink" @click="openDrawer('problems')">
        <v-icon size="14" :color="errors.length ? 'error' : 'warning'">mdi-alert-circle-outline</v-icon>
        {{ errors.length }} error{{ errors.length === 1 ? '' : 's' }}, {{ warnings.length }} warning{{ warnings.length === 1 ? '' : 's' }}
      </span>
      <v-spacer />
      <span class="lbs__statuslink" data-test="toggle-drawer" @click="drawerOpen ? (drawerOpen = false) : openDrawer(drawerTab)">
        <v-icon size="14">{{ drawerOpen ? 'mdi-chevron-down' : 'mdi-chevron-up' }}</v-icon> Data & problems
      </span>
    </div>

    <TablePicker v-model="picker" :catalog="catalog" :used-sources="usedSources" @add="addTablesFrom" />
    <TablePicker v-model="repoint.open" single :catalog="catalog" :used-sources="usedSources" @add="onRepoint" />
    <RelationshipEditor
      v-model="rel.open"
      :model="js"
      :initial="rel.initial"
      :original="rel.original"
      :relation-of="relationOf"
      :backend="backend"
      :error="rel.error"
      @save="saveRelationship"
      @delete="deleteRelationship"
    />
    <ManageRelationships
      v-model="manageOpen"
      :rels="js.relationships ?? []"
      :suggestions="suggestions"
      @edit="(n) => editRelationship(n)"
      @delete="(n) => edit((d) => d.removeRelationship(n))"
      @review="(s) => editRelationship(null, s)"
      @add="(ss) => edit((d) => ss.forEach((s) => d.addRelationship(s)))"
    />
    <VersionHistory
      v-if="history && readVersion"
      v-model="historyOpen"
      :title="js.name ?? ''"
      :history="history"
      :read-version="readVersion"
      :current="version"
      :draft="text"
      :dirty="dirty"
      language="yaml"
      @restore="restoreVersion"
    />
    <v-dialog :model-value="conflict !== null" max-width="520" persistent>
      <v-card data-test="conflict-dialog">
        <v-card-title>Someone else saved this model</v-card-title>
        <v-card-text>
          Version {{ conflict }} was saved while you were editing version {{ version ?? 0 }}. Load theirs and lose your changes, or save yours on top of it (theirs stays in the version history).
        </v-card-text>
        <v-card-actions>
          <v-btn variant="text" @click="conflict = null">Cancel</v-btn>
          <v-spacer />
          <v-btn v-if="load" variant="text" data-test="conflict-load" @click="loadTheirs">Load theirs</v-btn>
          <v-btn variant="tonal" color="warning" data-test="conflict-overwrite" @click="save(conflict)">Save mine on top</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watch } from 'vue';
import { validateOssie, type Diagnostic, type OssieModel } from '@lakebi/core';
import { VAlert, VBadge, VBtn, VBtnToggle, VCard, VCardActions, VCardText, VCardTitle, VChip, VDialog, VDivider, VIcon, VList, VListItem, VListSubheader, VMenu, VSpacer, VTooltip } from 'vuetify/components';
import type { ExecutionBackend } from '../engine/types';
import TablePicker from '../builder/TablePicker.vue';
import { columnSql, datasetFromTable, diffColumns, ossieType, safeName, suggestRelationships, tableOfSource, uniqueName } from '../builder/catalog';
import { isSaveConflict, type CatalogBrowser, type CatalogTable, type HistoryFn, type LoadFn, type ReadVersionFn, type SaveFn } from '../builder/host';
import { ModelDoc, OSSIE_VERSION, type DatasetSpec, type ModelJs, type RelationshipSpec } from '../builder/modelDoc';
import CodeEditor, { type EditorCompletion, type EditorDiagnostic } from './CodeEditor.vue';
import DataDrawer, { type DrawerTab, type Problem } from './DataDrawer.vue';
import DataPane from './DataPane.vue';
import ErDiagram from './ErDiagram.vue';
import FoldPane from './FoldPane.vue';
import ManageRelationships from './ManageRelationships.vue';
import PropertiesPane from './PropertiesPane.vue';
import RelationshipEditor from './RelationshipEditor.vue';
import VersionHistory from './VersionHistory.vue';
import { STUDIO, type Sel, type Studio } from './context';

const props = defineProps<{
  text?: string;
  name?: string;
  version: number | null;
  catalog: CatalogBrowser;
  backend?: ExecutionBackend;
  save: SaveFn;
  load?: LoadFn;
  /** Description and Ossie ai_context for a new model (ignored when `text` is set). */
  initialMeta?: { description?: string; aiContext?: { instructions?: string; synonyms?: string[]; examples?: string[] } };
  /** Saved versions, for history, compare and restore. */
  history?: HistoryFn;
  readVersion?: ReadVersionFn;
  today?: string;
}>();
const emit = defineEmits<{ saved: [r: { version: number; text: string }]; dirty: [d: boolean] }>();
const msg = (e: unknown) => String((e as Error)?.message ?? e);

// ---- document ----
function newModelText(): string {
  const d = ModelDoc.blank(props.name || 'new_model', props.initialMeta?.description);
  if (props.initialMeta?.aiContext) d.setProp({ kind: 'model' }, 'ai_context', props.initialMeta.aiContext);
  return d.toString();
}
const text = ref(props.text?.trim() ? props.text : newModelText());
const savedText = ref(props.text?.trim() ? props.text : '');
const version = ref<number | null>(props.version);
const doc = shallowRef<ModelDoc | null>(null);
const rev = ref(0);
const yamlError = ref('');
try {
  doc.value = ModelDoc.parse(text.value);
  // Opening tidies the layout (e.g. a model saved on one line); not an edit of yours.
  const tidy = doc.value.toString();
  if (savedText.value) savedText.value = tidy;
  text.value = tidy;
} catch (e) {
  yamlError.value = msg(e);
}
const lastGood = shallowRef<ModelJs>({});
const js = computed<ModelJs>(() => {
  void rev.value;
  if (doc.value && !yamlError.value) lastGood.value = doc.value.toJS();
  return lastGood.value;
});
const layout = computed(() => (rev.value, doc.value?.layout() ?? {}));
const dirty = computed(() => text.value !== savedText.value);
watch(dirty, (d) => emit('dirty', d), { immediate: true });
const ossieVersion = computed(() => String(js.value.version ?? OSSIE_VERSION).replace(/\.dev\d*$/, ''));
const measureCount = computed(() => (js.value.metrics?.length ?? 0) + (js.value.datasets ?? []).reduce((a, d) => a + (d.metrics?.length ?? 0), 0));

// ---- history ----
const undoStack = ref<string[]>([]);
const redoStack = ref<string[]>([]);
let typing = false;
function setText(t: string) {
  text.value = t;
  try {
    doc.value = ModelDoc.parse(t);
    yamlError.value = '';
  } catch (e) {
    yamlError.value = msg(e);
  }
  rev.value++;
}
function edit(fn: (d: ModelDoc) => void, opts: { quiet?: boolean } = {}): string | null {
  if (!doc.value || yamlError.value) {
    if (!opts.quiet) notify('error', 'Fix the YAML syntax error first.');
    return 'Fix the YAML syntax error first.';
  }
  const before = text.value;
  try {
    fn(doc.value);
  } catch (e) {
    doc.value = ModelDoc.parse(before);
    rev.value++;
    if (!opts.quiet) notify('error', msg(e));
    return msg(e);
  }
  const after = doc.value.toString();
  if (after === before) return null;
  typing = false;
  undoStack.value.push(before);
  if (undoStack.value.length > 300) undoStack.value.shift();
  redoStack.value = [];
  text.value = after;
  rev.value++;
  return null;
}
function onYaml(t: string) {
  if (t === text.value) return;
  if (!typing) {
    undoStack.value.push(text.value);
    redoStack.value = [];
    typing = true;
  }
  setText(t);
}
function undo() {
  const t = undoStack.value.pop();
  if (t === undefined) return;
  redoStack.value.push(text.value);
  typing = false;
  setText(t);
}
function redo() {
  const t = redoStack.value.pop();
  if (t === undefined) return;
  undoStack.value.push(text.value);
  typing = false;
  setText(t);
}

// ---- validation ----
const diagnostics = ref<Diagnostic[]>([]);
const validModel = shallowRef<OssieModel | null>(null);
let vTimer: ReturnType<typeof setTimeout> | undefined;
let vSeq = 0;
watch(
  text,
  (t) => {
    clearTimeout(vTimer);
    vTimer = setTimeout(async () => {
      const seq = ++vSeq;
      try {
        const v = await validateOssie(t);
        if (seq !== vSeq) return;
        diagnostics.value = v.diagnostics;
        validModel.value = v.model && !v.diagnostics.some((d) => d.severity === 'error') ? v.model : null;
      } catch (e) {
        if (seq === vSeq) diagnostics.value = [{ severity: 'error', code: 'lakebi.validator', message: msg(e), path: '' }];
      }
    }, 200);
  },
  { immediate: true },
);
const errors = computed(() => diagnostics.value.filter((d) => d.severity === 'error'));
const warnings = computed(() => diagnostics.value.filter((d) => d.severity === 'warning'));
const validityText = computed(() => {
  if (yamlError.value) return 'YAML syntax error';
  if (errors.value.length) return `${errors.value.length} problem${errors.value.length === 1 ? '' : 's'}`;
  if (warnings.value.length) return `valid · ${warnings.value.length} warning${warnings.value.length === 1 ? '' : 's'}`;
  return 'valid';
});
const yamlDiags = computed<EditorDiagnostic[]>(() => diagnostics.value.filter((d) => d.line).map((d) => ({ line: d.line!, col: d.col, message: d.message, severity: d.severity })));
/** Where a JSON pointer lands, in words and as a selection. */
function locate(path: string): { where: string; sel: Sel | null } {
  const m = js.value;
  const p = path.split('/').slice(1);
  if (p[0] === 'datasets' && p[1] !== undefined) {
    const d = m.datasets?.[+p[1]];
    if (!d) return { where: path, sel: null };
    if (p[2] === 'fields' && p[3] !== undefined) {
      const f = d.fields?.[+p[3]];
      return f ? { where: `${d.name}.${f.name}`, sel: { kind: 'field', ds: d.name, name: f.name } } : { where: d.name, sel: { kind: 'dataset', ds: d.name } };
    }
    if (p[2] === 'metrics' && p[3] !== undefined) {
      const x = d.metrics?.[+p[3]];
      return x ? { where: `${d.name}.${x.name}`, sel: { kind: 'metric', ds: d.name, name: x.name } } : { where: d.name, sel: { kind: 'dataset', ds: d.name } };
    }
    return { where: d.name, sel: { kind: 'dataset', ds: d.name } };
  }
  if (p[0] === 'metrics' && p[1] !== undefined) {
    const x = m.metrics?.[+p[1]];
    return x ? { where: x.name, sel: { kind: 'metric', ds: null, name: x.name } } : { where: path, sel: null };
  }
  if (p[0] === 'relationships' && p[1] !== undefined) {
    const r = m.relationships?.[+p[1]];
    return r ? { where: r.name, sel: { kind: 'relationship', name: r.name } } : { where: path, sel: null };
  }
  if (p[0] === 'datasets') return { where: 'Tables', sel: { kind: 'model' } };
  return { where: path || 'Model', sel: { kind: 'model' } };
}
// ---- export / import ----
const importInput = ref<HTMLInputElement>();
function fileName(portable: boolean) {
  return `${safeName(js.value.name ?? 'model')}${portable ? '.portable' : ''}.ossie.yaml`;
}
function exportYaml(portable: boolean) {
  const out = portable && doc.value ? doc.value.withoutVendor() : text.value;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out], { type: 'application/yaml' }));
  a.download = fileName(portable);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copyYaml() {
  try {
    await navigator.clipboard.writeText(text.value);
    notify('success', 'Copied the Ossie YAML.');
  } catch {
    notify('error', 'The browser did not allow copying.');
  }
}
/** Import replaces the content as unsaved changes: version history shows the diff before saving. */
async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  if (f.size > 5 * 1024 * 1024) return notify('error', `${f.name} is larger than 5 MB; that is not a semantic model.`);
  const t = await f.text();
  const v = await validateOssie(t);
  const versionErr = v.diagnostics.find((d) => d.code === 'ossie.version' || d.code === 'yaml.parse' || d.code === 'yaml.syntax');
  if (versionErr) return notify('error', `${f.name} was not imported: ${versionErr.message}`);
  if (dirty.value && !window.confirm('Importing replaces your unsaved changes. Continue?')) return;
  undoStack.value.push(text.value);
  redoStack.value = [];
  typing = false;
  setText(t);
  const errs = v.diagnostics.filter((d) => d.severity === 'error').length;
  notify(
    errs ? 'warning' : 'success',
    `Imported ${f.name}${errs ? ` with ${errs} problem${errs === 1 ? '' : 's'} to fix` : ''}. Not saved yet — compare it in the version history, then save.`,
  );
}

// ---- source tables: each dataset's table must exist in this warehouse ----
const missingSources = ref<Record<string, string>>({});
const sourceCache = new Map<string, Promise<string | null>>();
function checkSource(source: string): Promise<string | null> {
  if (!sourceCache.has(source))
    sourceCache.set(
      source,
      props.catalog
        .describe(tableOfSource(source, props.catalog.name))
        // A table without columns is as good as missing (and some catalogs answer that way).
        .then((d) => (d.columns.length ? null : 'not found in this warehouse'))
        .catch((e) => ((e as Error)?.name === 'AccessDenied' ? 'not visible to you' : 'not found in this warehouse')),
    );
  return sourceCache.get(source)!;
}
let srcTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => (js.value.datasets ?? []).map((d) => `${d.name}=${d.source}`).join('|'),
  () => {
    clearTimeout(srcTimer);
    srcTimer = setTimeout(async () => {
      const out: Record<string, string> = {};
      await Promise.all(
        (js.value.datasets ?? []).map(async (d) => {
          const why = await checkSource(d.source);
          if (why) out[d.name] = why;
        }),
      );
      missingSources.value = out;
    }, 300);
  },
  { immediate: true },
);
const repoint = reactive<{ open: boolean; ds: string }>({ open: false, ds: '' });
function pickSource(ds: string) {
  repoint.ds = ds;
  repoint.open = true;
}
async function onRepoint(tables: CatalogTable[]) {
  const t = tables[0];
  if (!t || !repoint.ds) return;
  const ds = repoint.ds;
  const source = props.catalog.sourceOf(t);
  sourceCache.delete(source);
  if (!edit((d) => d.setDataset(ds, { source }))) {
    await syncTables(ds);
    notify('success', `${ds} now reads ${source}.`);
  }
}

const problems = computed<Problem[]>(() => [
  ...Object.entries(missingSources.value).map(([ds, why]) => ({
    severity: 'warning' as const,
    message: `The source table of ${ds} (${js.value.datasets?.find((d) => d.name === ds)?.source}) is ${why}. Pick a table for it.`,
    code: 'lakebi.source_missing',
    path: `/datasets/${(js.value.datasets ?? []).findIndex((d) => d.name === ds)}`,
    where: ds,
  })),
  ...(yamlError.value ? [{ severity: 'error' as const, message: yamlError.value, code: 'yaml.syntax', path: '', where: 'YAML' }] : []),
  ...diagnostics.value.map((d) => ({
    severity: d.severity,
    message: d.path === '/datasets' && /fewer|at least|minItems/i.test(d.message) ? 'Add at least one table.' : d.message,
    code: d.code,
    path: d.path,
    line: d.line,
    where: locate(d.path).where,
  })),
]);
function goToProblem(p: Problem) {
  const l = locate(p.path);
  if (l.sel && l.sel.kind !== 'model') {
    view.value = 'diagram';
    select(l.sel);
    rightOpen.value = true;
  } else {
    view.value = 'yaml';
    if (p.line) requestAnimationFrame(() => yamlEditor.value?.jump(p.line!));
  }
}

// ---- layout state ----
const leftOpen = ref(true);
const rightOpen = ref(true);
const drawerOpen = ref(false);
const drawerTab = ref<DrawerTab>('data');
const drawerDs = ref<string | null>(null);
const drawerField = ref<string | null>(null);
const view = ref<'diagram' | 'yaml'>('diagram');
const diagram = ref<InstanceType<typeof ErDiagram>>();
const yamlEditor = ref<InstanceType<typeof CodeEditor>>();
const wrap = ref((() => {
  try {
    return localStorage.getItem('lakebi.studio.wrap') !== 'false';
  } catch {
    return true;
  }
})());
watch(wrap, (w) => {
  try {
    localStorage.setItem('lakebi.studio.wrap', String(w));
  } catch {
    // not remembered
  }
});
function openDrawer(t: DrawerTab) {
  drawerTab.value = t;
  drawerOpen.value = true;
}
const notice = ref<{ type: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null);
function notify(type: 'success' | 'info' | 'warning' | 'error', t: string) {
  notice.value = { type, text: t };
}

// ---- selection ----
const selection = ref<Sel>({ kind: 'model' });
function select(s: Sel) {
  selection.value = s;
}
const selectedTable = computed(() => ('ds' in selection.value && selection.value.ds ? selection.value.ds : null));
// Drop a selection whose object went away (undo, YAML edit).
watch(js, (m) => {
  const s = selection.value;
  const d = 'ds' in s && s.ds ? m.datasets?.find((x) => x.name === s.ds) : undefined;
  const gone =
    (s.kind === 'dataset' && !d) ||
    (s.kind === 'field' && !d?.fields?.some((f) => f.name === s.name)) ||
    (s.kind === 'metric' && !(s.ds ? d?.metrics : m.metrics)?.some((x) => x.name === s.name)) ||
    (s.kind === 'relationship' && !m.relationships?.some((r) => r.name === s.name));
  if (gone) selection.value = { kind: 'model' };
});

// ---- catalog ----
const relationOf = (ds: string) => props.catalog.relationOf(js.value.datasets?.find((d) => d.name === ds)?.source ?? ds);
const usedSources = computed(() => new Set((js.value.datasets ?? []).map((d) => d.source)));
const picker = ref(false);
const adding = ref(false);
async function addTablesFrom(tables: CatalogTable[]) {
  adding.value = true;
  try {
    const failed: string[] = [];
    const specs: DatasetSpec[] = [];
    const taken = (js.value.datasets ?? []).map((d) => d.name);
    for (const t of tables) {
      try {
        const s = datasetFromTable(t, await props.catalog.describe(t), props.catalog.sourceOf(t), taken);
        taken.push(s.name);
        specs.push(s);
      } catch (e) {
        failed.push(`${t.name}: ${(e as Error)?.name === 'AccessDenied' ? 'not visible to you' : msg(e)}`);
      }
    }
    if (specs.length && !edit((d) => specs.forEach((s) => d.addDataset(s)))) {
      if (specs.length === 1) select({ kind: 'dataset', ds: specs[0].name });
      const n = suggestRelationships(js.value).length;
      if (n) notify('info', `Added ${specs.length} table${specs.length === 1 ? '' : 's'}. ${n} relationship${n === 1 ? '' : 's'} detected — review them under Relationships.`);
      requestAnimationFrame(() => diagram.value?.fit());
    }
    if (failed.length) notify('error', `Not added — ${failed.join('; ')}`);
  } finally {
    adding.value = false;
  }
}
function removeDataset(ds: string) {
  const rels = (js.value.relationships ?? []).filter((r) => r.from === ds || r.to === ds).length;
  if (!window.confirm(`Remove ${ds} from the model${rels ? ` and its ${rels} relationship${rels === 1 ? '' : 's'}` : ''}? The table itself is not touched.`)) return;
  edit((d) => d.removeDataset(ds));
  select({ kind: 'model' });
}

// ---- measures and columns ----
function newMeasure(ds: string | null) {
  const m = js.value;
  if (ds) {
    const taken = (m.datasets?.find((d) => d.name === ds)?.metrics ?? []).map((x) => x.name);
    const name = uniqueName(`${ds}_count`, taken);
    if (!edit((d) => d.addMetric(ds, { name, sql: 'COUNT(*)', datatype: 'Integer' }))) select({ kind: 'metric', ds, name });
  } else {
    const first = (m.datasets ?? []).flatMap((d) => (d.metrics ?? []).map((x) => `${d.name}.${x.name}`))[0];
    if (!first) {
      notify('info', 'A model measure reuses table measures. Create a measure on a table first.');
      return;
    }
    const name = uniqueName('new_measure', (m.metrics ?? []).map((x) => x.name));
    if (!edit((d) => d.addMetric(null, { name, sql: `AGG(${first})` }))) select({ kind: 'metric', ds: null, name });
  }
  rightOpen.value = true;
}
function newColumn(ds: string) {
  const d0 = js.value.datasets?.find((d) => d.name === ds);
  const base = d0?.fields?.find((f) => !(d0.primary_key ?? []).includes(f.name)) ?? d0?.fields?.[0];
  const name = uniqueName('new_column', (d0?.fields ?? []).map((f) => f.name));
  if (!edit((d) => d.addField(ds, { name, sql: base?.expression?.sql ?? 'NULL', datatype: base?.datatype }))) select({ kind: 'field', ds, name });
  rightOpen.value = true;
}

// ---- relationships ----
const suggestions = computed(() => suggestRelationships(js.value));
const manageOpen = ref(false);
const rel = reactive<{ open: boolean; initial: Partial<RelationshipSpec>; original: string | null; error: string }>({ open: false, initial: {}, original: null, error: '' });
function editRelationship(name: string | null, prefill: Partial<RelationshipSpec> = {}) {
  const r = name ? js.value.relationships?.find((x) => x.name === name) : undefined;
  rel.initial = r ? { name: r.name, from: r.from, to: r.to, fromColumns: r.from_columns, toColumns: r.to_columns } : prefill;
  rel.original = r ? r.name : null;
  rel.error = '';
  rel.open = true;
}
function saveRelationship(r: RelationshipSpec, original: string | null) {
  const e = edit(
    (d) => {
      if (original) d.removeRelationship(original);
      d.addRelationship(r);
    },
    { quiet: true },
  );
  if (e) rel.error = e;
  else {
    rel.open = false;
    select({ kind: 'relationship', name: r.name });
  }
}
function deleteRelationship(name: string) {
  edit((d) => d.removeRelationship(name));
  rel.open = false;
  select({ kind: 'model' });
}

// ---- sync ----
const syncing = ref(false);
async function syncTables(only?: string) {
  syncing.value = true;
  const added: string[] = [];
  const gone: string[] = [];
  const failed: string[] = [];
  const adds: Array<{ ds: string; f: { name: string; sql: string; datatype: string } }> = [];
  try {
    for (const ds of js.value.datasets ?? []) {
      if (only && ds.name !== only) continue;
      try {
        const desc = await props.catalog.describe(tableOfSource(ds.source, props.catalog.name));
        const diff = diffColumns(ds, desc.columns);
        const taken = new Set((ds.fields ?? []).map((f) => f.name));
        for (const c of diff.added) {
          const name = uniqueName(safeName(c.name), taken);
          taken.add(name);
          adds.push({ ds: ds.name, f: { name, sql: columnSql(c.name), datatype: ossieType(c.type) } });
          added.push(`${ds.name}.${name}`);
        }
        gone.push(...diff.removed.map((f) => `${ds.name}.${f}`));
      } catch (e) {
        failed.push(`${ds.name}: ${(e as Error)?.name === 'AccessDenied' ? 'table not visible to you' : msg(e)}`);
      }
    }
    if (adds.length) edit((d) => adds.forEach((a) => d.addField(a.ds, a.f)));
    const parts: string[] = [];
    if (added.length) parts.push(`Added ${added.join(', ')}.`);
    if (gone.length) parts.push(`No longer in the table (kept; delete them if unused): ${gone.join(', ')}.`);
    if (failed.length) parts.push(`Not checked — ${failed.join('; ')}.`);
    const n = suggestRelationships(js.value).length;
    if (added.length && n) parts.push(`${n} relationship${n === 1 ? '' : 's'} detected.`);
    notify(failed.length || gone.length ? 'warning' : 'success', parts.join(' ') || (only ? `${only} matches its table.` : 'All tables match the model.'));
  } finally {
    syncing.value = false;
  }
}

// ---- data drawer ----
function showData(ds: string, field?: string) {
  drawerDs.value = ds;
  drawerField.value = field ?? null;
  openDrawer(field ? 'profile' : 'data');
}

// ---- completions for formula editors ----
const FUNCS: EditorCompletion[] = ['SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'AGG', 'COALESCE', 'NULLIF', 'ROUND', 'ABS', 'DATE_TRUNC', 'EXTRACT', 'CAST', 'LOWER', 'UPPER', 'CONCAT', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'DISTINCT', 'FILTER', 'WHERE'].map((f) => ({ label: f, type: 'function' as const }));
function completionsFor(ds: string | null): EditorCompletion[] {
  const m = js.value;
  if (ds) {
    const d = m.datasets?.find((x) => x.name === ds);
    return [...(d?.fields ?? []).map((f) => ({ label: f.name, type: 'column' as const, detail: f.datatype })), ...FUNCS];
  }
  return [
    ...(m.datasets ?? []).flatMap((d) => [
      ...(d.metrics ?? []).map((x) => ({ label: `${d.name}.${x.name}`, type: 'measure' as const, detail: 'measure → AGG()', apply: `AGG(${d.name}.${x.name})` })),
      ...(d.fields ?? []).map((f) => ({ label: `${d.name}.${f.name}`, type: 'column' as const, detail: f.datatype })),
    ]),
    ...FUNCS,
  ];
}

// ---- provide ----
const studio: Studio = {
  js,
  validModel,
  diagnostics,
  selection,
  select,
  edit,
  catalog: props.catalog,
  backend: props.backend,
  today: props.today,
  relationOf,
  completionsFor,
  addTables: () => (picker.value = true),
  newMeasure,
  newColumn,
  editRelationship,
  removeDataset,
  syncTables,
  showData,
  notify,
  missingSources,
  pickSource,
};
provide(STUDIO, studio);

// ---- save ----
const saving = ref(false);
const conflict = ref<number | null>(null);
async function save(base: number | null = version.value) {
  if (saving.value) return;
  saving.value = true;
  const t = text.value;
  try {
    const r = await props.save(t, base);
    conflict.value = null;
    version.value = r.version;
    savedText.value = t;
    notify('success', `Saved version ${r.version}.`);
    emit('saved', { version: r.version, text: t });
  } catch (e) {
    if (isSaveConflict(e)) conflict.value = e.currentVersion;
    else notify('error', msg(e));
  } finally {
    saving.value = false;
  }
}
// ---- history ----
const historyOpen = ref(false);
/** Restore = save the old text as a new version on top of the current one; nothing is lost. */
async function restoreVersion(v: { version: number; text: string }) {
  if (dirty.value && !window.confirm('Your unsaved changes will be replaced by version ' + v.version + '. Continue?')) return;
  undoStack.value.push(text.value);
  redoStack.value = [];
  typing = false;
  setText(v.text);
  historyOpen.value = false;
  const before = version.value;
  await save();
  if (version.value !== before) notify('success', `Restored version ${v.version} as version ${version.value}.`);
}

async function loadTheirs() {
  if (!props.load) return;
  try {
    const r = await props.load();
    undoStack.value = [];
    redoStack.value = [];
    setText(r.text);
    savedText.value = r.text;
    version.value = r.version;
    conflict.value = null;
  } catch (e) {
    notify('error', msg(e));
    conflict.value = null;
  }
}

// ---- keys ----
function typingIn(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || !!t.closest('.cm-editor'));
}
function onKey(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key === 's') {
    e.preventDefault();
    if (dirty.value && !yamlError.value && !errors.value.length) void save();
    return;
  }
  if (typingIn(e) || document.querySelector('.v-overlay--active')) return;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    const s = selection.value;
    if (s.kind === 'relationship') edit((d) => d.removeRelationship(s.name));
    else if (s.kind === 'metric') edit((d) => d.removeMetric(s.ds, s.name));
    else if (s.kind === 'field') edit((d) => d.removeField(s.ds, s.name));
    else if (s.kind === 'dataset') removeDataset(s.ds);
    else return;
    e.preventDefault();
  } else if (e.key === 'Escape') select({ kind: 'model' });
}
function onUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onUnload);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', onUnload);
});

defineExpose({ dirty, save });
</script>

<style scoped>
.lbs {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.12);
  border-radius: 8px;
  overflow: hidden;
}
.lbs__bar {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: 0 6px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
  overflow-x: auto;
  overflow-y: hidden;
}
.lbs__id {
  display: flex;
  align-items: center;
  min-width: 0;
  margin-left: 4px;
}
.lbs__name {
  font-size: 15px;
  font-weight: 600;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lbs__ossie {
  display: inline-flex;
  align-items: center;
  margin-left: 10px;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 11.5px;
  font-weight: 600;
  text-decoration: none;
  color: rgb(var(--v-theme-secondary));
  background: rgba(var(--v-theme-secondary), 0.1);
  white-space: nowrap;
}
.lbs__ossie:hover {
  background: rgba(var(--v-theme-secondary), 0.18);
}
.lbs__actions {
  display: flex;
  align-items: center;
  flex: none;
}
.lbs__actions .v-btn {
  text-transform: none;
  letter-spacing: 0;
  font-weight: 500;
}
.lbs__view {
  flex: none;
}
.lbs__view .v-btn {
  text-transform: none;
  letter-spacing: 0;
}
.lbs__notice {
  margin: 8px 8px 0;
  flex: none;
}
.lbs__main {
  flex: 1;
  min-height: 0;
  display: flex;
}
.lbs__center {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lbs__content {
  flex: 1;
  min-height: 0;
  position: relative;
}
.lbs__content > * {
  height: 100%;
}
.lbs__yaml {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 8px;
}
.lbs__yamlbar {
  display: flex;
  align-items: center;
  margin-bottom: 6px;
  flex: none;
}
.lbs__yamlbar .v-btn {
  text-transform: none;
  letter-spacing: 0;
}
.lbs__cm {
  flex: 1;
  min-height: 0;
  border: 1px solid rgba(var(--v-border-color), 0.15);
  border-radius: 6px;
}
.lbs__status {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 26px;
  padding: 0 12px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  background: rgba(var(--v-theme-on-surface), 0.02);
  flex: none;
}
.lbs__statuslink {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.lbs__statuslink:hover {
  color: rgb(var(--v-theme-primary));
}
</style>
