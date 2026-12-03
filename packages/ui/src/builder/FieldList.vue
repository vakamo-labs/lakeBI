<template>
  <div class="lb-fl" data-test="field-list">
    <v-text-field v-model="q" density="compact" variant="outlined" hide-details prepend-inner-icon="mdi-magnify" placeholder="Find a field" class="mb-2" />
    <div v-if="!fields.length" class="text-body-2 text-medium-emphasis pa-2">{{ empty }}</div>
    <div v-for="g in groups" :key="g.name" class="lb-fl__group">
      <div class="lb-fl__head" @click="toggle(g.name)">
        <v-icon size="16">{{ closed.has(g.name) ? 'mdi-chevron-right' : 'mdi-chevron-down' }}</v-icon>
        <span class="text-caption font-weight-medium text-uppercase">{{ g.name }}</span>
      </div>
      <template v-if="!closed.has(g.name) || q">
        <div
          v-for="e in g.items"
          :key="JSON.stringify(e.item)"
          class="lb-fl__item"
          draggable="true"
          :title="`${typeof e.item === 'string' ? e.item : e.label}${e.datatype ? ' · ' + e.datatype : ''} — click to add to the selected visual, or drag`"
          :data-test="`field-${typeof e.item === 'string' ? e.item : e.label}`"
          @dragstart="(ev) => onDrag(ev, e)"
          @click="emit('add', e)"
        >
          <v-icon size="14" :color="e.isField ? undefined : 'primary'">{{ icon(e) }}</v-icon>
          <span class="lb-fl__name">{{ e.label }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { VIcon, VTextField } from 'vuetify/components';
import { DRAG_TYPE, type FieldEntry } from './fields';

const props = defineProps<{ fields: FieldEntry[]; empty?: string }>();
const emit = defineEmits<{ add: [e: FieldEntry] }>();
const q = ref('');
const closed = reactive(new Set<string>());
const groups = computed(() => {
  const out = new Map<string, FieldEntry[]>();
  const s = q.value.toLowerCase();
  for (const e of props.fields) {
    if (s && !`${e.group}.${e.label}`.toLowerCase().includes(s)) continue;
    if (!out.has(e.group)) out.set(e.group, []);
    out.get(e.group)!.push(e);
  }
  // Measures first inside each group.
  return [...out].map(([name, items]) => ({ name, items: [...items.filter((i) => !i.isField), ...items.filter((i) => i.isField)] }));
});
function toggle(g: string) {
  if (closed.has(g)) closed.delete(g);
  else closed.add(g);
}
function icon(e: FieldEntry) {
  if (!e.isField) return 'mdi-sigma';
  if (e.time) return 'mdi-calendar-clock';
  if (e.numeric) return 'mdi-numeric';
  return 'mdi-alphabetical-variant';
}
function onDrag(ev: DragEvent, e: FieldEntry) {
  ev.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(e));
  ev.dataTransfer?.setData('text/plain', typeof e.item === 'string' ? e.item : e.label);
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy';
}
</script>

<style scoped>
.lb-fl__head {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 0 2px;
  cursor: pointer;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.lb-fl__item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px 3px 20px;
  border-radius: 4px;
  font-size: 13px;
  cursor: grab;
  user-select: none;
}
.lb-fl__item:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.lb-fl__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
