<script setup lang="ts">
// Canvas spike. URL: ?mode=transform|zoom|fit &z=0.75
import { reactive, ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { move, resize, type Rect, type Guide, type Handle } from './geometry';

const params = new URLSearchParams(location.search);
const mode = params.get('mode') ?? 'fit';
const page = { w: 1280, h: 720 };
const visuals = reactive([
  { id: 'kpi', x: 40, y: 40, w: 240, h: 120, z: 1 },
  { id: 'bar', x: 320, y: 40, w: 480, h: 320, z: 2 },
  { id: 'map', x: 840, y: 40, w: 400, h: 320, z: 3 },
  { id: 'table', x: 40, y: 400, w: 760, h: 280, z: 4 },
]);
const selected = ref<string[]>([]);
const guides = ref<Guide[]>([]);
const host = ref<HTMLElement>();
const pageEl = ref<HTMLElement>();
const fitScale = ref(1);
const z = computed(() => (mode === 'fit' ? fitScale.value : Number(params.get('z') ?? 1)));

function fit() { if (host.value) fitScale.value = (host.value.clientWidth - 32) / page.w; }
onMounted(() => { fit(); window.addEventListener('resize', fit); window.addEventListener('keydown', onKey); });
onBeforeUnmount(() => { window.removeEventListener('resize', fit); window.removeEventListener('keydown', onKey); });

// Screen px → page units. Measured, so it is right for transform, CSS zoom and nested zoom alike.
const unitsPerPx = () => page.w / pageEl.value!.getBoundingClientRect().width;
const pageStyle = computed(() => {
  const base = { width: page.w + 'px', height: page.h + 'px' };
  if (mode === 'zoom') return { ...base, zoom: z.value };
  return { ...base, transform: `scale(${z.value})`, transformOrigin: '0 0' };
});
const wrapStyle = computed(() => (mode === 'zoom' ? {} : { width: page.w * z.value + 'px', height: page.h * z.value + 'px' }));

let drag: null | { kind: 'move' | Handle; sx: number; sy: number; start: Rect[]; ids: string[]; k: number } = null;

function down(e: PointerEvent, id: string, kind: 'move' | Handle) {
  if (e.button !== 0) return;
  e.stopPropagation();
  if (e.shiftKey) selected.value = selected.value.includes(id) ? selected.value.filter((s) => s !== id) : [...selected.value, id];
  else if (!selected.value.includes(id) || kind !== 'move') selected.value = [id];
  const ids = kind === 'move' ? [...selected.value] : [id];
  drag = { kind, sx: e.clientX, sy: e.clientY, ids, k: unitsPerPx(),
    start: ids.map((i) => ({ ...visuals.find((v) => v.id === i)! })) };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function onMove(e: PointerEvent) {
  if (!drag) return;
  const dx = (e.clientX - drag.sx) * drag.k, dy = (e.clientY - drag.sy) * drag.k;
  const others = visuals.filter((v) => !drag!.ids.includes(v.id));
  const opt = { snap: !e.altKey, threshold: 6 * drag.k }; // 6 screen px at any zoom
  if (drag.kind === 'move') {
    const r = move(drag.start, dx, dy, others, page, opt);
    r.rects.forEach((nr, i) => Object.assign(visuals.find((v) => v.id === drag!.ids[i])!, nr));
    guides.value = r.guides;
  } else {
    const r = resize(drag.start[0], drag.kind, dx, dy, others, page, opt);
    Object.assign(visuals.find((v) => v.id === drag!.ids[0])!, r.rect);
    guides.value = r.guides;
  }
}
function up() { drag = null; guides.value = []; }
function onKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 8 : 1;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (!d || !selected.value.length) return;
  e.preventDefault();
  const sel = visuals.filter((v) => selected.value.includes(v.id));
  const r = move(sel.map((v) => ({ ...v })), d[0], d[1], [], page, { snap: false, threshold: 0 });
  r.rects.forEach((nr, i) => Object.assign(sel[i], nr));
}
const handles: Handle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
(window as any).__canvas = { visuals, selected, z, mode };
</script>

<template>
  <div ref="host" class="host" @pointerdown="selected = []">
    <div class="wrap" :style="wrapStyle">
      <div ref="pageEl" class="page" :style="pageStyle" @pointermove="onMove" @pointerup="up">
        <div v-for="v in visuals" :key="v.id" :data-id="v.id" class="visual" :class="{ sel: selected.includes(v.id) }"
          :style="{ left: v.x + 'px', top: v.y + 'px', width: v.w + 'px', height: v.h + 'px', zIndex: v.z }"
          @pointerdown="down($event, v.id, 'move')" @pointermove="onMove" @pointerup="up">
          {{ v.id }} {{ Math.round(v.x) }},{{ Math.round(v.y) }} {{ Math.round(v.w) }}×{{ Math.round(v.h) }}
          <template v-if="selected.length === 1 && selected[0] === v.id">
            <div v-for="h in handles" :key="h" :data-handle="h" :class="['h', h]"
              @pointerdown="down($event, v.id, h)" @pointermove="onMove" @pointerup="up" />
          </template>
        </div>
        <div v-for="(g, i) in guides" :key="i" class="guide" :class="g.axis"
          :style="g.axis === 'x' ? { left: g.pos + 'px' } : { top: g.pos + 'px' }" />
      </div>
    </div>
  </div>
</template>

<style>
.host { padding: 16px; height: 100vh; box-sizing: border-box; overflow: auto; }
.page { position: relative; background: #fff; box-shadow: 0 1px 4px #0002;
  background-image: radial-gradient(#d0d4da 1px, transparent 1px); background-size: 8px 8px; }
.visual { position: absolute; box-sizing: border-box; border: 1px solid #c8ccd2; background: #f8f9fb;
  padding: 6px; cursor: move; user-select: none; touch-action: none; }
.visual.sel { outline: 2px solid #3b6fd8; }
.h { position: absolute; width: 10px; height: 10px; background: #fff; border: 1px solid #3b6fd8; touch-action: none; }
.h.n, .h.s { left: calc(50% - 5px); cursor: ns-resize; } .h.e, .h.w { top: calc(50% - 5px); cursor: ew-resize; }
.h.n, .h.ne, .h.nw { top: -6px; } .h.s, .h.se, .h.sw { bottom: -6px; }
.h.w, .h.nw, .h.sw { left: -6px; } .h.e, .h.ne, .h.se { right: -6px; }
.h.ne, .h.sw { cursor: nesw-resize; } .h.nw, .h.se { cursor: nwse-resize; }
.guide { position: absolute; background: #e5484d; pointer-events: none; }
.guide.x { top: 0; bottom: 0; width: 1px; } .guide.y { left: 0; right: 0; height: 1px; }
</style>
