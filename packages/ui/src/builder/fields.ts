// The field list of a report source: dimensions and measures the builder offers.
import type { OssieModel } from '@lakebi/core';
import { TIME_TYPES } from './catalog';
import type { Item } from './wells';

export interface FieldEntry {
  item: Item;
  isField: boolean;
  label: string;
  /** Group heading (dataset, "Model metrics", view name). */
  group: string;
  datatype?: string;
  time?: boolean;
  numeric?: boolean;
  /** Report source id the entry belongs to (set by the builder). */
  source?: string;
}

const NUMERIC = new Set(['Integer', 'Decimal', 'Float']);

export function modelFields(m: OssieModel): FieldEntry[] {
  const out: FieldEntry[] = [];
  for (const mm of (m.metrics ?? []) as Array<{ name: string; datatype?: string }>)
    out.push({ item: mm.name, isField: false, label: mm.name, group: 'Model metrics', datatype: mm.datatype, numeric: true });
  for (const d of m.datasets as Array<{ name: string; fields?: Array<{ name: string; datatype?: string; dimension?: { is_time?: boolean } }>; metrics?: Array<{ name: string; datatype?: string }> }>) {
    for (const x of d.metrics ?? [])
      out.push({ item: `${d.name}.${x.name}`, isField: false, label: x.name, group: d.name, datatype: x.datatype, numeric: true });
    for (const x of d.fields ?? [])
      out.push({
        item: `${d.name}.${x.name}`,
        isField: true,
        label: x.name,
        group: d.name,
        datatype: x.datatype,
        time: x.dimension?.is_time ?? TIME_TYPES.has(x.datatype ?? ''),
        numeric: NUMERIC.has(x.datatype ?? ''),
      });
  }
  return out;
}

/** DuckDB type → coarse kind for view columns. */
function duckKind(t: string): { time: boolean; numeric: boolean } {
  const u = t.toUpperCase();
  return {
    time: u.startsWith('DATE') || u.startsWith('TIMESTAMP') || u === 'TIME',
    numeric: /^(TINYINT|SMALLINT|INTEGER|INT|BIGINT|HUGEINT|U?BIGINT|UINTEGER|USMALLINT|UTINYINT|FLOAT|REAL|DOUBLE|DECIMAL)/.test(u),
  };
}

/** View columns: each a dimension, numeric ones also as a sum, all as a count. */
export function viewFields(viewName: string, columns: Array<{ name: string; type: string }>): FieldEntry[] {
  const out: FieldEntry[] = [];
  for (const c of columns) {
    const ref = `${viewName}.${c.name}`;
    const k = duckKind(c.type);
    out.push({ item: ref, isField: true, label: c.name, group: viewName, datatype: c.type, ...k });
  }
  for (const c of columns) {
    const k = duckKind(c.type);
    const ref = `${viewName}.${c.name}`;
    if (k.numeric) out.push({ item: { agg: 'sum', column: ref }, isField: false, label: `Sum of ${c.name}`, group: 'Aggregates', numeric: true });
  }
  out.push({ item: { agg: 'count', column: `${viewName}.${columns[0]?.name ?? '*'}` }, isField: false, label: 'Row count', group: 'Aggregates', numeric: true });
  return out;
}

export const DRAG_TYPE = 'application/x-lakebi-item';
