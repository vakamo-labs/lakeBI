<template>
  <BaseEdge :id="id" :path="path[0]" :style="style" :interaction-width="18" />
  <EdgeLabelRenderer>
    <div class="lb-re__card nodrag nopan" :class="{ 'lb-re__card--sel': selected }" :style="at(sourceX, sourceY, sourcePosition)">{{ data?.manySide ?? '*' }}</div>
    <div class="lb-re__card nodrag nopan" :class="{ 'lb-re__card--sel': selected }" :style="at(targetX, targetY, targetPosition)">1</div>
    <div v-if="selected || data?.hover" class="lb-re__label nodrag nopan" :style="{ transform: `translate(-50%, -50%) translate(${path[1]}px, ${path[2]}px)` }">
      {{ data?.label }}
    </div>
  </EdgeLabelRenderer>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Position } from '@xyflow/vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  id: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourcePosition: Position;
  targetPosition: Position;
  selected?: boolean;
  data?: { label: string; manySide?: string; hover?: boolean };
}>();
const path = computed(() =>
  getSmoothStepPath({ sourceX: props.sourceX, sourceY: props.sourceY, targetX: props.targetX, targetY: props.targetY, sourcePosition: props.sourcePosition, targetPosition: props.targetPosition, borderRadius: 10, offset: 24 }),
);
const style = computed(() => ({
  stroke: props.selected ? 'rgb(var(--v-theme-primary))' : 'rgba(var(--v-theme-on-surface), 0.45)',
  strokeWidth: props.selected ? 2.5 : 1.5,
}));
/** Cardinality badge just outside the handle. */
function at(x: number, y: number, p: Position) {
  const dx = p === Position.Left ? -14 : p === Position.Right ? 14 : 0;
  return { transform: `translate(-50%, -50%) translate(${x + dx}px, ${y - 10}px)` };
}
</script>

<style scoped>
.lb-re__card {
  position: absolute;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  color: rgba(var(--v-theme-on-surface), 0.7);
  pointer-events: none;
}
.lb-re__card--sel {
  color: rgb(var(--v-theme-primary));
}
.lb-re__label {
  position: absolute;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 11px;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-primary), 0.5);
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  pointer-events: none;
}
</style>
