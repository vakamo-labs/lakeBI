<template>
  <v-dialog :model-value="modelValue" max-width="720" scrollable @update:model-value="emit('update:modelValue', $event)">
    <v-card data-test="table-picker">
      <v-card-title class="d-flex align-center">
        {{ single ? 'Pick a table' : 'Add tables' }} from {{ catalog.name }}
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" @click="emit('update:modelValue', false)" />
      </v-card-title>
      <v-card-text class="lb-tp">
        <div class="lb-tp__ns">
          <div class="text-overline">Namespaces</div>
          <v-progress-linear v-if="loadingNs" indeterminate />
          <div v-else-if="nsError" class="text-error text-body-2">{{ nsError }}</div>
          <div v-else-if="!namespaces.length" class="text-medium-emphasis text-body-2">No namespaces are visible to you.</div>
          <v-list v-else density="compact" nav>
            <v-list-item
              v-for="ns in namespaces"
              :key="ns.join('.')"
              :active="sameNs(ns, current)"
              :title="ns.join('.')"
              prepend-icon="mdi-folder-outline"
              @click="openNs(ns)"
            />
          </v-list>
        </div>
        <div class="lb-tp__tables">
          <div class="text-overline">Tables</div>
          <v-text-field v-model="search" density="compact" variant="outlined" hide-details prepend-inner-icon="mdi-magnify" placeholder="Filter" class="mb-2" />
          <v-progress-linear v-if="loadingTables" indeterminate />
          <div v-else-if="tablesError" class="text-error text-body-2">{{ tablesError }}</div>
          <div v-else-if="!current" class="text-medium-emphasis text-body-2">Pick a namespace.</div>
          <div v-else-if="!tables.length" class="text-medium-emphasis text-body-2">No tables in {{ current.join('.') }}.</div>
          <v-list v-else density="compact">
            <v-list-item v-for="t in shown" :key="key(t)" :disabled="!single && usedSources.has(catalog.sourceOf(t))" @click="toggle(t)">
              <template #prepend>
                <v-checkbox-btn :model-value="picked.has(key(t)) || usedSources.has(catalog.sourceOf(t))" density="compact" />
              </template>
              <v-list-item-title>{{ t.name }}</v-list-item-title>
              <v-list-item-subtitle v-if="usedSources.has(catalog.sourceOf(t))">already in the model</v-list-item-subtitle>
            </v-list-item>
          </v-list>
        </div>
      </v-card-text>
      <v-card-actions v-if="!single">
        <span class="text-body-2 text-medium-emphasis ml-2">{{ picked.size }} selected</span>
        <v-spacer />
        <v-btn variant="text" @click="emit('update:modelValue', false)">Cancel</v-btn>
        <v-btn variant="tonal" :disabled="!picked.size" data-test="table-picker-add" @click="add">Add {{ picked.size || '' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { VBtn, VCard, VCardActions, VCardText, VCardTitle, VCheckboxBtn, VDialog, VList, VListItem, VListItemSubtitle, VListItemTitle, VProgressLinear, VSpacer, VTextField } from 'vuetify/components';
import type { CatalogBrowser, CatalogTable } from './host';

const props = defineProps<{
  modelValue: boolean;
  catalog: CatalogBrowser;
  usedSources: Set<string>;
  /** Pick one table (repointing a dataset) instead of adding several. */
  single?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [v: boolean]; add: [tables: CatalogTable[]] }>();

const namespaces = ref<string[][]>([]);
const loadingNs = ref(false);
const nsError = ref('');
const current = ref<string[] | null>(null);
const tables = ref<CatalogTable[]>([]);
const loadingTables = ref(false);
const tablesError = ref('');
const search = ref('');
const picked = reactive(new Map<string, CatalogTable>());

const key = (t: CatalogTable) => [...t.namespace, t.name].join('\x1F');
const sameNs = (a: string[] | null, b: string[] | null) => !!a && !!b && a.join('\x1F') === b.join('\x1F');
const shown = computed(() => tables.value.filter((t) => t.name.toLowerCase().includes(search.value.toLowerCase())));
const msg = (e: unknown) => String((e as Error)?.message ?? e);

async function loadNamespaces() {
  loadingNs.value = true;
  nsError.value = '';
  try {
    namespaces.value = (await props.catalog.listNamespaces()).sort((a, b) => a.join('.').localeCompare(b.join('.')));
    if (namespaces.value.length === 1) openNs(namespaces.value[0]);
  } catch (e) {
    nsError.value = (e as Error)?.name === 'AccessDenied' ? 'The namespaces of this warehouse are not visible to you.' : msg(e);
  } finally {
    loadingNs.value = false;
  }
}

async function openNs(ns: string[]) {
  current.value = ns;
  loadingTables.value = true;
  tablesError.value = '';
  tables.value = [];
  try {
    tables.value = (await props.catalog.listTables(ns)).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    tablesError.value = (e as Error)?.name === 'AccessDenied' ? `The tables in ${ns.join('.')} are not visible to you.` : msg(e);
  } finally {
    loadingTables.value = false;
  }
}

function toggle(t: CatalogTable) {
  if (props.single) {
    emit('add', [t]);
    emit('update:modelValue', false);
    return;
  }
  const k = key(t);
  if (picked.has(k)) picked.delete(k);
  else picked.set(k, t);
}

function add() {
  emit('add', [...picked.values()]);
  picked.clear();
  emit('update:modelValue', false);
}

watch(
  () => props.modelValue,
  (open) => {
    if (open && !namespaces.value.length) loadNamespaces();
  },
  { immediate: true },
);
</script>

<style scoped>
.lb-tp {
  display: grid;
  grid-template-columns: 240px 1fr;
  gap: 16px;
  height: 60vh;
}
.lb-tp__ns,
.lb-tp__tables {
  min-height: 0;
  overflow-y: auto;
}
</style>
