<template>
  <div class="lb-viewer">
    <div class="lb-viewer__bar">
      <v-tabs v-if="report.pages.length > 1" v-model="pageId" density="compact">
        <v-tab v-for="p in report.pages" :key="p.id" :value="p.id">{{ p.name }}</v-tab>
      </v-tabs>
      <v-spacer />
      <v-chip v-if="crossFilter" size="small" closable class="mr-2" data-test="cross-filter" @click:close="clearSelection">
        <v-icon start icon="mdi-filter-outline" /> Selection
      </v-chip>
      <v-btn size="small" variant="text" prepend-icon="mdi-refresh" :loading="busy" @click="runPage">Refresh</v-btn>
    </div>
    <PageProblem v-if="problem" :error="problem" />
    <div ref="scroller" class="lb-viewer__scroll">
      <div v-if="page" class="lb-viewer__stage" :style="{ height: page.size.h * scale + 'px' }">
        <div class="lb-page" :style="{ width: page.size.w + 'px', height: page.size.h + 'px', transform: `scale(${scale})` }">
          <visual-frame
            v-for="v in page.visuals"
            :key="v.id"
            :style="{ left: v.position.x + 'px', top: v.position.y + 'px', width: v.position.w + 'px', height: v.position.h + 'px', zIndex: v.position.z ?? 0 }"
            :visual="v"
            :state="states[v.id] ?? { status: 'idle' }"
            :levels="levels[v.id]"
            :slicer-filter="v.type === 'slicer' ? slicerOf(v) : undefined"
            :ignored="ignored[v.id]"
            :locale="locale"
            :show-sql="showSql"
            :covered="!!problem && states[v.id]?.status === 'error'"
            @select="(f, val) => onSelect(v, f, val)"
            @slicer="(f) => onSlicer(v, f)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue';
import { VBtn, VChip, VIcon, VSpacer, VTab, VTabs } from 'vuetify/components';
import type { Filter } from '@lakebi/core';
import type { ChartData } from '../charts/options';
import type { Page, Report, Visual } from '../engine/report';
import { ReportSession } from '../engine/session';
import type { ExecutionBackend, SourceResolver, VisualState } from '../engine/types';
import VisualFrame from './VisualFrame.vue';
import PageProblem from './PageProblem.vue';
import { sharedError } from '../engine/errors';

const props = defineProps<{
  report: Report;
  resolver: SourceResolver;
  backend: ExecutionBackend;
  /** YYYY-MM-DD for relative dates (tests). */
  today?: string;
  /** Show the compiled SQL on hover (debug). */
  showSql?: boolean;
}>();

// Not reactive: it holds the backend (DuckDB handles must not be proxied). `tick` signals changes.
const session = new ReportSession(props.report, props.resolver, props.backend, { today: props.today });
const tick = ref(0);
const slicerOf = (v: Visual) => (tick.value, session.slicerFilter(v));
const states = shallowReactive<Record<string, VisualState>>({});
const levels = shallowReactive<Record<string, Array<ChartData | null>>>({});
const ignored = shallowReactive<Record<string, number>>({});
const pageId = ref(props.report.pages[0]?.id);
const page = computed<Page | undefined>(() => props.report.pages.find((p) => p.id === pageId.value));
const locale = computed(() => props.report.locale);
const crossFilter = computed(() => (tick.value, session.crossFilter));
const busy = ref(false);
/** A failure most visuals share (storage blocked, no access…), said once. */
const problem = computed(() => sharedError((page.value?.visuals ?? []).map((v) => states[v.id] ?? { status: 'idle' })));

// Fit-to-width: the page scales to the container width.
const scroller = ref<HTMLElement>();
const width = ref(0);
const scale = computed(() => (page.value && width.value ? width.value / page.value.size.w : 1));
let ro: ResizeObserver | undefined;
onMounted(() => {
  // Ignore sub-pixel jitter; with the gutter reserved, a scrollbar no longer changes the width.
  ro = new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (Math.abs(w - width.value) > 1) width.value = w;
  });
  if (scroller.value) ro.observe(scroller.value);
});
onBeforeUnmount(() => ro?.disconnect());

let generation = 0;

async function runVisual(p: Page, v: Visual, gen: number) {
  if (v.type === 'text') return;
  states[v.id] = { status: 'loading' };
  ignored[v.id] = session.filtersFor(p, v).ignored;
  const st = await session.runVisual(p, v);
  if (gen !== generation) return;
  states[v.id] = st;
  const rowsLen = ((v.encoding?.rows as unknown[]) ?? []).length;
  const wantTotals = st.status === 'ready' && ((v.type === 'table' && v.encoding?.totals) || (v.type === 'matrix' && v.encoding?.subtotals !== false));
  if (!wantTotals) {
    levels[v.id] = [];
    return;
  }
  const keeps = v.type === 'matrix' ? [0, ...(rowsLen > 1 ? [1] : [])] : [0];
  const out: Array<ChartData | null> = [];
  for (const k of keeps) {
    const t = await session.runTotals(p, v, k);
    out[k] = t.status === 'ready' ? { columns: t.columns, rows: t.rows, wells: t.wells } : null;
  }
  if (gen === generation) levels[v.id] = out;
}

/** Re-run visuals on the current page (all, or all except `except`). */
async function runPage(except?: string) {
  const p = page.value;
  if (!p) return;
  const gen = ++generation;
  busy.value = true;
  await Promise.all(p.visuals.filter((v) => v.id !== except).map((v) => runVisual(p, v, gen)));
  if (gen === generation) busy.value = false;
}

function onSelect(v: Visual, field: string | null, value: unknown) {
  session.select(v, field, value);
  tick.value++;
  void runPage(v.id);
}
function clearSelection() {
  session.crossFilter = null;
  tick.value++;
  void runPage();
}
function onSlicer(v: Visual, f: Filter | null) {
  session.selections.set(v.id, f);
  tick.value++;
  void runPage(v.id);
}

onMounted(async () => {
  await session.loadSources();
  await runPage();
});
watch(pageId, () => {
  session.crossFilter = null;
  tick.value++;
  void runPage();
});
</script>

<style scoped>
.lb-viewer {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lb-viewer__bar {
  display: flex;
  align-items: center;
  min-height: 40px;
  flex: 0 0 auto;
}
.lb-viewer__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  overflow-x: hidden;
}
.lb-viewer__stage {
  position: relative;
}
.lb-page {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}
</style>
