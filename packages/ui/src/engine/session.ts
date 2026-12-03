// Report session: resolves sources, tracks slicer and cross-filter selections, and
// turns each visual into SQL (via @lakebi/core) and rows (via the backend).
import {
  compileQuery,
  compileViewQuery,
  expandView,
  visualQuery,
  type Filter,
  type OssieModel,
  type SemanticQuery,
} from '@lakebi/core';
import type { Page, Report, Visual } from './report';
import { isAccessDenied, type ExecutionBackend, type SourceResolver, type SourceState, type VisualState } from './types';

export interface SessionOptions {
  /** YYYY-MM-DD for relative dates (tests); default CURRENT_DATE. */
  today?: string;
}

/** A click selection from one visual, applied to the others. */
export interface CrossFilter {
  visualId: string;
  source: string;
  filters: Filter[];
}

export class ReportSession {
  readonly sources = new Map<string, SourceState>();
  /** Viewer selections per slicer; `undefined` = author default, `null` = cleared. */
  readonly selections = new Map<string, Filter | null>();
  crossFilter: CrossFilter | null = null;

  constructor(
    readonly report: Report,
    private readonly resolver: SourceResolver,
    private readonly backend: ExecutionBackend,
    private readonly opts: SessionOptions = {},
  ) {}

  async loadSources(): Promise<void> {
    await Promise.all(this.report.sources.map((s) => this.loadSource(s.id, s.model, s.view)));
  }

  private async loadSource(id: string, model?: string, view?: string): Promise<void> {
    const kind = model ? 'model' : 'view';
    try {
      if (model) {
        const m = await this.resolver.loadModel(model);
        this.sources.set(id, { id, kind: 'model', status: 'ready', model: m.model, relations: m.relations ?? {}, name: m.name });
        return;
      }
      const v = await this.resolver.loadView(view!);
      const ex = await expandView(v.sql, v.context);
      if (ex.error) throw new Error(ex.error.message);
      if (this.resolver.isView) {
        for (const t of ex.ok.tables) {
          if (await this.resolver.isView(t)) throw new Error(`\`${t.join('.')}\` is a view; views on views are not supported yet`);
        }
      }
      this.sources.set(id, { id, kind: 'view', status: 'ready', viewName: v.name, sql: ex.ok.sql });
    } catch (e) {
      const denied = isAccessDenied(e);
      this.sources.set(id, { id, kind, status: denied ? 'denied' : 'error', message: (e as Error).message });
    }
  }

  /** Single-source reports may omit `source` on report/page filters. */
  private defaultSource(): string | undefined {
    return this.report.sources.length === 1 ? this.report.sources[0].id : undefined;
  }

  model(sourceId: string): OssieModel | undefined {
    const s = this.sources.get(sourceId);
    return s && s.status === 'ready' && s.kind === 'model' ? s.model : undefined;
  }

  /** The filter a slicer currently contributes (viewer selection, else author default). */
  slicerFilter(v: Visual): Filter | null {
    if (this.selections.has(v.id)) return this.selections.get(v.id) ?? null;
    return (v.encoding?.default as Filter | undefined) ?? null;
  }

  /**
   * Map a field from one source to another: same source, explicit link, or the same
   * physical table in both models (conformed dimension). `null` = not shared.
   */
  mapField(from: string, field: string, to: string): string | null {
    const bare = field.split('@')[0];
    if (from === to) return bare;
    for (const l of this.report.links ?? []) {
      if (l.a === `${from}:${bare}` && l.b.startsWith(`${to}:`)) return l.b.slice(to.length + 1);
      if (l.b === `${from}:${bare}` && l.a.startsWith(`${to}:`)) return l.a.slice(to.length + 1);
    }
    const mf = this.model(from);
    const mt = this.model(to);
    if (!mf || !mt) return null;
    const [ds, f] = bare.split('.');
    const table = mf.datasets.find((d) => d.name === ds)?.source;
    if (!table) return null;
    const target = mt.datasets.find((d) => d.source === table && (d.fields as Array<{ name: string }> | undefined)?.some((x) => x.name === f));
    return target ? `${target.name}.${f}` : null;
  }

  private route(f: Filter, origin: string | undefined, target: string): Filter | null {
    if (!origin) return null;
    const { source: _drop, ...rest } = f;
    if (rest.field) {
      const field = this.mapField(origin, rest.field, target);
      if (!field) return null;
      return { ...rest, field };
    }
    // metric / top N filters only make sense on their own source
    return origin === target ? rest : null;
  }

  /** Report, page, slicer and cross-filters that apply to `visual`, routed to its source. */
  filtersFor(page: Page, visual: Visual): { filters: Filter[]; ignored: number } {
    const target = visual.source;
    if (!target) return { filters: [], ignored: 0 };
    const out: Filter[] = [];
    let ignored = 0;
    const add = (f: Filter, origin: string | undefined) => {
      const r = this.route(f, origin, target);
      if (r) out.push(r);
      else ignored++;
    };
    for (const f of this.report.filters ?? []) add(f, f.source ?? this.defaultSource());
    for (const f of page.filters ?? []) add(f, f.source ?? this.defaultSource());
    if (visual.interactions?.receiveFilters !== false) {
      for (const s of page.visuals) {
        if (s.type !== 'slicer' || s.id === visual.id) continue;
        const f = this.slicerFilter(s);
        if (f) add(f, s.source);
      }
      if (this.crossFilter && this.crossFilter.visualId !== visual.id) {
        for (const f of this.crossFilter.filters) add(f, this.crossFilter.source);
      }
    }
    return { filters: out, ignored };
  }

  private async compile(sourceId: string, query: SemanticQuery) {
    const s = this.sources.get(sourceId)!;
    if (s.status !== 'ready') throw new Error('source not ready');
    return s.kind === 'model'
      ? compileQuery(s.model, query, { relations: s.relations, today: this.opts.today })
      : compileViewQuery(s.viewName, s.sql, query, { today: this.opts.today });
  }

  /** Compile and run one visual. */
  async runVisual(page: Page, visual: Visual, signal?: AbortSignal, meta?: { totals?: boolean }): Promise<VisualState> {
    if (!visual.source) return { status: 'idle' };
    const src = this.sources.get(visual.source);
    if (!src) return { status: 'error', message: `source \`${visual.source}\` is not loaded` };
    if (src.status === 'denied') return { status: 'denied', message: src.message };
    if (src.status === 'error') return { status: 'error', message: src.message };
    const { filters } = this.filtersFor(page, visual);
    const vq = await visualQuery(visual as unknown as Record<string, unknown>, filters, this.model(visual.source));
    if (vq.error) return { status: 'error', message: vq.error.message, code: vq.error.code };
    if (!vq.ok) return { status: 'idle' };
    const compiled = await this.compile(visual.source, vq.ok.query);
    if (compiled.error) return { status: 'error', message: compiled.error.message, code: compiled.error.code };
    try {
      const label = (visual.format?.title || `${visual.type} ${visual.id}`) + (meta?.totals ? ' (totals)' : '');
      const res = await this.backend.run(compiled.ok.sql, signal, { label });
      return { status: 'ready', columns: compiled.ok.columns, rows: res.rows, wells: vq.ok.wells, compiled: compiled.ok };
    } catch (e) {
      if (isAccessDenied(e)) return { status: 'denied', message: (e as Error).message };
      return { status: 'error', message: (e as Error).message };
    }
  }

  /**
   * Totals for tables and matrices: the same query with fewer dimensions
   * (correct for non-additive measures). `keep` = number of leading row dims kept.
   */
  async runTotals(page: Page, visual: Visual, keep: number, signal?: AbortSignal): Promise<VisualState> {
    const enc = { ...(visual.encoding ?? {}) };
    if (visual.type === 'matrix') {
      enc.rows = ((enc.rows as string[]) ?? []).slice(0, keep);
    } else if (visual.type === 'table') {
      // Totals have no dimensions: drop dimension columns and row-wise calcs (rank, running total).
      enc.columns = ((enc.columns as unknown[]) ?? []).filter((c) =>
        typeof c === 'string' ? !this.isField(visual.source!, c) : !['rank', 'running_total'].includes((c as { calc?: string }).calc ?? ''),
      );
    }
    const { sort: _s, limit: _l, ...rest } = visual;
    return this.runVisual(page, { ...rest, encoding: enc }, signal, { totals: true });
  }

  private isField(sourceId: string, ref: string): boolean {
    const m = this.model(sourceId);
    if (!m) return ref.includes('.');
    const [ds, f] = ref.split('@')[0].split('.');
    const fields = m.datasets.find((d) => d.name === ds)?.fields as Array<{ name: string }> | undefined;
    return !!fields?.some((x) => x.name === f);
  }

  /** Set (or clear with `null` values) the cross-filter from a click on `visual`. */
  select(visual: Visual, field: string | null, value: unknown): void {
    if (!visual.source || visual.interactions?.crossFilter === false || field === null) {
      this.crossFilter = null;
      return;
    }
    const same = this.crossFilter?.visualId === visual.id && JSON.stringify(this.crossFilter.filters) === JSON.stringify(pointFilters(field, value));
    this.crossFilter = same ? null : { visualId: visual.id, source: visual.source, filters: pointFilters(field, value) };
  }
}

/** Filters selecting one dimension value; time grains become a [start, end) range. */
export function pointFilters(ref: string, value: unknown): Filter[] {
  const [field, grain] = ref.split('@');
  if (value === null || value === undefined) return [{ field, op: 'is_null' }];
  if (!grain) return [{ field, op: 'in', values: [value] }];
  const start = String(value).slice(0, 10);
  return [
    { field, op: '>=', value: start },
    { field, op: '<', value: addGrain(start, grain) },
  ];
}

export function addGrain(isoDate: string, grain: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  switch (grain) {
    case 'day': d.setUTCDate(d.getUTCDate() + 1); break;
    case 'week': d.setUTCDate(d.getUTCDate() + 7); break;
    case 'month': d.setUTCMonth(d.getUTCMonth() + 1); break;
    case 'quarter': d.setUTCMonth(d.getUTCMonth() + 3); break;
    case 'year': d.setUTCFullYear(d.getUTCFullYear() + 1); break;
  }
  return d.toISOString().slice(0, 10);
}
