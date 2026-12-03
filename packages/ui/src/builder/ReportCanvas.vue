<template>
  <div ref="scroller" class="lb-canvas" data-test="report-canvas" @pointerdown.self="emit('select', null)">
    <div class="lb-canvas__stage" :style="{ height: page.size.h * scale + 32 + 'px' }" @pointerdown.self="emit('select', null)">
      <div
        class="lb-canvas__page"
        :class="{ 'lb-canvas__page--drop': dropOnPage }"
        :style="{ width: page.size.w + 'px', height: page.size.h + 'px', transform: `scale(${scale})` }"
        @pointerdown.self="emit('select', null)"
        @dragover="onDragOver($event, null)"
        @dragleave.self="dropOnPage = false"
        @drop="onDrop($event, null)"
      >
        <div
          v-for="v in page.visuals"
          :key="v.id"
          class="lb-canvas__item"
          :class="{ 'lb-canvas__item--sel': v.id === selected, 'lb-canvas__item--drop': dropOn === v.id, 'lb-canvas__item--todo': !!hints[v.id] }"
          :style="box(v)"
          :data-test="`canvas-${v.id}`"
        >
          <visual-frame
            :visual="v"
            :state="states[v.id] ?? { status: 'idle' }"
            :levels="levels[v.id]"
            :locale="locale"
            :covered="covered && states[v.id]?.status === 'error'"
            class="lb-canvas__frame"
          />
          <div v-if="hints[v.id]" class="lb-canvas__hint" :data-test="`todo-${v.id}`">
            <v-icon size="22" class="mb-1" color="warning">{{ typeIcon(v) }}</v-icon>
            <div class="font-weight-medium">Not finished</div>
            <div>{{ hints[v.id] }} — drag fields here or pick them on the right.</div>
          </div>
          <!-- Catches pointer and drop events so editing never triggers the visual's own clicks. -->
          <div
            class="lb-canvas__grab"
            @pointerdown.stop="startDrag($event, v, 'move')"
            @dragover.stop="onDragOver($event, v.id)"
            @dragleave="dropOn = null"
            @drop.stop="onDrop($event, v.id)"
          />
          <div v-if="v.id === selected" class="lb-canvas__resize" data-test="resize-handle" @pointerdown.stop="startDrag($event, v, 'resize')" />
        </div>
        <div v-if="!page.visuals.length" class="lb-canvas__empty">
          <v-icon size="40" class="mb-2">mdi-chart-box-plus-outline</v-icon>
          <div class="text-body-1">Drag a metric or field here, or add a visual from the toolbar.</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { VIcon } from 'vuetify/components';
import VisualFrame from '../components/VisualFrame.vue';
import type { ChartData } from '../charts/options';
import type { Page, Visual } from '../engine/report';
import type { VisualState } from '../engine/types';
import { DRAG_TYPE, type FieldEntry } from './fields';
import { typeInfo } from './wells';

type Pos = { x: number; y: number; w: number; h: number };
const GRID = 8;
const props = defineProps<{
  page: Page;
  states: Record<string, VisualState>;
  levels: Record<string, Array<ChartData | null>>;
  hints: Record<string, string>;
  selected: string | null;
  locale?: string;
  /** The builder shows the shared error as a banner. */
  covered?: boolean;
}>();
const emit = defineEmits<{
  select: [id: string | null];
  move: [id: string, pos: Pos];
  drop: [entry: FieldEntry, visualId: string | null, at: { x: number; y: number }];
}>();

const scroller = ref<HTMLElement>();
const width = ref(0);
const scale = computed(() => (width.value ? Math.min(1.25, (width.value - 32) / props.page.size.w) : 1));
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

const typeIcon = (v: Visual) => typeInfo(v.type)?.icon ?? 'mdi-chart-box-outline';

// ---- move / resize: a local ghost position, committed once on release ----
const ghost = reactive<{ id: string | null; pos: Pos | null }>({ id: null, pos: null });
function box(v: Visual) {
  const p = ghost.id === v.id && ghost.pos ? ghost.pos : v.position;
  return { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px', zIndex: v.id === props.selected ? 1000 : (v.position.z ?? 0) };
}
const snap = (n: number) => Math.round(n / GRID) * GRID;
function startDrag(e: PointerEvent, v: Visual, mode: 'move' | 'resize') {
  if (e.button !== 0) return;
  emit('select', v.id);
  const start = { x: e.clientX, y: e.clientY };
  const p0 = { ...v.position };
  const { w: pw, h: ph } = props.page.size;
  let moved = false;
  const onMove = (ev: PointerEvent) => {
    const dx = (ev.clientX - start.x) / scale.value;
    const dy = (ev.clientY - start.y) / scale.value;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    moved = true;
    const p = { x: p0.x, y: p0.y, w: p0.w, h: p0.h };
    if (mode === 'move') {
      p.x = Math.min(Math.max(0, snap(p0.x + dx)), pw - p0.w);
      p.y = Math.min(Math.max(0, snap(p0.y + dy)), ph - p0.h);
    } else {
      p.w = Math.min(Math.max(80, snap(p0.w + dx)), pw - p0.x);
      p.h = Math.min(Math.max(48, snap(p0.h + dy)), ph - p0.y);
    }
    ghost.id = v.id;
    ghost.pos = p;
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (moved && ghost.pos) emit('move', v.id, { ...ghost.pos, ...(v.position.z !== undefined ? { z: v.position.z } : {}) });
    ghost.id = null;
    ghost.pos = null;
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

// ---- drops from the field list ----
const dropOn = ref<string | null>(null);
const dropOnPage = ref(false);
function onDragOver(e: DragEvent, id: string | null) {
  if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  dropOn.value = id;
  dropOnPage.value = id === null;
}
function onDrop(e: DragEvent, id: string | null) {
  dropOn.value = null;
  dropOnPage.value = false;
  const raw = e.dataTransfer?.getData(DRAG_TYPE);
  if (!raw) return;
  e.preventDefault();
  const page = (e.currentTarget as HTMLElement).closest('.lb-canvas__page') as HTMLElement;
  const r = page.getBoundingClientRect();
  emit('drop', JSON.parse(raw) as FieldEntry, id, { x: snap((e.clientX - r.left) / scale.value), y: snap((e.clientY - r.top) / scale.value) });
}
</script>

<style scoped>
.lb-canvas {
  height: 100%;
  min-height: 0;
  overflow: auto;
  /* A scrollbar must not change the width the page scales to (scale → height → scrollbar → width loop). */
  scrollbar-gutter: stable;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.lb-canvas__stage {
  position: relative;
  padding: 16px;
}
.lb-canvas__page {
  position: absolute;
  top: 16px;
  left: 16px;
  transform-origin: 0 0;
  background: rgb(var(--v-theme-background));
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
  background-image: radial-gradient(rgba(var(--v-theme-on-surface), 0.08) 1px, transparent 1px);
  background-size: 16px 16px;
}
.lb-canvas__page--drop {
  outline: 2px dashed rgb(var(--v-theme-primary));
}
.lb-canvas__item {
  position: absolute;
}
.lb-canvas__frame {
  position: absolute;
  inset: 0;
}
.lb-canvas__grab {
  position: absolute;
  inset: 0;
  cursor: move;
  border-radius: 6px;
}
.lb-canvas__item:hover .lb-canvas__grab {
  outline: 1px solid rgba(var(--v-theme-primary), 0.4);
}
.lb-canvas__item--sel .lb-canvas__grab {
  outline: 2px solid rgb(var(--v-theme-primary)) !important;
}
.lb-canvas__item--drop .lb-canvas__grab {
  outline: 2px dashed rgb(var(--v-theme-primary)) !important;
  background: rgba(var(--v-theme-primary), 0.06);
}
.lb-canvas__item--todo .lb-canvas__grab {
  outline: 2px dashed rgba(var(--v-theme-warning), 0.8);
}
.lb-canvas__resize {
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 14px;
  height: 14px;
  border-radius: 3px;
  background: rgb(var(--v-theme-primary));
  cursor: nwse-resize;
}
.lb-canvas__hint {
  position: absolute;
  inset: 32px 8px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  background: rgb(var(--v-theme-surface));
}
.lb-canvas__empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: rgba(var(--v-theme-on-surface), 0.55);
  pointer-events: none;
}
</style>
