<template>
  <div class="lbr" data-test="report-builder">
    <div class="lbr__bar">
      <v-btn
        :icon="leftOpen ? 'mdi-arrow-collapse-left' : 'mdi-arrow-expand-right'"
        size="small"
        variant="text"
        color="secondary"
        :disabled="preview"
        :title="leftOpen ? 'Hide fields' : 'Show fields'"
        data-test="fold-fields"
        @click="leftOpen = !leftOpen"
      />
      <v-icon size="20" color="secondary" class="mx-2">mdi-chart-box-outline</v-icon>
      <span class="lbr__name mr-3">{{ view.name || 'Untitled report' }}</span>
      <v-chip
        size="small"
        variant="tonal"
        prepend-icon="mdi-history"
        class="mr-2"
        :title="history && version !== null ? 'Version history: compare and restore' : undefined"
        data-test="report-version"
        @click="history && version !== null && (historyOpen = true)"
      >
        {{ version === null ? 'not saved yet' : `version ${version}` }}
      </v-chip>
      <v-menu v-if="errors.length || warnings.length" location="bottom">
        <template #activator="{ props: mp }">
          <v-chip v-bind="mp" size="small" variant="tonal" class="mr-2" :color="errors.length ? 'error' : 'warning'" prepend-icon="mdi-alert-circle-outline" data-test="report-validity">
            {{ errors.length ? `${errors.length} problem${errors.length === 1 ? '' : 's'}` : `${warnings.length} warning${warnings.length === 1 ? '' : 's'}` }}
          </v-chip>
        </template>
        <v-list density="compact" max-width="560" data-test="report-diagnostics">
          <v-list-subheader>Fix these before saving</v-list-subheader>
          <v-list-item
            v-for="(d, i) in diagnostics"
            :key="i"
            :prepend-icon="d.severity === 'error' ? 'mdi-alert-circle-outline' : 'mdi-alert-outline'"
            :base-color="d.severity === 'error' ? 'error' : 'warning'"
            :title="friendly(d)"
            :subtitle="where(d.path)"
            :data-test="`problem-${i}`"
            @click="selectByPath(d.path)"
          >
            <template v-if="visualAt(d.path)" #append>
              <v-btn size="small" variant="text" @click.stop="selectByPath(d.path)">Select</v-btn>
              <v-btn size="small" variant="text" color="error" data-test="problem-delete" @click.stop="deleteAt(d.path)">Delete</v-btn>
            </template>
          </v-list-item>
        </v-list>
      </v-menu>
      <v-chip v-else size="small" variant="tonal" color="success" prepend-icon="mdi-check-circle-outline" class="mr-2" data-test="report-validity">valid</v-chip>
      <v-chip v-if="dirty" size="small" variant="tonal" color="warning" data-test="report-dirty">unsaved changes</v-chip>
      <v-spacer />
      <v-btn icon="mdi-undo" size="small" variant="text" :disabled="!undoStack.length || preview" title="Undo (⌘Z)" data-test="report-undo" @click="undo" />
      <v-btn icon="mdi-redo" size="small" variant="text" :disabled="!redoStack.length || preview" title="Redo" @click="redo" />
      <v-btn-toggle v-model="mode" density="compact" variant="outlined" divided mandatory class="mx-2 lbr__mode">
        <v-btn value="edit" prepend-icon="mdi-pencil-ruler" data-test="mode-edit">Edit</v-btn>
        <v-btn value="preview" prepend-icon="mdi-eye-outline" data-test="mode-preview">Preview</v-btn>
      </v-btn-toggle>
      <v-btn
        variant="flat"
        color="primary"
        size="small"
        prepend-icon="mdi-content-save-outline"
        :loading="saving"
        :disabled="!dirty || errors.length > 0"
        :title="errors.length ? `Fix first: ${friendly(errors[0])}` : 'Save (⌘S)'"
        data-test="report-save"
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
        :disabled="preview"
        :title="rightOpen ? 'Hide format' : 'Show format'"
        data-test="fold-format"
        @click="rightOpen = !rightOpen"
      />
    </div>
    <v-alert v-if="notice" :type="notice.type" variant="tonal" density="compact" closable class="mx-3 mb-2" data-test="report-notice" @click:close="notice = null">
      {{ notice.text }}
    </v-alert>

    <ReportViewer v-if="preview" :key="previewKey" class="lbr__preview" :report="previewReport" :resolver="resolver" :backend="backend" :today="today" />

    <div v-else class="lbr__split">
      <FoldPane :open="leftOpen" side="left" :initial="270" :min="220" :max="440" storage-key="lakebi.report.left">
      <aside class="lbr__left">
        <div class="lbr__sec">
          <span class="text-overline">Sources</span>
          <v-spacer />
          <v-btn size="x-small" variant="tonal" prepend-icon="mdi-plus" data-test="add-source" @click="openSourcePicker">Source</v-btn>
        </div>
        <div v-if="!view.sources.length" class="text-body-2 text-medium-emphasis mb-2">
          Pick a semantic model or SQL view to build on.
        </div>
        <v-list density="compact" nav class="py-0">
          <v-list-item
            v-for="s in view.sources"
            :key="s.id"
            :active="s.id === activeSource"
            :prepend-icon="s.model ? 'mdi-graph-outline' : 'mdi-database-search-outline'"
            :title="sourceTitle(s.id)"
            :subtitle="sourceStatus(s.id)"
            :data-test="`source-${s.id}`"
            @click="activeSource = s.id"
          >
            <template #append>
              <v-btn icon="mdi-close" size="x-small" variant="text" title="Remove source" @click.stop="removeSource(s.id)" />
            </template>
          </v-list-item>
        </v-list>
        <template v-if="activeSource">
          <div class="lbr__sec"><span class="text-overline">Fields</span></div>
          <FieldList :fields="activeFields" :empty="fieldsEmpty" @add="addEntry" />
        </template>
      </aside>
      </FoldPane>

      <section class="lbr__center">
        <div class="lbr__tools">
          <v-tabs v-model="pageId" density="compact" class="lbr__pages" show-arrows>
            <v-tab v-for="p in view.pages" :key="p.id" :value="p.id" :data-test="`page-${p.id}`">{{ p.name }}</v-tab>
          </v-tabs>
          <v-btn icon="mdi-plus" size="small" variant="text" title="Add page" data-test="add-page" @click="addPage" />
          <v-spacer />
          <v-menu location="bottom end">
            <template #activator="{ props: mp }">
              <v-btn v-bind="mp" size="small" variant="tonal" prepend-icon="mdi-chart-box-plus-outline" :disabled="!view.sources.length" data-test="add-visual">Visual</v-btn>
            </template>
            <v-list density="compact">
              <v-list-item v-for="t in VISUAL_TYPES" :key="t.type" :prepend-icon="t.icon" :title="t.title" :data-test="`new-${t.type}`" @click="addVisual(t.type)" />
            </v-list>
          </v-menu>
        </div>
        <div v-if="problem" class="px-3 pt-2"><PageProblem :error="problem" /></div>
        <ReportCanvas
          v-if="page"
          :covered="!!problem"
          class="lbr__canvas"
          :page="page"
          :states="states"
          :levels="levels"
          :hints="hints"
          :selected="selectedId"
          :locale="view.locale"
          @select="(id) => (selectedId = id)"
          @move="moveVisual"
          @drop="dropEntry"
        />
      </section>

      <FoldPane :open="rightOpen" side="right" :initial="340" :min="280" :max="520" storage-key="lakebi.report.right">
      <aside class="lbr__right">
        <VisualInspector
          v-if="selected"
          :key="selected.id"
          :visual="selected"
          :sources="view.sources.map((s) => ({ title: sourceTitle(s.id), value: s.id }))"
          :fields="fieldsFor(selected.source)"
          @edit="(fn) => editVisual(selected!.id, fn)"
          @delete="deleteVisual(selected!.id)"
          @duplicate="duplicateVisual(selected!.id)"
          @front="toFront(selected!.id)"
        />
        <div v-else class="pa-3" data-test="report-settings">
          <div class="lbr__sec mt-0"><span class="text-overline">Report</span></div>
          <v-text-field :model-value="view.name" label="Report name" density="compact" variant="outlined" hide-details class="mb-2" data-test="report-name" @change="(e: Event) => edit((r) => void (r.name = val(e) || r.name))" />
          <v-textarea :model-value="view.description ?? ''" label="Description" rows="2" auto-grow density="compact" variant="outlined" hide-details class="mb-2" @change="(e: Event) => edit((r) => void (val(e) ? (r.description = val(e)) : delete r.description))" />
          <template v-if="page">
            <div class="lbr__sec"><span class="text-overline">Page</span></div>
            <v-text-field :model-value="page.name" label="Page name" density="compact" variant="outlined" hide-details class="mb-2" data-test="page-name" @change="(e: Event) => editPage((p) => void (p.name = val(e) || p.name))" />
            <v-select
              :model-value="page.size.preset ?? 'custom'"
              :items="SIZES"
              label="Page size"
              density="compact"
              variant="outlined"
              hide-details
              class="mb-2"
              @update:model-value="setSize"
            />
            <v-btn v-if="view.pages.length > 1" size="small" variant="text" color="error" prepend-icon="mdi-delete-outline" @click="deletePage">Delete page</v-btn>
          </template>
          <p class="text-body-2 text-medium-emphasis mt-4">Select a visual on the page to edit it. Drag fields from the left onto the page or onto a visual.</p>
        </div>
      </aside>
      </FoldPane>
    </div>

    <div class="lbr__status">
      <span>{{ view.pages.length }} page{{ view.pages.length === 1 ? '' : 's' }}</span>
      <span>{{ visualCount }} visual{{ visualCount === 1 ? '' : 's' }}</span>
      <span>{{ view.sources.length }} source{{ view.sources.length === 1 ? '' : 's' }}</span>
      <v-spacer />
      <span v-if="selected">{{ selected.format?.title || selected.id }} · {{ selected.position.w }}×{{ selected.position.h }} at {{ selected.position.x }},{{ selected.position.y }}</span>
    </div>

    <v-dialog v-model="sourcePicker" max-width="560" scrollable>
      <v-card data-test="source-picker">
        <v-card-title>Add a source</v-card-title>
        <v-card-text style="max-height: 60vh">
          <v-progress-linear v-if="loadingOptions" indeterminate />
          <div v-else-if="optionsError" class="text-error">{{ optionsError }}</div>
          <div v-else-if="!options.length" class="text-medium-emphasis">
            No semantic models or SQL views are visible to you in this warehouse. Build a model first.
          </div>
          <v-list v-else density="compact">
            <v-list-item
              v-for="o in options"
              :key="o.uuid"
              :prepend-icon="o.kind === 'model' ? 'mdi-graph-outline' : 'mdi-database-search-outline'"
              :title="o.name"
              :subtitle="`${o.kind === 'model' ? 'Semantic model' : 'SQL view · unmanaged'} · ${o.namespace.join('.')}`"
              :disabled="view.sources.some((s) => s.model === o.uuid || s.view === o.uuid)"
              :data-test="`option-${o.name}`"
              @click="addSource(o)"
            />
          </v-list>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn variant="text" @click="sourcePicker = false">Close</v-btn></v-card-actions>
      </v-card>
    </v-dialog>

    <VersionHistory
      v-if="history && readVersion"
      v-model="historyOpen"
      :title="view.name"
      :history="history"
      :read-version="readVersion"
      :current="version"
      :draft="text"
      :dirty="dirty"
      language="yaml"
      @restore="restoreVersion"
    />
    <v-dialog :model-value="conflict !== null" max-width="520" persistent>
      <v-card data-test="report-conflict">
        <v-card-title>Someone else saved this report</v-card-title>
        <v-card-text>
          Version {{ conflict }} was saved while you were editing version {{ version ?? 0 }}. Load theirs and lose your changes, or save yours on top of it (theirs stays in the version history).
        </v-card-text>
        <v-card-actions>
          <v-btn variant="text" @click="conflict = null">Cancel</v-btn>
          <v-spacer />
          <v-btn v-if="load" variant="text" @click="loadTheirs">Load theirs</v-btn>
          <v-btn variant="tonal" color="warning" data-test="report-overwrite" @click="save(conflict)">Save mine on top</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue';
import { validateReport, type Diagnostic } from '@lakebi/core';
import { VAlert, VBtn, VBtnToggle, VCard, VCardActions, VCardText, VCardTitle, VChip, VDialog, VIcon, VList, VListItem, VListSubheader, VMenu, VProgressLinear, VSelect, VSpacer, VTab, VTabs, VTextarea, VTextField } from 'vuetify/components';
import ReportViewer from '../components/ReportViewer.vue';
import PageProblem from '../components/PageProblem.vue';
import { sharedError } from '../engine/errors';
import type { ChartData } from '../charts/options';
import type { Page, Report, Visual, VisualType } from '../engine/report';
import { ReportSession } from '../engine/session';
import type { ExecutionBackend, SourceResolver, VisualState } from '../engine/types';
import FieldList from './FieldList.vue';
import FoldPane from '../studio/FoldPane.vue';
import ReportCanvas from './ReportCanvas.vue';
import VisualInspector from './VisualInspector.vue';
import { safeName, uniqueName } from './catalog';
import { modelFields, viewFields, type FieldEntry } from './fields';
import { isSaveConflict, type HistoryFn, type ListSourcesFn, type LoadFn, type ReadVersionFn, type SaveFn, type SourceOption } from './host';
import VersionHistory from '../studio/VersionHistory.vue';
import { missingWells, nextId, placeNew, setWell, typeInfo, VISUAL_TYPES, wellFor, wellItems } from './wells';

const props = defineProps<{
  /** Saved report JSON; empty for a new report. */
  text?: string;
  name?: string;
  version: number | null;
  resolver: SourceResolver;
  backend: ExecutionBackend;
  listSources: ListSourcesFn;
  save: SaveFn;
  load?: LoadFn;
  history?: HistoryFn;
  readVersion?: ReadVersionFn;
  /** Description and author notes for a new report (ignored when `text` is set). */
  initialMeta?: { description?: string; notes?: string };
  today?: string;
}>();
const emit = defineEmits<{ saved: [r: { version: number; text: string }]; dirty: [d: boolean] }>();

const SIZES = [
  { title: '16:9 (1280 × 720)', value: '16:9' },
  { title: '4:3 (1024 × 768)', value: '4:3' },
  { title: 'A4 portrait (794 × 1123)', value: 'a4-portrait' },
  { title: 'Tall 16:9 (1280 × 1440)', value: 'custom' },
];
const SIZE_PX: Record<string, { w: number; h: number }> = { '16:9': { w: 1280, h: 720 }, '4:3': { w: 1024, h: 768 }, 'a4-portrait': { w: 794, h: 1123 }, custom: { w: 1280, h: 1440 } };
const val = (e: Event) => (e.target as HTMLInputElement).value.trim();
const msg = (e: unknown) => String((e as Error)?.message ?? e);
const stringify = (r: Report) => JSON.stringify(r, null, 2) + '\n';

function blank(name: string): Report {
  const r: Report = { schemaVersion: 1, name, sources: [], pages: [{ id: 'page_1', name: 'Page 1', size: { preset: '16:9', w: 1280, h: 720 }, visuals: [] }] };
  if (props.initialMeta?.description) r.description = props.initialMeta.description;
  if (props.initialMeta?.notes) (r as Report & { notes?: string }).notes = props.initialMeta.notes;
  return r;
}
function parse(t: string | undefined): Report {
  if (!t?.trim()) return blank(props.name || 'New report');
  return JSON.parse(t) as Report;
}

// The report is a plain object: the session holds it (no proxies into the engine), `rev` drives the UI.
const report = parse(props.text);
const rev = ref(0);
const savedText = ref(props.text?.trim() ? stringify(report) : '');
const text = ref(stringify(report));
const version = ref<number | null>(props.version);
const dirty = computed(() => text.value !== savedText.value);
watch(dirty, (d) => emit('dirty', d), { immediate: true });
const session = new ReportSession(report, props.resolver, props.backend, { today: props.today });

/** Shallow reactive copies for the template: new arrays on every edit (`rev`). */
const view = computed(() => {
  void rev.value;
  return { ...report, sources: [...report.sources], pages: report.pages.map((p) => ({ ...p, visuals: [...p.visuals] })) };
});
const pageId = ref(report.pages[0]?.id ?? '');
const page = computed<Page | undefined>(() => view.value.pages.find((p) => p.id === pageId.value));
const selectedId = ref<string | null>(null);
const selected = computed<Visual | undefined>(() => (rev.value, page.value?.visuals.find((v) => v.id === selectedId.value)));
const notice = ref<{ type: 'error' | 'info' | 'warning'; text: string } | null>(null);

// ---- history ---------------------------------------------------------------
const undoStack = ref<string[]>([]);
const redoStack = ref<string[]>([]);
/** Replace the report's content in place (the session keeps its reference). */
function restore(t: string) {
  const next = JSON.parse(t) as Report;
  for (const k of Object.keys(report)) delete (report as unknown as Record<string, unknown>)[k];
  Object.assign(report, next);
  text.value = stringify(report);
  if (!report.pages.some((p) => p.id === pageId.value)) pageId.value = report.pages[0]?.id ?? '';
  if (selectedId.value && !page.value?.visuals.some((v) => v.id === selectedId.value)) selectedId.value = null;
  rev.value++;
}
/** Apply an edit to the report; `run` names visuals to re-run ('page' = all on the page). */
function edit(fn: (r: Report) => void, run?: string[] | 'page') {
  const before = text.value;
  try {
    fn(report);
  } catch (e) {
    restore(before);
    notice.value = { type: 'error', text: msg(e) };
    return;
  }
  const after = stringify(report);
  if (after === before) return;
  undoStack.value.push(before);
  if (undoStack.value.length > 200) undoStack.value.shift();
  redoStack.value = [];
  text.value = after;
  rev.value++;
  if (run === 'page') schedule(page.value?.visuals.map((v) => v.id) ?? []);
  else if (run) schedule(run);
}
function undo() {
  const t = undoStack.value.pop();
  if (t === undefined) return;
  redoStack.value.push(text.value);
  restore(t);
  void reloadAndRun();
}
function redo() {
  const t = redoStack.value.pop();
  if (t === undefined) return;
  undoStack.value.push(text.value);
  restore(t);
  void reloadAndRun();
}

// ---- validation ----------------------------------------------------------------
const diagnostics = ref<Diagnostic[]>([]);
let vt: ReturnType<typeof setTimeout> | undefined;
watch(
  text,
  (t) => {
    clearTimeout(vt);
    vt = setTimeout(async () => {
      try {
        diagnostics.value = (await validateReport(t)).diagnostics;
      } catch (e) {
        diagnostics.value = [{ severity: 'error', code: 'lakebi.validator', message: msg(e), path: '' }];
      }
    }, 200);
  },
  { immediate: true },
);
const errors = computed(() => diagnostics.value.filter((d) => d.severity === 'error'));
const warnings = computed(() => diagnostics.value.filter((d) => d.severity === 'warning'));
/** The visual a diagnostic's JSON pointer is about. */
function visualAt(path: string): { page: Page; visual: Visual } | null {
  const m = /^\/pages\/(\d+)\/visuals\/(\d+)/.exec(path);
  const page = m ? report.pages[+m[1]] : undefined;
  const visual = m ? page?.visuals[+m[2]] : undefined;
  return page && visual ? { page, visual } : null;
}
const visualName = (v: Visual) => v.format?.title || `${typeInfo(v.type).title} chart (${v.id})`;
function friendly(d: Diagnostic) {
  if (d.path === '/sources' && /fewer than|minItems|at least/i.test(d.message)) return 'Add a source (a semantic model or SQL view).';
  const at = visualAt(d.path);
  if (!at) return d.message;
  const miss = missingWells(at.visual);
  if (miss.length) return `${visualName(at.visual)} is not finished: add ${miss.map((w) => w.label.toLowerCase()).join(' and ')}, or delete it.`;
  return `${visualName(at.visual)}: ${d.message}`;
}
function where(path: string) {
  const at = visualAt(path);
  return at ? `on page “${at.page.name}”` : path;
}
function deleteAt(path: string) {
  const at = visualAt(path);
  if (!at) return;
  const pid = at.page.id;
  const vid = at.visual.id;
  edit((r) => {
    const p = r.pages.find((x) => x.id === pid);
    if (p) p.visuals = p.visuals.filter((v) => v.id !== vid);
  }, 'page');
  if (selectedId.value === vid) selectedId.value = null;
}
function selectByPath(path: string) {
  const m = /^\/pages\/(\d+)\/visuals\/(\d+)/.exec(path);
  if (!m) return;
  const p = report.pages[+m[1]];
  if (!p) return;
  pageId.value = p.id;
  selectedId.value = p.visuals[+m[2]]?.id ?? null;
}

// ---- sources -------------------------------------------------------------------
const activeSource = ref<string | null>(report.sources[0]?.id ?? null);
const sourceNames = shallowReactive(new Map<string, string>());
const viewColumns = shallowReactive(new Map<string, Array<{ name: string; type: string }>>());
const sourceTick = ref(0);

function sourceTitle(id: string) {
  void sourceTick.value;
  const st = session.sources.get(id);
  if (st?.status === 'ready') return st.kind === 'model' ? (st.name ?? id) : st.viewName;
  const s = report.sources.find((x) => x.id === id);
  return sourceNames.get(s?.model ?? s?.view ?? '') ?? id;
}
function sourceStatus(id: string) {
  void sourceTick.value;
  const st = session.sources.get(id);
  if (!st) return 'loading…';
  if (st.status === 'denied') return 'not visible to you';
  if (st.status === 'error') return `error: ${st.message}`;
  return st.kind === 'model' ? 'semantic model' : 'SQL view · unmanaged';
}
async function loadSources() {
  await session.loadSources();
  for (const [id, st] of session.sources) {
    if (st.status === 'ready' && st.kind === 'view' && !viewColumns.has(id)) {
      try {
        const d = await props.backend.run(`DESCRIBE SELECT * FROM (${st.sql}) AS lakebi_view`, undefined, { internal: true });
        const ni = d.columns.indexOf('column_name');
        const ti = d.columns.indexOf('column_type');
        viewColumns.set(id, d.rows.map((r) => ({ name: String(r[ni]), type: String(r[ti]) })));
      } catch (e) {
        notice.value = { type: 'warning', text: `Could not read the columns of ${st.viewName}: ${msg(e)}` };
      }
    }
  }
  sourceTick.value++;
}
function fieldsFor(id: string | undefined): FieldEntry[] {
  void sourceTick.value;
  if (!id) return [];
  const st = session.sources.get(id);
  if (!st || st.status !== 'ready') return [];
  const out = st.kind === 'model' ? modelFields(st.model) : viewFields(st.viewName, viewColumns.get(id) ?? []);
  return out.map((e) => ({ ...e, source: id }));
}
const activeFields = computed(() => fieldsFor(activeSource.value ?? undefined));
const fieldsEmpty = computed(() => {
  void sourceTick.value;
  const st = activeSource.value ? session.sources.get(activeSource.value) : undefined;
  if (!st) return 'Loading…';
  if (st.status === 'denied') return 'This source is not visible to you.';
  if (st.status === 'error') return st.message;
  return 'This source has no fields.';
});

const sourcePicker = ref(false);
const options = ref<SourceOption[]>([]);
const loadingOptions = ref(false);
const optionsError = ref('');
async function openSourcePicker() {
  sourcePicker.value = true;
  loadingOptions.value = true;
  optionsError.value = '';
  try {
    options.value = await props.listSources();
    for (const o of options.value) sourceNames.set(o.uuid, o.name);
  } catch (e) {
    optionsError.value = (e as Error)?.name === 'AccessDenied' ? 'The models and views here are not visible to you.' : msg(e);
  } finally {
    loadingOptions.value = false;
  }
}
async function addSource(o: SourceOption) {
  sourcePicker.value = false;
  const id = uniqueName(safeName(o.name), report.sources.map((s) => s.id));
  sourceNames.set(o.uuid, o.name);
  edit((r) => r.sources.push(o.kind === 'model' ? { id, model: o.uuid } : { id, view: o.uuid }));
  activeSource.value = id;
  await loadSources();
}
function removeSource(id: string) {
  const used = report.pages.flatMap((p) => p.visuals).filter((v) => v.source === id).length;
  if (used && !window.confirm(`${used} visual${used === 1 ? ' uses' : 's use'} this source and will be removed. Continue?`)) return;
  edit((r) => {
    r.sources = r.sources.filter((s) => s.id !== id);
    for (const p of r.pages) p.visuals = p.visuals.filter((v) => v.source !== id);
  });
  session.sources.delete(id);
  if (activeSource.value === id) activeSource.value = report.sources[0]?.id ?? null;
  selectedId.value = null;
}

// ---- running visuals -------------------------------------------------------------
const states = shallowReactive<Record<string, VisualState>>({});
const levels = shallowReactive<Record<string, Array<ChartData | null>>>({});
const hints = computed<Record<string, string>>(() => {
  void rev.value;
  const out: Record<string, string> = {};
  for (const v of page.value?.visuals ?? []) {
    const miss = missingWells(v);
    if (miss.length) out[v.id] = `Add ${miss.map((w) => w.label.toLowerCase()).join(' and ')}`;
  }
  return out;
});
const problem = computed(() => sharedError((page.value?.visuals ?? []).map((v) => states[v.id] ?? { status: 'idle' })));
const gens = new Map<string, number>();
const pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
function schedule(ids: string[]) {
  ids.forEach((i) => pending.add(i));
  clearTimeout(timer);
  timer = setTimeout(() => {
    const p = page.value;
    if (!p) return;
    const ids2 = [...pending];
    pending.clear();
    // Slicers filter the whole page.
    const all = ids2.some((i) => p.visuals.find((v) => v.id === i)?.type === 'slicer');
    for (const v of p.visuals) if (all || ids2.includes(v.id)) void runVisual(p, v);
  }, 250);
}
async function runVisual(p: Page, v: Visual) {
  const gen = (gens.get(v.id) ?? 0) + 1;
  gens.set(v.id, gen);
  if (v.type === 'text' || missingWells(v).length) {
    states[v.id] = { status: 'idle' };
    levels[v.id] = [];
    return;
  }
  states[v.id] = { status: 'loading' };
  const snapshot = JSON.parse(JSON.stringify(v)) as Visual;
  const st = await session.runVisual(p, snapshot);
  if (gens.get(v.id) !== gen) return;
  states[v.id] = st;
  const wantTotals = st.status === 'ready' && ((v.type === 'table' && v.encoding?.totals) || (v.type === 'matrix' && v.encoding?.subtotals !== false));
  if (!wantTotals) {
    levels[v.id] = [];
    return;
  }
  const rowsLen = ((v.encoding?.rows as unknown[]) ?? []).length;
  const keeps = v.type === 'matrix' ? [0, ...(rowsLen > 1 ? [1] : [])] : [0];
  const out: Array<ChartData | null> = [];
  for (const k of keeps) {
    const t = await session.runTotals(p, snapshot, k);
    out[k] = t.status === 'ready' ? { columns: t.columns, rows: t.rows, wells: t.wells } : null;
  }
  if (gens.get(v.id) === gen) levels[v.id] = out;
}
async function reloadAndRun() {
  await loadSources();
  schedule(page.value?.visuals.map((v) => v.id) ?? []);
}
watch(pageId, () => {
  selectedId.value = null;
  schedule(page.value?.visuals.map((v) => v.id) ?? []);
});

// ---- visuals ---------------------------------------------------------------------
function editPage(fn: (p: Page) => void, run?: string[] | 'page') {
  edit((r) => {
    const p = r.pages.find((x) => x.id === pageId.value);
    if (p) fn(p);
  }, run);
}
function editVisual(id: string, fn: (v: Visual) => Visual | void) {
  editPage((p) => {
    const i = p.visuals.findIndex((v) => v.id === id);
    if (i < 0) return;
    const before = JSON.stringify({ ...p.visuals[i], position: undefined });
    const draft = JSON.parse(JSON.stringify(p.visuals[i])) as Visual;
    const out = fn(draft) ?? draft;
    // Its last result belongs to the old definition: never draw it with the new one.
    if (JSON.stringify({ ...out, position: undefined }) !== before) {
      states[id] = { status: 'loading' };
      levels[id] = [];
    }
    if (out.encoding && !Object.keys(out.encoding).length && out.type !== 'text') out.encoding = {};
    p.visuals[i] = out;
  }, [id]);
}
function allVisualIds() {
  return report.pages.flatMap((p) => p.visuals.map((v) => v.id));
}
function addVisual(type: VisualType, at?: { x: number; y: number }, init?: (v: Visual) => void) {
  const p = page.value;
  if (!p) return;
  const info = typeInfo(type);
  const pos = placeNew(p.visuals, info.size, p.size);
  if (at) {
    pos.x = Math.min(at.x, p.size.w - pos.w);
    pos.y = Math.min(at.y, p.size.h - pos.h);
  }
  const v: Visual = { id: nextId(type, allVisualIds()), type, position: pos };
  if (type === 'text') v.text = '## Title\nWrite **Markdown** here.';
  else {
    v.source = activeSource.value ?? report.sources[0]?.id;
    v.encoding = type === 'slicer' ? { mode: 'list' } : {};
  }
  init?.(v);
  editPage((pg) => pg.visuals.push(v), [v.id]);
  selectedId.value = v.id;
}
function moveVisual(id: string, pos: Visual['position']) {
  editVisual(id, (v) => void (v.position = pos));
}
function deleteVisual(id: string) {
  editPage((p) => void (p.visuals = p.visuals.filter((v) => v.id !== id)), 'page');
  selectedId.value = null;
}
function duplicateVisual(id: string) {
  const p = page.value;
  const v = p?.visuals.find((x) => x.id === id);
  if (!p || !v) return;
  const c = JSON.parse(JSON.stringify(v)) as Visual;
  c.id = nextId(v.type, allVisualIds());
  c.position = { ...c.position, x: Math.min(c.position.x + 24, p.size.w - c.position.w), y: Math.min(c.position.y + 24, p.size.h - c.position.h) };
  editPage((pg) => pg.visuals.push(c), [c.id]);
  selectedId.value = c.id;
}
function toFront(id: string) {
  const z = Math.max(0, ...(page.value?.visuals.map((v) => v.position.z ?? 0) ?? [0])) + 1;
  editVisual(id, (v) => void (v.position = { ...v.position, z }));
}

/** Field list click: into the selected visual, else a new visual. */
function addEntry(e: FieldEntry) {
  const v = selected.value;
  if (v && v.type !== 'text' && v.source === e.source && wellFor(v, e.item, e.isField)) return putInto(v, e);
  dropEntry(e, null);
}
function putInto(v: Visual, e: FieldEntry) {
  if (v.type === 'text') return;
  if (v.source !== e.source) {
    notice.value = { type: 'info', text: `That field is from another source than this visual (${sourceTitle(v.source ?? '')}).` };
    return;
  }
  const w = wellFor(v, e.item, e.isField);
  if (!w) {
    notice.value = { type: 'info', text: `A ${typeInfo(v.type).title.toLowerCase()} has no free place for ${e.isField ? 'a field' : 'a metric'}.` };
    return;
  }
  editVisual(v.id, (d) => setWell(d, w.key, w.multi ? [...wellItems(d, w.key), e.item] : [e.item]));
  selectedId.value = v.id;
}
/** Drop on a visual fills its next well; on the page it starts a visual (metric → KPI, time → line, field → table). */
function dropEntry(e: FieldEntry, visualId: string | null, at?: { x: number; y: number }) {
  if (visualId) {
    const v = page.value?.visuals.find((x) => x.id === visualId);
    if (v) putInto(v, e);
    return;
  }
  if (e.source) activeSource.value = e.source;
  if (!e.isField) addVisual('kpi', at, (v) => (v.encoding = { value: e.item }));
  else if (e.time) addVisual('line', at, (v) => (v.encoding = { x: typeof e.item === 'string' ? `${e.item}@month` : e.item }));
  else addVisual('table', at, (v) => (v.encoding = { columns: [e.item] }));
}

// ---- pages ---------------------------------------------------------------------
function addPage() {
  const id = nextId('page', report.pages.map((p) => p.id));
  const size = page.value?.size ?? { preset: '16:9', w: 1280, h: 720 };
  edit((r) => r.pages.push({ id, name: `Page ${r.pages.length + 1}`, size: { ...size }, visuals: [] }));
  pageId.value = id;
}
function deletePage() {
  const p = page.value;
  if (!p || report.pages.length < 2) return;
  if (p.visuals.length && !window.confirm(`Delete “${p.name}” and its ${p.visuals.length} visuals?`)) return;
  const id = p.id;
  edit((r) => void (r.pages = r.pages.filter((x) => x.id !== id)));
  pageId.value = report.pages[0].id;
}
function setSize(preset: string) {
  const s = SIZE_PX[preset];
  editPage((p) => {
    p.size = { preset, ...s };
    // Keep visuals inside the new page.
    for (const v of p.visuals) {
      v.position.w = Math.min(v.position.w, s.w);
      v.position.h = Math.min(v.position.h, s.h);
      v.position.x = Math.min(v.position.x, s.w - v.position.w);
      v.position.y = Math.min(v.position.y, s.h - v.position.h);
    }
  });
}

const leftOpen = ref(true);
const rightOpen = ref(true);
const visualCount = computed(() => view.value.pages.reduce((a, p) => a + p.visuals.length, 0));

// ---- preview -------------------------------------------------------------------
const mode = ref<'edit' | 'preview'>('edit');
const preview = computed(() => mode.value === 'preview');
const previewKey = ref(0);
const previewReport = shallowRef<Report>(report);
watch(mode, (m) => {
  if (m === 'preview') {
    previewReport.value = JSON.parse(text.value) as Report;
    previewKey.value++;
  } else schedule(page.value?.visuals.map((v) => v.id) ?? []);
});

// ---- save ------------------------------------------------------------------------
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
    notice.value = null;
    emit('saved', { version: r.version, text: t });
  } catch (e) {
    if (isSaveConflict(e)) conflict.value = e.currentVersion;
    else notice.value = { type: 'error', text: msg(e) };
  } finally {
    saving.value = false;
  }
}
const historyOpen = ref(false);
/** Restore = save the old report as a new version on top of the current one. */
async function restoreVersion(v: { version: number; text: string }) {
  if (dirty.value && !window.confirm(`Your unsaved changes will be replaced by version ${v.version}. Continue?`)) return;
  undoStack.value.push(text.value);
  redoStack.value = [];
  restore(v.text);
  historyOpen.value = false;
  await reloadAndRun();
  const before = version.value;
  await save();
  if (version.value !== before) notice.value = { type: 'info', text: `Restored version ${v.version} as version ${version.value}.` };
}

async function loadTheirs() {
  if (!props.load) return;
  try {
    const r = await props.load();
    undoStack.value = [];
    redoStack.value = [];
    restore(r.text);
    savedText.value = text.value;
    version.value = r.version;
    conflict.value = null;
    await reloadAndRun();
  } catch (e) {
    notice.value = { type: 'error', text: msg(e) };
    conflict.value = null;
  }
}

// ---- keys --------------------------------------------------------------------------
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
function onKey(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key === 's') {
    e.preventDefault();
    if (dirty.value && !errors.value.length) void save();
    return;
  }
  if (typing(e) || preview.value) return;
  if (mod && e.key === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId.value) {
    e.preventDefault();
    deleteVisual(selectedId.value);
  } else if (e.key === 'Escape') selectedId.value = null;
}
function onUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
onMounted(async () => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onUnload);
  await reloadAndRun();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', onUnload);
});

defineExpose({ dirty, save });
</script>

<style scoped>
.lbr {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.12);
  border-radius: 8px;
  overflow: hidden;
}
.lbr__bar {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: 0 6px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
}
.lbr__bar .v-btn,
.lbr__tools .v-btn {
  text-transform: none;
  letter-spacing: 0;
}
.lbr__name {
  font-size: 15px;
  font-weight: 600;
}
.lbr__status {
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
.lbr__preview {
  flex: 1;
  min-height: 0;
  padding: 0 12px 12px;
}
.lbr__split {
  flex: 1;
  min-height: 0;
  display: flex;
}
.lbr__left,
.lbr__right {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
}
.lbr__left {
  padding: 8px 12px;
}
.lbr__left :deep(.v-btn),
.lbr__right :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}
.lbr__center {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lbr__tools {
  display: flex;
  align-items: center;
  padding: 0 8px;
  flex: none;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
}
.lbr__pages {
  flex: 0 1 auto;
  min-width: 0;
}
.lbr__canvas {
  flex: 1;
  min-height: 0;
}
.lbr__sec {
  display: flex;
  align-items: center;
  margin-top: 10px;
}
</style>
