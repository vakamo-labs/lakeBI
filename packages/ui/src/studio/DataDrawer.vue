<template>
  <div class="lb-dd" data-test="data-drawer">
    <div class="lb-dd__bar">
      <v-tabs :model-value="tab" density="compact" height="40" class="lb-dd__tabs" @update:model-value="(t) => emit('update:tab', t as DrawerTab)">
        <v-tab value="data" prepend-icon="mdi-table-eye" size="small">Data{{ ds ? ` · ${ds}` : '' }}</v-tab>
        <v-tab value="profile" prepend-icon="mdi-chart-box-outline" size="small" :disabled="!field">Column profile{{ field ? ` · ${field}` : '' }}</v-tab>
        <v-tab value="problems" prepend-icon="mdi-alert-circle-outline" size="small" data-test="tab-problems">
          Problems
          <v-chip v-if="problems.length" size="x-small" :color="problems.some((p) => p.severity === 'error') ? 'error' : 'warning'" class="ml-2">{{ problems.length }}</v-chip>
        </v-tab>
      </v-tabs>
      <v-spacer />
      <v-btn v-if="tab !== 'problems'" icon="mdi-refresh" size="small" variant="text" :loading="loading" title="Reload" @click="load" />
      <v-btn icon="mdi-arrow-collapse-down" size="small" variant="text" title="Hide" @click="emit('close')" />
    </div>
    <div class="lb-dd__body">
      <template v-if="tab === 'data'">
        <div v-if="!ds" class="lb-dd__empty">Double-click a table or pick “Show data” to see its rows.</div>
        <div v-else-if="error" class="lb-dd__empty text-error">{{ error }}</div>
        <v-table v-else-if="data" density="compact" fixed-header height="100%" class="lb-dd__grid" data-test="data-grid">
          <thead>
            <tr>
              <th v-for="(c, j) in data.columns" :key="c" :class="{ 'lb-dd__hl': c === field, 'text-right': numeric[j] }" @click="emit('profile', c)">
                <span>{{ c }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in data.rows" :key="i">
              <td v-for="(v, j) in r" :key="j" :class="{ 'lb-dd__hl': data.columns[j] === field, 'text-right': numeric[j], 'lb-dd__null': v === null }">{{ cell(v) }}</td>
            </tr>
          </tbody>
        </v-table>
        <div v-if="data && ds" class="lb-dd__foot">First {{ data.rows.length }} rows · click a column header for its profile</div>
      </template>

      <template v-else-if="tab === 'profile'">
        <div v-if="error" class="lb-dd__empty text-error">{{ error }}</div>
        <div v-else-if="prof" class="lb-dd__profile" data-test="column-profile">
          <div class="lb-dd__stats">
            <div class="lb-dd__stat"><div class="lb-dd__k">Rows</div><div class="lb-dd__v">{{ fmt(prof.n) }}</div></div>
            <div class="lb-dd__stat"><div class="lb-dd__k">Distinct</div><div class="lb-dd__v" data-test="profile-distinct">{{ fmt(prof.d) }}</div><div class="lb-dd__s">{{ prof.d === prof.n - prof.nulls ? 'unique' : pct(prof.d, prof.n) }}</div></div>
            <div class="lb-dd__stat"><div class="lb-dd__k">Blank</div><div class="lb-dd__v">{{ fmt(prof.nulls) }}</div><div class="lb-dd__s">{{ pct(prof.nulls, prof.n) }}</div></div>
            <div class="lb-dd__stat"><div class="lb-dd__k">Min</div><div class="lb-dd__v lb-dd__v--sm">{{ prof.lo ?? '–' }}</div></div>
            <div class="lb-dd__stat"><div class="lb-dd__k">Max</div><div class="lb-dd__v lb-dd__v--sm">{{ prof.hi ?? '–' }}</div></div>
          </div>
          <div class="lb-dd__top">
            <div class="lb-dd__k mb-1">Most frequent values</div>
            <div v-for="t in top" :key="String(t.v)" class="lb-dd__barrow">
              <span class="lb-dd__barlabel" :title="String(t.v ?? '(blank)')">{{ t.v ?? '(blank)' }}</span>
              <span class="lb-dd__track"><span :style="{ width: (100 * t.c) / (top[0]?.c || 1) + '%' }" /></span>
              <span class="lb-dd__barn">{{ fmt(t.c) }}</span>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div v-if="!problems.length" class="lb-dd__empty"><v-icon color="success" class="mr-1">mdi-check-circle-outline</v-icon>No problems. The model is valid.</div>
        <v-list v-else density="compact" class="py-0">
          <v-list-item
            v-for="(p, i) in problems"
            :key="i"
            :prepend-icon="p.severity === 'error' ? 'mdi-alert-circle-outline' : 'mdi-alert-outline'"
            :base-color="p.severity === 'error' ? 'error' : 'warning'"
            @click="emit('problem', p)"
          >
            <v-list-item-title class="text-wrap">{{ p.message }}</v-list-item-title>
            <v-list-item-subtitle>{{ p.where }}{{ p.line ? ` · line ${p.line}` : '' }} · <code>{{ p.code }}</code></v-list-item-subtitle>
          </v-list-item>
        </v-list>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { VBtn, VChip, VIcon, VList, VListItem, VListItemSubtitle, VListItemTitle, VSpacer, VTab, VTable, VTabs } from 'vuetify/components';
import { num, profileSql, topValuesSql } from './profile';
import { useStudio } from './context';

export type DrawerTab = 'data' | 'profile' | 'problems';
export interface Problem {
  severity: 'error' | 'warning';
  message: string;
  code: string;
  path: string;
  line?: number;
  where: string;
}
const props = defineProps<{ tab: DrawerTab; ds: string | null; field: string | null; problems: Problem[] }>();
const emit = defineEmits<{ 'update:tab': [t: DrawerTab]; close: []; profile: [col: string]; problem: [p: Problem] }>();
const studio = useStudio();

const loading = ref(false);
const error = ref('');
const data = shallowRef<{ columns: string[]; rows: unknown[][] } | null>(null);
const prof = ref<{ n: number; d: number; nulls: number; lo: string | null; hi: string | null } | null>(null);
const top = ref<Array<{ v: unknown; c: number }>>([]);
const dsJs = computed(() => studio.js.value.datasets?.find((d) => d.name === props.ds));
const numeric = computed(() => (data.value?.columns ?? []).map((c) => ['Integer', 'Decimal', 'Float'].includes(dsJs.value?.fields?.find((f) => f.name === c)?.datatype ?? '')));
const exprOf = (f: string) => dsJs.value?.fields?.find((x) => x.name === f)?.expression?.sql ?? `"${f}"`;

let seq = 0;
async function load() {
  const id = ++seq;
  error.value = '';
  if (!props.ds || !studio.backend || !dsJs.value) return;
  loading.value = true;
  try {
    const rel = studio.relationOf(props.ds);
    if (props.tab === 'data') {
      const fields = dsJs.value.fields ?? [];
      const cols = fields.length ? fields.map((f) => `${f.expression?.sql ?? `"${f.name}"`} AS "${f.name.replace(/"/g, '""')}"`).join(', ') : '*';
      const r = await studio.backend.run(`SELECT ${cols} FROM ${rel} LIMIT 200`, undefined, { label: `data of ${props.ds}` });
      if (id === seq) data.value = r;
    } else if (props.tab === 'profile' && props.field) {
      const e = exprOf(props.field);
      const what = `${props.ds}.${props.field}`;
      const [p, t] = await Promise.all([studio.backend.run(profileSql(rel, e), undefined, { label: `profile of ${what}` }), studio.backend.run(topValuesSql(rel, e), undefined, { label: `top values of ${what}` })]);
      if (id !== seq) return;
      const row = p.rows[0] ?? [];
      const at = (k: string) => row[p.columns.indexOf(k)];
      prof.value = { n: num(at('n')), d: num(at('d')), nulls: num(at('nulls')), lo: (at('lo') as string | null) ?? null, hi: (at('hi') as string | null) ?? null };
      top.value = t.rows.map((r) => ({ v: r[t.columns.indexOf('v')], c: num(r[t.columns.indexOf('c')]) }));
    }
  } catch (e) {
    if (id === seq) error.value = (e as Error)?.name === 'AccessDenied' ? 'This table is not visible to you.' : String((e as Error)?.message ?? e);
  } finally {
    if (id === seq) loading.value = false;
  }
}
watch(() => [props.tab, props.ds, props.field, dsJs.value?.fields?.length], load, { immediate: true });

const fmt = (n: number) => n.toLocaleString();
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(a && a < b / 100 ? 2 : 1)}%` : '');
const cell = (v: unknown) => (v === null || v === undefined ? '∅' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v));
</script>

<style scoped>
.lb-dd {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: rgb(var(--v-theme-surface));
}
.lb-dd__bar {
  display: flex;
  align-items: center;
  min-height: 40px;
  padding-right: 6px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  flex: none;
}
.lb-dd__tabs :deep(.v-tab) {
  text-transform: none;
  letter-spacing: 0;
  font-weight: 500;
}
.lb-dd__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.lb-dd__grid {
  flex: 1;
  min-height: 0;
}
.lb-dd__grid th {
  cursor: pointer;
  white-space: nowrap;
  font-size: 12px !important;
  font-weight: 600 !important;
}
.lb-dd__grid td {
  white-space: nowrap;
  font-size: 12px !important;
  height: 28px !important;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.lb-dd__hl {
  background: rgba(var(--v-theme-primary), 0.08);
}
.lb-dd__null {
  color: rgba(var(--v-theme-on-surface), 0.4);
}
.lb-dd__foot {
  flex: none;
  padding: 4px 12px;
  font-size: 11.5px;
  color: rgba(var(--v-theme-on-surface), 0.55);
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
}
.lb-dd__empty {
  padding: 16px;
  font-size: 13px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.lb-dd__profile {
  display: grid;
  grid-template-columns: minmax(280px, 1fr) minmax(280px, 1.4fr);
  gap: 24px;
  padding: 14px 16px;
  overflow: auto;
}
.lb-dd__stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.lb-dd__k {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.55);
}
.lb-dd__v {
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.lb-dd__v--sm {
  font-size: 13px;
  word-break: break-all;
}
.lb-dd__s {
  font-size: 11.5px;
  color: rgba(var(--v-theme-on-surface), 0.55);
}
.lb-dd__barrow {
  display: grid;
  grid-template-columns: 140px 1fr 60px;
  align-items: center;
  gap: 8px;
  height: 22px;
  font-size: 12px;
}
.lb-dd__barlabel {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb-dd__track {
  height: 10px;
  border-radius: 3px;
  background: rgba(var(--v-theme-on-surface), 0.06);
  overflow: hidden;
}
.lb-dd__track span {
  display: block;
  height: 100%;
  background: rgb(var(--v-theme-primary));
  opacity: 0.75;
}
.lb-dd__barn {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: rgba(var(--v-theme-on-surface), 0.7);
}
</style>
