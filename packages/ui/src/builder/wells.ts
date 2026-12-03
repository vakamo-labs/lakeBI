// Visual wells per type (schema/report.schema.json enc_*), and moving a visual's
// fields and measures between types without losing them.
import type { Measure } from '@lakebi/core';
import type { Visual, VisualType } from '../engine/report';

export type WellKind = 'field' | 'measure' | 'any';
export interface WellDef {
  key: string;
  label: string;
  kind: WellKind;
  multi: boolean;
  required: boolean;
  max?: number;
}

const f = (key: string, label: string, required = true, multi = false, max?: number): WellDef => ({ key, label, kind: 'field', required, multi, max });
const m = (key: string, label: string, required = true, multi = false): WellDef => ({ key, label, kind: 'measure', required, multi });

export const WELLS: Record<VisualType, WellDef[]> = {
  bar: [f('category', 'Category'), m('value', 'Values', true, true), f('series', 'Series', false)],
  line: [f('x', 'X axis'), m('value', 'Values', true, true), f('series', 'Series', false)],
  area: [f('x', 'X axis'), m('value', 'Values', true, true), f('series', 'Series', false)],
  combo: [f('x', 'X axis'), m('bars', 'Bars', true, true), m('lines', 'Lines', true, true)],
  pie: [f('category', 'Category'), m('value', 'Value')],
  scatter: [f('detail', 'One point per'), m('x', 'X'), m('y', 'Y'), f('color', 'Color', false), m('size', 'Size', false)],
  kpi: [m('value', 'Value')],
  table: [{ key: 'columns', label: 'Columns', kind: 'any', multi: true, required: true }],
  matrix: [f('rows', 'Rows', true, true), f('columns', 'Columns', false, true), m('values', 'Values', true, true)],
  treemap: [f('group', 'Group', true, true, 2), m('value', 'Value')],
  heatmap: [f('x', 'X'), f('y', 'Y'), m('value', 'Value')],
  map: [],
  slicer: [f('field', 'Field')],
  text: [],
};

export interface VisualTypeInfo {
  type: VisualType;
  title: string;
  icon: string;
  size: { w: number; h: number };
}
export const VISUAL_TYPES: VisualTypeInfo[] = [
  { type: 'bar', title: 'Bar', icon: 'mdi-chart-bar', size: { w: 400, h: 260 } },
  { type: 'line', title: 'Line', icon: 'mdi-chart-line', size: { w: 480, h: 260 } },
  { type: 'area', title: 'Area', icon: 'mdi-chart-areaspline', size: { w: 480, h: 260 } },
  { type: 'combo', title: 'Combo', icon: 'mdi-chart-multiple', size: { w: 480, h: 260 } },
  { type: 'pie', title: 'Pie', icon: 'mdi-chart-donut', size: { w: 300, h: 260 } },
  { type: 'scatter', title: 'Scatter', icon: 'mdi-chart-scatter-plot', size: { w: 400, h: 280 } },
  { type: 'kpi', title: 'KPI', icon: 'mdi-numeric', size: { w: 260, h: 120 } },
  { type: 'table', title: 'Table', icon: 'mdi-table', size: { w: 520, h: 280 } },
  { type: 'matrix', title: 'Matrix', icon: 'mdi-table-pivot', size: { w: 560, h: 300 } },
  { type: 'treemap', title: 'Treemap', icon: 'mdi-view-grid-compact', size: { w: 400, h: 280 } },
  { type: 'heatmap', title: 'Heatmap', icon: 'mdi-grid', size: { w: 440, h: 280 } },
  { type: 'slicer', title: 'Slicer', icon: 'mdi-filter-variant', size: { w: 260, h: 120 } },
  { type: 'text', title: 'Text', icon: 'mdi-format-text', size: { w: 400, h: 80 } },
];
export const typeInfo = (t: VisualType) => VISUAL_TYPES.find((x) => x.type === t)!;

export type Item = string | Measure;
/** Items in a well, always as a list. */
export function wellItems(v: Visual, key: string): Item[] {
  const x = v.encoding?.[key];
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? (x as Item[]) : [x as Item];
}

export function setWell(v: Visual, key: string, items: Item[]) {
  const def = WELLS[v.type].find((w) => w.key === key);
  if (!def) return;
  const enc = { ...(v.encoding ?? {}) };
  if (!items.length) delete enc[key];
  else enc[key] = def.multi ? items.slice(0, def.max ?? Infinity) : items[items.length - 1];
  v.encoding = enc;
}

/** Wells still empty that the visual needs before it can run. */
export function missingWells(v: Visual): WellDef[] {
  if (v.type === 'text') return [];
  return WELLS[v.type].filter((w) => w.required && !wellItems(v, w.key).length);
}

/**
 * Change a visual's type, carrying its fields and measures into the new type's
 * wells in order. Options that do not exist on the new type are dropped.
 */
export function changeType(v: Visual, to: VisualType, isField: (i: Item) => boolean): Visual {
  const fields: Item[] = [];
  const measures: Item[] = [];
  for (const w of WELLS[v.type])
    for (const i of wellItems(v, w.key)) (w.kind === 'field' || (w.kind === 'any' && isField(i)) ? fields : measures).push(i);
  const out: Visual = { ...v, type: to, encoding: {} };
  if (to === 'text') {
    delete out.encoding;
    delete out.source;
    out.text = v.text ?? '## Text';
    return out;
  }
  delete out.text;
  const fill = (w: WellDef) => {
    if (w.kind === 'any') return setWell(out, w.key, [...fields.splice(0), ...measures.splice(0)]);
    const pool = w.kind === 'field' ? fields : measures;
    const take = w.multi ? pool.splice(0, w.max ?? pool.length) : pool.splice(0, 1);
    if (take.length) setWell(out, w.key, take);
  };
  // Required wells first, then optional ones get what remains.
  WELLS[to].filter((w) => w.required).forEach(fill);
  WELLS[to].filter((w) => !w.required).forEach(fill);
  if (to === 'kpi') delete out.sort;
  if (out.sort) {
    const all = WELLS[to].flatMap((w) => wellItems(out, w.key)).map((i) => JSON.stringify(i));
    if (!all.includes(JSON.stringify(out.sort.by))) delete out.sort;
  }
  return out;
}

/** The first well on `v` that accepts `item`, preferring empty ones. */
export function wellFor(v: Visual, item: Item, isField: boolean): WellDef | undefined {
  const ok = WELLS[v.type].filter((w) => w.kind === 'any' || (w.kind === 'field') === isField);
  return ok.find((w) => !wellItems(v, w.key).length) ?? ok.find((w) => w.multi && (w.max ?? Infinity) > wellItems(v, w.key).length);
}

/** Bare reference of an item (`orders.order_date@month` → `orders.order_date`). */
export function baseRef(i: Item): string {
  if (typeof i === 'string') return i.split('@')[0];
  if ('of' in i) return typeof i.of === 'string' ? i.of : `${i.of.agg}(${i.of.column})`;
  return `${i.agg}(${i.column})`;
}

/** Human label for a chip. */
export function itemLabel(i: Item): string {
  if (typeof i === 'string') {
    const [r, g] = i.split('@');
    return g ? `${r} (${g})` : r;
  }
  if ('of' in i) {
    const calc = i.calc ? CALC_LABEL[i.calc] ?? i.calc : '';
    return `${baseRef(i)}${calc ? ` · ${calc}` : ''}`;
  }
  return `${AGG_LABEL[i.agg] ?? i.agg} of ${i.column}`;
}

export const CALC_LABEL: Record<string, string> = {
  percent_of_total: '% of total',
  running_total: 'running total',
  rank: 'rank',
  previous_period: 'previous period',
  previous_year: 'previous year',
};
export const AGG_LABEL: Record<string, string> = {
  sum: 'Sum',
  count: 'Count',
  count_distinct: 'Distinct count',
  avg: 'Average',
  min: 'Min',
  max: 'Max',
};

/** Unique id with a prefix among `taken`. */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  for (let i = 1; ; i++) if (!t.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
}

/** Where a new visual of size w×h fits: below everything on the page. */
export function placeNew(visuals: Visual[], size: { w: number; h: number }, page: { w: number; h: number }) {
  const bottom = visuals.reduce((b, v) => Math.max(b, v.position.y + v.position.h), 0);
  const y = Math.min(bottom ? bottom + 16 : 16, Math.max(0, page.h - size.h));
  return { x: 16, y, w: Math.min(size.w, page.w - 32), h: Math.min(size.h, page.h) };
}
