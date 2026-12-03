// Comment-preserving edits to an Ossie model (ADR-0002). Every visual edit goes
// through the YAML Document API, so comments and formatting outside the changed
// node survive and diffs stay small.
import { Document, isMap, isSeq, parseDocument, YAMLMap, YAMLSeq } from 'yaml';
import type { OssieModel } from '@lakebi/core';

export const OSSIE_VERSION = '0.3.0.dev0';
/** LakeBI's section in Ossie `nonportable_extensions` (ADR-0028). */
const VENDOR = 'LakeBI';
const LAYOUT_KEY = 'erLayout';

export interface FieldSpec {
  name: string;
  sql: string;
  datatype?: string;
  description?: string;
  isTime?: boolean;
}
export interface MetricSpec {
  name: string;
  sql: string;
  datatype?: string;
  description?: string;
}
export interface DatasetSpec {
  name: string;
  source: string;
  primaryKey?: string[];
  description?: string;
  fields: FieldSpec[];
}
export interface RelationshipSpec {
  name: string;
  from: string;
  to: string;
  fromColumns: string[];
  toColumns: string[];
}
export type Layout = Record<string, { x: number; y: number }>;

/** What a property edit addresses. */
export type Target =
  | { kind: 'model' }
  | { kind: 'dataset'; ds: string }
  | { kind: 'field'; ds: string; name: string }
  | { kind: 'metric'; ds: string | null; name: string }
  | { kind: 'relationship'; name: string };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Replace identifier `from` (optionally dataset-qualified) with `to` in SQL, outside string literals. */
export function replaceIdent(sql: string, from: string, to: string, opts: { bare?: boolean } = {}): string {
  const parts = sql.split(/('(?:[^']|'')*')/);
  const re = opts.bare ? new RegExp(`(?<![\\w."])${esc(from)}(?![\\w"])`, 'g') : new RegExp(`(?<![\\w."])${esc(from)}(?![\\w"])`, 'g');
  return parts.map((p, i) => (i % 2 ? p : p.replace(re, to))).join('');
}

/** Plain-object views used by the editor (the parsed model, loosely typed). */
export interface FieldJs {
  name: string;
  expression?: { sql?: string };
  datatype?: string;
  description?: string;
  dimension?: { is_time?: boolean };
  label?: string;
  ai_context?: unknown;
}
export interface MetricJs {
  name: string;
  expression?: { sql?: string };
  datatype?: string;
  description?: string;
  ai_context?: unknown;
}
export interface DatasetJs {
  name: string;
  source: string;
  primary_key?: string[];
  description?: string;
  fields?: FieldJs[];
  metrics?: MetricJs[];
  ai_context?: unknown;
}
export interface RelationshipJs {
  name: string;
  from: string;
  to: string;
  from_columns: string[];
  to_columns: string[];
}
export interface ModelJs {
  version?: string;
  name?: string;
  description?: string;
  datasets?: DatasetJs[];
  relationships?: RelationshipJs[];
  metrics?: MetricJs[];
  ai_context?: unknown;
}

export class ModelEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelEditError';
  }
}

function fieldNode(f: FieldSpec): Record<string, unknown> {
  const o: Record<string, unknown> = { name: f.name, expression: { sql: f.sql } };
  if (f.datatype) o.datatype = f.datatype;
  if (f.isTime !== undefined) o.dimension = { is_time: f.isTime };
  if (f.description) o.description = f.description;
  return o;
}
function metricNode(m: MetricSpec): Record<string, unknown> {
  const o: Record<string, unknown> = { name: m.name, expression: { sql: m.sql } };
  if (m.datatype) o.datatype = m.datatype;
  if (m.description) o.description = m.description;
  return o;
}

export class ModelDoc {
  private constructor(public doc: Document) {}

  /** Parse YAML. Throws `ModelEditError` with the first YAML syntax error. */
  static parse(text: string): ModelDoc {
    const doc = parseDocument(text, { keepSourceTokens: false });
    if (doc.errors.length) throw new ModelEditError(doc.errors[0].message);
    if (doc.contents !== null && !isMap(doc.contents)) throw new ModelEditError('A model is a YAML mapping');
    if (doc.contents === null) doc.contents = doc.createNode({}) as never;
    const md = new ModelDoc(doc);
    md.unflowCollections();
    md.migrateVendor();
    return md;
  }

  static blank(name: string, description?: string): ModelDoc {
    const d = new Document({ version: OSSIE_VERSION, name, ...(description ? { description } : {}), datasets: [] });
    return new ModelDoc(d);
  }

  toString(): string {
    return this.doc.toString({ lineWidth: 0 });
  }

  toJS(): ModelJs {
    return (this.doc.toJS() ?? {}) as ModelJs;
  }

  private root(): YAMLMap {
    return this.doc.contents as YAMLMap;
  }

  /** The sequence under `key` of `map`, created (block style) when missing. */
  private seq(map: YAMLMap, key: string, create = true): YAMLSeq | null {
    let s: unknown = map.get(key, true);
    if (!s && create) {
      s = new YAMLSeq();
      map.set(key, s);
    }
    if (isSeq(s) && create) (s as YAMLSeq).flow = false;
    return isSeq(s) ? (s as YAMLSeq) : null;
  }

  /** Early builds wrote `vendor_name: lakebi` with `layout`; ADR-0028 names them `LakeBI` / `erLayout`. */
  private migrateVendor() {
    const s = this.seq(this.root(), 'nonportable_extensions', false);
    for (const n of s?.items ?? []) {
      if (!isMap(n) || (n as YAMLMap).get('vendor_name') !== 'lakebi') continue;
      (n as YAMLMap).set('vendor_name', VENDOR);
      const data = (n as YAMLMap).get('data', true) as unknown as YAMLMap | undefined;
      if (isMap(data) && data.has('layout') && !data.has(LAYOUT_KEY)) {
        data.set(LAYOUT_KEY, data.get('layout', true));
        data.delete('layout');
      }
    }
  }

  /** The model without LakeBI's own section (for exports to other tools). */
  withoutVendor(): string {
    const copy = ModelDoc.parse(this.toString());
    const s = copy.seq(copy.root(), 'nonportable_extensions', false);
    if (s) {
      s.items = s.items.filter((n) => !(isMap(n) && (n as YAMLMap).get('vendor_name') === VENDOR));
      if (!s.items.length) copy.root().delete('nonportable_extensions');
    }
    return copy.toString();
  }

  /**
   * Lists of datasets, fields, metrics and relationships are written one item per
   * line. An empty list starts out as `[]`, and items added to it would otherwise
   * inherit that inline style and put the whole model on one line.
   */
  private unflowCollections() {
    const block = (n: unknown) => {
      if (isSeq(n)) (n as YAMLSeq).flow = false;
    };
    const root = this.root();
    for (const k of ['datasets', 'relationships', 'metrics', 'nonportable_extensions']) block(root.get(k, true));
    for (const d of (root.get('datasets', true) as unknown as YAMLSeq | undefined)?.items ?? []) {
      if (!isMap(d)) continue;
      (d as YAMLMap).flow = false;
      block((d as YAMLMap).get('fields', true));
      block((d as YAMLMap).get('metrics', true));
    }
  }

  private indexByName(s: YAMLSeq | null, name: string): number {
    if (!s) return -1;
    return s.items.findIndex((n) => isMap(n) && (n as YAMLMap).get('name') === name);
  }

  private dataset(name: string): YAMLMap {
    const s = this.seq(this.root(), 'datasets', false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`No dataset “${name}”`);
    return s!.items[i] as YAMLMap;
  }

  /** Set (or delete with `undefined`/'') scalar and object values on a map, objects in flow style. */
  private assign(m: YAMLMap, patch: Record<string, unknown>) {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) m.delete(k);
      else if (typeof v === 'object' && v !== null) m.set(k, this.doc.createNode(v, { flow: true }));
      else m.set(k, v);
    }
  }

  // ---- model ---------------------------------------------------------------
  setName(name: string) {
    this.root().set('name', name);
  }
  setDescription(d: string) {
    this.assign(this.root(), { description: d });
  }

  // ---- datasets ------------------------------------------------------------
  addDataset(d: DatasetSpec) {
    const s = this.seq(this.root(), 'datasets')!;
    if (this.indexByName(s, d.name) >= 0) throw new ModelEditError(`A dataset “${d.name}” already exists`);
    const node = this.doc.createNode({
      name: d.name,
      source: d.source,
      ...(d.description ? { description: d.description } : {}),
      ...(d.primaryKey?.length ? { primary_key: d.primaryKey } : {}),
      fields: [],
    }) as YAMLMap;
    if (d.primaryKey?.length) (node.get('primary_key', true) as unknown as YAMLSeq).flow = true;
    const fields = node.get('fields', true) as unknown as YAMLSeq;
    for (const f of d.fields) fields.items.push(this.doc.createNode(fieldNode(f), { flow: true }));
    s.items.push(node);
  }

  /** Remove a dataset and the relationships that use it. Returns the removed relationship names. */
  removeDataset(name: string): string[] {
    const s = this.seq(this.root(), 'datasets', false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`No dataset “${name}”`);
    s!.items.splice(i, 1);
    const rels = this.seq(this.root(), 'relationships', false);
    const removed: string[] = [];
    if (rels)
      rels.items = rels.items.filter((n) => {
        const m = n as YAMLMap;
        const hit = m.get('from') === name || m.get('to') === name;
        if (hit) removed.push(String(m.get('name')));
        return !hit;
      });
    if (rels && !rels.items.length) this.root().delete('relationships');
    this.forgetLayout(name);
    return removed;
  }

  setDataset(name: string, patch: { source?: string; description?: string; primaryKey?: string[] }) {
    const m = this.dataset(name);
    if (patch.source !== undefined) this.assign(m, { source: patch.source });
    if (patch.description !== undefined) this.assign(m, { description: patch.description });
    if (patch.primaryKey !== undefined) this.assign(m, { primary_key: patch.primaryKey });
  }

  // ---- fields --------------------------------------------------------------
  addField(ds: string, f: FieldSpec) {
    const s = this.seq(this.dataset(ds), 'fields')!;
    if (this.indexByName(s, f.name) >= 0) throw new ModelEditError(`“${ds}” already has a field “${f.name}”`);
    s.items.push(this.doc.createNode(fieldNode(f), { flow: true }));
  }

  updateField(ds: string, name: string, patch: Partial<FieldSpec>) {
    const s = this.seq(this.dataset(ds), 'fields', false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`“${ds}” has no field “${name}”`);
    if (patch.name && patch.name !== name && this.indexByName(s, patch.name) >= 0)
      throw new ModelEditError(`“${ds}” already has a field “${patch.name}”`);
    const m = s!.items[i] as YAMLMap;
    const p: Record<string, unknown> = {};
    if (patch.name !== undefined) p.name = patch.name;
    if (patch.sql !== undefined) p.expression = { sql: patch.sql };
    if (patch.datatype !== undefined) p.datatype = patch.datatype;
    if (patch.description !== undefined) p.description = patch.description;
    if (patch.isTime !== undefined) p.dimension = patch.isTime === null ? undefined : { is_time: patch.isTime };
    this.assign(m, p);
  }

  removeField(ds: string, name: string) {
    const s = this.seq(this.dataset(ds), 'fields', false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`“${ds}” has no field “${name}”`);
    s!.items.splice(i, 1);
  }

  // ---- metrics (dataset-level when `ds` is set, model-level otherwise) -------
  private metricSeq(ds: string | null, create = true) {
    return this.seq(ds ? this.dataset(ds) : this.root(), 'metrics', create);
  }

  addMetric(ds: string | null, m: MetricSpec) {
    const s = this.metricSeq(ds)!;
    if (this.indexByName(s, m.name) >= 0)
      throw new ModelEditError(`A metric “${m.name}” already exists ${ds ? `on “${ds}”` : 'in the model'}`);
    s.items.push(this.doc.createNode(metricNode(m), { flow: true }));
  }

  updateMetric(ds: string | null, name: string, patch: Partial<MetricSpec>) {
    const s = this.metricSeq(ds, false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`No metric “${name}”`);
    if (patch.name && patch.name !== name && this.indexByName(s, patch.name) >= 0)
      throw new ModelEditError(`A metric “${patch.name}” already exists`);
    const p: Record<string, unknown> = {};
    if (patch.name !== undefined) p.name = patch.name;
    if (patch.sql !== undefined) p.expression = { sql: patch.sql };
    if (patch.datatype !== undefined) p.datatype = patch.datatype;
    if (patch.description !== undefined) p.description = patch.description;
    this.assign(s!.items[i] as YAMLMap, p);
  }

  removeMetric(ds: string | null, name: string) {
    const s = this.metricSeq(ds, false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`No metric “${name}”`);
    s!.items.splice(i, 1);
    if (!s!.items.length) (ds ? this.dataset(ds) : this.root()).delete('metrics');
  }

  // ---- relationships -------------------------------------------------------
  addRelationship(r: RelationshipSpec) {
    const s = this.seq(this.root(), 'relationships')!;
    if (this.indexByName(s, r.name) >= 0) throw new ModelEditError(`A relationship “${r.name}” already exists`);
    s.items.push(
      this.doc.createNode(
        { name: r.name, from: r.from, to: r.to, from_columns: r.fromColumns, to_columns: r.toColumns },
        { flow: true },
      ),
    );
  }

  removeRelationship(name: string) {
    const s = this.seq(this.root(), 'relationships', false);
    const i = this.indexByName(s, name);
    if (i < 0) throw new ModelEditError(`No relationship “${name}”`);
    s!.items.splice(i, 1);
    if (!s!.items.length) this.root().delete('relationships');
  }

  // ---- generic properties ----------------------------------------------------
  private node(t: Target): YAMLMap {
    if (t.kind === 'model') return this.root();
    if (t.kind === 'dataset') return this.dataset(t.ds);
    if (t.kind === 'relationship') {
      const s = this.seq(this.root(), 'relationships', false);
      const i = this.indexByName(s, t.name);
      if (i < 0) throw new ModelEditError(`No relationship “${t.name}”`);
      return s!.items[i] as YAMLMap;
    }
    const s = t.kind === 'field' ? this.seq(this.dataset(t.ds), 'fields', false) : this.metricSeq(t.ds, false);
    const i = this.indexByName(s, t.name);
    if (i < 0) throw new ModelEditError(`No ${t.kind} “${t.name}”`);
    return s!.items[i] as YAMLMap;
  }

  /** Set or (with undefined / '' / []) remove one property. Objects are written as blocks unless `flow`. */
  setProp(t: Target, key: string, value: unknown, flow = false) {
    const m = this.node(t);
    const empty = value === undefined || value === '' || (Array.isArray(value) && !value.length) || (value !== null && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value as object).length);
    if (empty) m.delete(key);
    else if (typeof value === 'object' && value !== null) m.set(key, this.doc.createNode(value, { flow: flow || Array.isArray(value) }));
    else m.set(key, value);
  }

  private eachMetric(fn: (m: YAMLMap, ds: string | null) => void) {
    for (const n of this.seq(this.root(), 'metrics', false)?.items ?? []) fn(n as YAMLMap, null);
    for (const d of this.seq(this.root(), 'datasets', false)?.items ?? []) {
      const dm = d as YAMLMap;
      for (const n of this.seq(dm, 'metrics', false)?.items ?? []) fn(n as YAMLMap, String(dm.get('name')));
    }
  }
  private rewriteSql(m: YAMLMap, fn: (sql: string) => string) {
    const e = m.get('expression', true) as unknown as YAMLMap | undefined;
    if (!isMap(e)) return;
    const sql = e.get('sql');
    if (typeof sql === 'string') {
      const next = fn(sql);
      if (next !== sql) e.set('sql', next);
    }
  }

  /** Rename a dataset and every reference to it (relationships, model metrics, layout). */
  renameDataset(from: string, to: string) {
    if (from === to) return;
    const s = this.seq(this.root(), 'datasets', false);
    if (this.indexByName(s, to) >= 0) throw new ModelEditError(`A dataset “${to}” already exists`);
    this.dataset(from).set('name', to);
    for (const n of this.seq(this.root(), 'relationships', false)?.items ?? []) {
      const r = n as YAMLMap;
      if (r.get('from') === from) r.set('from', to);
      if (r.get('to') === from) r.set('to', to);
    }
    this.eachMetric((m, ds) => {
      if (ds === null) this.rewriteSql(m, (q) => q.replace(new RegExp(`(?<![\\w."])${esc(from)}\\.`, 'g'), `${to}.`));
    });
    const pos = this.layout()[from];
    this.forgetLayout(from);
    if (pos) this.setLayout(to, pos);
  }

  /** Rename a field and its references: key, relationships, metric expressions. */
  renameField(ds: string, from: string, to: string) {
    if (from === to) return;
    this.updateField(ds, from, { name: to });
    const d = this.dataset(ds);
    const pk = d.get('primary_key', true) as unknown as YAMLSeq | undefined;
    if (isSeq(pk)) pk.items = pk.items.map((x) => (String((x as { value?: unknown }).value ?? x) === from ? this.doc.createNode(to) : x));
    for (const n of this.seq(this.root(), 'relationships', false)?.items ?? []) {
      const r = n as YAMLMap;
      for (const [side, cols] of [['from', 'from_columns'], ['to', 'to_columns']] as const) {
        if (r.get(side) !== ds) continue;
        const c = r.get(cols, true) as unknown as YAMLSeq | undefined;
        if (isSeq(c)) c.items = c.items.map((x) => (String((x as { value?: unknown }).value ?? x) === from ? this.doc.createNode(to) : x));
      }
    }
    this.eachMetric((m, mds) => {
      if (mds === ds) this.rewriteSql(m, (q) => replaceIdent(q, from, to, { bare: true }));
      if (mds === null) this.rewriteSql(m, (q) => replaceIdent(q, `${ds}.${from}`, `${ds}.${to}`));
    });
  }

  /** Rename a metric; a dataset metric's AGG(ds.metric) references follow. */
  renameMetric(ds: string | null, from: string, to: string) {
    if (from === to) return;
    this.updateMetric(ds, from, { name: to });
    if (ds) this.eachMetric((m, mds) => mds === null && this.rewriteSql(m, (q) => replaceIdent(q, `${ds}.${from}`, `${ds}.${to}`)));
  }

  // ---- diagram layout (kept in a LakeBI vendor extension) --------------------
  private vendor(create: boolean): YAMLMap | null {
    const s = this.seq(this.root(), 'nonportable_extensions', create);
    if (!s) return null;
    let e = s.items.find((n) => isMap(n) && (n as YAMLMap).get('vendor_name') === VENDOR) as YAMLMap | undefined;
    if (!e && create) {
      e = this.doc.createNode({ vendor_name: VENDOR, data: {} }) as YAMLMap;
      s.items.push(e);
    }
    return e ? (e.get('data', true) as unknown as YAMLMap) : null;
  }

  layout(): Layout {
    const d = this.vendor(false);
    const l = d?.get(LAYOUT_KEY, true);
    return (isMap(l) ? (l as YAMLMap).toJSON() : {}) as Layout;
  }

  setLayout(ds: string, pos: { x: number; y: number }) {
    const d = this.vendor(true)!;
    let l = d.get(LAYOUT_KEY, true) as unknown as YAMLMap | undefined;
    if (!isMap(l)) {
      l = new YAMLMap();
      d.set(LAYOUT_KEY, l);
    }
    (l as YAMLMap).set(ds, this.doc.createNode({ x: Math.round(pos.x), y: Math.round(pos.y) }, { flow: true }));
  }

  private forgetLayout(ds: string) {
    const d = this.vendor(false);
    const l = d?.get(LAYOUT_KEY, true);
    if (isMap(l)) (l as YAMLMap).delete(ds);
  }
}

export type { OssieModel };
