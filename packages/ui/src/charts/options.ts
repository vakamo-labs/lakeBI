// Visual + query result → ECharts option. Pure: unit-tested without a browser.
import type { OutColumn } from '@lakebi/core';
import { formatDimension, formatNumber, toNumber } from '../engine/format';
import type { Visual } from '../engine/report';

export interface ChartData {
  columns: OutColumn[];
  rows: unknown[][];
  wells: Array<{ well: string; column: string }>;
}

export interface ChartSpec {
  option: Record<string, unknown>;
  /** Map an ECharts click to the dimension value it selects (cross-filter). */
  pick(p: { dataIndex?: number; seriesIndex?: number; data?: unknown }): { field: string; value: unknown } | null;
}

interface Ctx {
  v: Visual;
  d: ChartData;
  locale?: string;
}

const idx = (d: ChartData, name: string) => d.columns.findIndex((c) => c.name === name);
const wellCols = (d: ChartData, well: string) => d.wells.filter((w) => w.well === well).map((w) => w.column);
const col = (d: ChartData, name: string) => d.columns[idx(d, name)];
function refOf(c: OutColumn): string {
  const r = c.ref;
  if (typeof r === 'string') return r;
  if ('of' in r) return typeof r.of === 'string' ? r.of : `${r.of.agg} ${r.of.column}`;
  return `${r.agg} ${r.column}`;
}

export function label(c: OutColumn): string {
  const base = refOf(c);
  const name = base.includes('.') ? base.split('.').pop()!.split('@')[0] : base;
  const pretty = name.replace(/_/g, ' ');
  const calc = typeof c.ref === 'object' && 'calc' in c.ref ? c.ref.calc : undefined;
  return calc ? `${pretty} (${calc.replace(/_/g, ' ')})` : pretty;
}

function fmtMeasure(cx: Ctx, c: OutColumn) {
  return (v: unknown) => formatNumber(v, cx.v.format?.numberFormat, cx.locale, c.calc);
}

/** Distinct values in first-seen order (rows arrive sorted by the compiler). */
function distinct(rows: unknown[][], i: number): unknown[] {
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const r of rows) {
    const k = JSON.stringify(r[i]);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(r[i]);
    }
  }
  return out;
}

function base(cx: Ctx, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    animationDuration: 300,
    tooltip: { trigger: 'axis', confine: true },
    legend: cx.v.format?.legend === false ? { show: false } : { type: 'scroll', bottom: 0 },
    grid: { left: 8, right: 16, top: 16, bottom: cx.v.format?.legend === false ? 8 : 32, containLabel: true },
    ...extra,
  };
}

/** Category charts: bar, line, area, combo. */
function categorical(cx: Ctx): ChartSpec {
  const { v, d } = cx;
  const t = v.type;
  const enc = v.encoding ?? {};
  const catName = wellCols(d, t === 'bar' ? 'category' : 'x')[0];
  const ci = idx(d, catName);
  const catCol = col(d, catName);
  const seriesName = wellCols(d, 'series')[0];
  const si = seriesName ? idx(d, seriesName) : -1;
  const measureNames = t === 'combo' ? [...wellCols(d, 'bars'), ...wellCols(d, 'lines')] : wellCols(d, 'value');
  const lineSet = new Set(t === 'combo' ? wellCols(d, 'lines') : []);
  const cats = distinct(d.rows, ci);
  const catKey = (x: unknown) => JSON.stringify(x);
  const catPos = new Map(cats.map((c, i) => [catKey(c), i]));
  const stack = (enc.stack as string) ?? 'none';
  const horizontal = t === 'bar' && enc.orientation === 'horizontal';

  type S = { name: string; type: string; data: (number | null)[]; [k: string]: unknown };
  const series: S[] = [];
  const kind = (m: string) => (t === 'bar' ? 'bar' : t === 'combo' ? (lineSet.has(m) ? 'line' : 'bar') : 'line');
  const mk = (name: string, m: string): S => {
    const s: S = { name, type: kind(m), data: new Array(cats.length).fill(null) };
    if (t === 'area') s.areaStyle = {};
    if (stack !== 'none' && t !== 'combo') s.stack = 'total';
    if (t === 'combo' && lineSet.has(m) && enc.secondaryAxis) s.yAxisIndex = 1;
    if (v.format?.dataLabels) s.label = { show: true, position: 'top', formatter: (p: { value: unknown }) => fmtMeasure(cx, col(d, m))(p.value) };
    return s;
  };
  if (si >= 0) {
    const m = measureNames[0];
    const mi = idx(d, m);
    const groups = new Map<string, S>();
    for (const r of d.rows) {
      const g = formatDimension(r[si], refOf(col(d, seriesName)), cx.locale);
      if (!groups.has(g)) groups.set(g, mk(g, m));
      groups.get(g)!.data[catPos.get(catKey(r[ci]))!] = toNumber(r[mi]);
    }
    series.push(...groups.values());
  } else {
    for (const m of measureNames) {
      const mi = idx(d, m);
      const s = mk(label(col(d, m)), m);
      for (const r of d.rows) s.data[catPos.get(catKey(r[ci]))!] = toNumber(r[mi]);
      series.push(s);
    }
  }
  if (stack === 'percent') {
    for (let i = 0; i < cats.length; i++) {
      const total = series.reduce((a, s) => a + (s.data[i] ?? 0), 0);
      for (const s of series) s.data[i] = total ? (s.data[i] ?? 0) / total : null;
    }
  }
  const valueFmt = stack === 'percent' ? (x: unknown) => formatNumber(x, { type: 'percent' }, cx.locale) : fmtMeasure(cx, col(d, measureNames[0]));
  const catAxis = { type: 'category', data: cats.map((c) => formatDimension(c, refOf(catCol), cx.locale)) };
  const valAxis = { type: 'value', axisLabel: { formatter: (x: number) => valueFmt(x) } };
  const yAxes: unknown[] = [valAxis];
  if (t === 'combo' && enc.secondaryAxis) {
    const firstLine = [...lineSet][0];
    yAxes.push({ type: 'value', axisLabel: { formatter: (x: number) => fmtMeasure(cx, col(d, firstLine))(x) } });
  }
  return {
    option: base(cx, {
      tooltip: { trigger: 'axis', confine: true, valueFormatter: valueFmt },
      xAxis: horizontal ? valAxis : catAxis,
      yAxis: horizontal ? catAxis : yAxes.length > 1 ? yAxes : valAxis,
      series,
    }),
    pick: (p) => (p.dataIndex === undefined ? null : { field: refOf(catCol), value: cats[p.dataIndex] }),
  };
}

function pie(cx: Ctx): ChartSpec {
  const { v, d } = cx;
  const catCol = col(d, wellCols(d, 'category')[0]);
  const valCol = col(d, wellCols(d, 'value')[0]);
  const ci = idx(d, catCol.name);
  const vi = idx(d, valCol.name);
  const fmt = fmtMeasure(cx, valCol);
  const raw = d.rows.map((r) => r[ci]);
  return {
    option: base(cx, {
      tooltip: { trigger: 'item', confine: true, valueFormatter: fmt },
      series: [{
        type: 'pie',
        radius: v.encoding?.donut ? ['45%', '70%'] : '70%',
        label: { show: v.format?.dataLabels !== false, formatter: '{b}: {d}%' },
        data: d.rows.map((r) => ({ name: formatDimension(r[ci], refOf(catCol), cx.locale), value: toNumber(r[vi]) })),
      }],
    }),
    pick: (p) => (p.dataIndex === undefined ? null : { field: refOf(catCol), value: raw[p.dataIndex] }),
  };
}

function scatter(cx: Ctx): ChartSpec {
  const { d } = cx;
  const [xc, yc] = [col(d, wellCols(d, 'x')[0]), col(d, wellCols(d, 'y')[0])];
  const detail = col(d, wellCols(d, 'detail')[0]);
  const colorName = wellCols(d, 'color')[0];
  const sizeName = wellCols(d, 'size')[0];
  const [xi, yi, di] = [idx(d, xc.name), idx(d, yc.name), idx(d, detail.name)];
  const ki = colorName ? idx(d, colorName) : -1;
  const zi = sizeName ? idx(d, sizeName) : -1;
  const sizes = zi >= 0 ? d.rows.map((r) => toNumber(r[zi]) ?? 0) : [];
  const maxSize = Math.max(1, ...sizes);
  const groups = new Map<string, { name: string; type: string; data: unknown[] }>();
  const rowsBySeries: unknown[][][] = [];
  for (const r of d.rows) {
    const g = ki >= 0 ? formatDimension(r[ki], refOf(col(d, colorName)), cx.locale) : label(yc);
    if (!groups.has(g)) {
      groups.set(g, { name: g, type: 'scatter', data: [] });
      rowsBySeries.push([]);
    }
    const s = groups.get(g)!;
    rowsBySeries[[...groups.keys()].indexOf(g)].push(r);
    s.data.push({
      value: [toNumber(r[xi]), toNumber(r[yi])],
      name: formatDimension(r[di], refOf(detail), cx.locale),
      symbolSize: zi >= 0 ? 6 + 30 * Math.sqrt((toNumber(r[zi]) ?? 0) / maxSize) : 10,
    });
  }
  const fx = fmtMeasure(cx, xc);
  const fy = fmtMeasure(cx, yc);
  return {
    option: base(cx, {
      tooltip: {
        trigger: 'item',
        confine: true,
        formatter: (p: { name: string; value: unknown[] }) => `${p.name}<br/>${label(xc)}: ${fx(p.value[0])}<br/>${label(yc)}: ${fy(p.value[1])}`,
      },
      grid: { left: 16, right: 16, top: 16, bottom: cx.v.format?.legend === false ? 32 : 56, containLabel: true },
      xAxis: { type: 'value', name: label(xc), nameLocation: 'middle', nameGap: 24, axisLabel: { formatter: (x: number) => fx(x) } },
      yAxis: { type: 'value', name: label(yc), nameLocation: 'middle', nameGap: 48, axisLabel: { formatter: (x: number) => fy(x) } },
      series: [...groups.values()],
    }),
    pick: (p) =>
      p.dataIndex === undefined || p.seriesIndex === undefined
        ? null
        : { field: refOf(detail), value: rowsBySeries[p.seriesIndex]?.[p.dataIndex]?.[di] },
  };
}

function treemap(cx: Ctx): ChartSpec {
  const { d } = cx;
  const groups = wellCols(d, 'group').map((n) => col(d, n));
  const valCol = col(d, wellCols(d, 'value')[0]);
  const vi = idx(d, valCol.name);
  const gi = groups.map((g) => idx(d, g.name));
  type Node = { name: string; value: number; raw: unknown; children?: Node[] };
  const top = new Map<string, Node>();
  for (const r of d.rows) {
    const v = toNumber(r[vi]) ?? 0;
    const k0 = formatDimension(r[gi[0]], refOf(groups[0]), cx.locale);
    if (!top.has(k0)) top.set(k0, { name: k0, value: 0, raw: r[gi[0]], children: gi.length > 1 ? [] : undefined });
    const n = top.get(k0)!;
    n.value += v;
    if (gi.length > 1) n.children!.push({ name: formatDimension(r[gi[1]], refOf(groups[1]), cx.locale), value: v, raw: r[gi[1]] });
  }
  const data = [...top.values()];
  return {
    option: base(cx, {
      tooltip: { trigger: 'item', confine: true, valueFormatter: fmtMeasure(cx, valCol) },
      legend: { show: false },
      series: [{ type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, data,
        levels: [{ itemStyle: { gapWidth: 2 } }, { itemStyle: { gapWidth: 1 }, upperLabel: { show: false } }] }],
    }),
    pick: (p) => {
      const node = p.data as Node | undefined;
      if (!node) return null;
      const isTop = data.includes(node);
      return { field: refOf(groups[isTop ? 0 : 1] ?? groups[0]), value: node.raw };
    },
  };
}

function heatmap(cx: Ctx): ChartSpec {
  const { d } = cx;
  const [xc, yc] = [col(d, wellCols(d, 'x')[0]), col(d, wellCols(d, 'y')[0])];
  const valCol = col(d, wellCols(d, 'value')[0]);
  const [xi, yi, vi] = [idx(d, xc.name), idx(d, yc.name), idx(d, valCol.name)];
  const xs = distinct(d.rows, xi);
  const ys = distinct(d.rows, yi);
  const xPos = new Map(xs.map((x, i) => [JSON.stringify(x), i]));
  const yPos = new Map(ys.map((y, i) => [JSON.stringify(y), i]));
  const vals = d.rows.map((r) => toNumber(r[vi]) ?? 0);
  const data = d.rows.map((r) => [xPos.get(JSON.stringify(r[xi])), yPos.get(JSON.stringify(r[yi])), toNumber(r[vi])]);
  return {
    option: base(cx, {
      tooltip: { trigger: 'item', confine: true, valueFormatter: fmtMeasure(cx, valCol) },
      legend: { show: false },
      grid: { left: 8, right: 16, top: 16, bottom: 48, containLabel: true },
      xAxis: { type: 'category', data: xs.map((x) => formatDimension(x, refOf(xc), cx.locale)) },
      yAxis: { type: 'category', data: ys.map((y) => formatDimension(y, refOf(yc), cx.locale)) },
      visualMap: { min: Math.min(0, ...vals), max: Math.max(1, ...vals), calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 80 },
      series: [{ type: 'heatmap', data, label: { show: !!cx.v.format?.dataLabels } }],
    }),
    pick: (p) => {
      const pt = p.data as number[] | undefined;
      return pt ? { field: refOf(xc), value: xs[pt[0]] } : null;
    },
  };
}

/** ECharts spec for chart visuals; `null` for types rendered without ECharts. */
/** Wells each chart type cannot draw without. */
const NEEDS: Partial<Record<Visual['type'], string[]>> = {
  bar: ['category', 'value'],
  line: ['x', 'value'],
  area: ['x', 'value'],
  combo: ['x'],
  pie: ['category', 'value'],
  scatter: ['detail', 'x', 'y'],
  treemap: ['group', 'value'],
  heatmap: ['x', 'y', 'value'],
};

export function chartSpec(v: Visual, d: ChartData, locale?: string): ChartSpec | null {
  // A result computed for another shape (e.g. right after a type switch) is not drawn.
  const have = new Set(d.wells.filter((w) => d.columns.some((c) => c.name === w.column)).map((w) => w.well));
  if ((NEEDS[v.type] ?? []).some((w) => !have.has(w))) return null;
  const cx: Ctx = { v, d, locale };
  switch (v.type) {
    case 'bar':
    case 'line':
    case 'area':
    case 'combo':
      return categorical(cx);
    case 'pie':
      return pie(cx);
    case 'scatter':
      return scatter(cx);
    case 'treemap':
      return treemap(cx);
    case 'heatmap':
      return heatmap(cx);
    default:
      return null;
  }
}
