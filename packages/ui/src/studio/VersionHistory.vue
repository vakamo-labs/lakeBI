<template>
  <v-dialog :model-value="modelValue" max-width="1200" scrollable @update:model-value="emit('update:modelValue', $event)">
    <v-card class="lb-vh" data-test="version-history">
      <v-card-title class="d-flex align-center">
        <v-icon class="mr-2" color="secondary">mdi-history</v-icon>
        Version history
        <span class="text-body-2 text-medium-emphasis ml-3">{{ title }}</span>
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" title="Close" @click="emit('update:modelValue', false)" />
      </v-card-title>
      <div class="lb-vh__body">
        <!-- Picker column: the versions. -->
        <aside class="lb-vh__list">
          <v-progress-linear v-if="loading" indeterminate height="2" />
          <div v-if="listError" class="text-error text-body-2 pa-3">{{ listError }}</div>
          <div v-if="dirty" class="lb-vh__item" :class="{ 'lb-vh__item--sel': picked === 'draft' }" data-test="version-draft" @click="pick('draft')">
            <div class="d-flex align-center">
              <span class="lb-vh__v">Unsaved changes</span>
              <v-chip size="x-small" color="warning" variant="tonal" class="ml-2">draft</v-chip>
            </div>
            <div class="lb-vh__when">in this editor</div>
          </div>
          <div
            v-for="v in versions"
            :key="v.version"
            class="lb-vh__item"
            :class="{ 'lb-vh__item--sel': picked === v.version }"
            :data-test="`version-${v.version}`"
            @click="pick(v.version)"
          >
            <div class="d-flex align-center">
              <span class="lb-vh__v">Version {{ v.version }}</span>
              <v-chip v-if="v.version === current" size="x-small" color="success" variant="tonal" class="ml-2">current</v-chip>
            </div>
            <div class="lb-vh__when">{{ when(v.savedAt) }}{{ v.size ? ` · ${size(v.size)}` : '' }}</div>
          </div>
          <div v-if="!loading && !versions.length && !listError" class="text-body-2 text-medium-emphasis pa-3">Nothing saved yet.</div>
        </aside>

        <!-- Content: what that version is, against the current one. -->
        <section class="lb-vh__content">
          <div v-if="picked === null" class="lb-vh__empty">Pick a version on the left to see what is different.</div>
          <template v-else>
            <div class="lb-vh__head">
              <div>
                <div class="text-subtitle-1 font-weight-medium">{{ picked === 'draft' ? 'Unsaved changes' : `Version ${picked}` }}</div>
                <div class="text-caption text-medium-emphasis">
                  compared with
                  <v-select
                    v-model="against"
                    :items="againstItems"
                    density="compact"
                    variant="plain"
                    hide-details
                    class="lb-vh__against"
                    data-test="compare-with"
                  />
                </div>
              </div>
              <v-spacer />
              <v-chip v-if="stats" size="small" variant="tonal" color="success" class="mr-1" data-test="diff-added">+{{ stats.added }}</v-chip>
              <v-chip v-if="stats" size="small" variant="tonal" color="error" class="mr-3" data-test="diff-removed">−{{ stats.removed }}</v-chip>
              <v-btn-toggle v-model="mode" density="compact" variant="outlined" divided mandatory class="mr-3">
                <v-btn value="changes" size="small">Changes</v-btn>
                <v-btn value="full" size="small">Full text</v-btn>
              </v-btn-toggle>
              <v-btn
                v-if="typeof picked === 'number' && picked !== current"
                variant="flat"
                color="primary"
                size="small"
                prepend-icon="mdi-restore"
                :disabled="!text"
                data-test="restore-version"
                @click="emit('restore', { version: picked, text: text! })"
              >
                Restore this version
              </v-btn>
            </div>
            <v-progress-linear v-if="reading" indeterminate height="2" />
            <div v-if="readError" class="text-error text-body-2 pa-3">{{ readError }}</div>
            <div v-else-if="text !== null && mode === 'full'" class="lb-vh__full">
              <CodeEditor :model-value="text" :language="language" readonly />
            </div>
            <div v-else-if="text !== null && baseText !== null" class="lb-vh__diff" data-test="diff">
              <div v-if="!rows.some((r) => r.kind === 'add' || r.kind === 'del')" class="lb-vh__empty">No differences.</div>
              <template v-else>
                <div v-for="(r, i) in rows" :key="i" class="lb-vh__line" :class="`lb-vh__line--${r.kind}`">
                  <template v-if="r.kind === 'skip'">
                    <span class="lb-vh__skip">⋯ {{ r.count }} unchanged line{{ r.count === 1 ? '' : 's' }}</span>
                  </template>
                  <template v-else>
                    <span class="lb-vh__no">{{ r.a ?? '' }}</span>
                    <span class="lb-vh__no">{{ r.b ?? '' }}</span>
                    <span class="lb-vh__sign">{{ r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ' ' }}</span>
                    <span class="lb-vh__txt">{{ r.text || ' ' }}</span>
                  </template>
                </div>
              </template>
            </div>
          </template>
        </section>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { VBtn, VBtnToggle, VCard, VCardTitle, VChip, VDialog, VIcon, VProgressLinear, VSelect, VSpacer } from 'vuetify/components';
import type { HistoryFn, ReadVersionFn, VersionInfo } from '../builder/host';
import CodeEditor from './CodeEditor.vue';
import { diffLines, diffStats, foldDiff } from './diff';

const props = defineProps<{
  modelValue: boolean;
  title: string;
  history: HistoryFn;
  readVersion: ReadVersionFn;
  /** Saved version open in the editor. */
  current: number | null;
  /** Text in the editor now (may be unsaved). */
  draft: string;
  dirty: boolean;
  language: 'yaml' | 'sql';
}>();
const emit = defineEmits<{ 'update:modelValue': [v: boolean]; restore: [v: { version: number; text: string }] }>();

const versions = ref<VersionInfo[]>([]);
const loading = ref(false);
const listError = ref('');
const picked = ref<number | 'draft' | null>(null);
const against = ref<number | 'draft' | 'previous'>('previous');
const mode = ref<'changes' | 'full'>('changes');
const text = ref<string | null>(null);
const baseText = ref<string | null>(null);
const reading = ref(false);
const readError = ref('');
const cache = new Map<string, string>();

const againstItems = computed(() => [
  { title: 'the version before it', value: 'previous' },
  ...(props.dirty ? [{ title: 'unsaved changes in the editor', value: 'draft' }] : []),
  ...versions.value.map((v) => ({ title: `version ${v.version}${v.version === props.current ? ' (current)' : ''}`, value: v.version })),
]);

const msg = (e: unknown) => String((e as Error)?.message ?? e);
async function textOf(p: number | 'draft'): Promise<string> {
  if (p === 'draft') return props.draft;
  const v = versions.value.find((x) => x.version === p);
  if (!v) return '';
  if (!cache.has(v.file)) cache.set(v.file, await props.readVersion(v.file));
  return cache.get(v.file)!;
}

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    loading.value = true;
    listError.value = '';
    try {
      versions.value = await props.history();
      // Open on the change that matters most: unsaved edits, else the latest save.
      pick(props.dirty ? 'draft' : (versions.value[0]?.version ?? null));
    } catch (e) {
      listError.value = (e as Error)?.name === 'AccessDenied' ? 'The versions are not visible to you.' : msg(e);
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

function pick(p: number | 'draft' | null) {
  picked.value = p;
  // Unsaved edits compare with the saved version; a version with the one before it.
  against.value = p === 'draft' ? (props.current ?? 'previous') : 'previous';
}

watch([picked, against], async () => {
  text.value = baseText.value = null;
  readError.value = '';
  const p = picked.value;
  if (p === null) return;
  reading.value = true;
  try {
    text.value = await textOf(p);
    let base: number | 'draft' | null;
    if (against.value === 'previous') {
      const older = versions.value.filter((v) => typeof p === 'number' ? v.version < p : true).map((v) => v.version);
      base = older.length ? Math.max(...older) : null;
    } else base = against.value;
    baseText.value = base === null ? '' : await textOf(base);
  } catch (e) {
    readError.value = msg(e);
  } finally {
    reading.value = false;
  }
});

const lines = computed(() => (text.value !== null && baseText.value !== null ? diffLines(baseText.value, text.value) : []));
const rows = computed(() => foldDiff(lines.value));
const stats = computed(() => (lines.value.length ? diffStats(lines.value) : null));

function when(iso?: string) {
  if (!iso) return 'saved';
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  const rel = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
  return `${d.toLocaleString()} · ${rel}`;
}
const size = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);
</script>

<style scoped>
.lb-vh :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}
.lb-vh__body {
  display: flex;
  height: min(72vh, 760px);
  min-height: 0;
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
}
.lb-vh__list {
  width: 260px;
  flex: none;
  overflow-y: auto;
  border-right: 1px solid rgba(var(--v-border-color), 0.12);
  padding: 6px;
}
.lb-vh__item {
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.lb-vh__item:hover {
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.lb-vh__item--sel {
  background: rgba(var(--v-theme-primary), 0.12) !important;
}
.lb-vh__v {
  font-weight: 600;
  font-size: 13.5px;
}
.lb-vh__when {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.lb-vh__content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lb-vh__head {
  display: flex;
  align-items: center;
  padding: 10px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
}
.lb-vh__against {
  display: inline-flex;
  width: 260px;
  vertical-align: middle;
}
.lb-vh__against :deep(.v-field__input) {
  padding: 0;
  min-height: 0;
  font-size: 12px;
}
.lb-vh__full {
  flex: 1;
  min-height: 0;
}
.lb-vh__diff {
  flex: 1;
  min-height: 0;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.6;
  padding: 6px 0;
}
.lb-vh__line {
  display: flex;
  white-space: pre;
}
.lb-vh__line--add {
  background: rgba(var(--v-theme-success), 0.14);
}
.lb-vh__line--del {
  background: rgba(var(--v-theme-error), 0.12);
}
.lb-vh__line--skip {
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.lb-vh__skip {
  padding: 0 16px 0 104px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  font-style: italic;
}
.lb-vh__no {
  flex: none;
  width: 44px;
  padding-right: 8px;
  text-align: right;
  color: rgba(var(--v-theme-on-surface), 0.4);
  user-select: none;
}
.lb-vh__sign {
  flex: none;
  width: 16px;
  text-align: center;
  user-select: none;
}
.lb-vh__line--add .lb-vh__sign {
  color: rgb(var(--v-theme-success));
}
.lb-vh__line--del .lb-vh__sign {
  color: rgb(var(--v-theme-error));
}
.lb-vh__empty {
  padding: 24px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
</style>
