<template>
  <!-- DESIGN.md "Folding": width (or height) animates to zero; contents keep their size and state. -->
  <div
    class="lb-fold"
    :class="[`lb-fold--${side}`, { 'lb-fold--out': !open, 'lb-fold--drag': dragging }]"
    :style="side === 'bottom' ? { height: open ? size + 'px' : '0px' } : { width: open ? size + 'px' : '0px' }"
  >
    <div class="lb-fold__inner" :style="side === 'bottom' ? { height: size + 'px' } : { width: size + 'px' }">
      <slot />
    </div>
    <div v-if="open" class="lb-fold__divider" :title="'Drag to resize'" @pointerdown="startResize" @dblclick="size = initial" />
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  open: boolean;
  side: 'left' | 'right' | 'bottom';
  initial: number;
  min?: number;
  max?: number;
  /** localStorage key for the size the reader chose. */
  storageKey?: string;
}>();

function stored(): number {
  try {
    const v = props.storageKey ? Number(localStorage.getItem(props.storageKey)) : 0;
    return v > 0 ? v : props.initial;
  } catch {
    return props.initial;
  }
}
const size = ref(stored());
const dragging = ref(false);
watch(size, (v) => {
  try {
    if (props.storageKey) localStorage.setItem(props.storageKey, String(Math.round(v)));
  } catch {
    // storage blocked: the size just is not remembered
  }
});

function startResize(e: PointerEvent) {
  e.preventDefault();
  dragging.value = true;
  const start = props.side === 'bottom' ? e.clientY : e.clientX;
  const s0 = size.value;
  const dir = props.side === 'left' ? 1 : -1;
  const onMove = (ev: PointerEvent) => {
    const p = props.side === 'bottom' ? ev.clientY : ev.clientX;
    const next = s0 + (p - start) * dir;
    size.value = Math.min(props.max ?? 800, Math.max(props.min ?? 160, next));
  };
  const onUp = () => {
    dragging.value = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}
</script>

<style scoped>
.lb-fold {
  position: relative;
  flex: none;
  overflow: hidden;
  min-height: 0;
  transition:
    width 0.2s ease,
    height 0.2s ease;
}
.lb-fold--drag {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .lb-fold {
    transition: none;
  }
}
.lb-fold--left {
  border-right: 1px solid rgba(var(--v-border-color), 0.12);
}
.lb-fold--right {
  border-left: 1px solid rgba(var(--v-border-color), 0.12);
}
.lb-fold--bottom {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
}
.lb-fold--out {
  border: none;
}
.lb-fold__inner {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lb-fold--bottom .lb-fold__inner {
  width: 100%;
}
.lb-fold__divider {
  position: absolute;
  z-index: 5;
  background: transparent;
}
.lb-fold__divider:hover,
.lb-fold--drag .lb-fold__divider {
  background: rgba(var(--v-theme-primary), 0.35);
}
.lb-fold--left .lb-fold__divider {
  top: 0;
  bottom: 0;
  right: -2px;
  width: 5px;
  cursor: col-resize;
}
.lb-fold--right .lb-fold__divider {
  top: 0;
  bottom: 0;
  left: -2px;
  width: 5px;
  cursor: col-resize;
}
.lb-fold--bottom .lb-fold__divider {
  left: 0;
  right: 0;
  top: -2px;
  height: 5px;
  cursor: row-resize;
}
</style>
