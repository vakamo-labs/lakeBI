<template>
  <v-expansion-panel value="ai" title="AI context">
    <v-expansion-panel-text>
      <p class="text-caption text-medium-emphasis mb-2">Helps agents answer questions with this model: what it means, other names people use, example questions.</p>
      <v-textarea :model-value="obj.instructions ?? ''" label="Instructions" rows="2" auto-grow density="compact" variant="outlined" hide-details class="mb-3" @change="(e: Event) => set({ instructions: (e.target as HTMLTextAreaElement).value.trim() || undefined })" />
      <v-combobox :model-value="obj.synonyms ?? []" label="Synonyms" multiple chips closable-chips density="compact" variant="outlined" hide-details class="mb-3" @update:model-value="(v: string[]) => set({ synonyms: v.length ? v : undefined })" />
      <v-combobox :model-value="obj.examples ?? []" label="Example questions" multiple chips closable-chips density="compact" variant="outlined" hide-details @update:model-value="(v: string[]) => set({ examples: v.length ? v : undefined })" />
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { VCombobox, VExpansionPanel, VExpansionPanelText, VTextarea } from 'vuetify/components';

type Ai = { instructions?: string; synonyms?: string[]; examples?: string[]; [k: string]: unknown };
const props = defineProps<{ value: unknown }>();
const emit = defineEmits<{ set: [v: Ai | undefined] }>();
const obj = computed<Ai>(() => (typeof props.value === 'string' ? { instructions: props.value } : ((props.value as Ai | undefined) ?? {})));
function set(patch: Partial<Ai>) {
  const next: Ai = { ...obj.value, ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  emit('set', Object.keys(next).length ? next : undefined);
}
</script>
