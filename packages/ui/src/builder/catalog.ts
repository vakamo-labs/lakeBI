// Pure helpers: type mapping, dataset drafts from tables, relationship suggestions.
import type { CatalogColumn, CatalogTable, TableDescription } from './host';
import type { DatasetSpec, ModelJs, RelationshipSpec } from './modelDoc';

export const DATATYPES = ['String', 'Integer', 'Decimal', 'Float', 'Boolean', 'Date', 'Time', 'DateTime', 'DateTimeTz', 'Opaque'] as const;
export const TIME_TYPES = new Set(['Date', 'Time', 'DateTime', 'DateTimeTz']);

/** Iceberg type → Ossie datatype. */
export function ossieType(iceberg: string): string {
  const t = iceberg.trim().toLowerCase();
  if (t === 'int' || t === 'long' || t === 'integer' || t === 'bigint') return 'Integer';
  if (t.startsWith('decimal')) return 'Decimal';
  if (t === 'float' || t === 'double') return 'Float';
  if (t === 'string' || t === 'uuid') return 'String';
  if (t === 'boolean') return 'Boolean';
  if (t === 'date') return 'Date';
  if (t === 'time') return 'Time';
  if (t === 'timestamp' || t === 'timestamp_ns') return 'DateTime';
  if (t === 'timestamptz' || t === 'timestamptz_ns') return 'DateTimeTz';
  return 'Opaque';
}

/** DuckDB type (from DESCRIBE) → Iceberg type, for view schemas. */
export function icebergType(duck: string): string {
  const t = duck.trim().toUpperCase();
  const dec = /^DECIMAL\((\d+),\s*(\d+)\)$/.exec(t);
  if (dec) return `decimal(${dec[1]},${dec[2]})`;
  if (t === 'DECIMAL') return 'decimal(18,3)';
  if (['TINYINT', 'SMALLINT', 'INTEGER', 'INT', 'UTINYINT', 'USMALLINT'].includes(t)) return 'int';
  if (['BIGINT', 'UINTEGER'].includes(t)) return 'long';
  if (['HUGEINT', 'UBIGINT', 'UHUGEINT'].includes(t)) return 'decimal(38,0)';
  if (t === 'FLOAT' || t === 'REAL') return 'float';
  if (t === 'DOUBLE') return 'double';
  if (t === 'BOOLEAN') return 'boolean';
  if (t === 'DATE') return 'date';
  if (t === 'TIME') return 'time';
  if (t === 'TIMESTAMP' || t === 'TIMESTAMP_US' || t === 'DATETIME') return 'timestamp';
  if (t === 'TIMESTAMP_NS') return 'timestamp_ns';
  if (t === 'TIMESTAMP WITH TIME ZONE' || t === 'TIMESTAMPTZ') return 'timestamptz';
  if (t === 'UUID') return 'uuid';
  if (t === 'BLOB') return 'binary';
  return 'string';
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A column reference usable in an Ossie expression. */
export function columnSql(name: string): string {
  return IDENT.test(name) ? name : `"${name.replace(/"/g, '""')}"`;
}
/** A safe Ossie name from any string. */
export function safeName(s: string): string {
  const n = s.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return /^[a-z_]/.test(n) ? n : `t_${n || 'x'}`;
}
export function uniqueName(base: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  if (!t.has(base)) return base;
  for (let i = 2; ; i++) if (!t.has(`${base}_${i}`)) return `${base}_${i}`;
}

export const singularName = (s: string) => s.replace(/ies$/, 'y').replace(/s$/, '');

/** Primary key guess: Iceberg identifier fields, else `id`, else `<table>_id`. */
export function guessPrimaryKey(table: string, cols: CatalogColumn[], identifier?: string[]): string[] {
  if (identifier?.length) return identifier;
  const names = cols.map((c) => c.name);
  if (names.includes('id')) return ['id'];
  const want = `${singularName(table.toLowerCase())}_id`;
  const hit = names.find((n) => n.toLowerCase() === want);
  return hit ? [hit] : [];
}

/** A dataset draft for a table: every column a field, typed, with a key guess. */
export function datasetFromTable(table: CatalogTable, desc: TableDescription, source: string, taken: Iterable<string>): DatasetSpec {
  const name = uniqueName(safeName(table.name), taken);
  return {
    name,
    source,
    primaryKey: guessPrimaryKey(table.name, desc.columns, desc.identifier).map(safeName),
    fields: desc.columns.map((c) => ({
      name: safeName(c.name),
      sql: columnSql(c.name),
      datatype: ossieType(c.type),
      ...(c.doc ? { description: c.doc } : {}),
    })),
  };
}

/**
 * Many-to-one relationships the model probably has: a field in A named like B's
 * single-column primary key (`customer_id` → customers.customer_id, or `customer_id`
 * → customers.id). Skips pairs already related.
 */
export function suggestRelationships(m: ModelJs): RelationshipSpec[] {
  const ds = m.datasets ?? [];
  const existing = new Set((m.relationships ?? []).map((r) => `${r.from}|${r.to}|${r.from_columns.join(',')}`));
  const taken = new Set((m.relationships ?? []).map((r) => r.name));
  const out: RelationshipSpec[] = [];
  for (const to of ds) {
    const pk = to.primary_key ?? [];
    if (pk.length !== 1) continue;
    const key = pk[0];
    const aliases = new Set([key.toLowerCase()]);
    if (key.toLowerCase() === 'id') aliases.add(`${singularName(to.name.toLowerCase())}_id`);
    for (const from of ds) {
      if (from === to) continue;
      // A dataset's own key is not a foreign key: `employee.id` and `salary.id` only share a name.
      const fk = (from.fields ?? []).find(
        (f) =>
          aliases.has(f.name.toLowerCase()) &&
          !(from.primary_key ?? []).includes(f.name) &&
          !(key.toLowerCase() === 'id' && f.name.toLowerCase() === 'id'),
      );
      if (!fk) continue;
      const sig = `${from.name}|${to.name}|${fk.name}`;
      if (existing.has(sig)) continue;
      existing.add(sig);
      const name = uniqueName(`${from.name}_${singularName(to.name)}`, taken);
      taken.add(name);
      out.push({ name, from: from.name, to: to.name, fromColumns: [fk.name], toColumns: [key] });
    }
  }
  return out;
}

export type QuickAgg = 'sum' | 'count' | 'count_distinct' | 'avg' | 'min' | 'max';
export const QUICK_AGGS: Array<{ value: QuickAgg; title: string }> = [
  { value: 'sum', title: 'Sum' },
  { value: 'count', title: 'Count' },
  { value: 'count_distinct', title: 'Count distinct' },
  { value: 'avg', title: 'Average' },
  { value: 'min', title: 'Minimum' },
  { value: 'max', title: 'Maximum' },
];

/** SQL for a quick aggregate over a field (`ref` is `field` or `dataset.field`). */
export function aggSql(agg: QuickAgg, ref: string): string {
  if (agg === 'count_distinct') return `COUNT(DISTINCT ${ref})`;
  return `${agg.toUpperCase()}(${ref})`;
}

/** Datatype of a quick aggregate given the field's datatype. */
export function aggType(agg: QuickAgg, fieldType?: string): string | undefined {
  if (agg === 'count' || agg === 'count_distinct') return 'Integer';
  if (agg === 'avg') return fieldType === 'Integer' ? 'Decimal' : fieldType;
  return fieldType;
}

/** Ossie `source` → catalog table, given the catalog name (`wh.ns.table` or `ns.table`). */
export function tableOfSource(source: string, catalog: string): CatalogTable {
  const parts = source.split('.');
  if (parts[0] === catalog && parts.length > 2) parts.shift();
  const name = parts.pop() ?? '';
  return { namespace: parts, name };
}

/** Compare a dataset with its table now: columns not yet fields, and plain-column fields gone from the table. */
export function diffColumns(ds: { fields?: Array<{ name: string; expression?: { sql?: string } }> }, cols: CatalogColumn[]) {
  const unq = (s: string) => s.replace(/^"(.*)"$/, '$1').replace(/""/g, '"');
  const plain = /^("([^"]|"")+"|[A-Za-z_][A-Za-z0-9_]*)$/;
  const used = new Set((ds.fields ?? []).map((f) => f.expression?.sql ?? '').filter((x) => plain.test(x)).map(unq));
  const names = new Set((ds.fields ?? []).map((f) => f.name));
  const have = new Set(cols.map((c) => c.name));
  return {
    added: cols.filter((c) => !used.has(c.name) && !names.has(safeName(c.name))),
    removed: (ds.fields ?? []).filter((f) => {
      const x = f.expression?.sql ?? '';
      return plain.test(x) && !have.has(unq(x));
    }).map((f) => f.name),
  };
}
