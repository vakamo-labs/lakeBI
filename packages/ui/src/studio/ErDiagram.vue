<template>
  <div class="lb-er" data-test="model-diagram">
    <VueFlow
      v-model:nodes="nodes"
      :edges="edges"
      :node-types="nodeTypes"
      :edge-types="edgeTypes"
      :connection-mode="ConnectionMode.Loose"
      :is-valid-connection="(c) => c.source !== c.target"
      :connection-radius="28"
      :min-zoom="0.15"
      :max-zoom="2"
      :delete-key-code="null"
      :snap-to-grid="true"
      :snap-grid="[8, 8]"
      fit-view
      :fit-view-options="{ padding: 0.15, maxZoom: 1 }"
      elevate-edges-on-select
      @init="(i) => (flow = i)"
      @pane-click="studio.select({ kind: 'model' })"
      @node-drag-stop="onDragStop"
      @edge-click="(e) => studio.select({ kind: 'relationship', name: e.edge.id })"
      @edge-double-click="(e) => studio.editRelationship(e.edge.id)"
      @edge-mouse-enter="(e) => (hoverEdge = e.edge.id)"
      @edge-mouse-leave="hoverEdge = null"
      @connect="onConnect"
    >
      <Background :gap="16" :size="1" />
      <MiniMap v-if="showMap" pannable zoomable :node-color="() => 'rgba(var(--v-theme-primary), 0.35)'" class="lb-er__map" />
      <Panel position="top-left" class="lb-er__tools">
        <v-btn-group density="compact" variant="outlined" divided class="lb-er__group">
          <v-btn icon="mdi-plus" size="small" title="Zoom in" @click="flow?.zoomIn()" />
          <v-btn icon="mdi-minus" size="small" title="Zoom out" @click="flow?.zoomOut()" />
          <v-btn icon="mdi-fit-to-screen-outline" size="small" title="Fit to screen" data-test="fit-view" @click="fit" />
        </v-btn-group>
        <v-btn-group density="compact" variant="outlined" divided class="lb-er__group">
          <v-btn icon="mdi-auto-fix" size="small" title="Arrange automatically" data-test="auto-layout" @click="autoLayout" />
          <v-btn :icon="allCollapsed ? 'mdi-unfold-more-horizontal' : 'mdi-unfold-less-horizontal'" size="small" :title="allCollapsed ? 'Show all columns' : 'Show keys only'" @click="toggleAll" />
          <v-btn icon="mdi-map-outline" size="small" :active="showMap" title="Mini map" @click="showMap = !showMap" />
        </v-btn-group>
      </Panel>
    </VueFlow>
    <div v-if="!studio.js.value.datasets?.length" class="lb-er__empty">
      <v-icon size="48" color="secondary" class="mb-3">mdi-database-plus-outline</v-icon>
      <div class="text-h6 mb-1">Start your model</div>
      <div class="text-body-2 text-medium-emphasis mb-4">Add the tables this model describes, then drag a column onto another table's column to join them. The model is saved as Apache Ossie, an open standard other tools can read.</div>
      <v-btn variant="tonal" color="primary" prepend-icon="mdi-table-plus" data-test="empty-add-tables" @click="studio.addTables()">Add tables</v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, markRaw, reactive, ref, shallowRef, watch } from 'vue';
import { Background, ConnectionMode, MiniMap, Panel, VueFlow, type Connection, type Edge, type Node, type NodeDragEvent, type VueFlowInstance } from '@xyflow/vue';
import { VBtn, VBtnGroup, VIcon } from 'vuetify/components';
import TableNode from './TableNode.vue';
import RelEdge from './RelEdge.vue';
import { useStudio } from './context';
import type { Layout, ModelJs } from '../builder/modelDoc';

const props = defineProps<{ layout: Layout }>();
const studio = useStudio();
const flow = shallowRef<VueFlowInstance>();
const nodeTypes = { table: markRaw(TableNode) } as never;
const edgeTypes = { rel: markRaw(RelEdge) } as never;
const showMap = ref(false);
const hoverEdge = ref<string | null>(null);

// ---- collapsed tables (per reader, per model) ----
const storeKey = computed(() => `lakebi.er.collapsed.${studio.js.value.name ?? ''}`);
const collapsed = reactive(new Set<string>());
try {
  for (const n of JSON.parse(localStorage.getItem(storeKey.value) ?? '[]') as string[]) collapsed.add(n);
} catch {
  // nothing remembered
}
function persist() {
  try {
    localStorage.setItem(storeKey.value, JSON.stringify([...collapsed]));
  } catch {
    // storage blocked
  }
}
function toggle(ds: string) {
  if (collapsed.has(ds)) collapsed.delete(ds);
  else collapsed.add(ds);
  persist();
}
const allCollapsed = computed(() => (studio.js.value.datasets ?? []).every((d) => collapsed.has(d.name)));
function toggleAll() {
  const all = allCollapsed.value;
  collapsed.clear();
  if (!all) for (const d of studio.js.value.datasets ?? []) collapsed.add(d.name);
  persist();
}

// ---- layout ----
const W = 260;
const height = (m: ModelJs, ds: string) => {
  const d = m.datasets?.find((x) => x.name === ds);
  const cols = collapsed.has(ds) ? (d?.primary_key?.length ?? 1) + 1 : (d?.fields?.length ?? 0);
  return 64 + cols * 24 + (d?.metrics?.length ? 8 + d.metrics.length * 24 : 0);
};
/** Facts on the left, the tables they point to in columns to the right. */
function arrange(m: ModelJs): Layout {
  const ds = (m.datasets ?? []).map((d) => d.name);
  const rels = m.relationships ?? [];
  const depth = new Map(ds.map((d) => [d, 0]));
  for (let pass = 0; pass < ds.length; pass++)
    for (const r of rels) {
      const d = (depth.get(r.from) ?? 0) + 1;
      if (depth.has(r.to) && d > depth.get(r.to)! && d < ds.length) depth.set(r.to, d);
    }
  const colY = new Map<number, number>();
  const out: Layout = {};
  for (const d of [...ds].sort((a, b) => (depth.get(a)! - depth.get(b)!) || a.localeCompare(b))) {
    const c = depth.get(d) ?? 0;
    const y = colY.get(c) ?? 0;
    out[d] = { x: c * (W + 140), y };
    colY.set(c, y + height(m, d) + 48);
  }
  return out;
}

const nodes = ref<Node[]>([]);
const joined = computed(() => {
  const out = new Map<string, Set<string>>();
  const add = (ds: string, cols: string[]) => {
    if (!out.has(ds)) out.set(ds, new Set());
    cols.forEach((c) => out.get(ds)!.add(c));
  };
  for (const r of studio.js.value.relationships ?? []) {
    add(r.from, r.from_columns);
    add(r.to, r.to_columns);
  }
  return out;
});
const related = computed(() => {
  const s = studio.selection.value;
  if (s.kind !== 'dataset' && s.kind !== 'relationship') return null;
  const set = new Set<string>();
  for (const r of studio.js.value.relationships ?? []) {
    if ((s.kind === 'dataset' && (r.from === s.ds || r.to === s.ds)) || (s.kind === 'relationship' && r.name === s.name)) {
      set.add(r.from);
      set.add(r.to);
    }
  }
  if (s.kind === 'dataset') set.add(s.ds);
  return set;
});
watch(
  () => [studio.js.value, props.layout, related.value, collapsed.size] as const,
  () => {
    const m = studio.js.value;
    const auto = arrange(m);
    const prev = new Map(nodes.value.map((n) => [n.id, n.position]));
    const facts = new Set((m.relationships ?? []).map((r) => r.from));
    nodes.value = (m.datasets ?? []).map((d) => ({
      id: d.name,
      type: 'table',
      position: props.layout[d.name] ?? prev.get(d.name) ?? auto[d.name],
      data: {
        ds: d,
        fact: facts.has(d.name),
        collapsed: collapsed.has(d.name),
        dimmed: !!related.value && !related.value.has(d.name),
        joined: joined.value.get(d.name) ?? new Set(),
        onToggle: () => toggle(d.name),
      },
      dragHandle: '.lb-tn__head',
    }));
  },
  { immediate: true, deep: true },
);

const edges = computed<Edge[]>(() => {
  const pos = new Map(nodes.value.map((n) => [n.id, n.position]));
  return (studio.js.value.relationships ?? []).map((r) => {
    const a = pos.get(r.from) ?? { x: 0, y: 0 };
    const b = pos.get(r.to) ?? { x: 0, y: 0 };
    const leftToRight = a.x + W / 2 <= b.x + W / 2;
    const fc = r.from_columns[0];
    const tc = r.to_columns[0];
    const s = studio.selection.value;
    const extra = r.from_columns.length > 1 ? ` (+${r.from_columns.length - 1} key${r.from_columns.length > 2 ? 's' : ''})` : '';
    return {
      id: r.name,
      type: 'rel',
      source: r.from,
      target: r.to,
      sourceHandle: `${fc}::${leftToRight ? 'r' : 'l'}`,
      targetHandle: `${tc}::${leftToRight ? 'l' : 'r'}`,
      selected: s.kind === 'relationship' && s.name === r.name,
      data: { label: `${r.from}.${fc} → ${r.to}.${tc}${extra}`, hover: hoverEdge.value === r.name },
    };
  });
});

function onDragStop(e: NodeDragEvent) {
  studio.edit(
    (d) => {
      for (const n of e.nodes) d.setLayout(n.id, n.position);
    },
    { quiet: true },
  );
}
function onConnect(c: Connection) {
  const col = (h?: string | null) => (h ?? '').split('::')[0];
  if (!c.source || !c.target || c.source === c.target) return;
  studio.editRelationship(null, { from: c.source, to: c.target, fromColumns: [col(c.sourceHandle)], toColumns: [col(c.targetHandle)] });
}
function autoLayout() {
  const l = arrange(studio.js.value);
  studio.edit((d) => Object.entries(l).forEach(([k, p]) => d.setLayout(k, p)), { quiet: true });
  requestAnimationFrame(() => fit());
}
function fit() {
  void flow.value?.fitView({ padding: 0.15, maxZoom: 1, duration: 250 });
}
defineExpose({ fit, autoLayout });
</script>

<style>
@import '@xyflow/vue/dist/style.css';
.lb-er {
  --xy-background-color: transparent;
  --xy-background-pattern-color: rgba(var(--v-theme-on-surface), 0.14);
  --xy-edge-stroke: rgba(var(--v-theme-on-surface), 0.45);
  --xy-connectionline-stroke: rgb(var(--v-theme-primary));
  --xy-connectionline-stroke-width: 2;
  --xy-minimap-background-color: rgb(var(--v-theme-surface));
  --xy-minimap-mask-background-color: rgba(var(--v-theme-on-surface), 0.08);
}
.lb-er .vue-flow__node {
  border: none;
  padding: 0;
  background: transparent;
  box-shadow: none;
}
</style>
<style scoped>
.lb-er {
  position: relative;
  height: 100%;
  min-height: 0;
  background: rgba(var(--v-theme-on-surface), 0.025);
}
.lb-er__tools {
  display: flex;
  gap: 8px;
}
.lb-er__group {
  background: rgb(var(--v-theme-surface));
}
.lb-er__map {
  border-radius: 8px;
  border: 1px solid rgba(var(--v-border-color), 0.2);
}
.lb-er__empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  pointer-events: none;
}
.lb-er__empty .v-btn {
  pointer-events: auto;
}
</style>
