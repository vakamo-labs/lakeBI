import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { initCore, validateOssie, type OssieModel } from '@lakebi/core';
import { addGrain, pointFilters, ReportSession } from '../src/engine/session';
import type { Report, Visual } from '../src/engine/report';
import type { ExecutionBackend, SourceResolver } from '../src/engine/types';

const root = new URL('../../../', import.meta.url);
let shop: OssieModel;
beforeAll(async () => {
  await initCore(readFileSync(new URL('packages/core/dist/lakebi_core_bg.wasm', root)));
  shop = (await validateOssie(readFileSync(new URL('testdata/golden/shop/model.ossie.yaml', root), 'utf8'))).model!;
});

const pos = { x: 0, y: 0, w: 100, h: 100 };
const bar: Visual = { id: 'bar', type: 'bar', source: 'sales', position: pos, encoding: { category: 'customers.country', value: ['revenue'] } };
const hrBar: Visual = { id: 'hr', type: 'bar', source: 'hr', position: pos, encoding: { category: 'staff.office', value: ['hr.headcount'] } };
const slicer: Visual = { id: 's', type: 'slicer', source: 'sales', position: pos, encoding: { field: 'customers.country', mode: 'list', default: { field: 'customers.country', op: 'in', values: ['DE'] } } };

function report(): Report {
  return {
    schemaVersion: 1,
    name: 'r',
    sources: [{ id: 'sales', model: 'm1' }, { id: 'hr', model: 'm2' }],
    links: [{ a: 'sales:customers.country', b: 'hr:staff.office' }],
    filters: [{ source: 'sales', field: 'orders.status', op: '=', value: 'shipped' }],
    pages: [{ id: 'p', name: 'P', size: { w: 1280, h: 720 }, visuals: [bar, hrBar, slicer] }],
  };
}

function hrModel(): OssieModel {
  return {
    version: '0.3.0.dev0',
    name: 'hr',
    datasets: [
      { name: 'staff', source: 'hr.main.staff', fields: [{ name: 'office', expression: { sql: 'office' } }], metrics: [{ name: 'headcount', expression: { sql: 'COUNT(*)' } }] },
      { name: 'cust', source: 'shop.main.customers', fields: [{ name: 'country', expression: { sql: 'country' } }] },
    ],
  } as unknown as OssieModel;
}

function session(sqls: string[] = []) {
  const resolver: SourceResolver = {
    loadModel: async (id) => ({ model: id === 'm1' ? shop : hrModel() }),
    loadView: async () => { throw new Error('no views'); },
  };
  const backend: ExecutionBackend = { run: async (sql) => { sqls.push(sql); return { columns: [], rows: [] }; } };
  return new ReportSession(report(), resolver, backend, { today: '2024-07-15' });
}

describe('filter routing', () => {
  it('applies report filters and slicer defaults to the same source', async () => {
    const s = session();
    await s.loadSources();
    const { filters, ignored } = s.filtersFor(report().pages[0], bar);
    expect(filters).toEqual([
      { field: 'orders.status', op: '=', value: 'shipped' },
      { field: 'customers.country', op: 'in', values: ['DE'] },
    ]);
    expect(ignored).toBe(0);
  });

  it('maps slicers across sources through links and drops unshared filters', async () => {
    const s = session();
    await s.loadSources();
    const { filters, ignored } = s.filtersFor(report().pages[0], hrBar);
    expect(filters).toEqual([{ field: 'staff.office', op: 'in', values: ['DE'] }]);
    expect(ignored).toBe(1);
  });

  it('auto-maps fields on the same physical table', async () => {
    const s = session();
    await s.loadSources();
    expect(s.mapField('sales', 'customers.country', 'hr')).toBe('staff.office'); // link wins
    expect(s.mapField('sales', 'customers.name', 'hr')).toBeNull();
    const r = report();
    r.links = [];
    const s2 = new ReportSession(r, { loadModel: async (id) => ({ model: id === 'm1' ? shop : hrModel() }), loadView: async () => { throw new Error(); } }, { run: async () => ({ columns: [], rows: [] }) });
    await s2.loadSources();
    expect(s2.mapField('sales', 'customers.country', 'hr')).toBe('cust.country');
  });

  it('viewer selections override and clear slicer defaults', async () => {
    const s = session();
    await s.loadSources();
    s.selections.set('s', null);
    expect(s.filtersFor(report().pages[0], bar).filters).toHaveLength(1);
  });

  it('cross-filter applies to other visuals, toggles off on second click', async () => {
    const s = session();
    await s.loadSources();
    s.select(bar, 'customers.country', 'FR');
    expect(s.filtersFor(report().pages[0], bar).filters).toHaveLength(2);
    expect(s.filtersFor(report().pages[0], hrBar).filters).toContainEqual({ field: 'staff.office', op: 'in', values: ['FR'] });
    s.select(bar, 'customers.country', 'FR');
    expect(s.crossFilter).toBeNull();
  });
});

describe('running visuals', () => {
  it('compiles with routed filters and runs the SQL', async () => {
    const sqls: string[] = [];
    const s = session(sqls);
    await s.loadSources();
    const st = await s.runVisual(report().pages[0], bar);
    expect(st.status).toBe('ready');
    expect(sqls[0]).toContain(`"customers"."country" IN ('DE')`);
    expect(sqls[0]).toContain(`"orders"."status" = 'shipped'`);
  });

  it('reports denied sources as no access', async () => {
    const { AccessDenied } = await import('../src/engine/types');
    const s = new ReportSession(report(), { loadModel: async () => { throw new AccessDenied(); }, loadView: async () => { throw new Error(); } }, { run: async () => ({ columns: [], rows: [] }) });
    await s.loadSources();
    expect((await s.runVisual(report().pages[0], bar)).status).toBe('denied');
  });

  it('surfaces compile errors with their code', async () => {
    const s = session();
    await s.loadSources();
    const broken: Visual = { ...bar, encoding: { category: 'customers.nope', value: ['revenue'] } };
    const st = await s.runVisual(report().pages[0], broken);
    expect(st).toMatchObject({ status: 'error', code: 'compile.unknown_field' });
  });
});

describe('point filters', () => {
  it('turns grain values into half-open ranges', () => {
    expect(pointFilters('orders.order_date@month', '2024-02-01')).toEqual([
      { field: 'orders.order_date', op: '>=', value: '2024-02-01' },
      { field: 'orders.order_date', op: '<', value: '2024-03-01' },
    ]);
    expect(pointFilters('customers.country', null)).toEqual([{ field: 'customers.country', op: 'is_null' }]);
    expect(addGrain('2024-11-15', 'quarter')).toBe('2025-02-15');
  });
});
