<template>
  <v-dialog :model-value="modelValue" max-width="900" scrollable @update:model-value="emit('update:modelValue', $event)">
    <v-card data-test="manage-relationships">
      <v-card-title class="d-flex align-center">
        <v-icon class="mr-2" color="secondary">mdi-vector-polyline</v-icon>
        Manage relationships
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" title="Close" @click="emit('update:modelValue', false)" />
      </v-card-title>
      <v-card-text style="max-height: 70vh">
        <v-table density="compact" class="lb-mr__table">
          <thead>
            <tr>
              <th>Many side</th>
              <th></th>
              <th>One side</th>
              <th>Name</th>
              <th class="text-right"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!rels.length">
              <td colspan="5" class="text-medium-emphasis">No relationships yet.</td>
            </tr>
            <tr v-for="r in rels" :key="r.name" class="lb-mr__row" @dblclick="emit('edit', r.name)">
              <td><b>{{ r.from }}</b> <span class="text-medium-emphasis">({{ r.from_columns.join(', ') }})</span></td>
              <td class="text-medium-emphasis">*&nbsp;→&nbsp;1</td>
              <td><b>{{ r.to }}</b> <span class="text-medium-emphasis">({{ r.to_columns.join(', ') }})</span></td>
              <td class="text-medium-emphasis">{{ r.name }}</td>
              <td class="text-right text-no-wrap">
                <v-btn icon="mdi-pencil-outline" size="small" variant="text" title="Edit" @click="emit('edit', r.name)" />
                <v-btn icon="mdi-delete-outline" size="small" variant="text" title="Delete" @click="emit('delete', r.name)" />
              </td>
            </tr>
          </tbody>
        </v-table>

        <div class="d-flex align-center mt-6 mb-2">
          <v-icon size="18" class="mr-2" color="secondary">mdi-auto-fix</v-icon>
          <span class="text-subtitle-2">Detected from column names</span>
          <v-spacer />
          <v-btn v-if="suggestions.length" size="small" variant="text" @click="picked = picked.length === suggestions.length ? [] : suggestions.map((s) => s.name)">
            {{ picked.length === suggestions.length ? 'Select none' : 'Select all' }}
          </v-btn>
        </div>
        <div v-if="!suggestions.length" class="text-body-2 text-medium-emphasis">Nothing more to suggest. A column like <code>customer_id</code> next to a table keyed by <code>customer_id</code> or <code>id</code> is suggested here.</div>
        <div v-for="s in suggestions" :key="s.name" class="lb-mr__sug" :data-test="`suggestion-${s.name}`">
          <v-checkbox-btn v-model="picked" :value="s.name" density="compact" />
          <span><b>{{ s.from }}</b>.{{ s.fromColumns[0] }}</span>
          <v-icon size="16" class="mx-2">mdi-arrow-right</v-icon>
          <span><b>{{ s.to }}</b>.{{ s.toColumns[0] }}</span>
          <v-spacer />
          <v-btn size="small" variant="text" @click="emit('review', s)">Review…</v-btn>
        </div>
      </v-card-text>
      <v-card-actions>
        <v-btn variant="text" prepend-icon="mdi-plus" data-test="mr-new" @click="emit('edit', null)">New relationship</v-btn>
        <v-spacer />
        <v-btn variant="flat" color="primary" :disabled="!picked.length" data-test="add-suggestions" @click="addPicked">Add {{ picked.length || '' }} selected</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { VBtn, VCard, VCardActions, VCardText, VCardTitle, VCheckboxBtn, VDialog, VIcon, VSpacer, VTable } from 'vuetify/components';
import type { RelationshipJs, RelationshipSpec } from '../builder/modelDoc';

const props = defineProps<{ modelValue: boolean; rels: RelationshipJs[]; suggestions: RelationshipSpec[] }>();
const emit = defineEmits<{ 'update:modelValue': [v: boolean]; edit: [name: string | null]; delete: [name: string]; review: [s: RelationshipSpec]; add: [s: RelationshipSpec[]] }>();
const picked = ref<string[]>([]);
watch(
  () => [props.modelValue, props.suggestions.length],
  () => (picked.value = props.suggestions.map((s) => s.name)),
  { immediate: true },
);
function addPicked() {
  emit('add', props.suggestions.filter((s) => picked.value.includes(s.name)));
}
</script>

<style scoped>
.lb-mr__row {
  cursor: default;
}
.lb-mr__sug {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  font-size: 13px;
}
</style>
